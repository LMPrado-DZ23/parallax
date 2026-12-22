import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {Readable, Writable} from 'node:stream';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifyAcpProfileForCli, runProfileVerifierCli} from '../src/profile-verifier-cli.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'src', 'profile-verifier-cli.js');

function capture() {
  let text = '';
  const stdout = new Writable({write(chunk, _encoding, callback) { text += chunk.toString(); callback(); }});
  return {stdout, text: () => text};
}

test('maps verified and ordinary rejected profiles to bounded status only', async () => {
  const accepted = await verifyAcpProfileForCli({id:'safe'}, async () => true);
  const rejected = await verifyAcpProfileForCli({id:'safe'}, async () => false);
  assert.deepEqual(accepted, {verified:true, cleanupConfirmed:true});
  assert.deepEqual(rejected, {verified:false, cleanupConfirmed:true});
});

test('preserves unknown cleanup outcome without exposing internal error text', async () => {
  const result = await verifyAcpProfileForCli({}, async () => { throw Object.assign(new Error('token=PRIVATE'), {code:'docker_acp_profile_cleanup_unconfirmed'}); });
  assert.deepEqual(result, {verified:false, cleanupConfirmed:false});
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
});

test('rejects oversized stdin without calling the verifier or echoing its contents', async () => {
  let called = false;
  const {stdout, text} = capture();
  const result = await runProfileVerifierCli({stdin:Readable.from([Buffer.alloc(256 * 1024 + 1, 0x41)]), stdout,
    verifyProfile: async () => { called = true; return true; }});
  assert.deepEqual(result, {verified:false, cleanupConfirmed:true});
  assert.equal(called, false);
  assert.equal(text(), '{"verified":false,"cleanupConfirmed":true}\n');
});

test('standalone CLI rejects invalid profile before Docker and emits no internal detail', async () => {
  const child = spawn(process.execPath, [cli], {cwd:root, shell:false, windowsHide:true, stdio:['pipe','pipe','ignore']});
  let stdout = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => { stdout += chunk; });
  const exit = new Promise(resolve => child.once('close', (code, signal) => resolve({code, signal})));
  child.stdin.end(JSON.stringify({secret:'DO_NOT_ECHO'}));
  const ended = await exit;
  assert.deepEqual(ended, {code:1, signal:null});
  assert.equal(stdout, '{"verified":false,"cleanupConfirmed":true}\n');
  assert.equal(stdout.includes('DO_NOT_ECHO'), false);
});
