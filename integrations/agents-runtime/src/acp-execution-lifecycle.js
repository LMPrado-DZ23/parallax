const MAX_CLEANUP_MS = 5_000;

function fail(code, message, details = {}) {
  return Object.assign(new Error(message), {code, retryAllowed: false, ...details});
}

export function raceAbort(promise, signal) {
  if (signal.aborted) return Promise.reject(Object.assign(new Error('ACP task cancelled'), {code:'ABORT_ERR'}));
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(Object.assign(new Error('ACP task cancelled'), {code:'ABORT_ERR'}));
    signal.addEventListener('abort', onAbort, {once:true});
    Promise.resolve(promise).then(value => {
      signal.removeEventListener('abort', onAbort);
      resolve(value);
    }, error => {
      signal.removeEventListener('abort', onAbort);
      reject(error);
    });
  });
}

export async function closeAgent(agent) {
  if (!agent || typeof agent.close !== 'function') {
    throw fail('acp_cleanup_unconfirmed', 'Late ACP launcher returned no closable process handle', {effects:'unknown'});
  }
  const cleanup = await withTimeout(Promise.resolve().then(() => agent.close()), MAX_CLEANUP_MS);
  if (cleanup?.processTreeTerminationConfirmed !== true) {
    throw fail('acp_cleanup_unconfirmed', 'Late ACP process did not confirm process-tree termination', {effects:'unknown'});
  }
  return cleanup;
}

export function withTimeout(promise, timeoutMs) {
  let timer;
  return Promise.race([
    Promise.resolve(promise),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(fail('acp_cleanup_timeout', 'ACP process cleanup exceeded its bounded timeout', {effects:'unknown'})), timeoutMs);
    })
  ]).finally(() => clearTimeout(timer));
}
