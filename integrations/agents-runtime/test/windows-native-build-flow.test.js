import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { buildAndPackageWindowsAddon, runNativeBuildCommand } from '../../../scripts/build-agents-runtime-native.mjs'

function fixture(outcomes = [true, true]) {
  const calls = [], files = [], logs = []
  return { calls, files, logs, options: {
    platform: 'win32', log: value => logs.push(value),
    execute: (...args) => { calls.push(args); return outcomes.shift() },
    fileSystem: { mkdirSync: (...args) => files.push(['mkdir', ...args]), copyFileSync: (...args) => files.push(['copy', ...args]) },
  } }
}

test('MSVC builds and packages the selected target without copying a GNU dll', () => {
  const f = fixture()
  assert.equal(buildAndPackageWindowsAddon({ hasMsvc: true, hasGnu: true }, f.options), true)
  assert.equal(f.calls[0][0], 'cargo')
  assert.deepEqual(f.calls[0][1].slice(0, 3), ['build', '--release', '--locked'])
  assert.equal(f.calls[0][1].at(-1), 'x86_64-pc-windows-msvc')
  assert.deepEqual(f.calls[1][1].slice(-4), ['win32-x64', '--rust-target', 'x86_64-pc-windows-msvc', '--replace-existing'])
  assert.equal(f.files.length, 0)
  assert.match(f.logs[0], /MSVC|msvc/)
})

test('GNU builds into a short temporary directory and copies the dll before packaging', () => {
  const f = fixture()
  assert.equal(buildAndPackageWindowsAddon({ hasMsvc: false, hasGnu: true }, f.options), true)
  assert.ok(f.calls[0][2].CARGO_TARGET_DIR)
  assert.equal(f.files[0][0], 'mkdir')
  assert.equal(f.files[1][0], 'copy')
  assert.ok(f.files[1][1].startsWith(f.calls[0][2].CARGO_TARGET_DIR))
  assert.equal(path.basename(f.files[1][2]), 'dz23_workspace_napi.dll')
  assert.equal(f.calls[1][1].at(-2), 'x86_64-pc-windows-gnu')
})

test('failed builds never package, failed packaging propagates, and non-Windows is rejected', () => {
  const failed = fixture([false])
  assert.equal(buildAndPackageWindowsAddon({ hasMsvc: false, hasGnu: true }, failed.options), false)
  assert.equal(failed.calls.length, 1)
  assert.equal(failed.files.length, 0)
  const packaging = fixture([true, false])
  assert.equal(buildAndPackageWindowsAddon({ hasMsvc: true, hasGnu: false }, packaging.options), false)
  assert.throws(() => buildAndPackageWindowsAddon({ hasMsvc: true }, { ...packaging.options, platform: 'linux' }), /Windows only/)
})

test('native command propagates spawn errors and exit status without a shell', () => {
  const saved = process.exitCode
  try {
    assert.throws(() => runNativeBuildCommand('cargo', [], {}, () => ({ error: new Error('spawn failed') })), /spawn failed/)
    assert.equal(runNativeBuildCommand('cargo', [], {}, () => ({ status: 7 })), false)
    assert.equal(process.exitCode, 7)
    assert.equal(runNativeBuildCommand('cargo', [], {}, (_cmd, _args, options) => {
      assert.equal(options.windowsHide, true)
      assert.equal(options.shell, undefined)
      return { status: 0 }
    }), true)
  } finally { process.exitCode = saved }
})
