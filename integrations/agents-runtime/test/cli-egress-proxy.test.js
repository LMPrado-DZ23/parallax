import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import {Duplex, PassThrough} from 'node:stream';
import {createCliEgressProxy, isPublicEgressAddress} from '../src/cli-egress-proxy.js';

const username = 'mission_proxy_user_0123456789';
const password = 'mission_proxy_secret_0123456789abcdef';
const authorization = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;

async function startProxy(t, overrides = {}) {
  const proxy = createCliEgressProxy({allowedHosts: ['api.example.com'], username, password, ...overrides});
  await new Promise((resolve, reject) => {
    proxy.server.once('error', reject);
    proxy.server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => proxy.close());
  return {proxy, port: proxy.server.address().port};
}

function connect(port, authority, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({host: '127.0.0.1', port, method: 'CONNECT', path: authority, agent: false,
      headers: {host: authority, 'proxy-authorization': authorization, ...headers}});
    req.once('connect', (response, socket) => resolve({status: response.statusCode, socket}));
    req.once('error', reject);
    req.end();
  });
}

function clientHello(hostname = 'api.example.com', {sni = true, ech = false, padding = 0, fragmentAt = 0} = {}) {
  const name = Buffer.from(hostname, 'ascii');
  const serverName = Buffer.concat([Buffer.from([0, name.length >> 8, name.length & 0xff]), name]);
  const sniData = Buffer.concat([Buffer.from([serverName.length >> 8, serverName.length & 0xff]), serverName]);
  const extensions = sni ? [Buffer.from([0, 0, sniData.length >> 8, sniData.length & 0xff]), sniData] : [];
  if (ech) extensions.push(Buffer.from([0xfe, 0x0d, 0, 0]));
  if (padding) extensions.push(Buffer.from([0, 21, padding >> 8, padding & 0xff]), Buffer.alloc(padding));
  const ext = Buffer.concat(extensions);
  const body = Buffer.concat([Buffer.from([3, 3]), Buffer.alloc(32), Buffer.from([0, 0, 2, 0x13, 1, 1, 0,
    ext.length >> 8, ext.length & 0xff]), ext]);
  const handshake = Buffer.concat([Buffer.from([1, body.length >> 16, body.length >> 8, body.length & 0xff]), body]);
  const record = payload => Buffer.concat([Buffer.from([0x16, 3, 1, payload.length >> 8, payload.length & 0xff]), payload]);
  if (fragmentAt > 0 && fragmentAt < handshake.length) {
    return Buffer.concat([record(handshake.subarray(0, fragmentAt)), record(handshake.subarray(fragmentAt))]);
  }
  return record(handshake);
}

function waitForClose(socket) {
  if (socket.destroyed) return Promise.resolve();
  return new Promise(resolve => socket.once('close', resolve));
}

test('egress proxy connects only to the exact allowlisted hostname and pinned public DNS address', async t => {
  let resolveCalls = 0;
  let connectArgs;
  const {port} = await startProxy(t, {
    resolveAll: async hostname => { resolveCalls++; assert.equal(hostname, 'api.example.com'); return [{address: '93.184.216.34', family: 4}]; },
    connectSocket: args => { connectArgs = args; const socket = new PassThrough(); setImmediate(() => socket.emit('connect')); return socket; }
  });
  const {status, socket} = await connect(port, 'api.example.com:443');
  assert.equal(status, 200);
  assert.equal(resolveCalls, 1);
  assert.deepEqual(connectArgs, {address: '93.184.216.34', family: 4, port: 443});
  socket.destroy();
});

test('egress proxy relays both directions after an authenticated CONNECT is established', async t => {
  let upstream;
  const {port} = await startProxy(t, {
    resolveAll: async () => [{address: '93.184.216.34', family: 4}],
    connectSocket: () => { upstream = new Duplex({read() {}, write(chunk, _encoding, callback) {
      if (chunk.equals(clientHello('api.example.com', {fragmentAt: 2}))) setImmediate(() => this.push('upstream response'));
      callback();
    }}); setImmediate(() => upstream.emit('connect')); return upstream; }
  });
  const {status, socket} = await connect(port, 'api.example.com:443');
  assert.equal(status, 200);
  const response = new Promise(resolve => socket.once('data', chunk => resolve(chunk.toString())));
  socket.write(clientHello('api.example.com', {fragmentAt: 2}));
  assert.equal(await response, 'upstream response');
  socket.destroy();
});

test('egress proxy validates ClientHello SNI before forwarding bytes upstream', async t => {
  let forwarded = 0;
  const {port} = await startProxy(t, {
    resolveAll: async () => [{address: '93.184.216.34', family: 4}],
    connectSocket: () => { const upstream = new Duplex({read() {}, write(chunk, _encoding, callback) { forwarded += chunk.length; callback(); }}); setImmediate(() => upstream.emit('connect')); return upstream; }
  });
  const {status, socket} = await connect(port, 'api.example.com:443');
  assert.equal(status, 200);
  const closed = waitForClose(socket);
  socket.write(clientHello('other.example.com'));
  await closed;
  assert.equal(forwarded, 0, 'mismatched SNI bytes must never reach the upstream');
});

test('egress proxy accepts matching ClientHello SNI', async t => {
  let forwarded = 0;
  let markForwarded;
  const forwardedDone = new Promise(resolve => { markForwarded = resolve; });
  const {port} = await startProxy(t, {
    resolveAll: async () => [{address: '93.184.216.34', family: 4}],
    connectSocket: () => { const upstream = new Duplex({read() {}, write(chunk, _encoding, callback) { forwarded += chunk.length; markForwarded(); callback(); }}); setImmediate(() => upstream.emit('connect')); return upstream; }
  });
  const {status, socket} = await connect(port, 'api.example.com:443');
  assert.equal(status, 200);
  socket.write(clientHello());
  await forwardedDone;
  assert.ok(forwarded > 0);
  socket.destroy();
});

test('egress proxy rejects absent or encrypted SNI before forwarding', async t => {
  for (const hello of [clientHello('api.example.com', {sni: false}), clientHello('api.example.com', {ech: true})]) {
    let forwarded = 0;
    const {port} = await startProxy(t, {
      resolveAll: async () => [{address: '93.184.216.34', family: 4}],
      connectSocket: () => { const upstream = new Duplex({read() {}, write(chunk, _encoding, callback) { forwarded += chunk.length; callback(); }}); setImmediate(() => upstream.emit('connect')); return upstream; }
    });
    const {status, socket} = await connect(port, 'api.example.com:443');
    assert.equal(status, 200);
    socket.write(hello);
    await waitForClose(socket);
    assert.equal(forwarded, 0);
  }
});

test('CONNECT head bytes count against the tunnel limit before any upstream forwarding', async t => {
  let forwarded = 0;
  const {port} = await startProxy(t, {
    maxTunnelBytes: 1024,
    resolveAll: async () => [{address: '93.184.216.34', family: 4}],
    connectSocket: () => { const upstream = new Duplex({read() {}, write(chunk, _encoding, callback) { forwarded += chunk.length; callback(); }}); setImmediate(() => upstream.emit('connect')); return upstream; }
  });
  const socket = net.connect(port, '127.0.0.1');
  await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('error', reject); });
  const response = [];
  socket.on('data', chunk => response.push(chunk));
  const closed = waitForClose(socket);
  socket.write(Buffer.concat([Buffer.from(`CONNECT api.example.com:443 HTTP/1.1\r\nHost: api.example.com:443\r\nProxy-Authorization: ${authorization}\r\n\r\n`), clientHello('api.example.com', {padding: 1200})]));
  await closed;
  assert.match(Buffer.concat(response).toString(), /^HTTP\/1\.1 200 Connection Established/);
  assert.equal(forwarded, 0);
});

test('upstream closing abruptly after CONNECT closes the client socket and releases the slot', async t => {
  let upstream;
  const {port} = await startProxy(t, {
    resolveAll: async () => [{address: '93.184.216.34', family: 4}],
    connectSocket: () => { upstream = new PassThrough(); setImmediate(() => upstream.emit('connect')); return upstream; }
  });
  const {status, socket} = await connect(port, 'api.example.com:443');
  assert.equal(status, 200);
  const closed = new Promise(resolve => socket.once('close', resolve));
  upstream.destroy();
  await closed;
  assert.equal(socket.destroyed, true);
  const next = await connect(port, 'api.example.com:443');
  assert.equal(next.status, 200);
  next.socket.destroy();
});

test('egress proxy rejects unlisted domains, suffix tricks, non-443 ports and IP literals before DNS', async t => {
  let resolveCalls = 0;
  const {port} = await startProxy(t, {resolveAll: async () => { resolveCalls++; return [{address: '93.184.216.34', family: 4}]; }});
  for (const authority of ['api.example.com.attacker.test:443', 'evil.example.com:443', 'api.example.com:444', '93.184.216.34:443']) {
    const result = await connect(port, authority);
    assert.equal(result.status, 403, authority);
    result.socket.destroy();
  }
  assert.equal(resolveCalls, 0);
});

test('egress proxy requires one authenticated CONNECT authority and refuses unsupported headers', async t => {
  let resolveCalls = 0;
  const {port} = await startProxy(t, {resolveAll: async () => { resolveCalls++; return [{address: '93.184.216.34', family: 4}]; }});
  const badCredential = await connect(port, 'api.example.com:443', {'proxy-authorization': 'Basic dXNlcjpwYXNz'});
  assert.equal(badCredential.status, 403);
  badCredential.socket.destroy();
  const withExtraHeader = await connect(port, 'api.example.com:443', {'x-forwarded-for': '127.0.0.1'});
  assert.equal(withExtraHeader.status, 403);
  withExtraHeader.socket.destroy();
  assert.equal(resolveCalls, 0);
});

test('egress proxy refuses private and special-use DNS answers without opening a socket', async t => {
  let connectCalls = 0;
  for (const address of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']) {
    const {port} = await startProxy(t, {
      resolveAll: async () => [{address, family: address.includes(':') ? 6 : 4}],
      connectSocket: () => { connectCalls++; throw new Error('must not connect'); }
    });
    const result = await connect(port, 'api.example.com:443');
    assert.equal(result.status, 403, address);
    result.socket.destroy();
  }
  assert.equal(connectCalls, 0);
});

test('a client closing during DNS resolution cannot start an upstream socket or consume the tunnel slot', async t => {
  let finishFirstLookup;
  let lookupCount = 0;
  let markLookupStarted;
  const lookupStarted = new Promise(resolve => { markLookupStarted = resolve; });
  let connectCalls = 0;
  const {proxy, port} = await startProxy(t, {
    resolveAll: async () => {
      if (++lookupCount === 1) {
        markLookupStarted();
        return new Promise(resolve => { finishFirstLookup = resolve; });
      }
      return [{address: '93.184.216.34', family: 4}];
    },
    connectSocket: () => { connectCalls++; const socket = new PassThrough(); setImmediate(() => socket.emit('connect')); return socket; }
  });
  let acceptedSocket;
  const acceptedClosed = new Promise(resolve => proxy.server.once('connection', socket => {
    acceptedSocket = socket;
    socket.once('close', resolve);
  }));
  const client = net.connect(port, '127.0.0.1');
  await new Promise((resolve, reject) => { client.once('connect', resolve); client.once('error', reject); });
  client.write(`CONNECT api.example.com:443 HTTP/1.1\r\nHost: api.example.com:443\r\nProxy-Authorization: ${authorization}\r\n\r\n`);
  await lookupStarted;
  const closed = new Promise(resolve => client.once('close', resolve));
  client.destroy();
  await Promise.all([closed, acceptedClosed]);
  assert.equal(acceptedSocket.destroyed, true);
  finishFirstLookup([{address: '93.184.216.34', family: 4}]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(connectCalls, 0);
  const next = await connect(port, 'api.example.com:443');
  assert.equal(next.status, 200);
  assert.equal(connectCalls, 1);
  next.socket.destroy();
});

test('egress proxy returns unavailable and releases the slot when upstream fails before CONNECT', async t => {
  for (const failure of ['error', 'close']) {
    const {port} = await startProxy(t, {
      resolveAll: async () => [{address: '93.184.216.34', family: 4}],
      connectSocket: () => { const socket = new PassThrough(); setImmediate(() => {
        if (failure === 'error') socket.emit('error', new Error('fixture upstream failure'));
        else socket.destroy();
      }); return socket; }
    });
    const result = await connect(port, 'api.example.com:443');
    assert.equal(result.status, 503, failure);
    result.socket.destroy();
  }
});

test('upstream error or close immediately after connect remains handled before the awaiting continuation resumes', async t => {
  for (const terminalEvent of ['error', 'close']) {
    let upstream;
    let errorListenerCountAtRace;
    let closeListenerCountAtRace;
    const {proxy, port} = await startProxy(t, {
      resolveAll: async () => [{address: '93.184.216.34', family: 4}],
      connectSocket: () => {
        upstream = new PassThrough();
        setImmediate(() => {
          upstream.emit('connect');
          process.nextTick(() => {
            errorListenerCountAtRace = upstream.listenerCount('error');
            closeListenerCountAtRace = upstream.listenerCount('close');
            if (terminalEvent === 'error') upstream.emit('error', new Error('failure between connect event and await continuation'));
            else upstream.emit('close');
          });
        });
        return upstream;
      }
    });
    const requestError = new Promise(resolve => {
      const req = http.request({host: '127.0.0.1', port, method: 'CONNECT', path: 'api.example.com:443', agent: false,
        headers: {host: 'api.example.com:443', 'proxy-authorization': authorization}});
      req.once('connect', (_response, socket) => { socket.destroy(); resolve('unexpected CONNECT success'); });
      req.once('error', error => resolve(error.code));
      req.end();
    });
    const result = await requestError;
    assert.notEqual(result, 'unexpected CONNECT success', terminalEvent);
    assert.ok(errorListenerCountAtRace > 0, 'upstream error listener must already be installed');
    assert.ok(closeListenerCountAtRace > 0, 'upstream close listener must already be installed');
    assert.equal(proxy.server.listening, true, 'an upstream race must not terminate the proxy server');
  }
});

test('public address classifier allows global unicast and blocks private, reserved, mapped and documentation ranges', () => {
  for (const address of ['1.1.1.1', '8.8.8.8', '93.184.216.34', '2001:4860:4860::8888']) {
    assert.equal(isPublicEgressAddress(address), true, address);
  }
  for (const address of ['0.0.0.0', '10.0.0.1', '100.64.0.1', '127.0.0.1', '169.254.1.1',
    '172.16.0.1', '192.168.1.1', '198.18.0.1', '224.0.0.1', '255.255.255.255',
    '::', '::1', 'fc00::1', 'fe80::1', 'ff02::1', '2001:3::1', '2001:4:112::1',
    '2001:3::1', '2001:20::1', '2001:30::1', '2001:4:112::1', '2001:db8::1', '2002::1', '::ffff:8.8.8.8']) {
    assert.equal(isPublicEgressAddress(address), false, address);
  }
});

test('egress proxy rejects invalid and wildcard allowlists and weak credentials', () => {
  for (const config of [
    {allowedHosts: ['*.example.com']}, {allowedHosts: ['api.example.com.']}, {allowedHosts: ['127.0.0.1']},
    {username: 'short'}, {password: 'short'}
  ]) {
    assert.throws(() => createCliEgressProxy({allowedHosts: ['api.example.com'], username, password, ...config}), TypeError);
  }
});

test('proxy shutdown closes clients that have not completed an HTTP CONNECT request', async t => {
  const {proxy, port} = await startProxy(t);
  const socket = net.connect(port, '127.0.0.1');
  await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('error', reject); });
  socket.write('CONNECT api.example.com');
  const closed = new Promise(resolve => socket.once('close', resolve));
  await proxy.close();
  await closed;
  assert.equal(socket.destroyed, true);
});

test('malformed HTTP gets a status line whose reason matches its status code', async t => {
  const {port} = await startProxy(t);
  const socket = net.connect(port, '127.0.0.1');
  await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('error', reject); });
  const firstLine = new Promise(resolve => socket.once('data', chunk => resolve(chunk.toString().split('\r\n', 1)[0])));
  socket.write('NOT_HTTP\r\n\r\n');
  assert.equal(await firstLine, 'HTTP/1.1 400 Bad Request');
  socket.destroy();
});
