import test from 'node:test';
import assert from 'node:assert/strict';
import {callProvider, parseTarget, providerRegistry} from '../src/providers.js';
import {createProviderGatewayFetch, providerGatewayFetchFromEnv} from '../src/provider-gateway-fetch.js';

const token = 'a'.repeat(64);
const receipt = Object.freeze({schema_version: 1, scope: 'mission', project_id: 'project-a', mission_id: 'mission-a',
  reservation_id: 'reservation-a', attempt_id: 'attempt-a', provider_call_id: 'call-a', provider: 'openai', model: 'fixture-model'});
const route = {providerId: 'openai', origin: 'https://api.openai.com', baseURL: 'https://api.openai.com/v1', paths: {GET: ['/v1/models'], POST: ['/v1/chat/completions']},
  models: ['fixture-model'], auth: {providerId: 'openai', header: 'authorization', prefix: 'Bearer ', source: 'key'}};

test('provider gateway fetch forwards only approved request data and local authorization', async () => {
  const observed = [];
  const fetchImpl = async (url, init) => {
    observed.push({url: String(url), init, payload: JSON.parse(init.body)});
    return new Response('{"choices":[]}', {status: 200, headers: {'content-type': 'application/json'}});
  };
  const gatewayFetch = createProviderGatewayFetch({url: 'http://127.0.0.1:3210/v1/request', token, routes: [route]}, {fetchImpl});
  const signal = new AbortController().signal;
  const response = await gatewayFetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST', signal, headers: {authorization: 'Bearer runtime-placeholder', 'content-type': 'application/json', 'x-api-key': 'must-not-cross'},
    body: JSON.stringify({model: 'fixture-model', messages: [{role: 'user', content: 'fixture'}]})
  }, receipt);
  assert.equal(response.status, 200);
  assert.equal(observed.length, 1);
  assert.equal(observed[0].url, 'http://127.0.0.1:3210/v1/request');
  assert.equal(observed[0].init.signal, signal);
  assert.equal(observed[0].init.redirect, 'error');
  assert.deepEqual(Object.keys(observed[0].init.headers).sort(), ['authorization', 'content-type']);
  assert.equal(observed[0].init.headers.authorization, `Bearer ${token}`);
  assert.deepEqual(observed[0].payload.dispatchContext, receipt);
  assert.deepEqual(observed[0].payload.auth, route.auth);
  assert.deepEqual(observed[0].payload.headers, {'content-type': 'application/json'});
  assert.equal(JSON.stringify(observed[0].payload).includes('runtime-placeholder'), false);
  assert.equal(JSON.stringify(observed[0].payload).includes('must-not-cross'), false);
});

test('provider gateway fetch allows bounded model discovery without a generation receipt', async () => {
  let payload;
  const gatewayFetch = createProviderGatewayFetch({url: 'http://127.0.0.1:3210/v1/request', token, routes: [route]}, {
    fetchImpl: async (_url, init) => { payload = JSON.parse(init.body); return new Response('{"data":[]}', {status: 200}); }
  });
  assert.equal((await gatewayFetch('https://api.openai.com/v1/models', {method: 'GET', headers: {accept: 'application/json'}})).status, 200);
  assert.deepEqual([payload.providerId, payload.method, payload.dispatchContext], ['openai', 'GET', undefined]);
});

test('provider gateway fetch rejects missing, mismatched, or unallowlisted dispatch before broker transport', async () => {
  let calls = 0;
  const gatewayFetch = createProviderGatewayFetch({url: 'http://127.0.0.1:3210/v1/request', token, routes: [route],
    fetchImpl: async () => { calls++; return new Response('{}', {status: 200}); }
  });
  const body = JSON.stringify({model: 'fixture-model'});
  await assert.rejects(gatewayFetch('https://api.openai.com/v1/chat/completions', {method: 'POST', body}), error => error.kind === 'permission_denied');
  await assert.rejects(gatewayFetch('https://api.openai.com/v1/chat/completions', {method: 'POST', body}, {...receipt, provider: 'anthropic'}), error => error.kind === 'permission_denied');
  await assert.rejects(gatewayFetch('https://api.openai.com/v1/chat/completions', {method: 'POST', body}, {...receipt, model: 'other-model'}), error => error.kind === 'permission_denied');
  await assert.rejects(gatewayFetch('https://api.openai.com/v1/private', {method: 'POST', body}, receipt), error => error.kind === 'permission_denied');
  assert.equal(calls, 0);
});

test('provider gateway configuration fails closed and exposes only route provider names', () => {
  assert.throws(() => providerGatewayFetchFromEnv({DZ23_PROVIDER_GATEWAY_URL: 'http://127.0.0.1:3210/v1/request'}), /configure URL, token and routes together/);
  const fetch = providerGatewayFetchFromEnv({DZ23_PROVIDER_GATEWAY_URL: 'http://127.0.0.1:3210/v1/request',
    DZ23_PROVIDER_GATEWAY_TOKEN: token, DZ23_PROVIDER_GATEWAY_ROUTES: JSON.stringify([route])}, {fetchImpl: async () => new Response('{}')});
  assert.deepEqual(fetch.providerIds, ['openai']);
  assert.deepEqual(fetch.providerBases, {openai:'https://api.openai.com/v1'});
});

test('provider registry enables an account credential route without storing a provider API key in DZ23', () => {
  const provider = providerRegistry({DZ23_PROVIDER_GATEWAY_PROVIDERS: 'openai'}).openai;
  assert.deepEqual([provider.enabled, provider.configured, provider.authMode, provider.credentialSource, provider.apiKey],
    [true, true, 'parallax-gateway', 'parallax-gateway', 'parallax-gateway']);
});

test('gemini_vertex mission dispatch keeps ADC in the Parallax gateway and uses the existing DZ23 provider id', async () => {
  const baseURL = 'https://aiplatform.googleapis.com/v1/projects/fixture-project-12345/locations/global/endpoints/openapi';
  const providerId = 'gemini_vertex';
  const model = 'google/gemini-3.5-flash';
  const vertexRoute = {providerId, origin: 'https://aiplatform.googleapis.com', baseURL,
    paths: {GET: [], POST: [`${new URL(baseURL).pathname}/chat/completions`]}, models: [model],
    auth: {providerId, header: 'authorization', source: 'oauth'}};
  const receipt = {schema_version: 1, scope: 'mission', project_id: 'project-a', mission_id: 'mission-a',
    reservation_id: 'reservation-a', attempt_id: 'attempt-a', provider_call_id: 'call-a', provider: providerId, model};
  let brokerPayload;
  const gatewayFetch = createProviderGatewayFetch({url: 'http://127.0.0.1:3210/v1/request', token, routes: [vertexRoute]}, {
    fetchImpl: async (_url, init) => {
      brokerPayload = JSON.parse(init.body);
      return new Response('{"choices":[{"message":{"content":"fixture"}}]}', {status: 200});
    }
  });
  const env = {DZ23_PROVIDER_GATEWAY_PROVIDERS: providerId, DZ23_GEMINI_VERTEX_BASE_URL: baseURL};
  const registry = providerRegistry(env, {fetchImpl: gatewayFetch});
  const target = parseTarget(`${providerId}:${model}`, registry);
  const result = await callProvider(target, [{role: 'user', content: 'fixture'}], {
    dispatchContext: receipt,
    fetchImpl: gatewayFetch,
    getGoogleAccessToken: async () => { throw new Error('runtime must not read ADC when Parallax owns the credential gateway'); },
  });
  assert.equal(result.content, 'fixture');
  assert.equal(registry.gemini_vertex.authMode, 'parallax-gateway');
  assert.deepEqual([brokerPayload.providerId, brokerPayload.auth, brokerPayload.dispatchContext], [providerId, vertexRoute.auth, receipt]);
});
