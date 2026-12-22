import { build } from 'esbuild'
import { cp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { builtinModules } from 'node:module'
import { dirname, join, resolve, sep } from 'node:path'

const projectRoot = process.cwd()
const sourceRoot = resolve(projectRoot, 'integrations/agents-runtime')
const distRoot = resolve(projectRoot, 'dist')
const outputRoot = resolve(distRoot, 'dz23-runtime')
const stagingRoot = resolve(distRoot, `.dz23-runtime-staging-${process.pid}`)
const backupRoot = resolve(distRoot, `.dz23-runtime-backup-${process.pid}`)
if (dirname(outputRoot) !== distRoot || !outputRoot.startsWith(`${distRoot}${sep}`)) {
  throw new Error('Refusing to build the DZ23 runtime outside dist/dz23-runtime')
}
if (dirname(stagingRoot) !== distRoot || dirname(backupRoot) !== distRoot) {
  throw new Error('Refusing to stage the DZ23 runtime outside dist')
}

await rm(stagingRoot, { recursive: true, force: true })
await rm(backupRoot, { recursive: true, force: true })
await mkdir(join(stagingRoot, 'src'), { recursive: true })
const bundled = await build({
  entryPoints: {
    index: join(sourceRoot, 'src/index.js'),
    'profile-verifier-cli': join(sourceRoot, 'src/profile-verifier-cli.js'),
  },
  outdir: join(stagingRoot, 'src'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: [...builtinModules, ...builtinModules.map((name) => `node:${name}`)],
  metafile: true,
  sourcemap: false,
  logLevel: 'info',
})

await cp(join(sourceRoot, 'package.json'), join(stagingRoot, 'package.json'))
const prebuilds = join(sourceRoot, 'native/prebuilds')
try { await cp(prebuilds, join(stagingRoot, 'native/prebuilds'), { recursive: true }) } catch (error) {
  if (error?.code !== 'ENOENT') throw error
}

const packages = new Map()
for (const input of Object.keys(bundled.metafile.inputs)) {
  const parts = input.split(/[\\/]/)
  const at = parts.lastIndexOf('node_modules')
  if (at < 0) continue
  const packageParts = parts.slice(at + 1, at + (parts[at + 1]?.startsWith('@') ? 3 : 2))
  const packageDir = resolve(projectRoot, ...parts.slice(0, at + 1 + packageParts.length))
  if (packages.has(packageDir)) continue
  const pkg = JSON.parse(await readFile(join(packageDir, 'package.json'), 'utf8'))
  const licenseFile = (await readdir(packageDir)).sort().find((name) => /^(licen[cs]e|copying)(\.|$)/i.test(name))
  packages.set(packageDir, {
    name: pkg.name,
    version: pkg.version,
    license: typeof pkg.license === 'string' ? pkg.license : (pkg.license?.type ?? 'see text'),
    text: licenseFile ? (await readFile(join(packageDir, licenseFile), 'utf8')).trim() : `No license file; package.json says: ${pkg.license ?? 'unknown'}`,
  })
}
const rule = '='.repeat(72)
const notices = [...packages.values()]
  .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
  .map((pkg) => `${rule}\n${pkg.name} ${pkg.version} (${pkg.license})\n${rule}\n\n${pkg.text.replace(/\r\n/g, '\n')}\n`)
await writeFile(join(stagingRoot, 'THIRD_PARTY_LICENSES.txt'), `DZ23 runtime bundle contains code from these packages:\n\n${notices.join('\n')}`)

let hadPreviousBuild = false
try {
  await stat(outputRoot)
  hadPreviousBuild = true
  await rename(outputRoot, backupRoot)
} catch (error) {
  if (error?.code !== 'ENOENT') throw error
}
try {
  await rename(stagingRoot, outputRoot)
} catch (error) {
  if (hadPreviousBuild) await rename(backupRoot, outputRoot)
  throw error
}
await rm(backupRoot, { recursive: true, force: true })
console.log(`Built dist/dz23-runtime/src/index.js from integrations/agents-runtime with ${packages.size} third-party package notices`)
