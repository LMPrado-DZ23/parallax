#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceDir = process.argv[2];
const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
const columns = ['ID', 'origin', 'profile', 'priority', 'dependencies', 'owner', 'estimate', 'risk', 'acceptance_criterion', 'test', 'evidence', 'rollback', 'assessment_status', 'implementation_state', 'evidence_status', 'record_class', 'independent_audit_recommendation'];
const remainingColumns = ['Candidate ID', 'Linha no inventário de átomos', 'Origem/candidato', 'Cláusula-fonte conferida', 'Citação composta original do JSON', 'Excerto da obrigação candidata', 'Natureza analítica provisória', 'Relação temática V3.2', 'Link do pai declarado (só rastreabilidade)', 'Recomendação-fonte', 'Justificativa original do JSON', 'Justificativa-fonte e leitura do crosswalk', 'Links de duplicate brutos', 'Grupos de overlap citados', 'Fraqueza do aceite', 'Ambiguidade registrada', 'Decisão atual', 'Próxima checagem necessária'];

export function checkRemainingCandidateCrosswalk(sourceIds, markdown) {
  const source = new Set([...sourceIds].filter(id => /^V31:P:U(?:09|10|12):\d{2}$/.test(id)));
  const rows = markdown.split(/\r?\n/)
    .map(line => line.match(/^\|\s*(V31:P:U(?:09|10|12):\d{2})\s*\|/))
    .filter(Boolean).map(match => match[1]);
  const ids = new Set(rows);
  const duplicates = [...new Set(rows.filter((id, index) => rows.indexOf(id) !== index))];
  const missing = [...source].filter(id => !ids.has(id));
  const unexpected = [...ids].filter(id => !source.has(id));
  const issues = [];
  if (source.size !== 86) issues.push(`Expected 86 U09/U10/U12 source candidates; found ${source.size}`);
  if (rows.length !== 86 || ids.size !== 86) issues.push(`Expected 86 unique U09/U10/U12 crosswalk rows; found ${rows.length} rows and ${ids.size} unique IDs`);
  if (duplicates.length) issues.push(`Remaining-candidates crosswalk has duplicate IDs: ${duplicates.join(', ')}`);
  if (missing.length) issues.push(`Remaining-candidates crosswalk is missing source IDs: ${missing.join(', ')}`);
  if (unexpected.length) issues.push(`Remaining-candidates crosswalk has unexpected IDs: ${unexpected.join(', ')}`);
  return {issues, rows: rows.length, uniqueIds: ids.size, missing, unexpected, duplicates};
}

/** Compare raw source fields represented by the U09/U10/U12 crosswalk. */
export function checkRemainingCandidateSourceFields(sourceCandidates, markdown) {
  const issues = [];
  const lines = markdown.split(/\r?\n/);
  const headerLine = lines.find(line => /^\|\s*Candidate ID\s*\|/.test(line));
  const header = headerLine?.trim().split('|').slice(1, -1).map(cell => cell.trim()) || [];
  if (JSON.stringify(header) !== JSON.stringify(remainingColumns)) issues.push('Remaining-candidates crosswalk columns differ from the expected 18-column source-fidelity schema');
  const rows = new Map();
  for (const line of lines) {
    const id = line.match(/^\|\s*(V31:P:U(?:09|10|12):\d{2})\s*\|/)?.[1];
    if (!id || rows.has(id)) continue;
    rows.set(id, line.trim().split('|').slice(1, -1).map(cell => cell.trim()));
  }
  const source = new Map(sourceCandidates.map(record => [record.id, record]));
  for (const [id, record] of source) {
    const cells = rows.get(id);
    if (!cells || cells.length !== remainingColumns.length) {
      issues.push(`${id}: missing or malformed source-fidelity row`);
      continue;
    }
    if (cells[4] !== record.source_clause) issues.push(`${id}: source_clause differs from source JSON`);
    if (cells[9] !== record.recommended_disposition) issues.push(`${id}: recommendation differs from source JSON`);
    try {
      if (JSON.parse(cells[10]) !== record.reason) issues.push(`${id}: raw reason differs from source JSON`);
    } catch { issues.push(`${id}: raw reason is not valid JSON text`); }
    for (const [column, property] of [[12, 'duplicate_links'], [13, 'potential_overlap_with_requirement_groups']]) {
      try {
        if (JSON.stringify(JSON.parse(cells[column])) !== JSON.stringify(record[property] || [])) issues.push(`${id}: ${property} differs from source JSON`);
      } catch { issues.push(`${id}: ${property} is not valid JSON text`); }
    }
  }
  for (const id of rows.keys()) if (!source.has(id)) issues.push(`${id}: unexpected source-fidelity row`);
  return {issues, sourceRows: source.size, crosswalkRows: rows.size};
}

function groupedValues(group, field, ids, prefix) {
  const issues = [];
  const values = group?.[field];
  if (!values || typeof values !== 'object' || Array.isArray(values)) {
    return {issues: [`${prefix}: grouped ${field} is missing or malformed`], byId: new Map()};
  }
  const entries = [];
  for (const [range, value] of Object.entries(values)) {
    let start;
    let end;
    if (/^\d+$/.test(range)) start = end = Number(range);
    else {
      const match = range.match(/^(\d+)-(\d+)$/);
      if (!match) {
        issues.push(`${prefix}: malformed ${field} key ${range}`);
        continue;
      }
      start = Number(match[1]);
      end = Number(match[2]);
      if (start > end) {
        issues.push(`${prefix}: reversed ${field} range ${range}`);
        continue;
      }
    }
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1) {
      issues.push(`${prefix}: invalid numeric ${field} key ${range}`);
      continue;
    }
    for (const prior of entries) {
      if (start <= prior.end && end >= prior.start) issues.push(`${prefix}: overlapping ${field} keys ${prior.key} and ${range}`);
    }
    entries.push({key: range, start, end, value});
  }
  const byId = new Map();
  const expected = new Set(ids);
  for (const entry of entries) {
    const covered = ids.filter(id => id >= entry.start && id <= entry.end);
    if (!covered.length) issues.push(`${prefix}: ${field} key ${entry.key} covers no declared ID`);
    for (const id of covered) byId.set(id, entry.value);
    if (covered.length !== entry.end - entry.start + 1) issues.push(`${prefix}: ${field} key ${entry.key} covers undeclared ID(s)`);
  }
  for (const id of expected) if (!byId.has(id)) issues.push(`${prefix}: ${field} value for ID ${id} is missing`);
  return {issues, byId};
}

/** Validate that an expanded draft preserves the independently grouped audit exactly. */
export function checkIndependentAuditBinding(mainAudit, independentAudit, actualSha256, expectedSha256) {
  const issues = [];
  if (actualSha256 !== expectedSha256) issues.push('Independent raw audit SHA-256 differs from the frozen source hash');
  if (mainAudit?.audit_independent_sha256 !== actualSha256) issues.push('Expanded audit does not bind the exact independent raw audit bytes');
  if (independentAudit?.candidates_approved !== false) issues.push('Independent raw audit must remain explicitly unapproved');
  if (independentAudit?.implementation_verified !== false) issues.push('Independent raw audit must not claim implementation verification');
  if (independentAudit?.denominator_changed !== false) issues.push('Independent raw audit must not claim denominator changes');

  const dispositions = {
    retain_distinct: 'DISTINCT_REQUIREMENT', merge_duplicate: 'MERGE_DUPLICATE', subcheck: 'SUBCHECK',
    conditional: 'CONDITIONAL', constraint: 'CONSTRAINT', aggregate: 'AGGREGATE_GATE', NOT_VERIFIED: 'NOT_VERIFIED'
  };
  const expandedCandidates = mainAudit?.candidates || [];
  const expanded = new Map(expandedCandidates.map(candidate => [candidate.id, candidate]));
  if (expanded.size !== expandedCandidates.length) issues.push('Expanded audit contains duplicate candidate IDs');
  let sourceCandidateCount = 0;
  const rawIds = new Set();
  for (const group of independentAudit?.decisions || []) {
    const prefix = group.id_prefix;
    if (typeof prefix !== 'string' || !/^V31:P:[A-Z0-9]+:$/.test(prefix) || !Array.isArray(group.ids)) {
      issues.push('Independent raw audit contains a malformed grouped decision');
      continue;
    }
    const groupIds = new Set();
    for (const id of group.ids) {
      if (!Number.isSafeInteger(id) || id < 1) issues.push(`${prefix}: invalid candidate sequence ${String(id)}`);
      if (groupIds.has(id)) issues.push(`${prefix}: duplicate candidate sequence ${String(id)}`);
      groupIds.add(id);
    }
    const decisionValues = groupedValues(group, 'decision_by_id', group.ids, prefix);
    const reasonValues = groupedValues(group, 'reason', group.ids, prefix);
    issues.push(...decisionValues.issues, ...reasonValues.issues);
    for (const id of group.ids) {
      sourceCandidateCount++;
      const decision = decisionValues.byId.get(id);
      const reason = reasonValues.byId.get(id);
      const expectedId = `${prefix}${String(id).padStart(2, '0')}`;
      if (rawIds.has(expectedId)) issues.push(`${expectedId}: independent raw audit contains a duplicate candidate ID`);
      rawIds.add(expectedId);
      const candidate = expanded.get(expectedId);
      if (!candidate) {
        issues.push(`${expectedId}: expanded candidate is missing`);
        continue;
      }
      if (!dispositions[decision]) issues.push(`${expectedId}: unsupported raw disposition ${String(decision)}`);
      else if (candidate.recommended_disposition !== dispositions[decision]) issues.push(`${expectedId}: expanded disposition differs from raw audit`);
      if (typeof reason !== 'string' || !reason.trim()) issues.push(`${expectedId}: independent raw audit reason is missing or malformed`);
      else if (candidate.reason !== reason) issues.push(`${expectedId}: expanded reason differs from raw audit`);
      expanded.delete(expectedId);
    }
  }
  if (sourceCandidateCount !== independentAudit?.candidate_rows) issues.push(`Independent raw audit declares ${independentAudit?.candidate_rows} candidates but groups ${sourceCandidateCount}`);
  if (expandedCandidates.length !== independentAudit?.candidate_rows) issues.push(`Expanded audit contains ${expandedCandidates.length} candidates but raw audit declares ${independentAudit?.candidate_rows}`);
  if (expanded.size) issues.push(`Expanded audit contains ${expanded.size} candidates absent from independent raw groups`);
  return {issues, sourceCandidateCount, expandedCandidates: mainAudit?.candidates?.length || 0};
}

if (isMain && !sourceDir) {
  console.error('Usage: node scripts/verify-g00-atomization-parity.mjs <source-json-directory>');
  process.exitCode = 2;
} else if (isMain) {
  const lots = [
    {file: 'DZ23_AUDITORIA_ATOMIZACAO_G00_G02_U01_U06.json', sha256: 'e1c4dad556a8abcf94caa295f78f09b240a3acf3c7149d8ddce837c53d23d5ad', list: 'decisions', disposition: 'recommended_classification', count: 124, extraIds: Array.from({length: 6}, (_, i) => `V31:P:G00:${String(i + 22).padStart(2, '0')}`), draft: 'docs/G00_ATOMS_G00_G02_U01_U06_DRAFT.md'},
    {file: 'DZ23_AUDITORIA_ATOMIZACAO_G03_G05_U07_U12.json', sha256: 'dabd8d6df02ad27b00bcec4acdfe1b3e8fe95334fd6ecac59539bca93268662a', list: 'candidates', disposition: 'recommended_disposition', count: 271, draft: 'docs/G00_ATOMS_G03_G05_U07_U12_DRAFT.md'},
    {file: 'DZ23_AUDITORIA_ATOMIZACAO_G06_G08_U13_U18.json', sha256: '356f82159aca989c92d188875c98d92b9e237ab3a1c83fb58406f195bd77d8c7', list: 'decisions', disposition: 'decision', count: 249, draft: 'docs/G00_ATOMS_G06_G08_U13_U18_DRAFT.md'},
    {file: 'DZ23_AUDITORIA_ATOMIZACAO_G09_G11_U19_U24.json', sha256: '6464bbcc63609cf179925cbabac923b1b3835de0ef21916b7fa08e46b2b13dd1', list: 'decisions', disposition: 'decision', count: 179, draft: 'docs/G00_ATOMS_G09_G11_U19_U24_DRAFT.md'},
  ];
  const failures = [];
  let totalSourceIds = 0;
  let remainingSourceIds = new Set();
  let remainingSourceCandidates = [];
  for (const lot of lots) {
    const sourcePath = path.resolve(sourceDir, lot.file);
    const sourceBytes = fs.readFileSync(sourcePath);
    const actualHash = createHash('sha256').update(sourceBytes).digest('hex');
    if (actualHash !== lot.sha256) failures.push(`${lot.file}: SHA-256 mismatch (${actualHash})`);
    const records = JSON.parse(sourceBytes.toString('utf8'))[lot.list];
    if (!Array.isArray(records)) {
      failures.push(`${lot.file}: expected array property ${lot.list}`);
      continue;
    }
    const source = new Map();
    for (const record of records) {
      if (typeof record.id !== 'string' || source.has(record.id)) {
        failures.push(`${lot.file}: missing or duplicate record ID ${String(record.id)}`);
        continue;
      }
      let disposition = record[lot.disposition];
      if (typeof disposition !== 'string' || !disposition) {
        failures.push(`${lot.file}: missing disposition for ${record.id}`);
        continue;
      }
      if (disposition === 'retain_distinct') disposition = 'DISTINCT_REQUIREMENT';
      else if (disposition === 'aggregate') disposition = 'AGGREGATE_GATE';
      else disposition = disposition.toUpperCase();
      source.set(record.id, disposition);
    }
    if (source.size !== lot.count) failures.push(`${lot.file}: expected ${lot.count} records; found ${source.size}`);

    const lines = fs.readFileSync(path.resolve(root, lot.draft), 'utf8').split(/\r?\n/);
    const rows = new Map();
    const draftIds = new Set();
    let inTable = false;
    for (const line of lines) {
      if (/^\|\s*ID\s*\|/.test(line)) {
        const header = line.trim().split('|').slice(1, -1).map(cell => cell.trim());
        if (JSON.stringify(header) !== JSON.stringify(columns)) failures.push(`${lot.draft}: primary table columns differ from the expected 17-column schema`);
        inTable = true;
        continue;
      }
      if (!inTable) continue;
      if (!line.trim().startsWith('|')) {
        inTable = false;
        continue;
      }
      const cells = line.trim().split('|').slice(1, -1).map(cell => cell.trim());
      if (cells.every(cell => /^:?-{2,}:?$/.test(cell))) continue;
      if (cells.length !== columns.length) {
        failures.push(`${lot.draft}: primary table row has ${cells.length} cells; expected 17`);
        continue;
      }
      const id = cells[0];
      if (!/^V31:P:[A-Z0-9]+:\d{2}$/.test(id)) {
        failures.push(`${lot.draft}: malformed primary candidate ID ${id}`);
        continue;
      }
      if (draftIds.has(id)) failures.push(`${lot.draft}: duplicate primary row ${id}`);
      draftIds.add(id);
      if (source.has(id)) rows.set(id, cells[16]);
    }
    const allowedIds = new Set([...source.keys(), ...(lot.extraIds || [])]);
    for (const id of draftIds) if (!allowedIds.has(id)) failures.push(`${lot.draft}: unexpected draft-only primary ID ${id}`);
    for (const id of lot.extraIds || []) if (!draftIds.has(id)) failures.push(`${lot.draft}: approved local addition is missing ${id}`);
    for (const [id, disposition] of source) {
      totalSourceIds++;
      if (!rows.has(id)) failures.push(`${lot.draft}: source ID missing ${id}`);
      else if (rows.get(id) !== disposition) failures.push(`${lot.draft}: ${id} source=${disposition} draft=${rows.get(id)}`);
    }
    if (lot.file === 'DZ23_AUDITORIA_ATOMIZACAO_G03_G05_U07_U12.json') {
      remainingSourceIds = new Set([...source.keys()].filter(id => /^V31:P:U(?:09|10|12):\d{2}$/.test(id)));
      remainingSourceCandidates = records.filter(record => remainingSourceIds.has(record.id));
    }
  }
  if (totalSourceIds !== 823) failures.push(`Expected 823 source IDs; found ${totalSourceIds}`);
  const remainingCrosswalkPath = path.resolve(root, 'docs/G00_REMAINING_CANDIDATES_CROSSWALK_DRAFT.md');
  const crosswalkMarkdown = fs.readFileSync(remainingCrosswalkPath, 'utf8');
  const crosswalk = checkRemainingCandidateCrosswalk(remainingSourceIds, crosswalkMarkdown);
  failures.push(...crosswalk.issues);
  const sourceFields = checkRemainingCandidateSourceFields(remainingSourceCandidates, crosswalkMarkdown);
  failures.push(...sourceFields.issues);
  const mainAuditPath = path.resolve(sourceDir, 'DZ23_AUDITORIA_ATOMIZACAO_G03_G05_U07_U12.json');
  const independentAuditPath = path.resolve(sourceDir, 'DZ23_AUDITORIA_ATOMIZACAO_G03_G05_U07_U12_INDEPENDENTE_BRUTA.json');
  const mainAudit = JSON.parse(fs.readFileSync(mainAuditPath, 'utf8'));
  const independentAuditBytes = fs.readFileSync(independentAuditPath);
  const independentAudit = JSON.parse(independentAuditBytes.toString('utf8'));
  const independentSha256 = createHash('sha256').update(independentAuditBytes).digest('hex');
  const independent = checkIndependentAuditBinding(mainAudit, independentAudit, independentSha256,
    'ddebe000a048a133d4a3c0d4e3c0828b63cea72eee0c0083b5eeece094b2302f');
  failures.push(...independent.issues);
  if (failures.length) {
    console.error(`G00_ATOMIZATION_PARITY=FAIL source_ids=${totalSourceIds} remaining_candidates=${crosswalk.rows} failures=${failures.length}`);
    for (const failure of failures) console.error(`- ${failure}`);
    process.exitCode = 1;
  } else {
    console.log(`G00_ATOMIZATION_PARITY=PASS source_ids=${totalSourceIds} missing=0 unexpected=0 recommendation_mismatches=0 schemas=4 remaining_candidates=${crosswalk.uniqueIds} independent_audit_candidates=${independent.sourceCandidateCount} independent_sha256=verified`);
  }
}
