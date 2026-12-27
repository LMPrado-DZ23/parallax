import {NativeSessionHandles} from './native-session-handles.js';

/**
 * Compose the optional process-local ACP session contract for a trusted host.
 * The host must supply authenticated identity and explicit continuation intent.
 * Neither mission input nor environment variables establish that identity.
 * The host owns receipt storage and must not persist handles across restarts.
 */
export function createAcpNativeSessionResolver({projectId, getHostBinding, vault = new NativeSessionHandles(), ttlMs} = {}) {
  const valid = value => typeof value === 'string' && !!value.trim() && value.length <= 1024 && !/[\u0000-\u001f\u007f]/.test(value);
  if (!valid(projectId) || typeof getHostBinding !== 'function' || !(vault instanceof NativeSessionHandles)
      || !Number.isSafeInteger(ttlMs) || ttlMs < 1 || ttlMs > 86_400_000) {
    throw new TypeError('An explicit trusted ACP host binding and bounded lifetime are required');
  }
  return context => {
    if (context?.job?.project_id !== projectId || !valid(context?.task?.id) || !valid(context?.runtimeId)) {
      throw Object.assign(new Error('ACP native session project scope denied'), {code:'acp_project_scope_denied'});
    }
    const binding = getHostBinding(context);
    // A host may explicitly decline native continuity for this task.
    if (binding === undefined || binding === null) return undefined;
    if (typeof binding.then === 'function' || !valid(binding.principal) || !valid(binding.account)
        || !valid(binding.host) || binding.project !== projectId || typeof binding.onContinuity !== 'function'
        || (binding.handle !== undefined && !valid(binding.handle))) {
      throw Object.assign(new Error('Authenticated ACP host binding required'), {code:'acp_native_scope_invalid'});
    }
    return {vault, principal:binding.principal, account:binding.account, host:binding.host, project:projectId,
      ttlMs, ...(binding.handle !== undefined ? {handle:binding.handle} : {}), onContinuity:binding.onContinuity};
  };
}
