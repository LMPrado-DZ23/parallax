import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// Local command-output measurement only. No model or provider is contacted.
const root = fileURLToPath(new URL('../', import.meta.url))
const cases = [
  {name:'routing tests', args:['--test', 'integrations/agents-runtime/test/routing-complexity.test.js'], exit:0},
  {name:'failure propagation', args:['-e', "console.error('RTK_FAILURE_SENTINEL');process.exit(7)"], exit:7},
]
const run = (command, args) => spawnSync(command, args, {cwd:root, encoding:'utf8', timeout:120000, maxBuffer:16*1024*1024, windowsHide:true})
const results = []
for (const item of cases) {
  const raw = run(process.execPath, item.args)
  const filtered = run('rtk', ['test', process.execPath, ...item.args])
  if (raw.error || filtered.error || raw.status !== item.exit || filtered.status !== item.exit) process.exitCode = 1
  const bytes = result => Buffer.byteLength((result.stdout || '') + (result.stderr || ''), 'utf8')
  const failureVisible = item.exit === 0 || /RTK_FAILURE_SENTINEL|(?:exit|fail|error)/i.test((filtered.stdout || '') + (filtered.stderr || ''))
  if (!failureVisible) process.exitCode = 1
  results.push({name:item.name, rawExit:raw.status, filteredExit:filtered.status, rawBytes:bytes(raw), filteredBytes:bytes(filtered),
    failureVisible, ...(raw.error || filtered.error ? {error:String(raw.error || filtered.error)} : {})})
}
console.log(JSON.stringify({scope:'local command output bytes; not billed model tokens', results}, null, 2))
