#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
export const V32_SOURCE_SHA256 = 'AA9AD159E37E7386975ACDD4913264D5F21128EB8CC64D4F50162A7A67874C2F';
const expectedIds = Array.from({length: 16}, (_, index) => String(index + 1).padStart(2, '0'));

function sha256(value) { return createHash('sha256').update(value).digest('hex'); }

export function verifyV32MasterIndex({sourceBytes, indexText} = {}) {
  const problems = [];
  if (!Buffer.isBuffer(sourceBytes) || typeof indexText !== 'string') return ['sourceBytes and indexText are required'];
  if (sha256(sourceBytes).toUpperCase() !== V32_SOURCE_SHA256) problems.push('V3.2 source file hash does not match the indexed snapshot');
  const source = sourceBytes.toString('utf8');
  const headings = [...source.matchAll(/^(0[1-9]|1[0-6])\. [^\r\n]+/gm)];
  const observedIds = headings.map(match => match[1]);
  if (observedIds.length !== 16 || observedIds.some((id, index) => id !== expectedIds[index])) {
    problems.push('V3.2 source does not contain exactly one ordered heading for each clause 01–16');
    return problems;
  }
  const rows = [...indexText.matchAll(/^\| §(\d{2}) \| L(\d+)(?:–\d+)? \/ `([a-f0-9]{64})` \|/gm)];
  const rowIds = rows.map(match => match[1]);
  if (rowIds.length !== 16 || rowIds.some((id, index) => id !== expectedIds[index])) {
    problems.push('master index must contain exactly one ordered source-hash row for every clause 01–16');
    return problems;
  }
  for (let index = 0; index < headings.length; index++) {
    const heading = headings[index];
    const next = headings[index + 1];
    const end = next ? next.index : source.length;
    const clause = source.slice(heading.index, end).replace(/[\s\uFEFF]+$/u, '');
    const clauseHash = sha256(clause);
    const line = source.slice(0, heading.index).split('\n').length;
    const row = rows[index];
    if (Number(row[2]) !== line) problems.push(`§${heading[1]} source line mismatch: expected ${line}, indexed ${row[2]}`);
    if (row[3] !== clauseHash) problems.push(`§${heading[1]} clause hash mismatch`);
  }
  return problems;
}

export function checkV32MasterIndex(base = root) {
  const sourceBytes = fs.readFileSync(path.join(base, 'docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt'));
  const indexText = fs.readFileSync(path.join(base, 'docs/G00_V32_MASTER_CLAUSE_INDEX_DRAFT.md'), 'utf8');
  const problems = verifyV32MasterIndex({sourceBytes, indexText});
  if (problems.length) throw new Error(problems.join('\n'));
  return {clauses: 16, sourceSha256: V32_SOURCE_SHA256};
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const result = checkV32MasterIndex();
    console.log(`G00_V32_MASTER_INDEX=PASS clauses=${result.clauses} source_sha256=${result.sourceSha256}`);
  } catch (error) {
    console.error(`G00_V32_MASTER_INDEX=FAIL ${error.message}`);
    process.exitCode = 1;
  }
}
