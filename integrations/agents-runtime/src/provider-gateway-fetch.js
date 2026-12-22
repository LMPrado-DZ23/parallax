import {ProviderError} from './provider-errors.js';

const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const METHODS = new Set(['GET', 'POST']);
const HEADERS = new Set(['accept', 'content-type', 'anthropic-version']);
const AUTH_HEADERS = new Set(['authorization', 'x-api-key', 'anthropic-api-key']);
const MAX_BODY_BYTES = 1024 * 1024;

function gatewayError(kind = 'configuration_error') {
  return new ProviderError({provider: 'provider_gateway', model: '', kind, detail: 'Local provider gateway request was rejected'});
}

function validateConfig({url, token, routes}) {
  let gateway;
  try { gateway = new URL(url); } catch { throw new TypeError('Provider gateway URL is invalid'); }
  if (gateway.protocol !== 'http:' || gateway.hostname !== '127.0.0.1' || gateway.port === ''
      || gateway.pathname !== '/v1/request' || gateway.username || gateway.password || gateway.search || gateway.hash) {
    throw new TypeError('Provider gateway must use its exact IPv4 loopback endpoint');
  }
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw new TypeError('Provider gateway token must be 32 random bytes in hex');
  if (!Array.isArray(routes) || routes.length < 1 || routes.length > 64) throw new TypeError('Provider gateway routes are invalid');
  const byOrigin = new Map();
  for (const route of routes) {
    if (!route || typeof route !== 'object' || Array.isArray(route) || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(route.providerId)) {
      throw new TypeError('Provider gateway route identity is invalid');
    }
    let origin;
    try { origin = new URL(route.origin); } catch { throw new TypeError('Provider gateway route origin is invalid'); }
    if (origin.origin !== route.origin || origin.protocol !== 'https:' || origin.username || origin.password
        || origin.pathname !== '/' || origin.search || origin.hash) throw new TypeError('Provider gateway routes require an exact HTTPS origin');
    let baseURL;
    if (route.baseURL !== undefined) {
      try { baseURL = new URL(route.baseURL); } catch { throw new TypeError('Provider gateway route base URL is invalid'); }
      if (baseURL.protocol !== 'https:' || baseURL.origin !== origin.origin || baseURL.username || baseURL.password || baseURL.search || baseURL.hash
          || baseURL.href.replace(/\/+$/, '') !== String(route.baseURL).replace(/\/+$/, '')) throw new TypeError('Provider gateway route base URL is invalid');
    }
    const paths = route.paths;
    if (!paths || !Array.isArray(paths.GET) || !Array.isArray(paths.POST)
        || [...paths.GET, ...paths.POST].length > 64
        || [...paths.GET, ...paths.POST].some(path => typeof path !== 'string' || !path.startsWith('/') || path.includes('?') || path.includes('#') || path.includes('\\') || path.split('/').includes('..'))) {
      throw new TypeError('Provider gateway route paths are invalid');
    }
    if (!Array.isArray(route.models) || route.models.length < 1 || route.models.length > 500
        || route.models.some(model => typeof model !== 'string' || !model.trim() || model.length > 256 || /[\r\n]/.test(model))) {
      throw new TypeError('Provider gateway route models are invalid');
    }
    const auth = route.auth;
    if (!auth || auth.providerId !== route.providerId || !AUTH_HEADERS.has(String(auth.header).toLowerCase())
        || !['key', 'oauth', 'chatgpt'].includes(auth.source)
        || (auth.source === 'key' && (typeof (auth.prefix ?? '') !== 'string' || (auth.prefix ?? '').length > 32 || /[\r\n]/.test(auth.prefix ?? '')))
        || (auth.source !== 'key' && String(auth.header).toLowerCase() !== 'authorization')) {
      throw new TypeError('Provider gateway route credential binding is invalid');
    }
    if (byOrigin.has(origin.origin)) throw new TypeError('Provider gateway route origins must be unique');
    byOrigin.set(origin.origin, Object.freeze({providerId: route.providerId, baseURL: baseURL?.href.replace(/\/+$/, ''),
      paths: Object.freeze({GET: new Set(paths.GET), POST: new Set(paths.POST)}), models: new Set(route.models), auth: Object.freeze({...auth})}));
  }
  return {url: gateway.href, token, byOrigin};
}

function validDispatchContext(value, providerId, model) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const context = value;
  if (context.schema_version !== 1 || !['mission', 'system'].includes(context.scope) || context.provider !== providerId
      || context.model !== model || !ID.test(context.reservation_id || '') || !ID.test(context.attempt_id || '')
      || !ID.test(context.provider_call_id || '')) return false;
  if (context.scope === 'mission') return ID.test(context.project_id || '') && ID.test(context.mission_id || '') && context.operation === undefined;
  return context.project_id === undefined && context.mission_id === undefined && ['health_check', 'verify_model'].includes(context.operation);
}

function safeHeaders(input = {}) {
  const output = {};
  for (const [name, value] of new Headers(input).entries()) {
    const lower = name.toLowerCase();
    if (HEADERS.has(lower)) output[lower] = value;
  }
  return output;
}

/** Create a strict HTTP transport that sends provider calls only through Parallax's local credential broker. */
export function createProviderGatewayFetch(config, {fetchImpl = globalThis.fetch} = {}) {
  if (typeof fetchImpl !== 'function') throw new TypeError('Provider gateway fetch implementation must be a function');
  const {url: gatewayUrl, token, byOrigin} = validateConfig(config || {});
  const transport = async (input, init = {}, dispatchContext) => {
    let target;
    try { target = new URL(input instanceof Request ? input.url : input instanceof URL ? input.href : String(input)); }
    catch { throw gatewayError(); }
    const method = String(init.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const route = byOrigin.get(target.origin);
    if (!route || !METHODS.has(method) || target.protocol !== 'https:' || target.username || target.password || target.search || target.hash
        || !route.paths[method].has(target.pathname)) throw gatewayError('permission_denied');
    let body;
    if (init.body !== undefined && init.body !== null) {
      if (typeof init.body !== 'string' || Buffer.byteLength(init.body) > MAX_BODY_BYTES) throw gatewayError('permission_denied');
      body = init.body;
    }
    let model = '';
    if (method === 'POST') {
      try { model = JSON.parse(body || '').model; } catch { throw gatewayError('permission_denied'); }
      if (typeof model !== 'string' || !route.models.has(model) || !validDispatchContext(dispatchContext, route.providerId, model)) {
        throw gatewayError('permission_denied');
      }
    } else if (body !== undefined || dispatchContext !== undefined) throw gatewayError('permission_denied');
    const payload = {providerId: route.providerId, url: target.href, method, headers: safeHeaders(init.headers), auth: route.auth,
      ...(body === undefined ? {} : {body}), ...(dispatchContext === undefined ? {} : {dispatchContext})};
    try {
      return await fetchImpl(gatewayUrl, {method: 'POST', redirect: 'error', signal: init.signal,
        headers: {'content-type': 'application/json', authorization: `Bearer ${token}`}, body: JSON.stringify(payload)});
    } catch { throw gatewayError(init.signal?.aborted ? 'provider_error' : 'provider_unavailable'); }
  };
  Object.defineProperty(transport, 'providerIds', {value: Object.freeze([...new Set([...byOrigin.values()].map(route => route.providerId))])});
  Object.defineProperty(transport, 'providerBases', {value: Object.freeze(Object.fromEntries([...byOrigin.values()].filter(route => route.baseURL).map(route => [route.providerId, route.baseURL])))});
  return transport;
}

/** Read the optional Electron broker contract from the runtime-only environment. */
export function providerGatewayFetchFromEnv(env = process.env, options = {}) {
  const names = ['DZ23_PROVIDER_GATEWAY_URL', 'DZ23_PROVIDER_GATEWAY_TOKEN', 'DZ23_PROVIDER_GATEWAY_ROUTES'];
  const present = names.filter(name => env[name]);
  if (present.length === 0) return null;
  if (present.length !== names.length) throw new TypeError('Provider gateway environment must configure URL, token and routes together');
  let routes;
  try { routes = JSON.parse(env.DZ23_PROVIDER_GATEWAY_ROUTES); } catch { throw new TypeError('Provider gateway routes must be valid JSON'); }
  return createProviderGatewayFetch({url: env.DZ23_PROVIDER_GATEWAY_URL, token: env.DZ23_PROVIDER_GATEWAY_TOKEN, routes}, options);
}
