import test from 'node:test';
import assert from 'node:assert/strict';
import {checkIndependentAuditBinding, checkRemainingCandidateCrosswalk, checkRemainingCandidateSourceFields} from '../scripts/verify-g00-atomization-parity.mjs';

function sourceIds() {
  return [
    ...Array.from({length: 32}, (_, i) => `V31:P:U09:${String(i + 1).padStart(2, '0')}`),
    ...Array.from({length: 29}, (_, i) => `V31:P:U10:${String(i + 1).padStart(2, '0')}`),
    ...Array.from({length: 25}, (_, i) => `V31:P:U12:${String(i + 1).padStart(2, '0')}`),
  ];
}

function crosswalk(ids) {
  return ids.map(id => `| ${id} | candidate |`).join('\n');
}

const fidelityHeader = ['Candidate ID', 'Linha no inventário de átomos', 'Origem/candidato', 'Cláusula-fonte conferida', 'Citação composta original do JSON', 'Excerto da obrigação candidata', 'Natureza analítica provisória', 'Relação temática V3.2', 'Link do pai declarado (só rastreabilidade)', 'Recomendação-fonte', 'Justificativa original do JSON', 'Justificativa-fonte e leitura do crosswalk', 'Links de duplicate brutos', 'Grupos de overlap citados', 'Fraqueza do aceite', 'Ambiguidade registrada', 'Decisão atual', 'Próxima checagem necessária'];

function fidelityFixture(overrides = {}) {
  const record = {id: 'V31:P:U09:01', source_clause: 'Plan U09', recommended_disposition: 'DISTINCT_REQUIREMENT', reason: 'Keep separate', duplicate_links: ['U09:02'], potential_overlap_with_requirement_groups: ['G08'], ...overrides};
  const cells = [record.id, '186', 'candidate', record.source_clause, record.source_clause, 'excerpt', 'OUTCOME_CANDIDATE', 'related', 'G08', record.recommended_disposition,
    JSON.stringify(record.reason), 'analysis', JSON.stringify(record.duplicate_links), JSON.stringify(record.potential_overlap_with_requirement_groups), 'weakness', 'ambiguity', 'NOT_VERIFIED', 'next check'];
  return {record, markdown: [`| ${fidelityHeader.join(' | ')} |`, `| ${cells.join(' | ')} |`].join('\n')};
}

test('G00 remaining-candidates crosswalk accepts each source ID exactly once', () => {
  const result = checkRemainingCandidateCrosswalk(sourceIds(), crosswalk(sourceIds()));
  assert.deepEqual(result.issues, []);
  assert.equal(result.rows, 86);
  assert.equal(result.uniqueIds, 86);
});

test('G00 remaining-candidates crosswalk reports missing source IDs', () => {
  const ids = sourceIds();
  const result = checkRemainingCandidateCrosswalk(ids, crosswalk(ids.slice(1)));
  assert.equal(result.missing[0], ids[0]);
  assert.ok(result.issues.some(issue => issue.includes('missing source IDs')));
});

test('G00 remaining-candidates crosswalk rejects unexpected IDs', () => {
  const ids = sourceIds();
  ids[0] = 'V31:P:U09:99';
  const result = checkRemainingCandidateCrosswalk(sourceIds(), crosswalk(ids));
  assert.deepEqual(result.unexpected, ['V31:P:U09:99']);
  assert.ok(result.issues.some(issue => issue.includes('unexpected IDs')));
});

test('G00 remaining-candidates crosswalk rejects duplicate rows', () => {
  const ids = sourceIds();
  const result = checkRemainingCandidateCrosswalk(sourceIds(), crosswalk([...ids, ids[0]]));
  assert.deepEqual(result.duplicates, [ids[0]]);
  assert.ok(result.issues.some(issue => issue.includes('duplicate IDs')));
});

test('G00 source-fidelity check accepts exact raw JSON fields', () => {
  const {record, markdown} = fidelityFixture();
  const result = checkRemainingCandidateSourceFields([record], markdown);
  assert.deepEqual(result.issues, []);
  assert.equal(result.sourceRows, 1);
  assert.equal(result.crosswalkRows, 1);
});

test('G00 source-fidelity check detects altered source reason, recommendation and duplicate links', () => {
  const {record, markdown} = fidelityFixture();
  const altered = markdown.replace('"Keep separate"', '"weakened reason"').replace('DISTINCT_REQUIREMENT', 'SUBCHECK').replace('["U09:02"]', '["invented link"]');
  const result = checkRemainingCandidateSourceFields([record], altered);
  assert.ok(result.issues.some(issue => issue.includes('raw reason differs')));
  assert.ok(result.issues.some(issue => issue.includes('recommendation differs')));
  assert.ok(result.issues.some(issue => issue.includes('duplicate_links differs')));
});

test('G00 independent audit binding accepts exact grouped decisions and expanded candidate records', () => {
  const raw = {candidate_rows: 2, candidates_approved: false, implementation_verified: false, denominator_changed: false,
    decisions: [{id_prefix: 'V31:P:G03:', ids: [1, 2], decision_by_id: {'1-2': 'retain_distinct'}, reason: {'1-2': 'Independent reason'}}]};
  const main = {audit_independent_sha256: 'raw-sha', candidates: [
    {id: 'V31:P:G03:01', recommended_disposition: 'DISTINCT_REQUIREMENT', reason: 'Independent reason'},
    {id: 'V31:P:G03:02', recommended_disposition: 'DISTINCT_REQUIREMENT', reason: 'Independent reason'}
  ]};
  const result = checkIndependentAuditBinding(main, raw, 'raw-sha', 'raw-sha');
  assert.deepEqual(result.issues, []);
  assert.equal(result.sourceCandidateCount, 2);
});

test('G00 independent audit binding rejects changed source hash, disposition, reason and denominator claims', () => {
  const raw = {candidate_rows: 1, candidates_approved: true, implementation_verified: false, denominator_changed: false,
    decisions: [{id_prefix: 'V31:P:G03:', ids: [1], decision_by_id: {'1': 'retain_distinct'}, reason: {'1': 'Independent reason'}}]};
  const main = {audit_independent_sha256: 'wrong-sha', candidates: [
    {id: 'V31:P:G03:01', recommended_disposition: 'CONSTRAINT', reason: 'Changed reason'}
  ]};
  const result = checkIndependentAuditBinding(main, raw, 'actual-sha', 'frozen-sha');
  assert.ok(result.issues.some(issue => issue.includes('frozen source hash')));
  assert.ok(result.issues.some(issue => issue.includes('exact independent raw audit bytes')));
  assert.ok(result.issues.some(issue => issue.includes('must remain explicitly unapproved')));
  assert.ok(result.issues.some(issue => issue.includes('expanded disposition differs')));
  assert.ok(result.issues.some(issue => issue.includes('expanded reason differs')));
});

test('G00 independent audit binding rejects duplicate IDs and missing raw reasons', () => {
  const raw = {candidate_rows: 1, candidates_approved: false, implementation_verified: false, denominator_changed: false,
    decisions: [{id_prefix: 'V31:P:G03:', ids: [1], decision_by_id: {'1': 'retain_distinct'}, reason: {}}]};
  const candidate = {id: 'V31:P:G03:01', recommended_disposition: 'DISTINCT_REQUIREMENT'};
  const main = {audit_independent_sha256: 'raw-sha', candidates: [candidate, candidate]};
  const result = checkIndependentAuditBinding(main, raw, 'raw-sha', 'raw-sha');
  assert.ok(result.issues.some(issue => issue.includes('duplicate candidate IDs')));
  assert.ok(result.issues.some(issue => issue.includes('raw audit reason is missing or malformed')));
});

test('G00 independent audit binding rejects overlapping grouped ranges and undeclared IDs', () => {
  const raw = {candidate_rows: 3, candidates_approved: false, implementation_verified: false, denominator_changed: false,
    decisions: [{id_prefix: 'V31:P:G03:', ids: [1, 2, 3], decision_by_id: {'1-2': 'retain_distinct', '2-3': 'constraint'}, reason: {'1-3': 'Reason'}}]};
  const main = {audit_independent_sha256: 'raw-sha', candidates: [
    {id: 'V31:P:G03:01', recommended_disposition: 'DISTINCT_REQUIREMENT', reason: 'Reason'},
    {id: 'V31:P:G03:02', recommended_disposition: 'DISTINCT_REQUIREMENT', reason: 'Reason'},
    {id: 'V31:P:G03:03', recommended_disposition: 'CONSTRAINT', reason: 'Reason'}
  ]};
  const result = checkIndependentAuditBinding(main, raw, 'raw-sha', 'raw-sha');
  assert.ok(result.issues.some(issue => issue.includes('overlapping decision_by_id keys 1-2 and 2-3')));
});
