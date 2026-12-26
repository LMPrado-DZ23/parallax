import {ToolError} from './errors.js';
import {assertMissionFence} from './mission-fencing.js';

/** Reserve one dispatch in the same fenced mutation that checks the job limit.
 * Reservations are consumed even if the caller crashes before sending. */
export async function claimSwarmProviderDispatch(memory, job) {
  if (!job.fence || !Number.isSafeInteger(job.providerCallLimit) || job.providerCallLimit < 1 || job.providerCallLimit > 100) {
    throw new ToolError('mission_budget_invalid', 'A fenced swarm job with an explicit call limit is required');
  }
  let claimed = false;
  const updated = await memory.mutateMission(job.project_id, job.mission_id, current => {
    assertMissionFence(current, job.fence);
    const state = current.job_state;
    const loop = current.loop_state;
    if (state?.job_id !== job.id || state.state !== 'running' || loop?.job_id !== job.id ||
        state.provider_call_limit !== job.providerCallLimit || !Number.isSafeInteger(state.provider_calls_used) ||
        state.provider_calls_used < 0 || state.provider_calls_used > job.providerCallLimit ||
        loop.provider_calls_used !== state.provider_calls_used) {
      throw new ToolError('mission_budget_invalid', 'Persisted swarm call budget is missing or inconsistent');
    }
    if (state.provider_calls_used === job.providerCallLimit) return current;
    const used = state.provider_calls_used + 1;
    claimed = true;
    const at = new Date().toISOString();
    return {...current, job_state: {...state, provider_calls_used: used, updated_at: at},
      loop_state: {...loop, provider_calls_used: used, updated_at: at},
      sequence: (current.sequence || 0) + 1, updated_at: at};
  });
  if (claimed) job.providerCallCount = Math.max(job.providerCallCount ?? 0, updated.job_state.provider_calls_used);
  return claimed;
}
