import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { canonical, compareTools, differences, inspectParity } from './verify-mcp-tool-parity.mjs'

test('schema required order is immaterial and other changes retain paths', () => {
  assert.deepEqual(canonical({ required: ['b', 'a'] }), { required: ['a', 'b'] })
  assert.deepEqual(differences({ required: ['b', 'a'], type: 'object' }, { required: ['a', 'b'], type: 'string' }),
    [{ path: '/type', kind: 'changed', before: 'object', after: 'string' }])
  assert.equal(differences({ 'a/b': 1 }, { 'a/b': 2 })[0].path, '/a~1b')
})

test('detects missing tools, changed permissions and schema changes', () => {
  const result = compareTools([{ name: 'a', inputSchema: { required: [] } }, { name: 'old' }],
    [{ name: 'a', inputSchema: { required: ['token'] } }, { name: 'new' }],
    { a: { scopes: ['read'] } }, { a: { scopes: ['write'] } })
  assert.deepEqual(result.rows.map(r => r.state), ['REVIEW_DIFFERENCE', 'DESTINATION_ONLY', 'SOURCE_ONLY'])
  assert.equal(result.rows[0].changes[0].path, '/inputSchema/required')
  assert.equal(result.rows[0].policyChanges[0].path, '/policy/scopes')
})

test('rejects duplicate names and does not claim public policy enforcement', () => {
  assert.throws(() => compareTools([{ name: 'x' }, { name: 'x' }], []), /duplicate/)
  assert.equal(compareTools([{ name: 'x' }], [{ name: 'x' }]).policyCompared, false)
})

test('loads actual source, integrated runtime and public in-memory MCP catalogs', { timeout: 180000 }, async () => {
  const source = process.env.PARALLAX_DZ23_SOURCE ? path.resolve(process.env.PARALLAX_DZ23_SOURCE) : undefined
  const report = await inspectParity(source)
  assert.equal(report.homologation, false)
  assert.ok(report.runtime.sourceCount > 0 && report.publicMcp.destinationCount > 0)
  assert.equal(report.runtime.policyCompared, true)
  assert.equal(report.publicMcp.policyCompared, false)
  assert.ok(report.runtime.rows.some(r => r.name === 'patch_validate' && r.state === 'REVIEW_DIFFERENCE'))
  assert.ok(report.publicMcp.rows.some(r => r.name === 'list_models'))
})
