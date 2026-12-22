import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTools} from '../src/tools.js';

test('MCP delegate and routing explanation expose bounded complexity routing contracts', () => {
  const tools = Object.fromEntries(buildTools().map(tool => [tool.name, tool]));
  const delegate = tools.delegate;
  const explain = tools.routing_explain;
  assert.ok(delegate);
  assert.ok(explain);
  assert.equal(delegate.inputSchema.properties.complexity_signals.type, 'object');
  assert.equal(delegate.inputSchema.properties.complexity_signals.additionalProperties, false);
  assert.equal(delegate.inputSchema.properties.complexity_signals.properties.highRiskSignals.maxItems, 64);
  assert.equal(explain.inputSchema.properties.complexity_signals.type, 'object');
  assert.equal(explain.outputSchema.properties.complexity_route.type, 'object');
  assert.match(explain.description, /dry-run least-cost eligible inference choice/);
});
