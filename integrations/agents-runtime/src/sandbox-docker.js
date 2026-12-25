import path from 'node:path';
import {spawn} from 'node:child_process';
import {StringDecoder} from 'node:string_decoder';
import {ToolError} from './errors.js';
import {createCleanupQueue, removeDockerContainer, runDockerCleanupControl} from './cleanup-queue.js';
import {killProcessTree as killTree} from './process-tree.js';
import {maskSecrets} from './privacy.js';

const DOCKER_CLEANUP_PROCESS_TIMEOUT_MS = 3_000;
const killDockerCleanupProcessTree = child => killTree(child, {timeoutMs: DOCKER_CLEANUP_PROCESS_TIMEOUT_MS});

export const tail = (text, max) => maskSecrets(text.length > max ? `…${text.slice(-max)}` : text);

function minimalEnv(home) {
  const env = {CI: '1', HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, TEMP: home, TMP: home, TMPDIR: home};
  for (const name of ['PATH', 'Path', 'PATHEXT', 'SystemRoot', 'SYSTEMROOT', 'windir', 'ComSpec', 'COMSPEC', 'LANG']) if (process.env[name]) env[name] = process.env[name];
  return env;
}
/** Environment of the docker CLI on the host: its own configuration, never the server's provider keys (not forwarded into the container). */
function dockerCliEnv(home) {
  const env = minimalEnv(home);
  for (const name of ['HOME', 'USERPROFILE', 'DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_CONFIG', 'DOCKER_CERT_PATH', 'DOCKER_TLS_VERIFY']) if (process.env[name]) env[name] = process.env[name];
  return env;
}

export function dockerProducerArgs({name, image, commonDir, gitDir, head}) {
  const unsafeMountPath = value => typeof value !== 'string' || value.includes(',') || /[\r\n\0]/.test(value);
  if (unsafeMountPath(commonDir) || unsafeMountPath(gitDir)) {
    throw new ToolError('sandbox_setup_failed', 'Git metadata path cannot be mounted safely into the Docker producer');
  }
  const relative = path.relative(commonDir, gitDir);
  const gitDirWithinCommon = relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
  const gitDirInContainer = gitDirWithinCommon
    ? (relative ? `/source/${relative.split(path.sep).join('/')}` : '/source')
    : '/source-git';
  const marker = 'DZ23_PRODUCER:';
  const script = [
    'set -eu',
    'if ! command -v git >/dev/null 2>&1; then printf "%s%s\\n" "$3" git >&2; exit 251; fi',
    ': > /tmp/dz23-gitconfig',
    'mkfifo /tmp/dz23-revs',
    'git --git-dir="$1" rev-list "$2" > /tmp/dz23-revs 2>/dev/null & rev_pid=$!',
    'if git --git-dir="$1" -c core.fsmonitor=false -c core.pager=cat -c core.hooksPath= -c diff.external= pack-objects --stdout --revs --window=0 --threads=1 < /tmp/dz23-revs; then pack_status=0; else pack_status=$?; fi',
    'if wait "$rev_pid"; then rev_status=0; else rev_status=$?; fi',
    'if [ "$rev_status" -ne 0 ] || [ "$pack_status" -ne 0 ]; then printf "%s%s\\n" "$3" git >&2; exit 252; fi',
  ].join('; ');
  return ['run', '-i', '--rm', '--name', name, '--network', 'none', '--cap-drop=ALL', '--security-opt=no-new-privileges:true',
    '--read-only', '--tmpfs', '/tmp:rw,nosuid,nodev,size=64m', '--cpus', '2', '--memory', '2g', '--pids-limit', '512',
    '-e', 'HOME=/tmp', '-e', 'TMPDIR=/tmp', '-e', 'GIT_CONFIG_NOSYSTEM=1', '-e', 'GIT_CONFIG_GLOBAL=/tmp/dz23-gitconfig',
    '-e', 'GIT_TERMINAL_PROMPT=0', '-e', 'GIT_OPTIONAL_LOCKS=0',
    ...(gitDirWithinCommon ? ['--mount', `type=bind,source=${commonDir},target=/source,readonly`]
      : ['-e', 'GIT_COMMON_DIR=/source-common', '--mount', `type=bind,source=${gitDir},target=/source-git,readonly`,
        '--mount', `type=bind,source=${commonDir},target=/source-common,readonly`]),
    image, 'sh', '-c', script, 'dz23-producer', gitDirInContainer, head, marker];
}
export const classifyDockerProducerExit = (code, {timedOut = false, terminationRequested = false} = {}) =>
  code === 0 || code === null || timedOut || terminationRequested ? null : code === 137 ? 'terminated' : 'setup';
export function dockerSandboxArgs({name, patchFile, image, command, objectFormat = 'sha1', head,
  stagingLimitBytes = 768 * 1024 * 1024, setupMarker, readyMarker}) {
  const stageScript = [
    'set -eu',
    'if ! command -v git >/dev/null 2>&1; then printf "%s%s\\n" "$4" git >&2; exit 251; fi',
    ': > /tmp/dz23-gitconfig',
    'if ! output=$(git init -q --object-format="$1" /work/repo 2>&1); then printf "%s\\n" "$output" >&2; case "$output" in *"No space left on device"*) kind=limit;; *) kind=setup;; esac; printf "%s%s\\n" "$4" "$kind" >&2; exit 251; fi',
    'if ! output=$(git -C /work/repo index-pack --stdin 2>&1); then printf "%s\\n" "$output" >&2; case "$output" in *"No space left on device"*) kind=limit;; *) kind=setup;; esac; printf "%s%s\\n" "$4" "$kind" >&2; exit 251; fi',
    'if ! output=$(git -C /work/repo update-ref refs/heads/dz23 "$2" 2>&1); then printf "%s\\n" "$output" >&2; case "$output" in *"No space left on device"*) kind=limit;; *) kind=setup;; esac; printf "%s%s\\n" "$4" "$kind" >&2; exit 251; fi',
    'if ! output=$(git -C /work/repo checkout --quiet --detach "$2" 2>&1); then printf "%s\\n" "$output" >&2; case "$output" in *"No space left on device"*) kind=limit;; *) kind=setup;; esac; printf "%s%s\\n" "$4" "$kind" >&2; exit 251; fi',
    'if ! output=$(git -C /work/repo apply --check --whitespace=nowarn /patch/change.diff 2>&1); then printf "%s\\n" "$output" >&2; printf "%s%s\\n" "$4" patch >&2; exit 251; fi',
    'if ! output=$(git -C /work/repo apply --whitespace=nowarn /patch/change.diff 2>&1); then printf "%s\\n" "$output" >&2; case "$output" in *"No space left on device"*) kind=limit;; *) kind=patch;; esac; printf "%s%s\\n" "$4" "$kind" >&2; exit 251; fi',
    'printf "%s\\n" "$5" >&2',
    'cd /work/repo',
    'exec sh -c "$3"',
  ].join('; ');
  return ['run', '-i', '--rm', '--name', name, '--network', 'none', '--cap-drop=ALL', '--security-opt=no-new-privileges:true',
    '--read-only', '--tmpfs', '/tmp:rw,nosuid,nodev,size=256m', '--tmpfs', `/work:rw,nosuid,nodev,size=${stagingLimitBytes}`,
    '--cpus', '2', '--memory', '2g', '--pids-limit', '512', '-e', 'HOME=/tmp', '-e', 'TMPDIR=/tmp',
    '-e', 'GIT_CONFIG_NOSYSTEM=1', '-e', 'GIT_CONFIG_GLOBAL=/tmp/dz23-gitconfig',
    '-v', `${patchFile}:/patch/change.diff:ro`, '-w', '/work', image, 'sh', '-c', stageScript,
    'dz23-sandbox', objectFormat, head, command, setupMarker, readyMarker];
}
export function dockerEndpointIsLocal(endpoint) {
  if (typeof endpoint !== 'string') return false;
  const value = endpoint.trim();
  if (/^npipe:\/\/\/\/\.\/pipe\//i.test(value)) return true;
  if (/^unix:\/\//i.test(value)) {
    try {
      const parsed = new URL(value);
      return parsed.hostname === '' && parsed.pathname.startsWith('/') && !parsed.username && !parsed.password && !parsed.search && !parsed.hash;
    } catch { return false; }
  }
  if (!/^tcp:\/\//i.test(value)) return false;
  try {
    const parsed = new URL(value.replace(/^tcp:/i, 'http:'));
    if (parsed.username || parsed.password || parsed.search || parsed.hash || (parsed.pathname !== '/' && parsed.pathname !== '')) return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (host === '::1') return true;
    const octets = host.split('.').map(Number);
    return octets.length === 4 && octets.every(part => Number.isInteger(part) && part >= 0 && part <= 255) && octets[0] === 127;
  } catch { return false; }
}
async function requireLocalDockerEndpoint(env, timeoutMs) {
  const child = spawn('docker', ['context', 'inspect', '--format', '{{json .Endpoints.docker.Host}}'],
    {env, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true});
  await new Promise((resolve, reject) => {
    let output = '';
    let settled = false;
    const finish = error => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error); else resolve();
    };
    const timer = setTimeout(() => {
      killTree(child);
      finish(new ToolError('sandbox_setup_failed', 'could not verify that the Docker engine is local'));
    // Docker Desktop can finish writing its response before the CLI exits.
    // Keep endpoint verification bounded by the sandbox budget, allowing
    // slow local CLI startup and shutdown on Windows.
    }, Math.min(timeoutMs, 60_000));
    child.stdout.on('data', chunk => {
      output += chunk.toString('utf8');
      if (output.length > 4096) {
        killTree(child);
        finish(new ToolError('sandbox_setup_failed', 'could not verify that the Docker engine is local'));
      }
    });
    child.on('error', () => finish(new ToolError('sandbox_setup_failed', 'could not verify that the Docker engine is local')));
    child.on('close', code => {
      if (settled) return;
      let endpoint;
      try { endpoint = JSON.parse(output.trim()); } catch { endpoint = null; }
      if (code !== 0 || !dockerEndpointIsLocal(endpoint)) {
        finish(new ToolError('sandbox_setup_failed', 'patch validation requires a Docker endpoint classified as local'));
      } else finish();
    });
  });
}
export async function runDocker(cfg, {commonDir, gitDir, head, objectFormat, patchFile, command, home, timeoutMs, signal}) {
  if (signal?.aborted) return {exit_code: null, timed_out: false, cancel_requested: true, cancelled: true, termination_failed: false,
    spawn_error: null, duration_ms: 0, stdout: '', stderr: '', cleanup_failed: false};
  const dockerEnv = dockerCliEnv(home);
  await requireLocalDockerEndpoint(dockerEnv, timeoutMs);
  if (signal?.aborted) return {exit_code: null, timed_out: false, cancel_requested: true, cancelled: true, termination_failed: false,
    spawn_error: null, duration_ms: 0, stdout: '', stderr: '', cleanup_failed: false};
  const name = `dz23-sandbox-${crypto.randomUUID()}`;
  const producerName = `${name}-producer`;
  const setupMarker = `DZ23_SANDBOX_SETUP_${crypto.randomUUID()}:`;
  const readyMarker = `DZ23_SANDBOX_READY_${crypto.randomUUID()}`;
  const args = dockerSandboxArgs({name, patchFile, image: cfg.sandboxImage, command, objectFormat, head,
    stagingLimitBytes: cfg.sandboxMaxStagingBytes || 768 * 1024 * 1024, setupMarker, readyMarker});
  const producerArgs = dockerProducerArgs({name: producerName, image: cfg.sandboxImage, commonDir, gitDir, head});
  const docker = spawn('docker', args, {env: dockerEnv, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true});
  const producer = spawn('docker', producerArgs, {env: dockerEnv, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true});
  producer.stdout.pipe(docker.stdin);
  const producerProcessClosed = new Promise(resolve => producer.once('close', resolve));
  const consumerProcessClosed = new Promise(resolve => docker.once('close', resolve));
  let dockerCode = null;
  let producerCode = null;
  let cleanupFailure = false;
  let cleanupFailureReason = null;
  let dockerSpawnError = null;
  let producerSpawnError = null;
  let producerFailure = null;
  let producerMarker = '';
  let stdout = '';
  let stderr = '';
  let markerBuffer = '';
  let stageFailure = null;
  let stageReady = false;
  let timedOut = false;
  let cancelRequested = false;
  let settled = false;
  let dockerClosed = false;
  let producerClosed = false;
  let producerTerminationRequested = false;
  let cleanupPromise = null;
  let cleanupDone = false;
  const max = cfg.sandboxMaxOutputChars || 65_536;
  const keep = (buffer, chunk) => { const next = buffer + chunk; return next.length > max * 2 ? next.slice(-max) : next; };
  return new Promise(resolve => {
    const started = Date.now();
    const timer = setTimeout(() => {
      timedOut = true;
      void terminate([producerName, name]);
    }, timeoutMs);
    const killContainer = containerName => runDockerCleanupControl(['kill', containerName], {env: dockerEnv, spawnProcess: spawn,
      killProcessTree: killDockerCleanupProcessTree, allowMissing: /no such container|not running/i, timeoutMs: DOCKER_CLEANUP_PROCESS_TIMEOUT_MS});
    const removeContainer = containerName => removeDockerContainer(containerName, {env: dockerEnv, spawnProcess: spawn,
      killProcessTree: killDockerCleanupProcessTree});
    const cleanupContainers = createCleanupQueue(async pending => {
      await Promise.allSettled(pending.map(killContainer));
      if (pending.includes(producerName) && !producerClosed) await killDockerCleanupProcessTree(producer);
      if (pending.includes(name) && !dockerClosed) await killDockerCleanupProcessTree(docker);
      const processesClosed = await Promise.race([Promise.all([producerProcessClosed, consumerProcessClosed]).then(() => true), new Promise(resolve => setTimeout(() => resolve(false), 5000))]);
      const removeResults = await Promise.allSettled(pending.map(removeContainer));
      const reasons = removeResults.filter(result => result.status === 'rejected')
        .map(result => result.reason?.cleanupFailureKind || 'docker_cleanup_remove_failed');
      if (!processesClosed) reasons.push('docker_child_process_close_timeout');
      if (reasons.length) throw new Error(reasons.join(','));
    }, error => {
      cleanupFailure ||= Boolean(error);
      cleanupFailureReason = error?.message?.slice(0, 300) || null;
      cleanupDone = true;
      cleanupPromise = null;
      finish();
    });
    const terminate = names => {
      if (names.includes(producerName)) producerTerminationRequested = true;
      if (!cleanupPromise) cleanupDone = false;
      cleanupPromise = cleanupContainers(names);
      return cleanupPromise;
    };
    const onAbort = () => { cancelRequested = true; void terminate([producerName, name]); };
    signal?.addEventListener('abort', onAbort, {once: true});
    if (signal?.aborted) onAbort();
    const finish = () => {
      if (settled || ((!dockerClosed || !producerClosed) && !(cleanupDone && cleanupFailure)) || (cleanupPromise && !cleanupDone)) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (!producerFailure) producerFailure = classifyDockerProducerExit(producerCode, {timedOut, terminationRequested: producerTerminationRequested});
      resolve({exit_code: dockerCode, timed_out: timedOut, spawn_error: dockerSpawnError || producerSpawnError, duration_ms: Date.now() - started,
        stdout: tail(stdout, max), stderr: tail(stderr, max), stage_failure: stageFailure, stage_ready: stageReady,
        producer_failure: producerFailure, cleanup_failed: cleanupFailure, cleanup_error: cleanupFailureReason,
        cancel_requested: cancelRequested, cancelled: cancelRequested && !cleanupFailure && dockerClosed && producerClosed,
        termination_failed: cancelRequested && (cleanupFailure || !dockerClosed || !producerClosed)});
    };
    producer.stderr.on('data', chunk => {
      producerMarker = (producerMarker + chunk.toString('utf8')).slice(-1024);
      if (producerMarker.split(/\r?\n/).includes('DZ23_PRODUCER:git')) producerFailure = 'git';
    });
    producer.on('error', error => { producerSpawnError = error.code || 'spawn_failed'; });
    producer.on('close', code => {
      producerCode = code;
      producerClosed = true;
      finish();
    });
    docker.stdout.on('data', chunk => { stdout = keep(stdout, chunk.toString('utf8')); });
    docker.stderr.on('data', chunk => {
      const text = chunk.toString('utf8');
      stderr = keep(stderr, text);
      markerBuffer = (markerBuffer + text).slice(-4096);
      for (const line of markerBuffer.split(/\r?\n/)) {
        if (line.startsWith(setupMarker)) stageFailure = line.slice(setupMarker.length);
        if (line === readyMarker) stageReady = true;
      }
    });
    docker.stdin.on('error', error => { if (error.code === 'EPIPE' && !producerClosed) void terminate([producerName]); });
    docker.on('error', error => { dockerSpawnError = error.code || 'spawn_failed'; });
    docker.on('close', code => {
      dockerCode = code;
      dockerClosed = true;
      if (!producerClosed && !cleanupPromise) void terminate([producerName]);
      finish();
    });
  });
}
