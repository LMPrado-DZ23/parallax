#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath, pathToFileURL} from 'node:url';

const runtimeRoot = fileURLToPath(new URL('../', import.meta.url));
const root = path.resolve(runtimeRoot, '../..');
const CSV_RELATIVE = 'docs/migration/evidence/G00_V32_V41_SEMANTIC_CROSSWALK_MASTER_DRAFT_2026-12-22.csv';
const GUIDE_RELATIVE = 'docs/migration/evidence/G00_V32_V41_SEMANTIC_CROSSWALK_MASTER_DRAFT_2026-12-22.md';
const V32_RELATIVE = 'integrations/agents-runtime/docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt';
export const CROSSWALK_SHA256 = 'D468A97A716A73FE675312C4ACB3F803612741166170DF1094EDD41EF7AEB1B8';
export const V32_SHA256 = 'AA9AD159E37E7386975ACDD4913264D5F21128EB8CC64D4F50162A7A67874C2F';
const REQUIRED_HEADERS = [
  'source_doc', 'source_sha256', 'source_section', 'source_locator', 'candidate_id',
  'v41_rows_candidate_relation', 'semantic_relation', 'documentary_overlap',
  'residual_not_covered', 'functional_evidence_state', 'canonical_link_state',
];

function sha256(bytes) { return createHash('sha256').update(bytes).digest('hex').toUpperCase(); }

function parseSemicolonCsv(text) {
  const records = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') { field += '"'; index++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && field.length === 0) quoted = true;
    else if (char === ';') { row.push(field); field = ''; }
    else if (char === '\n') { row.push(field.replace(/\r$/u, '')); records.push(row); row = []; field = ''; }
    else field += char;
  }
  if (quoted) throw new Error('CSV contains an unterminated quoted field');
  if (field.length || row.length) { row.push(field.replace(/\r$/u, '')); records.push(row); }
  return records.filter(record => !(record.length === 1 && record[0] === ''));
}

export function verifyG00Crosswalk({csvBytes, guideText, v32Bytes, evidenceDirectory} = {}) {
  const problems = [];
  if (!Buffer.isBuffer(csvBytes) || typeof guideText !== 'string' || !Buffer.isBuffer(v32Bytes) || typeof evidenceDirectory !== 'string') {
    return ['csvBytes, guideText, v32Bytes and evidenceDirectory are required'];
  }
  if (sha256(csvBytes) !== CROSSWALK_SHA256) problems.push('crosswalk CSV hash differs from the frozen reviewed snapshot');
  if (sha256(v32Bytes) !== V32_SHA256) problems.push('integrated V3.2 source hash differs from the frozen source');
  if (!guideText.includes(CROSSWALK_SHA256)) problems.push('guide does not record the reviewed crosswalk CSV hash');
  if (!guideText.includes(V32_SHA256)) problems.push('guide does not record the integrated V3.2 source hash');

  let records;
  try { records = parseSemicolonCsv(csvBytes.toString('utf8')); }
  catch (error) { return [...problems, `cannot parse crosswalk CSV: ${error.message}`]; }
  const [headers, ...values] = records;
  if (!headers || REQUIRED_HEADERS.some((header, index) => headers[index] !== header) || headers.length !== REQUIRED_HEADERS.length) {
    return [...problems, 'crosswalk CSV header does not match the expected schema'];
  }
  if (values.length !== 144) problems.push(`expected 144 candidate rows, observed ${values.length}`);
  const rows = values.map(fields => Object.fromEntries(headers.map((header, index) => [header, fields[index] ?? ''])));
  const ids = rows.map(row => row.candidate_id);
  if (ids.some(id => !id) || new Set(ids).size !== ids.length) problems.push('candidate IDs must be nonempty and unique');
  const counts = rows.reduce((result, row) => {
    result.relations[row.semantic_relation] = (result.relations[row.semantic_relation] ?? 0) + 1;
    result.functional[row.functional_evidence_state] = (result.functional[row.functional_evidence_state] ?? 0) + 1;
    result.links[row.canonical_link_state] = (result.links[row.canonical_link_state] ?? 0) + 1;
    return result;
  }, {relations: {}, functional: {}, links: {}});
  for (const [value, count] of [['TEXTUALLY_COVERED', 26], ['PARTIAL', 117], ['ABSENT', 1]]) {
    if (counts.relations[value] !== count) problems.push(`expected ${count} ${value} rows, observed ${counts.relations[value] ?? 0}`);
  }
  if (counts.functional.NOT_VERIFIED !== 144) problems.push('all 144 candidate rows must remain NOT_VERIFIED');
  if (counts.links.NOT_LINKED_G00 !== 144) problems.push('all 144 candidate rows must remain NOT_LINKED_G00');

  for (const row of rows) {
    if (row.source_sha256 !== V32_SHA256) problems.push(`${row.candidate_id}: integrated source hash mismatch`);
    if (!row.v41_rows_candidate_relation || !row.documentary_overlap || !row.residual_not_covered) {
      problems.push(`${row.candidate_id}: required documentary fields are blank`);
    }
    const match = /^([^:]+):(\d+)$/u.exec(row.source_locator);
    if (!match) { problems.push(`${row.candidate_id}: malformed source locator`); continue; }
    const sourcePath = path.resolve(evidenceDirectory, match[1]);
    if (path.dirname(sourcePath) !== path.resolve(evidenceDirectory)) { problems.push(`${row.candidate_id}: source locator escapes evidence directory`); continue; }
    if (!fs.existsSync(sourcePath)) { problems.push(`${row.candidate_id}: source draft does not exist`); continue; }
    const sourceLines = fs.readFileSync(sourcePath, 'utf8').split(/\r?\n/u);
    const line = sourceLines[Number(match[2]) - 1];
    if (!line || !line.includes(row.candidate_id)) problems.push(`${row.candidate_id}: locator line does not contain candidate ID`);
  }
  return problems;
}

export function checkG00Crosswalk(base = root) {
  const evidenceDirectory = path.join(base, 'docs/migration/evidence');
  const csvBytes = fs.readFileSync(path.join(base, CSV_RELATIVE));
  const guideText = fs.readFileSync(path.join(base, GUIDE_RELATIVE), 'utf8');
  const v32Bytes = fs.readFileSync(path.join(base, V32_RELATIVE));
  const problems = verifyG00Crosswalk({csvBytes, guideText, v32Bytes, evidenceDirectory});
  if (problems.length) throw new Error(problems.join('\n'));
  return {candidates: 144, relations: {TEXTUALLY_COVERED: 26, PARTIAL: 117, ABSENT: 1}, functionalEvidence: 'NOT_VERIFIED', canonicalLinks: 'NOT_LINKED_G00'};
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const result = checkG00Crosswalk();
    console.log(`G00_V32_V41_CROSSWALK=PASS candidates=${result.candidates} covered=${result.relations.TEXTUALLY_COVERED} partial=${result.relations.PARTIAL} absent=${result.relations.ABSENT} functional=${result.functionalEvidence} links=${result.canonicalLinks}`);
  } catch (error) {
    console.error(`G00_V32_V41_CROSSWALK=FAIL ${error.message}`);
    process.exitCode = 1;
  }
}
