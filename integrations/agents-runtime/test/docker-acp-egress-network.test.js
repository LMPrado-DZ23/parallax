import test from 'node:test';
import assert from 'node:assert/strict';
import {createDockerAcpEgressNetwork} from '../src/docker-acp-egress-network.js';

const image = `sha256:${'a'.repeat(64)}`;
const local = {name: 'desktop-linux', endpoint: 'npipe:////./pipe/dockerDesktopLinuxEngine'};

function harness({failAt, failReadiness = false, signal} = {}) {
  const calls = [];
  let networkPresent = false;
  let sidecarPresent = false;
  let networkName = '';
  const runDocker = async (args, options) => {
    calls.push({args, options});
    const key = args.slice(0, 3).join(' ');
    if (failAt === key) throw new Error('injected Docker failure');
    if (failReadiness && args[0] === 'container' && args[1] === 'exec') throw new Error('proxy is still starting');
    if (args[0] === 'network' && args[1] === 'create') { networkPresent = true; networkName = args.at(-1); return 'network-id'; }
    if (args[0] === 'container' && args[1] === 'run') { sidecarPresent = true; return 'container-id'; }
    if (args[0] === 'container' && args[1] === 'rm') { sidecarPresent = false; return ''; }
    if (args[0] === 'network' && args[1] === 'rm') { networkPresent = false; return ''; }
    if (args[0] === 'network' && args[1] === 'inspect' && args[2] === '--format' && args[3] === '{{json .}}' && networkPresent) {
      return JSON.stringify({Driver:'bridge',Internal:true,EnableIPv6:false,
        Options:{'com.docker.network.bridge.gateway_mode_ipv4':'isolated','com.docker.network.bridge.gateway_mode_ipv6':'isolated'},
        IPAM:{Config:[{Subnet:'192.0.2.0/24'}]}});
    }
    if (args[0] === 'container' && args[1] === 'inspect' && args[3] === '{{json .NetworkSettings.Networks}}' && sidecarPresent) {
      return JSON.stringify({[networkName]: {Aliases:['dz23-egress-proxy']}, bridge: {}});
    }
    if (args[0] === 'container' && args[1] === 'inspect' && args[3] === '{{.State.Running}}' && sidecarPresent) return 'true';
    if (args[0] === 'container' && args[1] === 'inspect' && sidecarPresent) return '{}';
    if (args[0] === 'network' && args[1] === 'inspect' && networkPresent) return JSON.stringify({Internal: true});
    if ((args[0] === 'network' || args[0] === 'container') && args[1] === 'inspect') {
      const error = new Error('No such resource'); error.code = 'docker_not_found'; throw error;
    }
    return '';
  };
  return {calls, runDocker, create: overrides => createDockerAcpEgressNetwork({proxyImageId: image,
    allowedHosts: ['api.example.com'], verifyDocker: async () => local,
    runDocker, signal, ...overrides})};
}

test('creates an internal agent network with isolated IPv4 and IPv6 gateways before dual-homing the proxy', async () => {
  const h = harness();
  const resource = await h.create();
  const commands = h.calls.map(call => call.args);
  assert.deepEqual(commands[0].slice(0, 4), ['network', 'create', '--driver', 'bridge']);
  assert.ok(commands[0].includes('--internal'));
  assert.ok(commands[0].includes('com.docker.network.bridge.gateway_mode_ipv4=isolated'));
  assert.ok(commands[0].includes('com.docker.network.bridge.gateway_mode_ipv6=isolated'));
  assert.equal(commands[1][0], 'network');
  assert.equal(commands[1][3], '{{json .}}');
  const run = commands.find(args => args[0] === 'container' && args[1] === 'run');
  assert.ok(run.includes('--read-only'));
  assert.ok(run.includes('--cap-drop=ALL'));
  assert.ok(run.includes('--user') && run[run.indexOf('--user') + 1] === '65532:65532');
  assert.equal(run.at(-1), image);
  assert.ok(!run.some(arg => /(?:API_KEY|TOKEN|SECRET|PROVIDER)/i.test(arg)));
  assert.equal(commands.some(args => args[0] === 'network' && args[1] === 'connect' && args[2] === 'bridge'), true);
  const readiness = commands.find(args => args[0] === 'container' && args[1] === 'exec');
  assert.ok(readiness.at(-1).includes('dz23-readiness-probe.invalid'));
  assert.ok(readiness.at(-1).includes('HTTP/1.1 403 Forbidden'));
  assert.deepEqual(resource.agentNetworkArgs, ['--network', resource.network]);
  assert.match(resource.proxyUsername, /^dz23_[A-Za-z0-9_-]{24}$/);
  assert.match(resource.proxyPassword, /^[A-Za-z0-9_-]{48}$/);
  assert.notEqual(resource.proxyPassword, resource.proxyUsername);
  assert.equal(await resource.close(), true);
  assert.equal(h.calls.at(-1).args[0], 'network');
});

test('cleans up network if sidecar creation fails', async () => {
  const h = harness({failAt: 'container run --detach'});
  await assert.rejects(h.create(), /injected Docker failure/);
  assert.deepEqual(h.calls.slice(-2).map(call => call.args.slice(0, 2)), [['container', 'rm'], ['network', 'rm']]);
});

test('cleans up the proxy and isolated network when the proxy never becomes ready', async () => {
  const h = harness({failReadiness:true});
  await assert.rejects(h.create({timeoutMs:250}), {code:'docker_acp_egress_proxy_unavailable'});
  assert.ok(h.calls.some(call => call.args[0] === 'container' && call.args[1] === 'rm'));
  assert.ok(h.calls.some(call => call.args[0] === 'network' && call.args[1] === 'rm'));
});

test('fails closed on remote Docker and invalid input without creating resources', async () => {
  const remote = harness();
  await assert.rejects(remote.create({verifyDocker: async () => ({name: 'remote', endpoint: 'ssh://host'})}), {code: 'docker_acp_context_unverified'});
  assert.equal(remote.calls.length, 0);
  const invalid = harness();
  await assert.rejects(invalid.create({allowedHosts: ['*.example.com']}), /exact DNS hostnames/);
  assert.equal(invalid.calls.length, 0);
});

test('refuses a Docker daemon that omits isolated gateway settings or a gateway-free IPAM result', async () => {
  const h = harness();
  await assert.rejects(h.create({runDocker: async (args, options) => {
    if (args[0] === 'network' && args[1] === 'inspect' && args[3] === '{{json .}}') {
      return JSON.stringify({Driver:'bridge',Internal:true,EnableIPv6:false,
        Options:{'com.docker.network.bridge.gateway_mode_ipv4':'nat','com.docker.network.bridge.gateway_mode_ipv6':'isolated'},
        IPAM:{Config:[{Subnet:'192.0.2.0/24',Gateway:'192.0.2.1'}]}});
    }
    return h.runDocker(args, options);
  }}), {code:'docker_acp_egress_network_unverified'});
  assert.equal(h.calls.some(call => call.args[0] === 'container' && call.args[1] === 'run'), false);
});

test('rejects pre-cancelled task before Docker operations', async () => {
  const controller = new AbortController(); controller.abort();
  const h = harness({signal: controller.signal});
  await assert.rejects(h.create(), {code: 'ABORT_ERR'});
  assert.equal(h.calls.length, 0);
});

test('reports uncertain cleanup when sidecar removal cannot be proven', async () => {
  const h = harness({failAt: 'container rm --force'});
  const resource = await h.create();
  await assert.rejects(resource.close(), {code: 'docker_acp_egress_cleanup_unconfirmed'});
});

test('retries resource cleanup after a transient Docker removal error', async () => {
  const h = harness();
  let removals = 0;
  const resource = await h.create({runDocker: async (args, options) => {
    if (args[0] === 'container' && args[1] === 'rm' && removals++ === 0) throw new Error('transient daemon timeout');
    return h.runDocker(args, options);
  }});
  await assert.rejects(resource.close(), {code:'docker_acp_egress_cleanup_unconfirmed'});
  assert.equal(await resource.close(), true);
  assert.equal(removals, 2);
});
