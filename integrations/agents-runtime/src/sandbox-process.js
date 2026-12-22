import path from 'node:path';
import {spawn} from 'node:child_process';
import {ToolError} from './errors.js';
import {killProcessTree} from './process-tree.js';
import {maskSecrets} from './privacy.js';
import {resolveNativeWorkspaceAddonPath} from './native-workspace.js';

const tail = (text, max) => maskSecrets(text.length > max ? `…${text.slice(-max)}` : text);

function minimalEnv(home) {
  const env = {CI: '1', HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, TEMP: home, TMP: home, TMPDIR: home};
  for (const name of ['PATH', 'Path', 'PATHEXT', 'SystemRoot', 'SYSTEMROOT', 'windir', 'ComSpec', 'COMSPEC', 'LANG']) {
    if (process.env[name]) env[name] = process.env[name];
  }
  return env;
}

export async function runSandboxProcess(cfg, {command, work, home, timeoutMs, signal, spawnProcess = spawn, terminateProcessTree = killProcessTree, platform = process.platform}) {
  if (!Array.isArray(cfg.sandboxCommands) || !cfg.sandboxCommands.includes(command)) {
    throw new ToolError('command_not_allowed', 'command must match one server-configured sandbox command exactly');
  }
  if (signal?.aborted) return {exit_code: null, timed_out: false, output_limit_exceeded: false, termination_failed: false,
    spawn_error: null, duration_ms: 0, stdout: '', stderr: '', cancel_requested: true, cancelled: true};
  const env = minimalEnv(home);
  let child;
  if (platform === 'win32') {
    const addonPath = process.env.DZ23_WINDOWS_JOB_ADDON_PATH ?? resolveNativeWorkspaceAddonPath();
    const shell = env.ComSpec || env.COMSPEC;
    if (!addonPath || !shell || !path.isAbsolute(shell)) {
      throw new ToolError('sandbox_setup_failed', 'Windows process sandbox requires a configured native Job Object addon and absolute command shell');
    }
    try {
      const {createWindowsJobProcessSpawnerFromAddonPath} = await import('./windows-job-process.js');
      const maxBytes = Math.min(256 * 1024 * 1024, Math.max(1, (cfg.sandboxMaxOutputChars || 65_536) * 4));
      const spawnJobProcess = await createWindowsJobProcessSpawnerFromAddonPath({
        maxStdoutBytes: maxBytes, maxStderrBytes: maxBytes, startTimeoutMs: 5_000
      }, addonPath);
      child = spawnJobProcess(shell, ['/d', '/s', '/c', command], {
        cwd: work, env, shell: false, verbatimArguments: true, windowsHide: true, detached: false, stdio: ['pipe', 'pipe', 'pipe']
      });
      child.once('spawn', () => child.stdin?.end());
    } catch {
      throw new ToolError('sandbox_setup_failed', 'Windows process sandbox could not start with the configured Job Object addon');
    }
  } else {
    child = spawnProcess(command, {cwd: work, shell: true, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: true});
  }

  const max = cfg.sandboxMaxOutputChars || 65_536;
  let stdout = '';
  let stderr = '';
  let timedOut = false;
  let outputLimitExceeded = false;
  let terminationFailed = false;
  let cancelRequested = false;
  let spawnError;
  let terminationPromise = null;
  let settled = false;
  let outputBytes = 0;
  const maxOutputBytes = max * 4;
  const keep = (buffer, chunk) => { const next = buffer + chunk; return next.length > max * 2 ? next.slice(-max) : next; };

  return new Promise(resolve => {
    const started = Date.now();
    const finish = code => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve({exit_code: code, timed_out: timedOut, output_limit_exceeded: outputLimitExceeded,
        termination_failed: terminationFailed, cancel_requested: cancelRequested, cancelled: cancelRequested && !terminationFailed,
        spawn_error: spawnError, duration_ms: Date.now() - started,
        stdout: tail(stdout, max), stderr: tail(stderr, max)});
    };
    const stop = () => {
      if (!terminationPromise) {
        terminationPromise = Promise.resolve().then(() => terminateProcessTree(child)).then(success => {
          terminationFailed = !success;
          if (timedOut || outputLimitExceeded || spawnError || cancelRequested) finish(child.exitCode ?? null);
        }, () => {
          terminationFailed = true;
          if (timedOut || outputLimitExceeded || spawnError || cancelRequested) finish(child.exitCode ?? null);
        });
      }
      return terminationPromise;
    };
    const onAbort = () => { cancelRequested = true; void stop(); };
    const timer = setTimeout(() => { timedOut = true; void stop(); }, timeoutMs);
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort, {once: true});
    const capture = (stream, chunk) => {
      outputBytes += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(String(chunk));
      if (stream === 'stdout') stdout = keep(stdout, chunk);
      else stderr = keep(stderr, chunk);
      if (outputBytes > maxOutputBytes && !outputLimitExceeded) {
        outputLimitExceeded = true;
        void stop();
      }
    };
    child.stdout.on('data', chunk => capture('stdout', chunk));
    child.stderr.on('data', chunk => capture('stderr', chunk));
    child.on('error', error => {
      if (settled) return;
      if (error?.code === 'windows_job_process_output_limit') outputLimitExceeded = true;
      else spawnError = error.code || 'spawn_failed';
      if (child.pid || typeof child.cancelStartupAndWait === 'function') void stop();
      else finish(null);
    });
    child.on('close', code => {
      if (terminationPromise) {
        Promise.resolve(terminationPromise).then(() => finish(code), () => finish(code));
      } else if (platform !== 'win32' && child.pid) {
        // A command can exit while a detached descendant keeps running. Reap
        // the POSIX process group before reporting normal sandbox completion.
        terminationPromise = Promise.resolve().then(() => terminateProcessTree(child)).then(success => {
          terminationFailed = !success;
          finish(code);
        }, () => {
          terminationFailed = true;
          finish(code);
        });
      } else {
        finish(code);
      }
    });
  });
}
