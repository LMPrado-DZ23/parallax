import dns from 'node:dns/promises';
import http from 'node:http';
import net from 'node:net';
import {domainToASCII} from 'node:url';
import {timingSafeEqual} from 'node:crypto';

const MAX_TUNNELS = 16;
const MAX_TUNNEL_MS = 10 * 60_000;
const MAX_TUNNEL_BYTES = 256 * 1024 * 1024;
const MAX_CLIENT_HELLO_BYTES = 64 * 1024;
const CONNECT_TIMEOUT_MS = 5_000;

function addressNumberV4(address) {
  const parts = address.split('.');
  if (parts.length !== 4 || parts.some(part => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return null;
  return parts.reduce((value, part) => (value << 8n) | BigInt(Number(part)), 0n);
}

function inV4(address, network, bits) {
  const value = addressNumberV4(address);
  const base = addressNumberV4(network);
  if (value === null || base === null) return false;
  const mask = bits === 0 ? 0n : ((0xffff_ffffn << BigInt(32 - bits)) & 0xffff_ffffn);
  return (value & mask) === (base & mask);
}

function addressNumberV6(address) {
  if (address.includes('%')) return null;
  let value = address.toLowerCase();
  if (value.includes('.')) {
    const lastColon = value.lastIndexOf(':');
    const v4 = addressNumberV4(value.slice(lastColon + 1));
    if (lastColon < 0 || v4 === null) return null;
    value = `${value.slice(0, lastColon)}:${((v4 >> 16n) & 0xffffn).toString(16)}:${(v4 & 0xffffn).toString(16)}`;
  }
  const halves = value.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  if ([...left, ...right].some(part => !/^[0-9a-f]{1,4}$/.test(part))) return null;
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return null;
  const words = [...left, ...Array(missing).fill('0'), ...right];
  return words.reduce((result, word) => (result << 16n) | BigInt(`0x${word}`), 0n);
}

function inV6(address, network, bits) {
  const value = addressNumberV6(address);
  const base = addressNumberV6(network);
  if (value === null || base === null) return false;
  const mask = ((1n << 128n) - 1n) ^ ((1n << BigInt(128 - bits)) - 1n);
  return (value & mask) === (base & mask);
}

/** Conservative public-unicast filter used after resolving an allowed DNS name. */
export function isPublicEgressAddress(address) {
  const family = net.isIP(address);
  if (family === 4) {
    const blocked = [
      ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
      ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
      ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
      ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]
    ];
    return !blocked.some(([network, bits]) => inV4(address, network, bits));
  }
  if (family !== 6 || !inV6(address, '2000::', 3)) return false;
  const blocked = [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]];
  return !blocked.some(([network, bits]) => inV6(address, network, bits));
}

function canonicalHostname(hostname) {
  if (typeof hostname !== 'string' || !hostname || hostname.endsWith('.') || hostname.includes('%')) return null;
  const ascii = domainToASCII(hostname);
  if (!ascii || ascii.length > 253 || ascii.toLowerCase() !== hostname.toLowerCase()) return null;
  if (net.isIP(ascii) || ascii.split('.').some(label => !label || label.length > 63
      || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label))) return null;
  return ascii.toLowerCase();
}

function parseAuthority(req, allowedHosts) {
  if (req.method !== 'CONNECT' || typeof req.url !== 'string' || /[\s/@?#%\\]/.test(req.url)) return null;
  const match = /^([A-Za-z0-9.-]+):([0-9]{1,5})$/.exec(req.url);
  if (!match || match[2] !== '443') return null;
  const hostname = canonicalHostname(match[1]);
  if (!hostname || !allowedHosts.has(hostname)) return null;
  const raw = req.rawHeaders;
  const hosts = [];
  for (let i = 0; i < raw.length; i += 2) {
    const key = raw[i].toLowerCase();
    const value = raw[i + 1];
    if (key === 'host') hosts.push(value);
    else if (!['connection', 'proxy-connection', 'proxy-authorization'].includes(key)) return null;
  }
  if (hosts.length !== 1 || hosts[0] !== req.url) return null;
  const auth = req.headers['proxy-authorization'];
  if (Array.isArray(auth) || typeof auth !== 'string' || !auth.startsWith('Basic ')) return null;
  return {hostname, authorization: auth.slice(6)};
}

function authMatches(encoded, username, password) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return false;
  let decoded;
  try { decoded = Buffer.from(encoded, 'base64'); } catch { return false; }
  const expected = Buffer.from(`${username}:${password}`);
  return decoded.length === expected.length && timingSafeEqual(decoded, expected)
    && decoded.toString('base64') === encoded;
}

function bounded(promise, timeoutMs, error) {
  let timer;
  return Promise.race([Promise.resolve(promise), new Promise((_, reject) => {
    timer = setTimeout(() => reject(error), timeoutMs);
  })]).finally(() => clearTimeout(timer));
}

function writeDenied(socket, status = 403) {
  const reason = ({400: 'Bad Request', 403: 'Forbidden', 503: 'Service Unavailable'})[status] || 'Error';
  if (!socket.destroyed) socket.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

function parseClientHello(chunks, expectedHostname) {
  const totalLength = chunks.reduce((total, chunk) => total + chunk.length, 0);
  if (totalLength > MAX_CLIENT_HELLO_BYTES) return 'invalid';
  const bytes = Buffer.concat(chunks, totalLength);
  let offset = 0;
  const handshakeParts = [];
  let handshakeLength = null;
  while (offset < bytes.length) {
    if (bytes.length - offset < 5) return 'need-more';
    if (bytes[offset] !== 0x16) return 'invalid';
    const recordLength = bytes.readUInt16BE(offset + 3);
    if (recordLength < 1 || recordLength > 18_432) return 'invalid';
    if (bytes.length - offset - 5 < recordLength) return 'need-more';
    handshakeParts.push(bytes.subarray(offset + 5, offset + 5 + recordLength));
    offset += 5 + recordLength;
    const handshake = Buffer.concat(handshakeParts);
    if (handshake.length > MAX_CLIENT_HELLO_BYTES) return 'invalid';
    if (handshake.length >= 4) {
      if (handshake[0] !== 1) return 'invalid';
      handshakeLength = handshake.readUIntBE(1, 3);
      if (handshakeLength + 4 > MAX_CLIENT_HELLO_BYTES) return 'invalid';
      if (handshake.length >= handshakeLength + 4) {
        return clientHelloHasExpectedSni(handshake.subarray(4, handshakeLength + 4), expectedHostname)
          ? 'valid' : 'invalid';
      }
    }
  }
  return handshakeLength === null || Buffer.concat(handshakeParts).length < handshakeLength + 4 ? 'need-more' : 'invalid';
}

function clientHelloHasExpectedSni(body, expectedHostname) {
  let offset = 0;
  const take = length => {
    if (!Number.isSafeInteger(length) || length < 0 || offset + length > body.length) return null;
    const value = body.subarray(offset, offset + length);
    offset += length;
    return value;
  };
  if (!take(2) || !take(32)) return false;
  const sessionLength = take(1)?.[0];
  if (sessionLength === undefined || !take(sessionLength)) return false;
  const cipherLengthBytes = take(2);
  if (!cipherLengthBytes) return false;
  const cipherLength = cipherLengthBytes.readUInt16BE(0);
  if (cipherLength < 2 || cipherLength % 2 !== 0 || !take(cipherLength)) return false;
  const compressionLength = take(1)?.[0];
  if (compressionLength === undefined || compressionLength < 1 || !take(compressionLength)) return false;
  if (offset === body.length) return false;
  const extensionsLengthBytes = take(2);
  if (!extensionsLengthBytes) return false;
  const extensionsLength = extensionsLengthBytes.readUInt16BE(0);
  if (offset + extensionsLength !== body.length) return false;
  const extensionsEnd = offset + extensionsLength;
  let sni = null;
  while (offset < extensionsEnd) {
    const header = take(4);
    if (!header) return false;
    const type = header.readUInt16BE(0);
    const length = header.readUInt16BE(2);
    const data = take(length);
    if (!data) return false;
    if (type === 0xfe0d) return false; // ECH hides the actual server name from this L4 policy point.
    if (type !== 0) continue;
    if (sni !== null || data.length < 5 || data.readUInt16BE(0) !== data.length - 2) return false;
    const nameType = data[2];
    const nameLength = data.readUInt16BE(3);
    if (nameType !== 0 || nameLength < 1 || nameLength !== data.length - 5) return false;
    const rawName = data.subarray(5).toString('ascii');
    if (!Buffer.from(rawName, 'ascii').equals(data.subarray(5))) return false;
    sni = canonicalHostname(rawName);
    if (!sni) return false;
  }
  return offset === extensionsEnd && sni === expectedHostname;
}

/**
 * Create a minimal authenticated CONNECT proxy for a dual-homed egress sidecar.
 * Each CONNECT is exact-host/443 allowlisted, DNS is resolved here and the socket
 * connects to a validated address directly. This is one policy component only;
 * Docker network containment and the sidecar composition must be verified separately.
 */
export function createCliEgressProxy({allowedHosts, username, password, resolveAll = hostname => dns.lookup(hostname, {all: true, verbatim: true}),
  connectSocket = ({address, family, port}) => net.connect({host: address, family, port}), maxTunnels = MAX_TUNNELS,
  connectTimeoutMs = CONNECT_TIMEOUT_MS, tunnelTimeoutMs = MAX_TUNNEL_MS, maxTunnelBytes = MAX_TUNNEL_BYTES} = {}) {
  if (!Array.isArray(allowedHosts) || !allowedHosts.length) throw new TypeError('allowedHosts must be a non-empty exact hostname list');
  const hosts = allowedHosts.map(canonicalHostname);
  if (hosts.some(host => !host) || new Set(hosts).size !== hosts.length) throw new TypeError('allowedHosts contains an invalid or duplicate hostname');
  if (typeof username !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(username)
      || typeof password !== 'string' || !/^[A-Za-z0-9_-]{32,256}$/.test(password)) throw new TypeError('ephemeral proxy credentials are invalid');
  if (typeof resolveAll !== 'function' || typeof connectSocket !== 'function'
      || !Number.isSafeInteger(maxTunnels) || maxTunnels < 1 || maxTunnels > 128
      || !Number.isSafeInteger(connectTimeoutMs) || connectTimeoutMs < 100 || connectTimeoutMs > 30_000
      || !Number.isSafeInteger(tunnelTimeoutMs) || tunnelTimeoutMs < 1000 || tunnelTimeoutMs > MAX_TUNNEL_MS
      || !Number.isSafeInteger(maxTunnelBytes) || maxTunnelBytes < 1024 || maxTunnelBytes > MAX_TUNNEL_BYTES) {
    throw new TypeError('egress proxy limits or dependencies are invalid');
  }
  const allowed = new Set(hosts);
  const tunnels = new Set();
  const clients = new Set();
  const server = http.createServer((_req, res) => {
    res.writeHead(405, {'connection': 'close', 'content-length': '0'});
    res.end();
  });
  server.maxConnections = maxTunnels + 32;
  server.headersTimeout = 5_000;
  server.requestTimeout = 5_000;
  server.keepAliveTimeout = 1_000;
  server.on('connection', socket => {
    clients.add(socket);
    socket.once('close', () => clients.delete(socket));
  });
  server.on('clientError', (_error, socket) => writeDenied(socket, 400));
  server.on('connect', (req, client, head) => {
    void handleConnect(req, client, head);
  });

  async function handleConnect(req, client, head) {
    let upstream;
    let counted = false;
    let settled = false;
    let bytes = 0;
    let timer;
    const close = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (counted) tunnels.delete(client);
      upstream?.destroy();
    };
    client.once('close', close);
    try {
      const request = parseAuthority(req, allowed);
      if (!request || !authMatches(request.authorization, username, password)) return writeDenied(client);
      if (tunnels.size >= maxTunnels) return writeDenied(client, 503);
      tunnels.add(client);
      counted = true;
      if (client.destroyed || settled) return close();
      const answers = await bounded(resolveAll(request.hostname), connectTimeoutMs, new Error('DNS timeout'));
      if (client.destroyed || settled) return close();
      if (!Array.isArray(answers) || !answers.length || answers.length > 32
          || answers.some(answer => !answer || ![4, 6].includes(answer.family) || net.isIP(answer.address) !== answer.family
            || !isPublicEgressAddress(answer.address))) return writeDenied(client);
      upstream = connectSocket({address: answers[0].address, family: answers[0].family, port: 443});
      if (!upstream || typeof upstream.once !== 'function' || typeof upstream.pipe !== 'function') return writeDenied(client, 503);
      let upstreamConnected = false;
      await bounded(new Promise((resolve, reject) => {
        upstream.on('error', error => {
          if (upstreamConnected) {
            if (!client.destroyed) client.destroy();
          } else {
            reject(error);
          }
        });
        upstream.once('connect', () => { upstreamConnected = true; resolve(); });
        upstream.once('close', () => {
          if (!upstreamConnected) reject(new Error('upstream closed before connect'));
          else {
            if (!client.destroyed) client.destroy();
            close();
          }
        });
      }), connectTimeoutMs, new Error('upstream connect timeout'));
      if (client.destroyed || settled) return close();
      const meter = chunk => {
        bytes += chunk.length;
        if (bytes > maxTunnelBytes) {
          client.destroy();
          upstream.destroy();
        }
      };
      client.on('data', meter);
      upstream.on('data', meter);
      const pending = [];
      let pendingBytes = 0;
      const preflight = chunk => {
        if (settled || client.destroyed) return;
        if (pendingBytes + chunk.length > MAX_CLIENT_HELLO_BYTES) {
          client.destroy();
          upstream.destroy();
          return;
        }
        pending.push(Buffer.from(chunk));
        pendingBytes += chunk.length;
        const state = parseClientHello(pending, request.hostname);
        if (state === 'invalid') {
          client.destroy();
          upstream.destroy();
          return;
        }
        if (state !== 'valid') return;
        clearTimeout(timer);
        client.removeListener('data', preflight);
        upstream.write(Buffer.concat(pending));
        pending.length = 0;
        pendingBytes = 0;
        client.pipe(upstream);
        upstream.pipe(client);
        timer = setTimeout(() => { client.destroy(); upstream.destroy(); }, tunnelTimeoutMs);
        timer.unref?.();
      };
      client.on('data', preflight);
      timer = setTimeout(() => { client.destroy(); upstream.destroy(); }, connectTimeoutMs);
      timer.unref?.();
      client.write('HTTP/1.1 200 Connection Established\r\nProxy-Agent: DZ23\r\n\r\n');
      if (head.length) {
        meter(head);
        if (bytes > maxTunnelBytes) {
          client.destroy();
          upstream.destroy();
          return;
        }
        preflight(head);
      }
    } catch {
      if (!client.destroyed) writeDenied(client, 503);
      close();
    }
  }

  return {
    server,
    async close() {
      for (const client of clients) client.destroy();
      if (!server.listening) return;
      await new Promise(resolve => server.close(() => resolve()));
    }
  };
}
