import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
const cargoManifest = path.join(root, 'integrations/agents-runtime/native/workspace-napi/Cargo.toml')
const packager = path.join(root, 'integrations/agents-runtime/scripts/package-native-addon.mjs')
const MSVC_TARGET = 'x86_64-pc-windows-msvc'
const GNU_TARGET = 'x86_64-pc-windows-gnu'

export function selectWindowsRustTarget({ requested, hasMsvc, hasGnu }) {
  if (requested !== undefined) {
    if (![MSVC_TARGET, GNU_TARGET].includes(requested)) {
      throw new Error(`Unsupported Windows Rust target: ${requested}`)
    }
    if (requested === MSVC_TARGET && !hasMsvc) {
      throw new Error('MSVC target was requested but both cl.exe and link.exe must be available')
    }
    if (requested === GNU_TARGET && !hasGnu) {
      throw new Error('GNU target was requested but x86_64-w64-mingw32-gcc.exe is unavailable')
    }
    return requested
  }
  if (hasMsvc) return MSVC_TARGET
  if (hasGnu) return GNU_TARGET
  throw new Error('No supported Windows C linker found; install Visual C++ Build Tools or MinGW-w64')
}

function commandAvailable(command) {
  const result = spawnSync('where.exe', [command], { stdio: 'ignore', windowsHide: true })
  return !result.error && result.status === 0
}

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', windowsHide: true })
  if (result.error) throw result.error
  if (result.status !== 0) process.exitCode = result.status ?? 1
  return result.status === 0
}

export function buildAndPackageWindowsAddon({ requested = process.env.PARALLAX_WINDOWS_RUST_TARGET,
  hasMsvc = commandAvailable('cl.exe') && commandAvailable('link.exe'),
  hasGnu = commandAvailable('x86_64-w64-mingw32-gcc.exe') } = {}) {
  if (process.platform !== 'win32') throw new Error('The integrated native addon builder currently targets Windows only')
  const rustTarget = selectWindowsRustTarget({ requested, hasMsvc, hasGnu })
  console.log(`NATIVE_BUILD_TOOLCHAIN=${rustTarget}`)
  if (!run('cargo', ['build', '--locked', '--manifest-path', cargoManifest, '--target', rustTarget])) return false
  return run(process.execPath, [packager, '--target', 'win32-x64', '--rust-target', rustTarget, '--replace-existing'])
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    if (!buildAndPackageWindowsAddon()) process.exitCode ||= 1
  } catch (error) {
    console.error(`NATIVE_BUILD=FAIL ${error instanceof Error ? error.message : 'unknown build failure'}`)
    process.exitCode = 1
  }
}
