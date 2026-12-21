import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifyG00Crosswalk} from '../scripts/verify-g00-v32-v41-crosswalk.mjs';

const root = path.resolve(fileURLToPath(new URL('../', import.meta.url)), '../..');
const evidenceDirectory = path.join(root, 'docs/migration/evidence');
const csvBytes = fs.readFileSync(path.join(evidenceDirectory, 'G00_V32_V41_SEMANTIC_CROSSWALK_MASTER_DRAFT_2026-12-22.csv'));
const guideText = fs.readFileSync(path.join(evidenceDirectory, 'G00_V32_V41_SEMANTIC_CROSSWALK_MASTER_DRAFT_2026-12-22.md'), 'utf8');
const v32Bytes = fs.readFileSync(path.join(root, 'integrations/agents-runtime/docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt'));

test('G00 crosswalk binds the reviewed snapshot and all candidate locators without approving functionality', () => {
  assert.deepEqual(verifyG00Crosswalk({csvBytes, guideText, v32Bytes, evidenceDirectory}), []);
});

test('G00 crosswalk rejects a changed snapshot', () => {
  const changed = Buffer.from(csvBytes.toString('utf8').replace('V32-03-CONTRACT-HOST', 'V32-03-CONTRACT-CHANGED'));
  assert.match(verifyG00Crosswalk({csvBytes: changed, guideText, v32Bytes, evidenceDirectory}).join('\n'), /hash differs/);
});
