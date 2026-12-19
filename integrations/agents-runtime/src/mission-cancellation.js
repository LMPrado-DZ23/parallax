import {ToolError} from './errors.js';

export function stopError(signal) {
  if (signal.reason?.code === 'mission_lease_lost') return signal.reason;
  return signal.reason?.name === 'TimeoutError'
    ? new ToolError('deadline_exceeded', 'Mission job exceeded its deadline')
    : new ToolError('cancelled', 'Mission job was cancelled');
}

export function uncertainDagNodes(dag) {
  return Object.entries(dag || {}).filter(([, entry]) => entry.status === 'uncertain')
    .map(([id, entry]) => ({id, status: entry.status, error: entry.error || 'effect_outcome_unknown'}));
}

export async function settleStoppedDag({nodes, state, running, persist, setStatus}) {
  const settling = [];
  const stopping = [...running.entries()];
  for (const node of nodes) {
    if (state[node.id].status === 'retry_wait') setStatus(state[node.id], 'cancelled', {finished_at: new Date().toISOString()});
  }
  for (const [id, work] of stopping) {
    const entry = state[id];
    const node = nodes.find(candidate => candidate.id === id);
    if (entry.status !== 'running') {
      settling.push(work);
      continue;
    }
    if (node?.executor === 'acp') settling.push(work);
    else {
      entry.attempt_status = 'outcome_unknown';
      setStatus(entry, 'uncertain', {error: 'effect_outcome_unknown', finished_at: new Date().toISOString()});
      work.catch(() => undefined);
    }
  }
  await Promise.allSettled(settling);
  for (const [id] of stopping) {
    const entry = state[id];
    if (entry.status === 'running' && nodes.find(node => node.id === id)?.executor === 'acp') {
      entry.attempt_status = 'outcome_unknown';
      setStatus(entry, 'uncertain', {error: 'effect_outcome_unknown', finished_at: new Date().toISOString()});
    }
  }
  running.clear();
  await persist();
}
