import {createHash, randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {constants as fsConstants} from 'node:fs';
import {lstat, open} from 'node:fs/promises';
import path from 'node:path';
import {dockerEndpointIsLocal} from './sandbox.js';
import {runDockerCleanupControl, removeDockerContainer} from './cleanup-queue.js';
import {killProcessTree} from './process-tree.js';
import {dockerAcpLauncherArgs} from './docker-acp-launcher.js';
import {startAcpProcess as defaultStartAcpProcess} from './acp-process.js';
import {createAcpDagExecutor} from './acp-mission-executor.js';
import {isValidCliAdapter} from './acp-profile-registry.js';

const SAFE_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/;
const IMAGE = /^(?:(?:[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)(?::[0-9]{1,5})?\/)?[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*(?:\/[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*)*(?::[A-Za-z0-9_][A-Za-z0-9_.-]{0,127})?@sha256:[a-f0-9]{64}$/;
const LOCAL_IMAGE_ID = /^sha256:[a-f0-9]{64}$/;
const PROFILE_KEYS = new Set(['id', 'version', 'executableSha256', 'dockerSha256', 'command', 'args', 'env', 'isolation', 'verified',
  'image', 'executable', 'agentWorkspace', 'dockerEndpoint', 'cliAdapter']);
const MINIMAL_HOST_ENV = /^(SYSTEMROOT|SYSTEMDRIVE|WINDIR|TEMP|TMP|TMPDIR)$/i;
const DOCKER_CONTEXT_ENV = /^(SYSTEMROOT|SYSTEMDRIVE|WINDIR|TEMP|TMP|TMPDIR|HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|PROGRAMDATA|DOCKER_CONFIG|DOCKER_CONTEXT)$/i;
const MAX_DOCKER_CLIENT_BYTES = 256 * 1024 * 1024;
const ACP_START_NOT_ATTEMPTED = new Set(['acp_process_containment_unavailable', 'acp_process_containment_override_forbidden']);
const EGRESS_RESOURCE_KEYS = new Set(['network','sidecar','proxyHost','proxyPort','proxyUsername','proxyPassword','proxyImageId','agentNetworkArgs','close']);

function captureEgressResource(resource) {
  if (resource === undefined) return null;
  if (!resource || typeof resource !== 'object' || Array.isArray(resource) || Object.getPrototypeOf(resource) !== Object.prototype) {
    throw fail('docker_acp_egress_resource_invalid', 'Trusted egress resource is invalid');
  }
  const keys = Reflect.ownKeys(resource);
  if (keys.some(key => typeof key !== 'string' || !EGRESS_RESOURCE_KEYS.has(key))) {
    throw fail('docker_acp_egress_resource_invalid', 'Trusted egress resource contains unsupported fields');
  }
  const values = Object.create(null);
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(resource, key);
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) {
      throw fail('docker_acp_egress_resource_invalid', 'Trusted egress resource must contain plain data fields');
    }
    values[key] = descriptor.value;
  }
  const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  const username = /^dz23_[A-Za-z0-9_-]{24}$/;
  const password = /^[A-Za-z0-9_-]{48}$/;
  if (typeof values.network !== 'string' || !new RegExp(`^dz23-egress-${uuid}$`).test(values.network)
      || typeof values.sidecar !== 'string' || !SAFE_NAME.test(values.sidecar)
      || values.proxyHost !== 'dz23-egress-proxy' || values.proxyPort !== 3128
      || typeof values.proxyUsername !== 'string' || !username.test(values.proxyUsername)
      || typeof values.proxyPassword !== 'string' || !password.test(values.proxyPassword)
      || typeof values.proxyImageId !== 'string' || !LOCAL_IMAGE_ID.test(values.proxyImageId)
      || !Array.isArray(values.agentNetworkArgs) || values.agentNetworkArgs.length !== 2
      || values.agentNetworkArgs[0] !== '--network' || values.agentNetworkArgs[1] !== values.network
      || typeof values.close !== 'function') {
    throw fail('docker_acp_egress_resource_invalid', 'Trusted egress resource does not match the fixed per-task proxy contract');
  }
  return Object.freeze({network: values.network,
    proxyUrl: `http://${values.proxyUsername}:${values.proxyPassword}@${values.proxyHost}:${values.proxyPort}`,
    close: values.close});
}

async function closeEgressResource(resource) {
  if (!resource) return true;
  if (await resource.close() !== true) throw fail('docker_acp_egress_cleanup_unconfirmed', 'Egress network cleanup was not confirmed');
  return true;
}

function fail(code, message) { return Object.assign(new Error(message), {code}); }

function copyProfileData(value, ancestors = new Set(), budget = {nodes: 0, bytes: 0}, depth = 0) {
  if (depth > 8 || ++budget.nodes > 1024) throw fail('docker_acp_profile_untrusted', 'Docker ACP requires a verified, fixed runtime profile with an immutable image and empty environment');
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    budget.bytes += Buffer.byteLength(value);
    if (budget.bytes > 1_048_576) throw fail('docker_acp_profile_untrusted', 'Docker ACP requires a verified, fixed runtime profile with an immutable image and empty environment');
    return value;
  }
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (!value || typeof value !== 'object' || ancestors.has(value)) throw fail('docker_acp_profile_untrusted', 'Docker ACP requires a verified, fixed runtime profile with an immutable image and empty environment');
  const prototype = Object.getPrototypeOf(value);
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      if (prototype !== Array.prototype) throw fail('docker_acp_profile_untrusted', 'Docker ACP requires a verified, fixed runtime profile with an immutable image and empty environment');
      const keys = Reflect.ownKeys(value);
      if (keys.some(key => typeof key !== 'string' || (key !== 'length' && !/^(?:0|[1-9][0-9]*)$/.test(key)))) {
        throw fail('docker_acp_profile_untrusted', 'Docker ACP requires a verified, fixed runtime profile with an immutable image and empty environment');
      }
      const length = Object.getOwnPropertyDescriptor(value, 'length')?.value;
      if (!Number.isSafeInteger(length) || length < 0 || length > 256 || keys.length !== length + 1) {
        throw fail('docker_acp_profile_untrusted', 'Docker ACP requires a verified, fixed runtime profile with an immutable image and empty environment');
      }
      const copy = [];
      for (let index = 0; index < length; index++) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) {
          throw fail('docker_acp_profile_untrusted', 'Docker ACP requires a verified, fixed runtime profile with an immutable image and empty environment');
        }
        copy.push(copyProfileData(descriptor.value, ancestors, budget, depth + 1));
      }
      return copy;
    }
    if (prototype !== Object.prototype && prototype !== null) {
      throw fail('docker_acp_profile_untrusted', 'Docker ACP requires a verified, fixed runtime profile with an immutable image and empty environment');
    }
    const copy = Object.create(null);
    const keys = Reflect.ownKeys(value);
    if (keys.length > 32) throw fail('docker_acp_profile_untrusted', 'Docker ACP requires a verified, fixed runtime profile with an immutable image and empty environment');
    for (const key of keys) {
      if (typeof key !== 'string' || Buffer.byteLength(key) > 256) throw fail('docker_acp_profile_untrusted', 'Docker ACP requires a verified, fixed runtime profile with an immutable image and empty environment');
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) {
        throw fail('docker_acp_profile_untrusted', 'Docker ACP requires a verified, fixed runtime profile with an immutable image and empty environment');
      }
      copy[key] = copyProfileData(descriptor.value, ancestors, budget, depth + 1);
    }
    return copy;
  } finally {
    ancestors.delete(value);
  }
}

function validateProfile(profile) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)
      || Object.keys(profile).some(key => !PROFILE_KEYS.has(key))
      || profile.verified !== true || typeof profile.id !== 'string' || !SAFE_NAME.test(profile.id)
      || typeof profile.version !== 'string' || !profile.version.trim()
      || typeof profile.executableSha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(profile.executableSha256)
      || typeof profile.dockerSha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(profile.dockerSha256)
      || typeof profile.command !== 'string' || !path.isAbsolute(profile.command) || profile.command.includes('\0')
      || typeof profile.dockerEndpoint !== 'string' || !dockerEndpointIsLocal(profile.dockerEndpoint)
      || !(profile.dockerEndpoint.startsWith('unix://') || profile.dockerEndpoint.startsWith('npipe://'))
      || !Array.isArray(profile.args) || profile.args.length > 256
      || profile.args.some(value => typeof value !== 'string' || value.includes('\0') || Buffer.byteLength(value) > 8192)
      || !profile.env || typeof profile.env !== 'object' || Array.isArray(profile.env)
      || Object.keys(profile.env).length !== 0
      || profile.isolation?.filesystem !== 'read_only' || profile.isolation?.network !== 'restricted'
      || !(IMAGE.test(profile.image) || LOCAL_IMAGE_ID.test(profile.image))
      || typeof profile.executable !== 'string' || !profile.executable.startsWith('/') || profile.executable.includes('\0')
      || profile.executable === '/' || profile.executable.endsWith('/') || profile.executable.includes('//')
      || profile.executable.split('/').some(part => part === '.' || part === '..')
      || (profile.cliAdapter !== undefined && !isValidCliAdapter(profile.cliAdapter))
      || (profile.cliAdapter !== undefined && (profile.cliAdapter.binaryPath !== profile.executable
        || profile.cliAdapter.binarySha256.toLowerCase() !== profile.executableSha256.toLowerCase()))
      || profile.agentWorkspace !== '/workspace') {
    throw fail('docker_acp_profile_untrusted', 'Docker ACP requires a verified, fixed runtime profile with an immutable image and empty environment');
  }
}

function minimalHostEnv(env = process.env) {
  return Object.fromEntries(Object.entries(env).filter(([key, value]) => MINIMAL_HOST_ENV.test(key) && value !== undefined));
}

function dockerContextEnvironment(env = process.env) {
  return Object.fromEntries(Object.entries(env).filter(([key, value]) => DOCKER_CONTEXT_ENV.test(key) && value !== undefined));
}

async function verifyDockerClientBinary(profile) {
  let entry;
  try { entry = await lstat(profile.command); }
  catch { throw fail('docker_acp_client_identity_unverified', 'Docker client identity could not be verified'); }
  if (!entry.isFile() || entry.isSymbolicLink() || entry.size < 1 || entry.size > MAX_DOCKER_CLIENT_BYTES) {
    throw fail('docker_acp_client_identity_unverified', 'Docker client identity could not be verified');
  }
  let handle;
  try {
    const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
    handle = await open(profile.command, flags);
    const opened = await handle.stat();
    if (!opened.isFile() || opened.size !== entry.size || opened.size > MAX_DOCKER_CLIENT_BYTES) {
      throw fail('docker_acp_client_identity_unverified', 'Docker client identity could not be verified');
    }
    const hash = createHash('sha256');
    for await (const chunk of handle.createReadStream({autoClose: false})) hash.update(chunk);
    if (hash.digest('hex') !== profile.dockerSha256.toLowerCase()) {
      throw fail('docker_acp_client_identity_mismatch', 'Docker client does not match its approved content digest');
    }
  } catch (error) {
    if (error?.code === 'docker_acp_client_identity_mismatch' || error?.code === 'docker_acp_client_identity_unverified') throw error;
    throw fail('docker_acp_client_identity_unverified', 'Docker client identity could not be verified');
  } finally {
    await handle?.close().catch(() => {});
  }
}

function createControlSpawn(profile, contextName, hostEnv, pinnedEndpoint) {
  const prefix = pinnedEndpoint ? ['--host', pinnedEndpoint] : contextName ? ['--context', contextName] : [];
  return (_command, args, options) => spawn(profile.command,
    [...prefix, ...args],
    {...options, env: hostEnv, shell: false, detached: process.platform !== 'win32', windowsHide: true});
}

async function inspectLocalContext(profile, hostEnv, timeoutMs, expected = null, runControl = runDockerCleanupControl) {
  const run = (args, contextName = null) => runControl(args, {
    env: hostEnv, spawnProcess: createControlSpawn(profile, contextName, hostEnv), killProcessTree, timeoutMs
  });
  const shown = await run(['context', 'show'], expected);
  const contextName = String(shown.stdout ?? '').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(contextName)) throw fail('docker_acp_context_unverified', 'Docker returned an invalid local context name');
  if (expected && contextName !== expected.name) throw fail('docker_acp_context_changed', 'Docker context changed during ACP cleanup');
  const inspected = await run(['context', 'inspect', '--format', '{{json .Endpoints.docker.Host}}', contextName], contextName);
  let endpoint;
  try { endpoint = JSON.parse(String(inspected.stdout ?? '').trim()); }
  catch { throw fail('docker_acp_context_unverified', 'Docker context endpoint could not be verified'); }
  if (!dockerEndpointIsLocal(endpoint) || !(endpoint.startsWith('unix://') || endpoint.startsWith('npipe://'))) {
    throw fail('docker_acp_context_remote', 'Docker ACP requires a local Unix socket or Windows named pipe');
  }
  if (expected && endpoint !== expected.endpoint) throw fail('docker_acp_context_changed', 'Docker context endpoint changed during ACP cleanup');
  return {name: contextName, endpoint};
}

async function removeContainer(profile, context, name, hostEnv, timeoutMs, remove = removeDockerContainer) {
  if (typeof context?.name !== 'string' || !SAFE_NAME.test(name)) return false;
  try {
    await remove(name, {env: hostEnv, spawnProcess: createControlSpawn(profile, null, hostEnv, context.endpoint),
      killProcessTree, timeoutMs, pollMs: 50});
    return true;
  } catch {
    return false;
  }
}

/**
 * Creates a trusted Docker ACP process adapter for one verified profile.
 * It verifies a local engine, launches a digest-pinned no-network container,
 * keeps host file access behind the ACP broker, and confirms container removal
 * before reporting process cleanup. Unit tests prove injected lifecycle contracts;
 * they do not prove a real CLI/model, daemon, profile provenance, or app composition.
 */
export function createDockerAcpProcessAdapter({profile, workspace, startAcpProcess = defaultStartAcpProcess,
  hostPlatform = process.platform, timeoutMs = 5000, resolveContext = inspectLocalContext,
  remove = removeDockerContainer, egressNetwork} = {}) {
  // Validate and retain a private snapshot. Callers may keep and mutate their
  // object after construction while this adapter performs asynchronous work.
  let fixedProfile;
  try { fixedProfile = copyProfileData(profile); }
  catch { throw fail('docker_acp_profile_untrusted', 'Docker ACP requires a verified, fixed runtime profile with an immutable image and empty environment'); }
  validateProfile(fixedProfile);
  const fixedEgress = captureEgressResource(egressNetwork);
  if (typeof workspace !== 'string' || !path.isAbsolute(workspace) || typeof startAcpProcess !== 'function'
      || typeof resolveContext !== 'function' || typeof remove !== 'function'
      || !Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 60_000) {
    throw new TypeError('invalid Docker ACP adapter configuration');
  }
  const hostEnv = minimalHostEnv();
  // Context discovery may need the user's Docker context store. The long-lived
  // Docker client is pinned to the verified endpoint and gets no user config.
  const contextEnv = dockerContextEnvironment();

  return async ({readTextFile, writeTextFile, signal, startTimeoutMs = timeoutMs, closeTimeoutMs = timeoutMs} = {}) => {
    if (typeof readTextFile !== 'function') throw fail('docker_acp_broker_unavailable', 'Docker ACP requires the authorized workspace read broker');
    if (writeTextFile !== undefined && typeof writeTextFile !== 'function') throw new TypeError('Docker ACP write broker must be a function');
    if (!Number.isSafeInteger(startTimeoutMs) || startTimeoutMs < 1 || !Number.isSafeInteger(closeTimeoutMs) || closeTimeoutMs < 1) {
      throw new TypeError('Docker ACP task timeouts must be positive integers');
    }
    const startBudget = Math.min(timeoutMs, startTimeoutMs);
    const closeBudget = Math.min(timeoutMs, closeTimeoutMs);
    if (signal?.aborted) {
      await closeEgressResource(fixedEgress);
      throw Object.assign(new Error('Docker ACP launch cancelled before startup'), {code: 'ABORT_ERR'});
    }
    await verifyDockerClientBinary(fixedProfile);
    const context = await resolveContext(fixedProfile, contextEnv, timeoutMs);
    if (!context || !dockerEndpointIsLocal(context.endpoint)
        || !(context.endpoint.startsWith('unix://') || context.endpoint.startsWith('npipe://'))
        || context.endpoint !== fixedProfile.dockerEndpoint || !SAFE_NAME.test(context.name)) {
      throw fail('docker_acp_context_unverified', 'Docker ACP requires a verified local Docker context');
    }
    if (signal?.aborted) {
      await closeEgressResource(fixedEgress);
      throw Object.assign(new Error('Docker ACP launch cancelled before startup'), {code: 'ABORT_ERR'});
    }
    const name = `dz23-acp-${randomUUID()}`;
    const args = dockerAcpLauncherArgs({image: fixedProfile.image, executable: fixedProfile.executable, argv: fixedProfile.args,
      workspace, name, network: fixedEgress?.network ?? 'none', ...(fixedEgress ? {proxyUrl: fixedEgress.proxyUrl} : {})}, {hostPlatform});
    const processArgs = ['--host', context.endpoint, ...args];
    let cleaned = false;
    const beforeTerminate = async ({timeoutMs: closeTimeoutMs = timeoutMs} = {}) => {
      if (cleaned) return true;
      const budget = Math.max(1, Math.min(timeoutMs, closeTimeoutMs, closeBudget));
      let current;
      try { await verifyDockerClientBinary(fixedProfile); }
      catch { return false; }
      try { current = await resolveContext(fixedProfile, contextEnv, budget, context); }
      catch { return false; }
      if (!current || current.name !== context.name || current.endpoint !== context.endpoint) return false;
      cleaned = await removeContainer(fixedProfile, context, name, hostEnv, budget, remove);
      if (!cleaned) return false;
      try { await closeEgressResource(fixedEgress); }
      catch { cleaned = false; return false; }
      return cleaned;
    };
    try {
      return await startAcpProcess({command: fixedProfile.command, args: processArgs, cwd: workspace,
        env: hostEnv, readTextFile, ...(writeTextFile ? {writeTextFile} : {}), beforeTerminate,
        closeTimeoutMs: closeBudget, startTimeoutMs: startBudget});
    } catch (error) {
      // These failures are raised by startAcpProcess before selecting a spawner.
      // No Docker client or container exists to clean up, so preserve the precise
      // fail-closed reason instead of turning it into an ambiguous cleanup error.
      if (ACP_START_NOT_ATTEMPTED.has(error?.code)) {
        try { await closeEgressResource(fixedEgress); }
        catch (cleanupError) {
          throw Object.assign(new Error('ACP launch did not start and egress cleanup could not be confirmed', {cause:error}),
            {code:'docker_acp_cleanup_unconfirmed',effects:'unknown',cleanupError});
        }
        throw error;
      }
      // startAcpProcess normally invokes beforeTerminate after a spawned failure;
      // this idempotent attempt also handles failures before a child handle exists.
      const cleanupConfirmed = await beforeTerminate({timeoutMs}).catch(() => false);
      if (!cleanupConfirmed) {
        throw Object.assign(new Error('Docker ACP startup failed and container cleanup could not be confirmed', {cause: error}),
          {code: 'docker_acp_cleanup_unconfirmed', effects: 'unknown'});
      }
      throw error;
    }
  };
}

/** Compose the tested Docker process adapter into the DZ23 mission DAG contract. */
export function createDockerAcpDagExecutor({cfg, runtimeId, resolveRuntimeId, resolveWorkspace, resolveRuntime, verifyRuntime,
  createReader, createStagedFilesystem, createEgressNetwork, startAcpProcess, resolveContext, remove, hostPlatform, timeoutMs,
  budgetMs, deadlineMs, resolveNativeSession, routeDecisionSha256, singleRouteOnly, now} = {}) {
  if (createEgressNetwork !== undefined && typeof createEgressNetwork !== 'function') throw new TypeError('createEgressNetwork must be a trusted function');
  const startIsolatedProcess = async ({runtime, cwd, ...taskOptions}) => {
    let egressNetwork;
    try {
      egressNetwork = createEgressNetwork
        ? await createEgressNetwork({runtime, workspace:cwd, signal:taskOptions.signal}) : undefined;
      const adapter = createDockerAcpProcessAdapter({profile: runtime, workspace: cwd,
        ...(egressNetwork ? {egressNetwork} : {}), ...(startAcpProcess ? {startAcpProcess} : {}),
        ...(resolveContext ? {resolveContext} : {}), ...(remove ? {remove} : {}),
        ...(hostPlatform ? {hostPlatform} : {}), ...(timeoutMs ? {timeoutMs} : {})});
      return await adapter(taskOptions);
    } catch (error) {
      try { await closeEgressResource(egressNetwork ? captureEgressResource(egressNetwork) : null); }
      catch (cleanupError) {
        throw Object.assign(new Error('ACP task failed and its egress network cleanup is unconfirmed', {cause:error}),
          {code:'docker_acp_cleanup_unconfirmed',effects:'unknown',cleanupError});
      }
      throw error;
    }
  };
  return createAcpDagExecutor({cfg, runtimeId, resolveRuntimeId, resolveWorkspace, resolveRuntime, verifyRuntime,
    // The Docker adapter uses --network none when no egress resource is configured.
    startIsolatedProcess, singleRouteOnly, resolveNativeSession, networkDisabled: createEgressNetwork === undefined,
    ...(createReader ? {createReader} : {}), ...(createStagedFilesystem ? {createStagedFilesystem} : {}), ...(budgetMs ? {budgetMs} : {}),
    ...(deadlineMs ? {deadlineMs} : {}), ...(routeDecisionSha256 ? {routeDecisionSha256} : {}), ...(now ? {now} : {})});
}
