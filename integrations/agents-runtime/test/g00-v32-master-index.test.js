import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {verifyV32MasterIndex} from '../scripts/verify-g00-v32-master-index.mjs';

const sourceBytes = fs.readFileSync(new URL('../docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt', import.meta.url));
const indexText = fs.readFileSync(new URL('../docs/G00_V32_MASTER_CLAUSE_INDEX_DRAFT.md', import.meta.url), 'utf8');

test('V3.2 master index binds all 16 ordered clauses to exact source line and hash', () => {
  assert.deepEqual(verifyV32MasterIndex({sourceBytes, indexText}), []);
});

test('V3.2 master index rejects an omitted clause row', () => {
  const missing = indexText.replace(/^\| §08 .*\r?\n/m, '');
  assert.match(verifyV32MasterIndex({sourceBytes, indexText: missing}).join('\n'), /exactly one ordered source-hash row/);
});

test('V3.2 master index rejects a changed clause hash and a different source snapshot', () => {
  const changedHash = indexText.replace('92cafa32584d3f3e17a2a2fc63f0c66dba26d504739164fed094e298d3ee95e8', '02cafa32584d3f3e17a2a2fc63f0c66dba26d504739164fed094e298d3ee95e8');
  assert.match(verifyV32MasterIndex({sourceBytes, indexText: changedHash}).join('\n'), /§01 clause hash mismatch/);
  const changedSource = Buffer.from(sourceBytes.toString('utf8').replace('01. MISSÃO E PRECEDÊNCIA', '01. MISSÃO ALTERADA'));
  assert.match(verifyV32MasterIndex({sourceBytes: changedSource, indexText}).join('\n'), /source file hash does not match/);
});
