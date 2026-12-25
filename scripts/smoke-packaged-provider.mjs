import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'

const executable = resolve(process.argv[2] || 'integrations/provider-bridge/dist/ParallaxProviderBridge.exe')
const root = await mkdtemp(join(tmpdir(), 'parallax-provider-smoke-'))
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP)$/i.test(key)))
// The service resolves its configuration from an isolated temporary home.
Object.assign(env, {HOME:root, USERPROFILE:root, APPDATA:root, LOCALAPPDATA:root, AI_BRIDGE_HOME:root})
const child = spawn(executable, [], {cwd:root, env, windowsHide:true, stdio:['pipe','pipe','pipe']})
let stdout = '', stderr = ''
child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; if (stdout.length > 65536) child.kill() })
child.stderr.setEncoding('utf8').on('data', chunk => { stderr = (stderr + chunk).slice(-2000) })
const timeout = setTimeout(() => child.kill(), 60000)
try {
  const exit = new Promise((resolveExit, reject) => { child.once('error', reject); child.once('close', (code, signal) => resolveExit({code,signal})) })
  child.stdin.end(JSON.stringify({id:1, method:'ping', args:[]}) + '\n')
  const result = await exit
  assert.deepEqual(result, {code:0,signal:null}, `provider process failed: ${stderr}`)
  const response = JSON.parse(stdout.trim())
  assert.deepEqual(response, {id:1,ok:true,result:{ok:true,service:'parallax-provider-bridge'}})
  console.log('PASS packaged provider JSON-RPC ping; no provider requests')
} finally {
  clearTimeout(timeout)
  child.kill()
  await rm(root, {recursive:true,force:true,maxRetries:5,retryDelay:100})
}
