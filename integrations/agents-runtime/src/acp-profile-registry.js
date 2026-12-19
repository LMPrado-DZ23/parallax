import path from 'node:path';

const OPAQUE_ID = /^[a-z0-9](?:[a-z0-9._-]{0,62})$/;
const IMAGE_DIGEST = /^[a-z0-9][a-z0-9._/:@-]*@sha256:[a-f0-9]{64}$/i;
const FORBIDDEN_KEY = /(?:auth|credential|password|secret|token|api.?key)/i;
const FORBIDDEN_VALUE = /(?:--(?:api[-_]?key|auth(?:entication)?|credential|password|secret|token)(?:=|$)|\bbearer\s+[a-z0-9._~+/-]+=*)/i;
const PROFILE_KEYS = new Set(['id', 'version', 'executableSha256', 'dockerSha256', 'command', 'args', 'env', 'isolation', 'verified',
  'image', 'executable', 'agentWorkspace', 'dockerEndpoint']);

function fail(code, message) {
  return Object.assign(new Error(message), {code, retryAllowed: false});
}

function cloneSafe(value, seen = new Set()) {
  if (typeof value === 'string') {
    if (FORBIDDEN_VALUE.test(value)) throw fail('acp_profile_auth_forbidden', 'Credential-like values are not allowed in ACP profiles');
    return value;
  }
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (!value || typeof value !== 'object' || seen.has(value)) throw new TypeError('Profile must contain only acyclic JSON data');
  seen.add(value);
  let result;
  if (Array.isArray(value)) {
    const keys = Reflect.ownKeys(value);
    if (keys.some(key => typeof key !== 'string' || (key !== 'length' && !/^(0|[1-9]\d*)$/.test(key)))) {
      throw new TypeError('Profile arrays cannot have extra or symbol properties');
    }
    result = new Array(value.length);
    for (let index = 0; index < value.length; index++) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (!descriptor || !Object.hasOwn(descriptor, 'value')) throw new TypeError('Profile arrays must be dense data arrays');
      result[index] = cloneSafe(descriptor.value, seen);
    }
  } else {
    if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) throw new TypeError('Profile objects must be plain objects');
    result = {};
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== 'string') throw new TypeError('Profile objects cannot have symbol properties');
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !Object.hasOwn(descriptor, 'value')) throw new TypeError('Profile objects cannot contain accessors');
      if (FORBIDDEN_KEY.test(key)) throw fail('acp_profile_auth_forbidden', 'External authentication material is not allowed in ACP profiles');
      result[key] = cloneSafe(descriptor.value, seen);
    }
  }
  seen.delete(value);
  return result;
}

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/** Build a fixed, code-trusted profile registry. Each profile must pass the injected
 * verifier before it can be resolved; renderer data is accepted only as an opaque ID. */
export function createAcpProfileRegistry({profiles, verifyProfile} = {}) {
  if (!Array.isArray(profiles) || typeof verifyProfile !== 'function') {
    throw new TypeError('profiles and an independent verifyProfile callback are required');
  }
  const entries = new Map();
  for (const source of profiles) {
    const profile = cloneSafe(source);
    if (!profile || Array.isArray(profile) || typeof profile !== 'object'
        || Object.keys(profile).some(key => !PROFILE_KEYS.has(key))
        || typeof profile.id !== 'string' || !OPAQUE_ID.test(profile.id)
        || typeof profile.version !== 'string' || !profile.version.trim()
        || typeof profile.executableSha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(profile.executableSha256)
        || typeof profile.dockerSha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(profile.dockerSha256)
        || typeof profile.command !== 'string' || !path.isAbsolute(profile.command) || profile.command.includes('\0')
        || typeof profile.dockerEndpoint !== 'string' || !/^(?:unix:\/\/|npipe:\/\/)/i.test(profile.dockerEndpoint)
        || !dockerEndpointIsLocal(profile.dockerEndpoint)
        || !Array.isArray(profile.args) || profile.args.length > 256
        || profile.args.some(value => typeof value !== 'string' || value.includes('\0') || Buffer.byteLength(value) > 8192)
        || !profile.env || Array.isArray(profile.env) || Object.keys(profile.env).length !== 0) {
      throw fail('acp_profile_invalid', 'ACP profile does not satisfy the fixed Docker runtime contract');
    }
    if (profile.verified !== true || profile.isolation?.filesystem !== 'read_only' || profile.isolation?.network !== 'restricted'
        || !(IMAGE_DIGEST.test(profile.image) || /^sha256:[a-f0-9]{64}$/i.test(profile.image))
        || typeof profile.executable !== 'string' || !/^\/(?!.*(?:^|\/)\.\.?(?:\/|$))(?!.*\/\/)[^\0]+$/.test(profile.executable)
        || profile.executable.endsWith('/') || profile.agentWorkspace !== '/workspace') {
      throw fail('acp_profile_invalid', 'ACP profile does not satisfy the fixed Docker runtime contract');
    }
    if (entries.has(profile.id)) throw fail('acp_profile_duplicate', 'Duplicate ACP profile ID');
    entries.set(profile.id, deepFreeze(profile));
  }

  return Object.freeze({
    async resolve(id) {
      if (typeof id !== 'string' || !OPAQUE_ID.test(id)) throw fail('acp_profile_id_invalid', 'Invalid opaque ACP profile ID');
      const profile = entries.get(id);
      if (!profile) throw fail('acp_profile_not_found', 'ACP profile is not registered');
      let accepted = false;
      try { accepted = await verifyProfile(profile) === true; }
      catch (error) {
        if (error?.effects === 'unknown' || error?.code === 'docker_acp_profile_cleanup_unconfirmed') throw error;
        accepted = false;
      }
      if (!accepted) throw fail('acp_profile_unverified', 'ACP profile verification failed');
      return profile;
    }
  });
}
import {dockerEndpointIsLocal} from './sandbox.js';
