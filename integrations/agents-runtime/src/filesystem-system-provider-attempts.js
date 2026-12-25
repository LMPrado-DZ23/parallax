import {assertFilesystemSystemProviderAttemptsConsistent as assertFilesystemSystemProviderAttemptsConsistentImpl} from './filesystem-system-provider-integrity.js';
import path from 'node:path';
import crypto from 'node:crypto';
import {ToolError} from './errors.js';
import {readJson} from './fsutil.js';
import {withUsageTransactions} from './usage-transactions.js';
import {assertSystemProviderAttemptTransition, validateSystemProviderAttemptEvent, validateSystemProviderAttemptHistory, SYSTEM_PROVIDER_ATTEMPT_LIMIT} from './system-provider-attempts.js';
import {assertTerminalSystemProviderReconciliation, assertUnresolvedSystemProviderReconciliation,
  systemProviderReconciliationUsageRecord, validateSystemProviderReconciliation, validateSystemProviderReconciliationHistory} from './system-provider-reconciliations.js';
import {assertUsageSchema, assertBucketMatchesLedger, allBudgetReservations, readFilesystemActiveBudgetLedger, prepareFilesystemBudgetSettlementWrite} from './memory-budget-reservations.js';

const SYSTEM_PROVIDER_ATTEMPT_SCHEMA = 1;
function systemProviderAttemptFile(memory) { return path.join(memory.root, 'usage', 'system-provider-attempts.json'); }

async function readSystemProviderAttemptLedger(memory) {
  const value = await readJson(systemProviderAttemptFile(memory), {schema: SYSTEM_PROVIDER_ATTEMPT_SCHEMA, events: []}, {root: memory.root});
  if (!value || value.schema !== SYSTEM_PROVIDER_ATTEMPT_SCHEMA || !Array.isArray(value.events) || value.events.length > SYSTEM_PROVIDER_ATTEMPT_LIMIT) {
    throw new ToolError('memory_integrity', 'System provider attempt ledger has an invalid schema or size', {kind: 'system_provider_attempt_ledger_invalid'});
  }
  validateSystemProviderAttemptHistory(value.events);
  return value;
}

/** Persist one metadata-only system attempt transition through the recoverable usage transaction journal. */
export async function appendFilesystemSystemProviderAttemptEvent(memory, event) {
  if (event?.state !== 'unknown') throw new ToolError('invalid_system_provider_attempt_transition', 'Standalone system attempt appends are reserved for unknown provider effects');
  validateSystemProviderAttemptEvent(event);
  return withUsageTransactions(memory, async transactions => {
    const prepared = await prepareFilesystemSystemProviderAttemptWrite(memory, event, transactions);
    if (prepared.duplicate) return prepared.duplicate;
    await transactions.commit(`system-attempt-${crypto.randomUUID()}`, [prepared.write]);
    return event;
  });
}

export async function prepareFilesystemSystemProviderAttemptWrite(memory, event, transactions, newReservation = null) {
  validateSystemProviderAttemptEvent(event);
  const ledger = await readSystemProviderAttemptLedger(memory);
  const duplicate = ledger.events.find(item => item.attempt_id === event.attempt_id && item.state === event.state);
  if (duplicate) {
    if (JSON.stringify(duplicate) !== JSON.stringify(event)) throw new ToolError('system_provider_attempt_conflict', 'System provider attempt state already exists with different data');
    return {duplicate};
  }
  if (ledger.events.length >= SYSTEM_PROVIDER_ATTEMPT_LIMIT) {
    throw new ToolError('system_provider_attempt_ledger_full', 'System provider attempt ledger reached its fixed safety limit');
  }
  const previous = [...ledger.events].reverse().find(item => item.attempt_id === event.attempt_id) || null;
  assertSystemProviderAttemptTransition(previous, event);
  if (previous && Date.parse(event.at) < Date.parse(previous.at)) {
    throw new ToolError('invalid_system_provider_attempt_transition', 'System provider attempt timestamp precedes its prior event');
  }
  const budgetLedger = newReservation ? null : await readFilesystemActiveBudgetLedger(memory, transactions);
  const reservation = newReservation || budgetLedger.reservations[event.reservation_id];
  if (!reservation || reservation.scope !== 'system' || reservation.id !== event.reservation_id || reservation.attempt_id !== event.attempt_id ||
      reservation.provider_call_id !== event.provider_call_id || reservation.provider !== event.provider || reservation.model !== event.model) {
    throw new ToolError('memory_integrity', 'System provider attempt does not match its active budget reservation', {kind: 'system_provider_attempt_reservation_mismatch'});
  }
  if (budgetLedger) {
    const reservationFile = path.join(memory.usageDir(), `${reservation.day}.json`);
    const daily = await readJson(reservationFile, null, {root: memory.root});
    assertBucketMatchesLedger(daily, reservation.day, budgetLedger);
  }
  const next = {schema: SYSTEM_PROVIDER_ATTEMPT_SCHEMA, events: [...ledger.events, event]};
  return {write: {path: path.relative(memory.root, systemProviderAttemptFile(memory)), contents: next}};
}

export async function prepareFilesystemSystemProviderAttemptSettlementWrite(memory, event, receiptDuplicate, transactions) {
  if (!['succeeded', 'failed_before_effect'].includes(event?.state)) {
    throw new ToolError('invalid_system_provider_attempt', 'Usage settlement requires a terminal system provider attempt state');
  }
  const prepared = await prepareFilesystemSystemProviderAttemptWrite(memory, event, transactions);
  if (receiptDuplicate && !prepared.duplicate) {
    throw new ToolError('memory_integrity', 'System usage receipt exists without its terminal provider attempt event', {kind: 'system_provider_attempt_settlement_mismatch'});
  }
  return prepared.duplicate ? null : prepared.write;
}

/** Return a bounded, stable page of system provider attempt events. */
export async function listFilesystemSystemProviderAttemptEvents(memory, {attempt_id, limit = 100} = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 200 || (attempt_id !== undefined && (typeof attempt_id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(attempt_id)))) {
    throw new ToolError('invalid_system_provider_attempt_page', 'System provider attempt query is outside its supported bounds');
  }
  return withUsageTransactions(memory, async () => {
    const ledger = await readSystemProviderAttemptLedger(memory);
    const events = attempt_id === undefined ? ledger.events : ledger.events.filter(event => event.attempt_id === attempt_id);
    return {total: events.length, events: events.slice(-limit)};
  });
}

/** Append an operator's unresolved system-attempt decision with CAS; the reservation remains active. */
export async function appendFilesystemSystemProviderReconciliation(memory, record) {
  validateSystemProviderReconciliation(record);
  return withUsageTransactions(memory, async transactions => {
    const attempts = await readSystemProviderAttemptLedger(memory);
    const reservations = await allBudgetReservations(memory);
    const file = path.join(memory.root, 'usage', 'system-provider-reconciliations.json');
    const ledger = await readJson(file, {schema: 1, records: []}, {root: memory.root});
    if (!ledger || ledger.schema !== 1 || !Array.isArray(ledger.records) || ledger.records.length >= SYSTEM_PROVIDER_ATTEMPT_LIMIT * 2) {
      throw new ToolError('memory_integrity', 'System provider reconciliation ledger has an invalid schema or size', {kind: 'system_provider_reconciliation_ledger_invalid'});
    }
    validateSystemProviderReconciliationHistory(ledger.records, {integrity: true});
    const {duplicate} = assertUnresolvedSystemProviderReconciliation(record, attempts.events, reservations, ledger.records);
    if (duplicate) return duplicate;
    const next = {schema: 1, records: [...ledger.records, record]};
      const transactionId = `system-reconcile-${crypto.createHash('sha256').update(record.action_id, 'utf8').digest('hex')}`;
      await transactions.commit(transactionId, [{path: path.relative(memory.root, file), contents: next}]);
    return record;
  });
}

/** Atomically records a confirmed no-effect review and releases its system reservation without adding usage. */
export async function appendFilesystemSystemProviderTerminalReconciliation(memory, record) {
  validateSystemProviderReconciliation(record);
  if (record.schema !== 2) throw new ToolError('invalid_system_provider_reconciliation', 'Terminal reconciliation requires a schema-2 record');
  if (record.decision === 'confirmed_applied') {
    const {events} = await memory.listSystemProviderAttemptEvents({attempt_id: record.attempt_id, limit: 200});
    const latest = events.at(-1);
    await memory.recordSystemUsage(systemProviderReconciliationUsageRecord(record, latest),
      {budget_reservation_id: record.reservation_id, system_provider_reconciliation: record});
    return record;
  }
  return withUsageTransactions(memory, async transactions => {
    const attempts = await readSystemProviderAttemptLedger(memory);
    const reservations = (await allBudgetReservations(memory)).filter(item => item.scope === 'system');
    const file = path.join(memory.root, 'usage', 'system-provider-reconciliations.json');
    const ledger = await readJson(file, {schema: 1, records: []}, {root: memory.root});
    if (!ledger || ledger.schema !== 1 || !Array.isArray(ledger.records) || ledger.records.length >= SYSTEM_PROVIDER_ATTEMPT_LIMIT * 2) {
      throw new ToolError('memory_integrity', 'System provider reconciliation ledger has an invalid schema or size', {kind: 'system_provider_reconciliation_ledger_invalid'});
    }
    validateSystemProviderReconciliationHistory(ledger.records, {integrity: true});
    const {duplicate, reservation} = assertTerminalSystemProviderReconciliation(record, attempts.events, reservations, ledger.records);
    if (duplicate) return duplicate;
    const reservationWrites = await prepareFilesystemBudgetSettlementWrite(memory, reservation.id, record.at.slice(0, 10), transactions,
      {alwaysWriteReservationDay: true});
    const next = {schema: 1, records: [...ledger.records, record]};
    const transactionId = `system-reconcile-${crypto.createHash('sha256').update(record.action_id, 'utf8').digest('hex')}`;
    await transactions.commit(transactionId, [...reservationWrites, {path: path.relative(memory.root, file), contents: next}]);
    return record;
  });
}

/** Prepare the terminal ledger event for the same journal that records applied provider usage and releases its reservation. */
export async function prepareFilesystemSystemProviderAppliedReconciliationWrite(memory, record, usageRecord, usageId, recordHash, receiptDuplicate, budgetReservationId, transactions) {
  validateSystemProviderReconciliation(record);
  if (record.schema !== 2 || record.decision !== 'confirmed_applied' || budgetReservationId !== record.reservation_id) {
    throw new ToolError('invalid_system_provider_reconciliation', 'Applied provider usage requires its matching terminal reconciliation and reservation');
  }
  const attempts = await readSystemProviderAttemptLedger(memory);
  const activeBudget = await readFilesystemActiveBudgetLedger(memory, transactions);
  const reservations = Object.values(activeBudget.reservations).filter(item => item.scope === 'system');
  const file = path.join(memory.root, 'usage', 'system-provider-reconciliations.json');
  const ledger = await readJson(file, {schema: 1, records: []}, {root: memory.root});
  if (!ledger || ledger.schema !== 1 || !Array.isArray(ledger.records) || ledger.records.length > SYSTEM_PROVIDER_ATTEMPT_LIMIT * 2) {
    throw new ToolError('memory_integrity', 'System provider reconciliation ledger has an invalid schema or size', {kind: 'system_provider_reconciliation_ledger_invalid'});
  }
  validateSystemProviderReconciliationHistory(ledger.records, {integrity: true});
  const {duplicate, latest} = assertTerminalSystemProviderReconciliation(record, attempts.events, reservations, ledger.records);
  const expected = systemProviderReconciliationUsageRecord(record, latest);
  const {usage_id: expectedUsageId, ...expectedUsageRecord} = expected;
  if (usageId !== expectedUsageId || JSON.stringify(usageRecord) !== JSON.stringify(expectedUsageRecord) ||
      crypto.createHash('sha256').update(JSON.stringify(expectedUsageRecord), 'utf8').digest('hex') !== recordHash || Boolean(duplicate) !== receiptDuplicate) {
    throw new ToolError('memory_integrity', 'Applied provider usage receipt disagrees with the terminal reconciliation decision', {kind: 'system_provider_reconciliation_usage_mismatch'});
  }
  if (duplicate) return null;
  if (ledger.records.length >= SYSTEM_PROVIDER_ATTEMPT_LIMIT * 2) {
    throw new ToolError('system_provider_reconciliation_ledger_full', 'System provider reconciliation ledger reached its fixed safety limit');
  }
  return {path: path.relative(memory.root, file), contents: {schema: 1, records: [...ledger.records, record]}};
}

export {listFilesystemSystemProviderReconciliations} from './filesystem-system-provider-integrity.js';
export async function assertFilesystemSystemProviderAttemptsConsistent(memory) {
  return assertFilesystemSystemProviderAttemptsConsistentImpl(memory, {allBudgetReservations, readSystemProviderAttemptLedger, assertUsageSchema});
}
