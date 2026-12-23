import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalReleaseBytes,forbiddenPath,releaseDataContainsSecret,secretDetected,validateReleaseFileSize} from '../scripts/release-check.mjs';
test('publication guard excludes private configuration, state and archive copies',()=>{
  for(const name of ['.env','.env.local','state/journal.jsonl','config/generated/host.json','secrets/key','old.zip','key.pem'])assert.equal(forbiddenPath(name),true);
  for(const name of ['.env.example','src/core.js','docs/ARCHITECTURE.md'])assert.equal(forbiddenPath(name),false);
});
test('secret pattern guard detects synthetic credentials without printing their values',()=>{
  assert.equal(secretDetected('sk-'+'x'.repeat(40)),true);
  assert.equal(secretDetected('hf_'+'y'.repeat(30)),true);
  assert.equal(secretDetected('OPENAI_API_KEY=\n'),false);
});
test('release manifest hashes text identically across CRLF and LF checkouts',()=>{
  assert.deepEqual(canonicalReleaseBytes(Buffer.from('first\r\nsecond\r\n')),Buffer.from('first\nsecond\n'));
  assert.deepEqual(canonicalReleaseBytes(Buffer.from('first\nsecond\n')),Buffer.from('first\nsecond\n'));
  assert.deepEqual(canonicalReleaseBytes(Buffer.from([0xff,13,10,0xfe])),Buffer.from([0xff,10,0xfe]));
});
function peX64DllHeader({machine = 0x8664, characteristics = 0x2000, optionalMagic = 0x20b} = {}) {
  const header = Buffer.alloc(90);
  header[0] = 0x4d;
  header[1] = 0x5a;
  header.writeUInt32LE(64,0x3c);
  header.write('PE\0\0',64,'ascii');
  header.writeUInt16LE(machine,68);
  header.writeUInt16LE(2,84);
  header.writeUInt16LE(characteristics,86);
  header.writeUInt16LE(optionalMagic,88);
  return header;
}
test('release size policy allows only configured native x64 prebuilds above the general file limit',()=>{
  const artifacts = {'win32-x64': {format:'pe'}, 'linux-x64': {format:'elf'}};
  assert.equal(validateReleaseFileSize('native/prebuilds/win32-x64/dz23_workspace_napi.node',22_121_733,peX64DllHeader(),artifacts),true);
  assert.throws(()=>validateReleaseFileSize('native/prebuilds/win32-x64/dz23_workspace_napi.node',32*1024*1024+1,peX64DllHeader(),artifacts),/Native prebuild exceeds/);
  assert.throws(()=>validateReleaseFileSize('docs/large.bin',5_000_001,Buffer.alloc(0),artifacts),/Unexpected large file/);
  assert.throws(()=>validateReleaseFileSize('native/prebuilds/win32-x64/other.node',22_121_733,peX64DllHeader(),artifacts),/Unexpected native prebuild path/);
  assert.throws(()=>validateReleaseFileSize('native/prebuilds/win32-x64/dz23_workspace_napi.node',1,Buffer.alloc(1),artifacts),/invalid PE x64 header/);
  assert.throws(()=>validateReleaseFileSize('native/prebuilds/win32-x64/dz23_workspace_napi.node',22_121_733,peX64DllHeader({machine:0x14c}),artifacts),/invalid PE x64 header/);
});
test('native binary secret scan checks ASCII and UTF-16 strings without flagging arbitrary binary bytes',()=>{
  assert.equal(releaseDataContainsSecret(Buffer.from([0xff,0x00,0xfe,0x01]),true),false);
  assert.equal(releaseDataContainsSecret(Buffer.from('sk-'+'x'.repeat(40),'ascii'),true),true);
  assert.equal(releaseDataContainsSecret(Buffer.from(('hf_'+'y'.repeat(30)).split('').map(char=>[char.charCodeAt(0),0]).flat()),true),true);
  assert.equal(releaseDataContainsSecret(Buffer.concat([Buffer.from([0xff]),Buffer.from(('ghp_'+'z'.repeat(24)).split('').map(char=>[char.charCodeAt(0),0]).flat())]),true),true);
  assert.equal(releaseDataContainsSecret(Buffer.concat([Buffer.from('sk-','ascii'),Buffer.from([0]),Buffer.from('x'.repeat(40),'ascii')]),true),false);
  assert.equal(releaseDataContainsSecret(Buffer.from('sk-'+'x'.repeat(40),'ascii')),true);
});
