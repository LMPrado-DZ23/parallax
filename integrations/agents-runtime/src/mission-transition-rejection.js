import {assertJobTransition} from './mission-job-state.js';

// Only errors thrown by validation inside the mutation callback prove that
// this mutation did not reach the store's write step.
const rejectedInMutation = new WeakSet();

export function assertPersistedJobTransition(from, to) {
  try {
    assertJobTransition(from, to);
  } catch (error) {
    if (error?.code === 'invalid_job_transition') rejectedInMutation.add(error);
    throw error;
  }
}

export function isPersistedTransitionRejection(error) {
  return typeof error === 'object' && error !== null && rejectedInMutation.has(error);
}

export function canHandleTransitionRejection(error, job) {
  return isPersistedTransitionRejection(error) && !job.persistenceError && !job.fenceError;
}
