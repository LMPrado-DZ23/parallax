// Inspect the actual esbuild input graph without modifying the installed plugin.
import {build} from 'esbuild'
import {createHash} from 'node:crypto'
import {readFile, writeFile} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {PLUGIN_BUNDLE, pluginBuildOptions} from './plugin-options.mjs'

const output = process.argv[2]
if (!output) throw new Error('Provide an output JSON path')
const result = await build({...pluginBuildOptions, write:false, metafile:true})
const generated = result.outputFiles.find(file => resolve(file.path) === resolve(PLUGIN_BUNDLE))
if (!generated) throw new Error('Plugin output missing')
const installed = await readFile(PLUGIN_BUNDLE)
if (!installed.equals(Buffer.from(generated.contents))) throw new Error('Versioned plugin bundle is stale')
const packages = new Map()
for (const input of Object.keys(result.metafile.inputs)) {
  const parts = input.split(/[\\/]/)
  const index = parts.lastIndexOf('node_modules')
  if (index < 0 || !parts[index + 1]) continue
  const end = index + (parts[index + 1].startsWith('@') ? 3 : 2)
  const location = parts.slice(0, end).join('/')
  if (packages.has(location)) continue
  const pkg = JSON.parse(await readFile(join(location, 'package.json'), 'utf8'))
  packages.set(location, {name:pkg.name, version:pkg.version, license:pkg.license ?? null, location})
}
const inventory = {schema:'parallax.plugin-bundle-inventory/v1', artifact:PLUGIN_BUNDLE,
  sha256:createHash('sha256').update(installed).digest('hex'),
  packages:[...packages.values()].sort((a,b)=>a.location.localeCompare(b.location))}
await writeFile(output, JSON.stringify(inventory, null, 2) + '\n')
console.log(`Verified plugin bundle with ${inventory.packages.length} bundled package locations`)
