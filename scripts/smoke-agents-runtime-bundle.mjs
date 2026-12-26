import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const runtimeRoot = resolve(process.argv[2] || 'dist/dz23-runtime')
const runtimeEntry = resolve(runtimeRoot, 'src/index.js')
const verifierEntry = resolve(runtimeRoot, 'src/profile-verifier-cli.js')
const stateDir = await mkdtemp(join(tmpdir(), 'parallax-runtime-bundle-'))
const env = Object.fromEntries(Object.entries(process.env).filter(([key, value]) => value !== undefined
  && /^(PATH|PATHEXT|SYSTEMROOT|WINDIR|TEMP|TMP|USERPROFILE|APPDATA|LOCALAPPDATA)$/i.test(key)))
env.DZ23_STATE_DIR = stateDir
env.DZ23_MEMORY_STORE = 'filesystem'
env.DZ23_ALLOW_PAID = 'false'

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [runtimeEntry, '--stdio', '--no-queue-recovery'],
  cwd: runtimeRoot,
  env,
  stderr: 'pipe',
})
const client = new Client({name: 'parallax-runtime-bundle-smoke', version: '1.0.0'}, {capabilities: {}})
try {
  const verifier = spawn(process.execPath, [verifierEntry], {cwd: runtimeRoot, shell: false, windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore']})
  let verifierOutput = ''
  verifier.stdout.setEncoding('utf8')
  verifier.stdout.on('data', chunk => { verifierOutput += chunk })
  const verifierExit = new Promise((resolveExit, rejectExit) => {
    verifier.once('error', rejectExit)
    verifier.once('close', (code, signal) => resolveExit({code, signal}))
  })
  verifier.stdin.end(JSON.stringify({secret: 'MUST_NOT_BE_ECHOED'}))
  assert.deepEqual(await verifierExit, {code: 1, signal: null}, 'bundled profile verifier starts and fails closed on an invalid profile')
  assert.equal(verifierOutput, '{"verified":false,"cleanupConfirmed":true}\n', 'bundled verifier emits only the bounded receipt')
  await client.connect(transport)
  const response = await client.listTools()
  assert.ok(Array.isArray(response.tools) && response.tools.length > 0, 'bundled runtime returns MCP tools')
  assert.ok(response.tools.some(tool => tool.name === 'health_check'), 'bundled runtime exposes health_check')
  assert.ok(response.tools.some(tool => tool.name === 'mission_start'), 'bundled runtime exposes mission_start')
  // This smoke deliberately verifies protocol startup only. It does not dispatch
  // a mission or contact a provider/CLI, so it makes no claim about cost policy.
  console.log(`PASS bundled runtime: verifier fails closed; MCP lists ${response.tools.length} tools; mission_start discoverable; no mission dispatched`)
} finally {
  await client.close().catch(() => undefined)
  await transport.close().catch(() => undefined)
  await rm(stateDir, {recursive: true, force: true, maxRetries: 3, retryDelay: 50})
}
