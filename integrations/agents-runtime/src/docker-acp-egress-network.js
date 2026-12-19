import {randomBytes, randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {dockerEndpointIsLocal} from './sandbox.js';

const MAX_TIMEOUT_MS = 30_000;
const IMAGE_ID = /^sha256:[a-f0-9]{64}$/;

function docker(args, {spawn = spawnSync, endpoint, timeoutMs}) {
  const result = spawn('docker', ['--host', endpoint, ...args], {encoding: 'utf8', windowsHide: true,
    timeout: timeoutMs, stdio: ['ignore', 'pipe', 'pipe']});
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const error = new Error(`Docker operation failed (${result.status ?? 'unknown'})`);
    if (/no such (?:container|network)|not found/i.test(String(result.stderr ?? ''))) error.code = 'docker_not_found';
    throw error;
  }
  return String(result.stdout ?? '').trim();
}

async function verifyLocalDocker({spawn, timeoutMs}) {
  const context = (args, timeout = timeoutMs) => {
    const result = spawn('docker', args, {encoding: 'utf8', windowsHide: true, timeout,
      stdio: ['ignore', 'pipe', 'pipe']});
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error('Docker local context verification failed');
    return String(result.stdout ?? '').trim();
  };
  const name = context(['context', 'show']);
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(name)) throw new Error('Docker context name is invalid');
  const endpoint = JSON.parse(context(['context', 'inspect', '--format', '{{json .Endpoints.docker.Host}}', name]));
  if (!dockerEndpointIsLocal(endpoint) || !(endpoint.startsWith('unix://') || endpoint.startsWith('npipe://'))) {
    throw Object.assign(new Error('egress sidecar requires a local Docker daemon'), {code: 'docker_acp_context_remote'});
  }
  const serverVersion = context(['--host', endpoint, 'info', '--format', '{{.ServerVersion}}']);
  const match = /^(\d+)\.(\d+)(?:\.\d+)?(?:[-+].*)?$/.exec(serverVersion);
  if (!match || Number(match[1]) < 28) {
    throw Object.assign(new Error('Docker Engine 28 or newer is required for isolated bridge gateway mode'),
      {code: 'docker_acp_engine_unsupported'});
  }
  return {name, endpoint, serverVersion};
}

function validateHosts(allowedHosts) {
  if (!Array.isArray(allowedHosts) || allowedHosts.length < 1 || allowedHosts.length > 64
      || allowedHosts.some(host => typeof host !== 'string' || host.length > 253 || host !== host.toLowerCase()
        || host.endsWith('.') || host.includes('*') || host.includes('/') || host.includes(':')
        || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))+$/.test(host))
      || new Set(allowedHosts).size !== allowedHosts.length) throw new TypeError('allowedHosts must be unique exact DNS hostnames');
}

/**
 * Experimental allocator for an isolated internal agent network and a
 * digest-identified dual-homed proxy. Requires Docker Engine gateway mode
 * `isolated` for both IP families; daemon inspection must show no host gateway
 * address. This remains network-resource setup, not task-executor wiring.
 */
export async function createDockerAcpEgressNetwork({proxyImageId, allowedHosts, verifyDocker = verifyLocalDocker,
  runDocker = docker, spawn = spawnSync, timeoutMs = 10_000, signal} = {}) {
  validateHosts(allowedHosts);
  if (!IMAGE_ID.test(proxyImageId ?? '') || typeof verifyDocker !== 'function'
      || typeof runDocker !== 'function'
      || !Number.isSafeInteger(timeoutMs) || timeoutMs < 250 || timeoutMs > MAX_TIMEOUT_MS) {
    throw new TypeError('invalid fixed egress sidecar configuration');
  }
  if (signal?.aborted) throw Object.assign(new Error('egress sidecar creation cancelled'), {code: 'ABORT_ERR'});
  const context = await verifyDocker({spawn, timeoutMs});
  if (!context || typeof context.endpoint !== 'string' || !dockerEndpointIsLocal(context.endpoint)
      || !(context.endpoint.startsWith('unix://') || context.endpoint.startsWith('npipe://'))) {
    throw Object.assign(new Error('egress sidecar requires verified local Docker'), {code: 'docker_acp_context_unverified'});
  }
  const suffix = randomUUID();
  const network = `dz23-egress-${suffix}`;
  const sidecar = `dz23-egress-proxy-${suffix}`;
  const username = `dz23_${randomBytes(18).toString('base64url')}`;
  const password = randomBytes(36).toString('base64url');
  const run = args => runDocker(args, {endpoint: context.endpoint, timeoutMs, signal});
  let networkCreated = false;
  let sidecarCreated = false;
  let closePromise;
  const close = () => {
    if (closePromise) return closePromise;
    const pending = (async () => {
      const failures = [];
      const removeAndConfirm = async (kind, name, markAbsent, failure) => {
        try { await run([kind, 'rm', ...(kind === 'container' ? ['--force'] : []), name]); markAbsent(); return; }
        catch {
          try { await run([kind, 'inspect', name]); failures.push(`${failure}_still_present`); }
          catch (inspectError) {
            if (inspectError?.code === 'docker_not_found') markAbsent();
            else failures.push(`${failure}_remove_unconfirmed`);
          }
        }
      };
      if (sidecarCreated) await removeAndConfirm('container', sidecar, () => { sidecarCreated = false; }, 'sidecar');
      if (networkCreated) await removeAndConfirm('network', network, () => { networkCreated = false; }, 'network');
      if (failures.length) throw Object.assign(new Error('egress sidecar cleanup could not be confirmed'),
        {code: 'docker_acp_egress_cleanup_unconfirmed', effects: 'unknown', failures});
      return true;
    })();
    closePromise = pending;
    return pending.catch(error => {
      if (closePromise === pending) closePromise = undefined;
      throw error;
    });
  };
  try {
    if (signal?.aborted) throw Object.assign(new Error('egress sidecar creation cancelled'), {code: 'ABORT_ERR'});
    networkCreated = true; // A timeout can hide a successful daemon-side create.
    await run(['network', 'create', '--driver', 'bridge', '--internal',
      '--opt', 'com.docker.network.bridge.gateway_mode_ipv4=isolated',
      '--opt', 'com.docker.network.bridge.gateway_mode_ipv6=isolated',
      '--label', 'dz23.scope=acp-egress', network]);
    let networkInfo;
    try { networkInfo = JSON.parse(await run(['network', 'inspect', '--format', '{{json .}}', network])); }
    catch { throw Object.assign(new Error('Docker isolated agent network could not be inspected'), {code: 'docker_acp_egress_network_unverified'}); }
    const ipam = networkInfo?.IPAM?.Config;
    const gatewayIsAbsent = Array.isArray(ipam) && ipam.length > 0
      && ipam.every(config => config && typeof config === 'object'
        && !config.Gateway && !config.IPv6Gateway);
    if (networkInfo?.Driver !== 'bridge' || networkInfo.Internal !== true
        || networkInfo.Options?.['com.docker.network.bridge.gateway_mode_ipv4'] !== 'isolated'
        || networkInfo.Options?.['com.docker.network.bridge.gateway_mode_ipv6'] !== 'isolated'
        || !gatewayIsAbsent || networkInfo.EnableIPv6 !== false) {
      throw Object.assign(new Error('Docker agent network lacks verified isolated gateway modes'), {code: 'docker_acp_egress_network_unverified'});
    }
    if (signal?.aborted) throw Object.assign(new Error('egress sidecar creation cancelled'), {code: 'ABORT_ERR'});
    sidecarCreated = true; // Treat ambiguous run failures as possibly-created containers.
    await run(['container', 'run', '--detach', '--name', sidecar, '--network', network, '--network-alias', 'dz23-egress-proxy',
      '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges:true', '--user', '65532:65532',
      '--pids-limit', '64', '--memory', '256m', '--cpus', '1', '--tmpfs', '/tmp:rw,nosuid,nodev,noexec,size=16m,uid=65532,gid=65532,mode=700',
      '--env', `DZ23_PROXY_ALLOWED_HOSTS=${JSON.stringify(allowedHosts)}`, '--env', `DZ23_PROXY_USERNAME=${username}`,
      '--env', `DZ23_PROXY_PASSWORD=${password}`, proxyImageId]);
    if (signal?.aborted) throw Object.assign(new Error('egress sidecar creation cancelled'), {code: 'ABORT_ERR'});
    await run(['network', 'connect', 'bridge', sidecar]);
    const networks = JSON.parse(await run(['container', 'inspect', '--format', '{{json .NetworkSettings.Networks}}', sidecar]));
    if (!networks || !Object.hasOwn(networks, network) || !Object.hasOwn(networks, 'bridge')
        || !Array.isArray(networks[network]?.Aliases) || !networks[network].Aliases.includes('dz23-egress-proxy')) {
      throw Object.assign(new Error('Docker sidecar network attachments could not be verified'), {code: 'docker_acp_egress_sidecar_unverified'});
    }
    if (signal?.aborted) throw Object.assign(new Error('egress sidecar creation cancelled'), {code: 'ABORT_ERR'});
    const running = String(await run(['container', 'inspect', '--format', '{{.State.Running}}', sidecar])).toLowerCase();
    if (running !== 'true') throw Object.assign(new Error('Docker egress proxy sidecar is not running'), {code: 'docker_acp_egress_proxy_unavailable'});
    const readinessProbe = 'const net=require("node:net");const auth=Buffer.from(process.env.DZ23_PROXY_USERNAME+":"+process.env.DZ23_PROXY_PASSWORD).toString("base64");const s=net.connect(3128,"127.0.0.1");let r="";s.once("connect",()=>s.write("CONNECT dz23-readiness-probe.invalid:443 HTTP/1.1\\r\\nHost: dz23-readiness-probe.invalid:443\\r\\nProxy-Authorization: Basic "+auth+"\\r\\nConnection: close\\r\\n\\r\\n"));s.on("data",d=>r+=d);s.once("end",()=>process.exit(r.startsWith("HTTP/1.1 403 Forbidden")?0:1));s.once("error",()=>process.exit(1));setTimeout(()=>process.exit(2),1500).unref();';
    const readyDeadline = Date.now() + timeoutMs;
    let ready = false;
    while (!ready && Date.now() < readyDeadline) {
      if (signal?.aborted) throw Object.assign(new Error('egress sidecar readiness cancelled'), {code: 'ABORT_ERR'});
      try {
        await run(['container', 'exec', sidecar, 'node', '-e', readinessProbe]);
        ready = true;
      } catch {
        await new Promise(resolve => setTimeout(resolve, Math.min(100, Math.max(1, readyDeadline - Date.now()))));
      }
    }
    if (!ready) throw Object.assign(new Error('Docker egress proxy did not become ready'), {code: 'docker_acp_egress_proxy_unavailable'});
    const resource = {network, sidecar, proxyHost: 'dz23-egress-proxy', proxyPort: 3128,
      proxyUsername: username, proxyPassword: password, proxyImageId,
      agentNetworkArgs: Object.freeze(['--network', network]), close};
    const onAbort = () => { void close().catch(() => {}); };
    signal?.addEventListener('abort', onAbort, {once: true});
    const originalClose = resource.close;
    resource.close = async () => {
      signal?.removeEventListener('abort', onAbort);
      return originalClose();
    };
    return resource;
  } catch (error) {
    try { await close(); }
    catch (cleanupError) {
      throw Object.assign(new Error('egress setup failed and resource cleanup is unconfirmed', {cause: error}),
        {code: 'docker_acp_egress_cleanup_unconfirmed', effects: 'unknown', cleanupError});
    }
    throw error;
  }
}
