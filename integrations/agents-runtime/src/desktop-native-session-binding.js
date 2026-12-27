import {NativeSessionHandles} from './native-session-handles.js';
import {timingSafeEqual} from 'node:crypto';

const TOOL = 'parallax_private_native_session_bind';
const HASH = /^[a-f0-9]{64}$/;
const MISSION = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;

/** Private parent/child stdio bootstrap. Never register this as a public MCP tool.
 * Identity describes the local OS account, not an authenticated provider account.
 * Native IDs and handles remain in this runtime process. No implicit resume. */
export function createDesktopNativeSessionBinding(projectId, capability) {
  if (!/^parallax-[a-f0-9]{32}$/.test(projectId ?? '')) throw new TypeError('Invalid project');
  if (typeof capability !== 'string' || !HASH.test(capability)) throw new TypeError('Invalid native bootstrap capability');
  const expectedCapability = Buffer.from(capability, 'hex');
  let binding;
  const vault = new NativeSessionHandles();
  const receipts = new Map();
  const nativeSessionHost = {
    vault, ttlMs: 60 * 60 * 1000,
    getHostBinding({job, task, runtimeId}) {
      if (!binding) return undefined;
      if (job?.project_id !== projectId || job?.mission_id !== binding.missionId
          || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(task?.id ?? '') || typeof runtimeId !== 'string') {
        throw Object.assign(new Error('Desktop native session scope denied'), {code:'acp_project_scope_denied'});
      }
      const key = JSON.stringify([job.mission_id, task.id, runtimeId]);
      return {principal:binding.principal, account:binding.account, host:binding.host, project:projectId,
        onContinuity(receipt) {
          // Keep the receipt private. A new attempt always creates a fresh session
          // until a separate, explicit continuation policy is available.
          if (receipts.size >= 256 && !receipts.has(key)) receipts.delete(receipts.keys().next().value);
          receipts.set(key, receipt);
        }};
    },
  };
  function intercept(message) {
    if (message?.method !== 'tools/call' || message?.params?.name !== TOOL) return undefined;
    const args = message.params.arguments;
    const valid = message.jsonrpc === '2.0' && (typeof message.id === 'string' || Number.isFinite(message.id))
      && args && typeof args === 'object' && !Array.isArray(args)
      && Object.keys(args).sort().join(',') === 'account,capability,host,missionId,principal,projectId,version'
      && typeof args.capability === 'string' && HASH.test(args.capability)
      && timingSafeEqual(Buffer.from(args.capability, 'hex'), expectedCapability)
      && args.version === 1 && args.projectId === projectId && typeof args.missionId === 'string' && MISSION.test(args.missionId)
      && ['principal','account','host'].every(key => typeof args[key] === 'string' && HASH.test(args[key]));
    if (!valid || binding) {
      return {status:200, response:{jsonrpc:'2.0', id:message.id ?? null,
        error:{code:-32602, message:'Native session binding rejected'}}};
    }
    const {capability: _capability, ...identity} = args;
    binding = Object.freeze(identity);
    return {status:200, response:{jsonrpc:'2.0', id:message.id,
      result:{content:[{type:'text',text:JSON.stringify({version:1, bound:true})}]}}};
  }
  return {nativeSessionHost, intercept};
}
