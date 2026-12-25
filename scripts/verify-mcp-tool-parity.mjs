import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const sha = value => createHash('sha256').update(value).digest('hex')
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const pointer = key => String(key).replaceAll('~', '~0').replaceAll('/', '~1')

// Schema required lists are sets. Other arrays retain order conservatively.
export function canonical(value, key = '') {
  if (Array.isArray(value)) {
    const items = value.map(item => canonical(item))
    return key === 'required' && items.every(item => typeof item === 'string') ? items.sort() : items
  }
  if (object(value)) return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k], k)]))
  return value
}

export function differences(before, after, at = '', key = '') {
  if (JSON.stringify(canonical(before, key)) === JSON.stringify(canonical(after, key))) return []
  if (object(before) && object(after)) {
    return [...new Set([...Object.keys(before), ...Object.keys(after)])].sort().flatMap(key =>
      differences(before[key], after[key], `${at}/${pointer(key)}`, key))
  }
  return [{ path: at || '/', kind: before === undefined ? 'added' : after === undefined ? 'removed' : 'changed',
    ...(before === undefined ? {} : { before }), ...(after === undefined ? {} : { after }) }]
}

function inventory(tools) {
  if (!Array.isArray(tools)) throw new Error('Tool inventory must be an array')
  const result = new Map()
  for (const tool of tools) {
    if (!tool || typeof tool.name !== 'string' || !tool.name || result.has(tool.name)) throw new Error('Invalid or duplicate tool name')
    result.set(tool.name, tool)
  }
  return result
}

export function compareTools(source, destination, sourcePolicies, destinationPolicies) {
  const a = inventory(source), b = inventory(destination)
  const policyCompared = sourcePolicies !== undefined && destinationPolicies !== undefined
  const names = [...new Set([...a.keys(), ...b.keys()])].sort()
  const rows = names.map(name => {
    if (!a.has(name)) return { name, state: 'DESTINATION_ONLY' }
    if (!b.has(name)) return { name, state: 'SOURCE_ONLY' }
    const fields = ['inputSchema', 'outputSchema', 'annotations']
    const changes = fields.flatMap(field => differences(a.get(name)[field], b.get(name)[field], `/${field}`))
    const policyChanges = policyCompared ? differences(sourcePolicies[name], destinationPolicies[name], '/policy') : []
    return { name, state: changes.length || policyChanges.length ? 'REVIEW_DIFFERENCE' : 'SCHEMA_EQUAL', changes, policyChanges }
  })
  return { sourceCount: a.size, destinationCount: b.size, policyCompared, rows }
}

async function loadModule(file) { return import(pathToFileURL(file).href) }

async function publicCatalog() {
  const { createServer } = await import('vite')
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
  const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js')
  const directory = await mkdtemp(path.join(tmpdir(), 'parallax-mcp-parity-'))
  let vite, app, client
  try {
    vite = await createServer({ root, configFile: false, logLevel: 'silent',
      optimizeDeps: { noDiscovery: true, include: [] }, ssr: { optimizeDeps: { noDiscovery: true, include: [] } },
      define: { __APP_VERSION__: JSON.stringify('local-parity') },
      server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom' })
    const { createParallaxServer } = await vite.ssrLoadModule('/src/mcp/server.ts')
    const deny = async () => { throw new Error('External operations disabled during inventory') }
    app = createParallaxServer({ env: {}, dataDir: directory, fetch: deny, openUrl: deny })
    client = new Client({ name: 'local-parity-inventory', version: '1.0.0' })
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    await app.server.connect(serverTransport)
    await client.connect(clientTransport)
    const tools = []
    let cursor
    do {
      const page = await client.listTools(cursor ? { cursor } : {})
      tools.push(...page.tools)
      cursor = page.nextCursor
    } while (cursor)
    return tools
  } finally {
    await client?.close()
    await app?.close()
    await vite?.close()
    await rm(directory, { recursive: true, force: true })
  }
}

export async function inspectParity(sourceRoot, includePublic = true) {
  const destRoot = path.join(root, 'integrations', 'agents-runtime')
  const [source, dest, sourceConstants, destConstants, sourcePolicy, destPolicy] = await Promise.all([
    loadModule(path.join(sourceRoot, 'src/mcp.js')), loadModule(path.join(destRoot, 'src/mcp.js')),
    loadModule(path.join(sourceRoot, 'src/constants.js')), loadModule(path.join(destRoot, 'src/constants.js')),
    loadModule(path.join(sourceRoot, 'src/tools.js')), loadModule(path.join(destRoot, 'src/tools.js')),
  ])
  if (!object(sourcePolicy.TOOL_POLICIES) || !object(destPolicy.TOOL_POLICIES)) throw new Error('Tool policy inventory unavailable')
  const original = source.toolDefinitions(), integrated = dest.toolDefinitions()
  const runtime = compareTools(original, integrated, sourcePolicy.TOOL_POLICIES, destPolicy.TOOL_POLICIES)
  let publicMcp = null
  if (includePublic) {
    const publicTools = await publicCatalog()
    // Exact names only. No inferred aliases or behavioral equivalence.
    publicMcp = compareTools(original, publicTools)
  }
  const files = ['src/mcp.js', 'src/tools.js', 'src/constants.js']
  const hashes = {}
  for (const file of files) hashes[file] = { source: sha(await readFile(path.join(sourceRoot, file))), destination: sha(await readFile(path.join(destRoot, file))) }
  const supportingHashes = {
    destinationToolPolicy: sha(await readFile(path.join(destRoot, 'src/tool-policy.js'))),
    publicServer: sha(await readFile(path.join(root, 'src/mcp/server.ts'))),
  }
  return { schema: 'dz23.d01-u16.mcp-inventory/v1', homologation: false,
    scope: 'In-process tool definitions and public MCP tools/list; behavior and client continuity unverified',
    protocols: { source: sourceConstants.SUPPORTED_PROTOCOL_VERSIONS, destination: destConstants.SUPPORTED_PROTOCOL_VERSIONS },
    hashes, supportingHashes, runtime, publicMcp }
}

async function main() {
  const args = process.argv.slice(2)
  let source = path.resolve(root, '..', 'dz23-source-v41'), includePublic = true, strict = false
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--source' && args[i + 1]) source = path.resolve(args[++i])
    else if (args[i] === '--runtime-only') includePublic = false
    else if (args[i] === '--strict') strict = true
    else throw new Error(`Unknown or incomplete option: ${args[i]}`)
  }
  const report = await inspectParity(source, includePublic)
  process.stdout.write(JSON.stringify(report, null, 2) + '\n')
  if (strict && [report.runtime, report.publicMcp].filter(Boolean).some(part => part.rows.some(row => row.state !== 'SCHEMA_EQUAL'))) process.exitCode = 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exitCode = 2 })
}
