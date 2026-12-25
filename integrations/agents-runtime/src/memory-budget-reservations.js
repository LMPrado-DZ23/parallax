import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {assertDistinctReservationIdentity, assertReservationSubmission} from './budget-reservation-identity.js';
import {ToolError} from './errors.js';
import {emptyUsage} from './usage.js';
import {SCHEMA_VERSIONS} from './constants.js';
import {readJson} from './fsutil.js';
import {withUsageTransactions} from './usage-transactions.js';
import {migrateProject, migrateMission} from './memory-schema.js';
import {missionIndexKey, assertFilesystemBudgetLedgerConsistent, ledgerFile, MAX_BUDGET_RESERVATIONS_PER_DAY, MAX_BUDGET_RESERVATIONS_TOTAL, reservationsOf, validateReservations, assertUsageSchema, allBudgetReservations, addLedgerReservation,
  removeLedgerReservation, indexedReservations, readFilesystemActiveBudgetLedger, assertBucketMatchesLedger,
  prepareFilesystemBudgetSettlementWrite} from './filesystem-budget-ledger.js';
export {assertFilesystemBudgetLedgerConsistent} from './filesystem-budget-ledger.js';
export {assertUsageSchema, allBudgetReservations, readFilesystemActiveBudgetLedger, assertBucketMatchesLedger,
  prepareFilesystemBudgetSettlementWrite} from './filesystem-budget-ledger.js';
import {prepareFilesystemSystemProviderAttemptWrite} from './filesystem-system-provider-attempts.js';
export {appendFilesystemSystemProviderAttemptEvent, prepareFilesystemSystemProviderAttemptWrite,
  prepareFilesystemSystemProviderAttemptSettlementWrite, listFilesystemSystemProviderAttemptEvents,
  appendFilesystemSystemProviderReconciliation, appendFilesystemSystemProviderTerminalReconciliation,
  prepareFilesystemSystemProviderAppliedReconciliationWrite, listFilesystemSystemProviderReconciliations,
  assertFilesystemSystemProviderAttemptsConsistent} from './filesystem-system-provider-attempts.js';
export async function listFilesystemBudgetReservationIds(memory, projectId) { return (await allBudgetReservations(memory)).filter(item => projectId === undefined || item.project_id === projectId).map(item => item.id); }

export async function listFilesystemBudgetReservations(memory, projectId, {limit = 100, offset = 0} = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 200 || !Number.isInteger(offset) || offset < 0 || offset > 99_999) {
    throw new ToolError('invalid_budget_reservation_page', 'Budget reservation pagination is outside its supported bounds');
  }
  return withUsageTransactions(memory, async transactions => {
    const ledger = await readFilesystemActiveBudgetLedger(memory, transactions);
    const items = indexedReservations(ledger, 'by_project', projectId, item => item.scope === 'mission' && item.project_id === projectId);
    for (const day of new Set(items.map(item => item.day))) {
      const daily = await readJson(path.join(memory.usageDir(), `${day}.json`), null, {root: memory.root});
      assertUsageSchema(daily);
      assertBucketMatchesLedger(daily, day, ledger);
    }
    items.sort((left, right) => left.created_at.localeCompare(right.created_at) || left.id.localeCompare(right.id));
    return {total: items.length, items: items.slice(offset, offset + limit)};
  });
}

/** Read the mission's active reservations under one usage lock. */
export async function snapshotFilesystemMissionReservations(memory, projectId, missionId) {
  return withUsageTransactions(memory, async transactions => {
    const ledger = await readFilesystemActiveBudgetLedger(memory, transactions);
    const items = indexedReservations(ledger, 'by_mission', missionIndexKey({project_id:projectId, mission_id:missionId}),
      item => item.scope === 'mission' && item.project_id === projectId && item.mission_id === missionId);
    for (const day of new Set(items.map(item => item.day))) {
      const daily = await readJson(path.join(memory.usageDir(), `${day}.json`), null, {root:memory.root});
      assertUsageSchema(daily);
      assertBucketMatchesLedger(daily, day, ledger);
    }
    return items.map(item => ({...item}));
  });
}

/** List system-scope reservations across UTC days for an authorized operator. */
export async function listFilesystemSystemBudgetReservations(memory, {limit = 100, offset = 0} = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 200 || !Number.isInteger(offset) || offset < 0 || offset > 99_999) {
    throw new ToolError('invalid_budget_reservation_page', 'Budget reservation pagination is outside its supported bounds');
  }
  return withUsageTransactions(memory, async transactions => {
    const ledger = await readFilesystemActiveBudgetLedger(memory, transactions);
    const mirrors = await allBudgetReservations(memory);
    if (mirrors.length !== ledger.count || mirrors.some(item => JSON.stringify(ledger.reservations[item.id]) !== JSON.stringify(item))) {
      throw new ToolError('memory_integrity', 'Filesystem budget ledger disagrees with daily mirrors', {kind: 'budget_ledger_mismatch'});
    }
    const days = Object.keys(ledger.by_day).sort();
    const items = days.flatMap(day => indexedReservations(ledger, 'by_day', day, item => item.day === day).filter(item => item.scope === 'system'));
    for (const day of new Set(items.map(item => item.day))) {
      const daily = await readJson(path.join(memory.usageDir(), `${day}.json`), null, {root: memory.root});
      assertUsageSchema(daily);
      assertBucketMatchesLedger(daily, day, ledger);
    }
    items.sort((left, right) => left.created_at.localeCompare(right.created_at) || left.id.localeCompare(right.id));
    return {total: items.length, items: items.slice(offset, offset + limit)};
  });
}

export async function reserveFilesystemBudgetReservation(memory, reservation, limits, system_provider_attempt_event) {
  validateReservations({[reservation?.id]: reservation}, reservation?.day);
  return withUsageTransactions(memory, async transactions => {
    const reserve = async () => {
      const file = path.join(memory.usageDir(), `${reservation.day}.json`);
      const daily = await readJson(file, null, {root: memory.root});
      assertUsageSchema(daily);
      const ledger = await readFilesystemActiveBudgetLedger(memory, transactions);
      const reservations = assertBucketMatchesLedger(daily, reservation.day, ledger);
      const existing = ledger.reservations[reservation.id];
      if (existing) {
        if (JSON.stringify(existing) !== JSON.stringify(reservation)) throw new ToolError('idempotency_conflict', 'Budget reservation id was reused with different data');
        return {ok: true, idempotent: true};
      }
      assertDistinctReservationIdentity(reservation, Object.values(ledger.reservations));
      if (Object.keys(reservations).length >= MAX_BUDGET_RESERVATIONS_PER_DAY) throw new ToolError('budget_reservations_full', 'Daily budget reservation ledger reached its fixed safety limit');
      if (ledger.count >= MAX_BUDGET_RESERVATIONS_TOTAL) throw new ToolError('budget_reservations_full', 'Active budget ledger reached its fixed safety limit');
      const pendingToday = indexedReservations(ledger, 'by_day', reservation.day, item => item.day === reservation.day);
      const project = reservation.scope === 'mission' ? await memory.readRecord(memory.projectFile(reservation.project_id), migrateProject) : null;
      const mission = reservation.scope === 'mission' ? await memory.readRecord(memory.missionFile(reservation.project_id, reservation.mission_id), migrateMission) : null;
      if (reservation.scope === 'mission' && !mission) throw new ToolError('mission_not_found', 'Mission not found');
      const reservedFor = (items, field) => items.reduce((sum, item) => sum + (item[field] || 0), 0);
      const checks = [
        ['daily_cost', limits.dailyCostUsd, daily?.cost_usd || 0, reservedFor(pendingToday, 'cost')],
        ...(reservation.scope === 'mission' ? [
          ['project_cost', limits.projectCostUsd, project?.usage_totals?.cost_usd || 0, reservedFor(indexedReservations(ledger, 'by_project', reservation.project_id, item => item.project_id === reservation.project_id), 'cost')],
          ['mission_cost', limits.missionCostUsd, mission?.usage?.cost_usd || 0, reservedFor(indexedReservations(ledger, 'by_mission', missionIndexKey(reservation), item => item.project_id === reservation.project_id && item.mission_id === reservation.mission_id), 'cost')]
        ] : [])
      ];
      for (const [name, limit, used, reserved] of checks) if (limit != null && used + reserved + reservation.cost > limit) return {ok: false, denied: `${name}_limit`, used, reserved, requested: reservation.cost, max: limit};
      if (reservation.scope === 'mission') {
        const missionPending = indexedReservations(ledger, 'by_mission', missionIndexKey(reservation), item => item.project_id === reservation.project_id && item.mission_id === reservation.mission_id);
        const calls = mission.usage?.calls || 0;
        const tokens = mission.usage?.total_tokens || 0;
        const reservedCalls = missionPending.reduce((sum, item) => sum + (item.calls || 0), 0);
        const reservedTokens = missionPending.reduce((sum, item) => sum + (item.tokens || 0), 0);
        if (limits.missionCalls != null && calls + reservedCalls + reservation.calls > limits.missionCalls) return {ok: false, denied: 'mission_calls', used: calls, reserved: reservedCalls, requested: reservation.calls, max: limits.missionCalls};
        if (limits.missionTokens != null && tokens + reservedTokens + reservation.tokens > limits.missionTokens) return {ok: false, denied: 'mission_tokens', used: tokens, reserved: reservedTokens, requested: reservation.tokens, max: limits.missionTokens};
      }
      reservations[reservation.id] = reservation;
      addLedgerReservation(ledger, reservation);
      let attemptWrite = null;
      if (system_provider_attempt_event) {
        if (system_provider_attempt_event.state !== 'prepared' || system_provider_attempt_event.reservation_id !== reservation.id) {
          throw new ToolError('invalid_system_provider_attempt', 'System reservation requires its matching prepared attempt event');
        }
        attemptWrite = await prepareFilesystemSystemProviderAttemptWrite(memory, system_provider_attempt_event, transactions, reservation);
      }
      await transactions.commit(`budget-reserve-${reservation.id}`, [
        {path: path.relative(memory.root, file), contents: {...(daily || emptyUsage()), _budget_reservations: reservations, schema: SCHEMA_VERSIONS.usage, day: reservation.day}},
        {path: path.relative(memory.root, ledger.file), contents: ledger},
        ...(attemptWrite && !attemptWrite.duplicate ? [attemptWrite.write] : [])
      ]);
      return {ok: true};
    };
    if (reservation.scope === 'mission') return memory.lockAt(memory.projectDir(reservation.project_id), reserve);
    return reserve();
  });
}

export async function updateFilesystemBudgetReservation(memory, id, update) {
  return withUsageTransactions(memory, async transactions => {
    if (!update?.day) return false;
    const ledger = await readFilesystemActiveBudgetLedger(memory, transactions);
    const reservation = ledger.reservations[id];
    if (!reservation) return false;
    assertReservationSubmission(reservation, update);
    const file = path.join(memory.usageDir(), `${reservation.day}.json`);
    const daily = await readJson(file, null, {root: memory.root});
    assertUsageSchema(daily);
    const reservations = assertBucketMatchesLedger(daily, reservation.day, ledger);
    if (!Object.hasOwn(reservations, id)) throw new ToolError('memory_integrity', 'Budget reservation index is inconsistent', {kind: 'budget_reservation_index_mismatch'});
    let attemptWrite = null;
    if (update.system_provider_attempt_event) {
      if (!['submitted', 'failed_before_effect'].includes(update.system_provider_attempt_event.state) || update.system_provider_attempt_event.reservation_id !== id ||
          (update.status ? update.system_provider_attempt_event.state !== 'submitted' : update.system_provider_attempt_event.state !== 'failed_before_effect')) {
        throw new ToolError('invalid_system_provider_attempt', 'Reservation update requires a matching submitted or pre-effect terminal attempt event');
      }
      attemptWrite = await prepareFilesystemSystemProviderAttemptWrite(memory, update.system_provider_attempt_event, transactions);
    }
    if (update.status) reservations[id] = {...reservations[id], status: update.status, updated_at: update.updated_at};
    else delete reservations[id];
    if (update.status) ledger.reservations[id] = reservations[id];
    else removeLedgerReservation(ledger, id);
    await transactions.commit(`budget-update-${id}-${crypto.randomUUID()}`, [
      {path: path.relative(memory.root, file), contents: {...(daily || emptyUsage()), _budget_reservations: reservations}},
      {path: path.relative(memory.root, ledger.file), contents: ledger},
      ...(attemptWrite && !attemptWrite.duplicate ? [attemptWrite.write] : [])
    ]);
    return true;
  });
}
