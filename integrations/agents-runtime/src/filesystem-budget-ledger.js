import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {ToolError} from './errors.js';
import {emptyUsage} from './usage.js';
import {SCHEMA_VERSIONS} from './constants.js';
import {readJson} from './fsutil.js';

export const MAX_BUDGET_RESERVATIONS_PER_DAY = 10_000;
export const MAX_BUDGET_RESERVATIONS_TOTAL = 100_000;
const BUDGET_LEDGER_SCHEMA = 1;
export function reservationsOf(value) {
  const reservations = value?._budget_reservations;
  if (reservations !== undefined && (!reservations || typeof reservations !== 'object' || Array.isArray(reservations))) {
    throw new ToolError('memory_integrity', 'Budget reservations have an invalid shape', {kind: 'budget_reservations_invalid'});
  }
  return Object.assign(Object.create(null), reservations || {});
}

export function validateReservations(reservations, day) {
  for (const [id, item] of Object.entries(reservations)) {
    if (!item || item.id !== id || item.day !== day || !['mission', 'system'].includes(item.scope) ||
        !['reserved', 'submitted'].includes(item.status) || typeof item.created_at !== 'string' ||
        !Number.isFinite(Date.parse(item.created_at)) || new Date(item.created_at).toISOString() !== item.created_at ||
        !Number.isInteger(item.calls) || item.calls < 0 || !Number.isInteger(item.tokens) || item.tokens < 0 ||
        !Number.isFinite(item.cost) || item.cost < 0 ||
        (item.scope === 'mission' && (typeof item.project_id !== 'string' || typeof item.mission_id !== 'string'))) {
      throw new ToolError('memory_integrity', 'Budget reservation entry has an invalid shape', {kind: 'budget_reservation_invalid'});
    }
  }
  return Object.values(reservations);
}

export function assertUsageSchema(value) {
  if (value && Number.isInteger(value.schema) && value.schema > SCHEMA_VERSIONS.usage) {
    throw new ToolError('memory_integrity', 'Daily usage schema is newer than this implementation supports', {kind: 'future_schema'});
  }
}

export async function allBudgetReservations(memory) {
  let names;
  try { names = await fs.readdir(memory.usageDir()); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const output = [];
  const seen = new Set();
  for (const name of names.filter(item => /^\d{4}-\d{2}-\d{2}\.json$/.test(item)).sort()) {
    const daily = await readJson(path.join(memory.usageDir(), name), null, {root: memory.root});
    assertUsageSchema(daily);
    for (const item of validateReservations(reservationsOf(daily), name.slice(0, 10))) {
      if (seen.has(item.id)) throw new ToolError('memory_integrity', 'Budget reservation id appears in multiple daily buckets', {kind: 'budget_reservation_duplicate'});
      seen.add(item.id);
      output.push(item);
    }
  }
  return output;
}

export function ledgerFile(memory) {
  return path.join(memory.usageDir(), 'budget-reservations.json');
}

function validateLedger(value) {
  if (!value || value.schema !== BUDGET_LEDGER_SCHEMA || !Number.isInteger(value.count) || value.count < 0 || value.count > MAX_BUDGET_RESERVATIONS_TOTAL ||
      !value.reservations || typeof value.reservations !== 'object' || Array.isArray(value.reservations) ||
      !value.by_day || typeof value.by_day !== 'object' || Array.isArray(value.by_day) ||
      !value.by_project || typeof value.by_project !== 'object' || Array.isArray(value.by_project) ||
      !value.by_mission || typeof value.by_mission !== 'object' || Array.isArray(value.by_mission)) {
    throw new ToolError('memory_integrity', 'Active budget ledger has an invalid shape', {kind: 'budget_ledger_invalid'});
  }
  for (const index of [value.by_day, value.by_project, value.by_mission]) {
    if (Object.values(index).some(ids => !Array.isArray(ids) || ids.some(id => typeof id !== 'string'))) {
      throw new ToolError('memory_integrity', 'Active budget ledger index has an invalid shape', {kind: 'budget_ledger_invalid'});
    }
  }
  const reservations = Object.assign(Object.create(null), value.reservations);
  const expected = {by_day: Object.create(null), by_project: Object.create(null), by_mission: Object.create(null)};
  for (const [id, item] of Object.entries(reservations)) {
    validateReservations({[id]: item}, item?.day);
    (expected.by_day[item.day] ||= []).push(id);
    if (item.scope === 'mission') {
      (expected.by_project[item.project_id] ||= []).push(id);
      (expected.by_mission[missionIndexKey(item)] ||= []).push(id);
    }
  }
  for (const name of ['by_day', 'by_project', 'by_mission']) {
    const actual = value[name];
    if (Object.keys(actual).length !== Object.keys(expected[name]).length ||
        Object.entries(expected[name]).some(([key, ids]) => !Array.isArray(actual[key]) || actual[key].length !== ids.length || ids.some(id => !actual[key].includes(id)))) {
      throw new ToolError('memory_integrity', 'Active budget ledger index disagrees with its records', {kind: 'budget_ledger_mismatch'});
    }
  }
  if (value.count !== Object.keys(reservations).length) throw new ToolError('memory_integrity', 'Active budget ledger count disagrees with its records', {kind: 'budget_ledger_mismatch'});
  return {...value, reservations,
    by_day: Object.assign(Object.create(null), value.by_day), by_project: Object.assign(Object.create(null), value.by_project),
    by_mission: Object.assign(Object.create(null), value.by_mission)};
}

export function missionIndexKey(item) { return `${item.project_id}\0${item.mission_id}`; }

function updateIndex(index, key, id, add) {
  const ids = [...(index[key] || [])];
  const existing = ids.indexOf(id);
  if (add && existing < 0) ids.push(id);
  else if (add && existing >= 0) throw new ToolError('memory_integrity', 'Active budget ledger contains a duplicate index entry', {kind: 'budget_ledger_mismatch'});
  else if (!add && existing < 0) throw new ToolError('memory_integrity', 'Active budget ledger index is missing a reservation', {kind: 'budget_ledger_mismatch'});
  else if (!add) ids.splice(existing, 1);
  if (ids.length) index[key] = ids;
  else delete index[key];
}

export function addLedgerReservation(ledger, reservation) {
  if (Object.hasOwn(ledger.reservations, reservation.id)) throw new ToolError('memory_integrity', 'Active budget reservation id already exists', {kind: 'budget_reservation_duplicate'});
  ledger.reservations[reservation.id] = reservation;
  updateIndex(ledger.by_day, reservation.day, reservation.id, true);
  if (reservation.scope === 'mission') {
    updateIndex(ledger.by_project, reservation.project_id, reservation.id, true);
    updateIndex(ledger.by_mission, missionIndexKey(reservation), reservation.id, true);
  }
  ledger.count++;
}

export function removeLedgerReservation(ledger, id) {
  const reservation = ledger.reservations[id];
  if (!reservation) throw new ToolError('memory_integrity', 'Active budget reservation is missing', {kind: 'budget_reservation_missing'});
  updateIndex(ledger.by_day, reservation.day, id, false);
  if (reservation.scope === 'mission') {
    updateIndex(ledger.by_project, reservation.project_id, id, false);
    updateIndex(ledger.by_mission, missionIndexKey(reservation), id, false);
  }
  delete ledger.reservations[id];
  ledger.count--;
  return reservation;
}

export function indexedReservations(ledger, indexName, key, predicate) {
  const ids = ledger[indexName][key] || [];
  const seen = new Set();
  return ids.map(id => {
    const item = ledger.reservations[id];
    if (seen.has(id) || !item || !predicate(item)) throw new ToolError('memory_integrity', 'Active budget ledger index disagrees with its records', {kind: 'budget_ledger_mismatch'});
    seen.add(id);
    return item;
  });
}

export async function readFilesystemActiveBudgetLedger(memory, transactions) {
  const file = ledgerFile(memory);
  const stored = await readJson(file, null, {root: memory.root});
  if (stored !== null) return {file, ...validateLedger(stored)};
  const ledger = {schema: BUDGET_LEDGER_SCHEMA, count: 0, reservations: Object.create(null), by_day: Object.create(null),
    by_project: Object.create(null), by_mission: Object.create(null)};
  for (const item of await allBudgetReservations(memory)) addLedgerReservation(ledger, item);
  await transactions.commit(`budget-ledger-migrate-${crypto.randomUUID()}`,
    [{path: path.relative(memory.root, file), contents: ledger}]);
  return {file, ...ledger};
}

export function assertBucketMatchesLedger(daily, day, ledger) {
  const bucket = reservationsOf(daily);
  validateReservations(bucket, day);
  for (const [id, item] of Object.entries(bucket)) {
    if (JSON.stringify(ledger.reservations[id]) !== JSON.stringify(item)) throw new ToolError('memory_integrity', 'Daily reservation bucket disagrees with the active ledger', {kind: 'budget_ledger_mismatch'});
  }
  for (const item of indexedReservations(ledger, 'by_day', day, entry => entry.day === day)) {
    if (JSON.stringify(bucket[item.id]) !== JSON.stringify(item)) throw new ToolError('memory_integrity', 'Daily reservation bucket disagrees with the active ledger', {kind: 'budget_ledger_mismatch'});
  }
  return bucket;
}

export async function prepareFilesystemBudgetSettlementWrite(memory, id, settlementDay, transactions, {alwaysWriteReservationDay = false} = {}) {
  const ledger = await readFilesystemActiveBudgetLedger(memory, transactions);
  const reservation = ledger.reservations[id];
  if (!reservation) throw new ToolError('memory_integrity', 'Budget reservation is missing during settlement', {kind: 'budget_reservation_missing'});
  const dailyFile = path.join(memory.usageDir(), `${reservation.day}.json`);
  const daily = await readJson(dailyFile, null, {root: memory.root});
  const bucket = assertBucketMatchesLedger(daily, reservation.day, ledger);
  if (!Object.hasOwn(bucket, id)) throw new ToolError('memory_integrity', 'Budget reservation is missing from its daily bucket', {kind: 'budget_reservation_missing'});
  removeLedgerReservation(ledger, id);
  const writes = [{path: path.relative(memory.root, ledger.file), contents: ledger}];
  delete bucket[id];
  const {_budget_reservations: _old, ...base} = daily || emptyUsage();
  if (alwaysWriteReservationDay || reservation.day !== settlementDay) writes.push({path: path.relative(memory.root, dailyFile), contents: {...base, ...(Object.keys(bucket).length ? {_budget_reservations: bucket} : {})}});
  return writes;
}

export async function assertFilesystemBudgetLedgerConsistent(memory) {
  const stored = await readJson(ledgerFile(memory), null, {root: memory.root});
  if (stored === null) return;
  const ledger = validateLedger(stored);
  const mirrors = await allBudgetReservations(memory);
  if (mirrors.length !== ledger.count || mirrors.some(item => JSON.stringify(ledger.reservations[item.id]) !== JSON.stringify(item))) {
    throw new ToolError('memory_integrity', 'Filesystem budget ledger disagrees with daily mirrors', {kind: 'budget_ledger_mismatch'});
  }
}

/** List project reservations for operator inspection; verify the index against daily mirrors first. */
