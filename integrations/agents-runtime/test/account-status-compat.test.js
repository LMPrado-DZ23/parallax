import test from 'node:test';
import assert from 'node:assert/strict';
import {accountStatusEntry} from '../src/insight-tools.js';

test('account_status preserves the source verified_adapter field as an exact alias', () => {
  const selected = new Set(['claude-code']);
  const verified = accountStatusEntry({provider: 'claude-code', verified_text_response_adapter: true}, selected);
  const unavailable = accountStatusEntry({provider: 'gemini-cli', verified_text_response_adapter: false}, selected);
  assert.equal(verified.verified_adapter, true);
  assert.equal(verified.selected, true);
  assert.equal(unavailable.verified_adapter, false);
  assert.equal(unavailable.selected, false);
});

test('account status never projects unknown private diagnostic fields', () => {
  const result = accountStatusEntry({provider: 'fixture', verified_text_response_adapter: true,
    access_token: 'fixture-secret', credential: {secret: 'fixture-secret'}, executable_path: 'private-path'}, new Set());
  assert.equal(result.verified_adapter, true);
  assert.equal(JSON.stringify(result).includes('fixture-secret'), false);
  assert.equal(Object.hasOwn(result, 'executable_path'), false);
});
