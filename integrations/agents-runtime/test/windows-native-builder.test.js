import test from 'node:test';
import assert from 'node:assert/strict';
import {selectWindowsRustTarget} from '../../../scripts/build-agents-runtime-native.mjs';

test('Windows native builder preserves MSVC when its compiler and linker are available', () => {
  assert.equal(selectWindowsRustTarget({hasMsvc: true, hasGnu: true}), 'x86_64-pc-windows-msvc');
  assert.equal(selectWindowsRustTarget({requested: 'x86_64-pc-windows-msvc', hasMsvc: true, hasGnu: true}), 'x86_64-pc-windows-msvc');
});

test('Windows native builder falls back to MinGW only when MSVC is unavailable', () => {
  assert.equal(selectWindowsRustTarget({hasMsvc: false, hasGnu: true}), 'x86_64-pc-windows-gnu');
  assert.throws(() => selectWindowsRustTarget({requested: 'x86_64-pc-windows-msvc', hasMsvc: false, hasGnu: true}), /cl\.exe and link\.exe/);
});

test('Windows native builder refuses unknown targets and reports when no toolchain is available', () => {
  assert.throws(() => selectWindowsRustTarget({requested: 'x86_64-pc-windows-arm64', hasMsvc: false, hasGnu: false}), /Unsupported Windows Rust target/);
  assert.throws(() => selectWindowsRustTarget({hasMsvc: false, hasGnu: false}), /No supported Windows C linker/);
});
