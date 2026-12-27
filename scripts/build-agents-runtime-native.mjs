import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { createHash } from 'node:crypto'
import os from 'node:os'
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

export function runNativeBuildCommand(command, args, env = process.env, spawn = spawnSync) {
  const result = spawn(command, args, { cwd: root, env, stdio: 'inherit', windowsHide: true })
  if (result.error) throw result.error
  if (result.status !== 0) process.exitCode = result.status ?? 1
  return result.status === 0
}

export function buildAndPackageWindowsAddon({ requested = process.env.PARALLAX_WINDOWS_RUST_TARGET,
  hasMsvc = commandAvailable('cl.exe') && commandAvailable('link.exe'),
  hasGnu = commandAvailable('x86_64-w64-mingw32-gcc.exe') } = {},
  { platform = process.platform, execute = runNativeBuildCommand, fileSystem = fs, log = console.log } = {}) {
  if (platform !== 'win32') throw new Error('The integrated native addon builder currently targets Windows only')
  const rustTarget = selectWindowsRustTarget({ requested, hasMsvc, hasGnu })
  log(`NATIVE_BUILD_TOOLCHAIN=${rustTarget}`)
  let cargoEnv = process.env
  if (rustTarget === GNU_TARGET) {
    const key = createHash('sha256').update(root).digest('hex').slice(0, 12)
    const targetDir = path.join(os.tmpdir(), `parallax-cargo-${key}`)
    cargoEnv = {...process.env, CARGO_TARGET_DIR: targetDir}
    log('NATIVE_BUILD_TARGET_DIR=short-temporary-path')
  }
  if (!execute('cargo', ['build', '--release', '--locked', '--manifest-path', cargoManifest, '--target', rustTarget], cargoEnv)) return false
  if (rustTarget === GNU_TARGET) {
    const filename = 'dz23_workspace_napi.dll'
    const source = path.join(cargoEnv.CARGO_TARGET_DIR, rustTarget, 'release', filename)
    const destination = path.join(root, 'integrations/agents-runtime/native/workspace-napi/target', rustTarget, 'release', filename)
    fileSystem.mkdirSync(path.dirname(destination), {recursive: true})
    fileSystem.copyFileSync(source, destination)
  }
  return execute(process.execPath, [packager, '--target', 'win32-x64', '--rust-target', rustTarget, '--replace-existing'])
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    if (!buildAndPackageWindowsAddon()) process.exitCode ||= 1
  } catch (error) {
    console.error(`NATIVE_BUILD=FAIL ${error instanceof Error ? error.message : 'unknown build failure'}`)
    process.exitCode = 1
  }
}
