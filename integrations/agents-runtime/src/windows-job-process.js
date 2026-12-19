import {createRequire} from 'node:module';
import {WindowsJobChild} from './windows-job-child.js';

const ABI_VERSION = 2;
const MAX_TIMEOUT_MS = 60_000;
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024;
const CLEANUP_TIMEOUT_MS = 5_000;
const DEFAULT_START_TIMEOUT_MS = 5_000;

function safeError(code, message) { return Object.assign(new Error(message), {code}); }
function normalizeWindowsEnvironment(env) {
  const normalized = {};
  const values = new Map();
  for (const [name, value] of Object.entries(env)) {
    const folded = name.toLowerCase();
    if (values.has(folded)) {
      if (values.get(folded) !== value) throw new TypeError('env contains conflicting case-insensitive variable names');
      continue;
    }
    values.set(folded, value);
    normalized[name] = value;
  }
  return normalized;
}

function validateOptions(options) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new TypeError('options must be an object');
  const {command, args, cwd, env, maxStdoutBytes, maxStderrBytes, startTimeoutMs = DEFAULT_START_TIMEOUT_MS,
    verbatimArguments = false} = options;
  if (typeof command !== 'string' || !pathIsAbsolute(command) || command.includes('\0')) throw new TypeError('command must be an absolute executable path');
  if (!Array.isArray(args) || args.some(value => typeof value !== 'string' || value.includes('\0'))) throw new TypeError('args must be strings without NUL bytes');
  if (typeof cwd !== 'string' || !pathIsAbsolute(cwd) || cwd.includes('\0')) throw new TypeError('cwd must be an absolute path');
  if (!env || typeof env !== 'object' || Array.isArray(env) || Object.entries(env).some(([key, value]) => !/^[A-Za-z_][A-Za-z0-9_]*(?:\([A-Za-z0-9_]+\))?$/.test(key) || typeof value !== 'string' || value.includes('\0'))) {
    throw new TypeError('env must be an explicit environment object with string values');
  }
  for (const [name, value] of [['maxStdoutBytes', maxStdoutBytes], ['maxStderrBytes', maxStderrBytes]]) {
    if (!Number.isSafeInteger(value) || value < 0 || value > MAX_OUTPUT_BYTES) throw new RangeError(`${name} is outside its allowed range`);
  }
  validateTimeout(startTimeoutMs);
  if (typeof verbatimArguments !== 'boolean') throw new TypeError('verbatimArguments must be a boolean');
  if (verbatimArguments && (!command.replaceAll('/', '\\').toLowerCase().endsWith('\\cmd.exe')
      || args.length !== 4 || args[0] !== '/d' || args[1] !== '/s' || args[2] !== '/c')) {
    throw new TypeError('verbatimArguments is restricted to a cmd.exe /d /s /c command');
  }
  return {command, args: [...args], cwd, env: normalizeWindowsEnvironment(env), maxStdoutBytes, maxStderrBytes, startTimeoutMs,
    verbatimArguments};
}

function pathIsAbsolute(value) {
  // Accept Windows paths in injected-addon unit tests on non-Windows hosts.
  return value.startsWith('\\\\') || /^[A-Za-z]:[\\/]/.test(value);
}

function validateTimeout(timeoutMs) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS) throw new RangeError('timeoutMs is outside its allowed range');
}

function validateAddon(addon) {
  let version;
  try { version = addon?.agentProcessAbiVersion?.(); } catch {}
  if (typeof addon?.agentProcessAbiVersion !== 'function' || version !== ABI_VERSION
      || typeof addon.WindowsJobProcess?.start !== 'function') {
    throw safeError('windows_job_process_abi_mismatch', 'Windows process addon is unavailable or has an unsupported ABI');
  }
}

function validateHandle(handle) {
  if (!handle || !Number.isSafeInteger(handle.pid) || handle.pid < 1
      || typeof handle.writeStdin !== 'function' || typeof handle.closeStdin !== 'function'
      || typeof handle.waitRootExit !== 'function' || typeof handle.terminateAndWait !== 'function'
      || typeof handle.dispose !== 'function') throw new TypeError('invalid native process handle');
}

function startNativeHandle(child, nativeOptions, addon) {
  let handle;
  const invocation = Promise.resolve().then(() => addon.WindowsJobProcess.start(nativeOptions, (callbackError, event) => {
    if (callbackError) return child.acceptNativeEvent({type: 'error', code: 'THREADSAFE_CALLBACK_FAILED'});
    child.acceptNativeEvent(event);
  })).then(value => {
    handle = value;
    return value;
  }, error => {
    if (error?.message === 'START_NO_PROCESS') child.markStartupNoProcess();
    throw safeError('windows_job_process_start_failed', 'Windows job process could not be started');
  });
  const startup = invocation.then(value => {
    validateHandle(handle);
    child.attach(handle);
    if (child.startupCancellationRequested) {
      child.flushPendingEvents();
      child.activatePendingFailure();
      return child.terminateJobAndWait(CLEANUP_TIMEOUT_MS).then(result => {
        if (!result.confirmed) {
          void child.requestCleanup();
          throw safeError('windows_job_process_cleanup_unconfirmed', 'Cancelled Windows job startup could not confirm cleanup');
        }
        return handle;
      });
    }
    child.emit('spawn');
    setImmediate(() => {
      child.flushPendingEvents();
      child.activatePendingFailure();
    });
    return handle;
  }).catch(async () => {
    if (child.hasNativeHandle && !child.terminationConfirmed) void child.requestCleanup();
    if (child.terminationConfirmed) {
      try { await child.dispose(); } catch {}
    }
    child.destroyStreams();
    throw safeError('windows_job_process_start_failed', 'Windows job process could not be started');
  });
  child.trackStartup(startup);
  return startup.then(() => child);
}

/**
 * Start an isolated Windows Job Object child-process adapter.
 * Contract assumptions for the native worker: events preserve pipe order; terminateAndWait
 * resolves confirmed only after the job is empty and all pipe events are delivered; it is
 * repeatable after an unconfirmed result. dispose is idempotent and follows confirmed zero.
 * No spawn/taskkill fallback exists.
 */
export async function startWindowsJobProcess(options, {addon} = {}) {
  const nativeOptions = validateOptions(options);
  if (!addon) throw safeError('windows_job_process_addon_required', 'A verified Windows process addon is required');
  validateAddon(addon);
  const child = new WindowsJobChild(nativeOptions);
  return startNativeHandle(child, nativeOptions, addon);
}

/**
 * Return a synchronous spawnProcess-compatible factory for the existing ACP launcher.
 * The output caps are explicit because spawnProcess does not receive ACP's own limits.
 */
export function createWindowsJobProcessSpawner({addon, maxStdoutBytes, maxStderrBytes, startTimeoutMs = DEFAULT_START_TIMEOUT_MS} = {}) {
  validateAddon(addon);
  const limits = {maxStdoutBytes, maxStderrBytes, startTimeoutMs};
  for (const [name, value] of Object.entries(limits)) {
    if (!Number.isSafeInteger(value) || value < 0 || value > MAX_OUTPUT_BYTES) throw new RangeError(`${name} is outside its allowed range`);
  }
  validateTimeout(startTimeoutMs);
  return (command, args, spawnOptions = {}) => {
    const stdio = spawnOptions.stdio;
    if (spawnOptions.shell === true || !Array.isArray(stdio) || stdio.length !== 3 || stdio.some(value => value !== 'pipe')) {
      throw new TypeError('Windows job process requires shell-free piped stdio');
    }
    const nativeOptions = validateOptions({command, args, cwd: spawnOptions.cwd, env: spawnOptions.env,
      verbatimArguments: spawnOptions.verbatimArguments === true, ...limits});
    const child = new WindowsJobChild(nativeOptions);
    void startNativeHandle(child, nativeOptions, addon).catch(() => {
      child.failStart();
    });
    return child;
  };
}

/** Load only an absolute addon path on Windows; injected addons are intended for tests. */
export async function loadWindowsJobProcessAddon(addonPath) {
  if (process.platform !== 'win32') throw safeError('windows_job_process_unsupported_platform', 'Native job processes are supported only on Windows');
  if (typeof addonPath !== 'string' || !pathIsAbsolute(addonPath) || addonPath.includes('\0')) throw new TypeError('addonPath must be an absolute Windows path');
  let loaded;
  try { loaded = createRequire(import.meta.url)(addonPath); }
  catch { throw safeError('windows_job_process_addon_load_failed', 'Windows process addon could not be loaded'); }
  const addon = loaded.default ?? loaded;
  validateAddon(addon);
  return addon;
}

export async function startWindowsJobProcessFromAddonPath(options, addonPath) {
  const addon = await loadWindowsJobProcessAddon(addonPath);
  return startWindowsJobProcess(options, {addon});
}

export async function createWindowsJobProcessSpawnerFromAddonPath(options, addonPath) {
  return createWindowsJobProcessSpawner({...options, addon: await loadWindowsJobProcessAddon(addonPath)});
}
