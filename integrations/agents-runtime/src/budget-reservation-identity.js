import {ToolError} from './errors.js';

/** A new reservation must not reuse an active provider attempt or call receipt. */
export function assertDistinctReservationIdentity(reservation, active) {
  for (const item of active) {
    if ((reservation.attempt_id && item.attempt_id === reservation.attempt_id) ||
        (reservation.provider_call_id && item.provider_call_id === reservation.provider_call_id)) {
      throw new ToolError('idempotency_conflict', 'Provider attempt or call already belongs to another active reservation');
    }
  }
}

/** Submission is a one-way claim. Replaying it must not authorize another dispatch. */
export function assertReservationSubmission(reservation, update) {
  if (update.status === 'submitted' && (reservation.status !== 'reserved' || update.day !== reservation.day ||
      typeof update.updated_at !== 'string' || !Number.isFinite(Date.parse(update.updated_at)))) {
    throw new ToolError('idempotency_conflict', 'Budget reservation was already submitted or has an invalid submission');
  }
  if (update.status && update.status !== 'submitted') throw new ToolError('invalid_budget_transition', 'Unsupported budget reservation transition');
}
