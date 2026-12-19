import {EventEmitter} from 'node:events';
import {performance} from 'node:perf_hooks';
import {PassThrough, Writable} from 'node:stream';

const MAX_TIMEOUT_MS = 60_000;
const CLEANUP_ATTEMPTS = 3;
const CLEANUP_TIMEOUT_MS = 5_000;

function safeError(code, message) { return Object.assign(new Error(message), {code}); }
function validWindowsExitCode(value) { return Number.isSafeInteger(value) && value >= 0 && value <= 0xFFFFFFFF; }

function validateTimeout(timeoutMs) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS) throw new RangeError('timeoutMs is outside its allowed range');
}

async function waitUntilDeadline(promise, deadline, message) {
  const remaining = deadline - performance.now();
  if (remaining <= 0) throw safeError('windows_job_process_start_unreconciled', message);
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(safeError('windows_job_process_start_unreconciled', message)), remaining); })
    ]);
  } finally {
    clearTimeout(timer);
  }
}
export class WindowsJobChild extends EventEmitter {
  #handle;
  #stdoutBytes = 0;
  #stderrBytes = 0;
  #exitSeen = false;
  #errorSeen = false;
  #cleanupErrorSeen = false;
  #closed = false;
  #terminationConfirmed = false;
  #jobTerminated = false;
  #stdoutTerminal = false;
  #stderrTerminal = false;
  #disposed = false;
  #disposePromise;
  #terminationPromise;
  #cleanupPromise;
  #startupPromise;
  #startupNoProcess = false;
  #startupCancellationRequested = false;
  #pendingEvents = [];
  #pendingFailure;
  #pendingStdinWrites = [];
  #activeStdinWrite;
  #stdinFinalCallback;
  #stdinCloseStarted = false;
  #stdinEndRequested = false;
  #maxStdoutBytes;
  #maxStderrBytes;

  constructor({maxStdoutBytes, maxStderrBytes}) {
    super();
    this.#maxStdoutBytes = maxStdoutBytes;
    this.#maxStderrBytes = maxStderrBytes;
    this.pid = undefined;
    this.exitCode = null;
    this.signalCode = null;
    this.stdout = new PassThrough();
    this.stderr = new PassThrough();
    this.stdout.on('finish', () => { this.#stdoutTerminal = true; this.#emitClose(); });
    this.stderr.on('finish', () => { this.#stderrTerminal = true; this.#emitClose(); });
    this.stdout.on('close', () => { this.#stdoutTerminal = true; this.#emitClose(); });
    this.stderr.on('close', () => { this.#stderrTerminal = true; this.#emitClose(); });
    this.stdin = new Writable({
      write: (chunk, _encoding, callback) => {
        if (!Buffer.isBuffer(chunk)) return callback(safeError('windows_job_process_invalid_stdin', 'stdin accepts Buffer chunks only'));
        if (this.#disposed || this.#closed || this.#errorSeen) return callback(safeError('windows_job_process_closed', 'stdin is closed'));
        let completed = false;
        const done = error => { if (!completed) { completed = true; callback(error); } };
        this.#pendingStdinWrites.push({chunk, done});
        this.#flushStdin();
      },
      final: callback => {
        this.#stdinEndRequested = true;
        this.#stdinFinalCallback = callback;
        this.#flushStdin();
      }
    });
  }

  #flushStdin() {
    if (!this.#handle || this.#disposed || this.#errorSeen || this.#activeStdinWrite) return;
    const pending = this.#pendingStdinWrites.shift();
    if (pending) {
      this.#activeStdinWrite = pending;
      Promise.resolve().then(() => this.#handle.writeStdin(pending.chunk)).then(() => {
        if (this.#activeStdinWrite === pending) this.#activeStdinWrite = undefined;
        pending.done();
        this.#flushStdin();
      }, () => {
        if (this.#activeStdinWrite === pending) this.#activeStdinWrite = undefined;
        const error = safeError('windows_job_process_native_error', 'Windows process stdin failed');
        pending.done(error);
        this.#fail(error);
      });
      return;
    }
    if (!this.#stdinFinalCallback || this.#stdinCloseStarted) return;
    this.#stdinCloseStarted = true;
    const callback = this.#stdinFinalCallback;
    this.#stdinFinalCallback = undefined;
    let completed = false;
    const done = error => { if (!completed) { completed = true; callback(error); } };
    Promise.resolve().then(() => this.#handle.closeStdin()).then(() => done(), () => {
      const error = safeError('windows_job_process_native_error', 'Windows process stdin close failed');
      done(error);
      this.#fail(error);
    });
  }

  #failPendingStdin(error) {
    this.#activeStdinWrite?.done(error);
    this.#activeStdinWrite = undefined;
    for (const pending of this.#pendingStdinWrites.splice(0)) pending.done(error);
    const final = this.#stdinFinalCallback;
    this.#stdinFinalCallback = undefined;
    final?.(error);
  }

  attach(handle) {
    this.#handle = handle;
    this.pid = handle.pid;
    this.#flushStdin();
  }

  trackStartup(promise) { this.#startupPromise = promise; }
  markStartupNoProcess() { this.#startupNoProcess = true; }
  get startupCancellationRequested() { return this.#startupCancellationRequested; }
  get hasNativeHandle() { return Boolean(this.#handle); }
  get terminationConfirmed() { return this.#terminationConfirmed; }

  flushPendingEvents() { for (const event of this.#pendingEvents.splice(0)) this.acceptNativeEvent(event); }

  acceptNativeEvent(event) {
    if (!this.#handle) {
      if (event?.type === 'stdout' || event?.type === 'stderr') return this.#acceptOutput(event);
      if (this.#pendingEvents.length === 0) this.#pendingEvents.push(event);
      return;
    }
    if (this.#closed || this.#disposed) return;
    if (!event || typeof event !== 'object') return this.#fail();
    if (event.type === 'stdout' || event.type === 'stderr') {
      return this.#acceptOutput(event);
    }
    if (event.type === 'exit') {
      if (this.#exitSeen) return;
      const signal = event.signal === undefined ? null : event.signal;
      if (!validWindowsExitCode(event.code)
          || !(signal === null || (typeof signal === 'string' && /^SIG[A-Z0-9]+$/.test(signal)))) return this.#fail();
      this.#exitSeen = true;
      this.exitCode = event.code;
      this.signalCode = signal;
      this.#failPendingStdin(safeError('windows_job_process_closed', 'stdin closed when the process exited'));
      this.stdin.destroy();
      this.emit('exit', this.exitCode, this.signalCode);
      void this.#requestCleanup();
      return;
    }
    if (event.type === 'error') {
      // Native codes are fixed identifiers; reject arbitrary strings so paths or other
      // attacker-controlled data cannot be reflected through the process error.
      const nativeCode = typeof event.code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(event.code) ? event.code : 'UNKNOWN';
      if (nativeCode === 'OUTPUT_LIMIT_EXCEEDED') {
        return this.#fail(safeError('windows_job_process_output_limit', 'Windows process output exceeded its byte limit'));
      }
      return this.#fail(safeError('windows_job_process_native_error', `Windows job process failed (${nativeCode})`));
    }
    this.#fail();
  }

  #acceptOutput(event) {
    if (!Buffer.isBuffer(event?.data)) return this.#fail();
    const isStdout = event.type === 'stdout';
    const current = isStdout ? this.#stdoutBytes : this.#stderrBytes;
    const limit = isStdout ? this.#maxStdoutBytes : this.#maxStderrBytes;
    if (event.data.length > limit - current) return this.#fail(safeError('windows_job_process_output_limit', 'Windows process output exceeded its byte limit'));
    if (isStdout) this.#stdoutBytes += event.data.length;
    else this.#stderrBytes += event.data.length;
    (isStdout ? this.stdout : this.stderr).write(event.data);
  }

  #emitClose() {
    if (!this.#closed && this.#jobTerminated && this.#stdoutTerminal && this.#stderrTerminal) {
      this.#closed = true;
      this.emit('close', this.exitCode, this.signalCode);
    }
  }

  #fail(error = safeError('windows_job_process_native_error', 'Windows job process failed')) {
    if (this.#errorSeen || this.#closed) return;
    this.#errorSeen = true;
    this.#failPendingStdin(error);
    this.stdin.destroy();
    this.destroyStreams();
    if (!this.#handle) { this.#pendingFailure = error; return; }
    this.#reportFailure(error);
  }

  #reportFailure(error) {
    this.emit('error', error);
    void this.#requestCleanup();
  }

  #requestCleanup() {
    if (this.#cleanupPromise) return this.#cleanupPromise;
    this.#cleanupPromise = (async () => {
      for (let attempt = 0; attempt < CLEANUP_ATTEMPTS; attempt++) {
        try {
          const result = await this.terminateJobAndWait(CLEANUP_TIMEOUT_MS);
          if (!result.confirmed) continue;
          // terminateJobAndWait ends pipes and disposes handles only after native zero-active confirmation.
          return true;
        } catch {
          // Keep the native handle available for the next bounded confirmation attempt.
        }
      }
      this.#emitCleanupFailure();
      return false;
    })().finally(() => { this.#cleanupPromise = undefined; });
    return this.#cleanupPromise;
  }

  #emitCleanupFailure() {
    if (this.#cleanupErrorSeen || this.#closed) return;
    this.#cleanupErrorSeen = true;
    this.emit('error', safeError('windows_job_process_cleanup_unconfirmed', 'Windows job cleanup could not be confirmed'));
  }

  activatePendingFailure() {
    if (this.#pendingFailure && this.#handle) {
      const error = this.#pendingFailure;
      this.#pendingFailure = undefined;
      this.#reportFailure(error);
    }
  }

  requestCleanup() { return this.#requestCleanup(); }

  failStart() {
    this.#failPendingStdin(safeError('windows_job_process_start_failed', 'Windows job process could not be started'));
    this.stdin.destroy();
    this.destroyStreams();
    setImmediate(() => this.emit('error', safeError('windows_job_process_start_failed', 'Windows job process could not be started')));
  }

  destroyStreams() { this.stdout.destroy(); this.stderr.destroy(); }
  writeStdin(buffer) {
    if (!Buffer.isBuffer(buffer)) return Promise.reject(new TypeError('buffer must be a Buffer'));
    if (this.#stdinEndRequested || this.stdin.writableEnded) {
      return Promise.reject(safeError('windows_job_process_closed', 'stdin is closed'));
    }
    return new Promise((resolve, reject) => this.stdin.write(buffer, error => error ? reject(error) : resolve()));
  }
  closeStdin() {
    if (this.#stdinEndRequested || this.stdin.writableEnded) return;
    this.#stdinEndRequested = true;
    this.stdin.end();
  }

  /**
   * Request cancellation and wait at most timeoutMs for startup reconciliation. A late
   * successful native start is terminated before it can be reported as spawned. Timeout or
   * uncertain native cleanup is never reported as confirmed no-process state.
   */
  async cancelStartupAndWait(timeoutMs) {
    validateTimeout(timeoutMs);
    if (this.#jobTerminated) return {confirmed: true, activeProcesses: 0};
    if (!this.#startupPromise) throw safeError('windows_job_process_start_untracked', 'Native startup cannot be safely reconciled');
    this.#startupCancellationRequested = true;
    const deadline = performance.now() + timeoutMs;
    try {
      await waitUntilDeadline(this.#startupPromise, deadline, 'Windows job startup did not reconcile before the cancellation deadline');
    }
    catch {
      if (this.#startupNoProcess) return {confirmed: true, activeProcesses: 0};
      if (this.#handle && !this.#jobTerminated) void this.#requestCleanup();
      throw safeError('windows_job_process_start_unreconciled', 'Native startup failed without a no-process guarantee');
    }
    if (this.#jobTerminated) return {confirmed: true, activeProcesses: 0};
    if (!this.#handle) throw safeError('windows_job_process_start_untracked', 'Native startup returned no process handle');
    try {
      const remaining = Math.max(1, deadline - performance.now());
      const result = await waitUntilDeadline(this.terminateJobAndWait(remaining), deadline, 'Windows Job cleanup did not complete before the cancellation deadline');
      if (!result.confirmed) void this.#requestCleanup();
      return result;
    } catch (error) {
      if (!this.#jobTerminated) void this.#requestCleanup();
      throw error?.code === 'windows_job_process_start_unreconciled'
        ? error
        : safeError('windows_job_process_start_unreconciled', 'Windows Job cleanup did not complete before the cancellation deadline');
    }
  }

  waitRootExit(timeoutMs) {
    validateTimeout(timeoutMs);
    if (!this.#handle || this.#disposed) return Promise.reject(safeError('windows_job_process_closed', 'Windows process is unavailable'));
    return Promise.resolve().then(() => this.#handle.waitRootExit(timeoutMs)).then(result => {
      const signal = result?.signal ?? null;
      if (!result || !validWindowsExitCode(result.code)
          || !(signal === null || (typeof signal === 'string' && /^SIG[A-Z0-9]+$/.test(signal)))) throw safeError('windows_job_process_native_error', 'Windows process exit wait failed');
      return {code: result.code, signal};
    }, () => { throw safeError('windows_job_process_native_error', 'Windows process exit wait failed'); });
  }

  terminateJobAndWait(timeoutMs) {
    validateTimeout(timeoutMs);
    if (this.#terminationPromise) return this.#terminationPromise;
    if (!this.#handle || this.#disposed) return Promise.reject(safeError('windows_job_process_closed', 'Windows process is unavailable'));
    let attempt;
    attempt = Promise.resolve().then(() => this.#handle.terminateAndWait(timeoutMs)).then(async result => {
      if (!result || typeof result.confirmed !== 'boolean' || !Number.isSafeInteger(result.activeProcesses) || result.activeProcesses < 0) throw safeError('windows_job_process_native_error', 'Windows process termination result is invalid');
      const normalized = {confirmed: result.confirmed && result.activeProcesses === 0, activeProcesses: result.activeProcesses};
      if (!normalized.confirmed && this.#terminationPromise === attempt) this.#terminationPromise = undefined;
      if (normalized.confirmed) {
        this.#terminationConfirmed = true;
        this.#failPendingStdin(safeError('windows_job_process_closed', 'stdin closed when the process terminated'));
        this.stdin.destroy();
        this.stdout.end();
        this.stderr.end();
        await this.dispose();
        this.#jobTerminated = true;
        setImmediate(() => this.#emitClose());
      }
      return normalized;
    }).catch(() => {
      if (this.#terminationPromise === attempt) this.#terminationPromise = undefined;
      throw safeError('windows_job_process_native_error', 'Windows process termination failed');
    });
    this.#terminationPromise = attempt;
    return attempt;
  }

  dispose() {
    if (this.#disposePromise) return this.#disposePromise;
    if (!this.#handle) return Promise.resolve();
    if (!this.#terminationConfirmed) return Promise.reject(safeError('windows_job_process_termination_unconfirmed', 'Windows job must be confirmed empty before disposal'));
    this.#disposed = true;
    this.#disposePromise = Promise.resolve().then(() => this.#handle.dispose()).catch(() => {
      this.#disposed = false;
      this.#disposePromise = undefined;
      throw safeError('windows_job_process_dispose_failed', 'Windows process resources could not be disposed');
    });
    return this.#disposePromise;
  }
}
