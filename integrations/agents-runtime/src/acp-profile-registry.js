import path from 'node:path';
import {CLI_DISCOVERY_CATALOG} from './cli-discovery-catalog.js';

const OPAQUE_ID = /^[a-z0-9](?:[a-z0-9._-]{0,62})$/;
const IMAGE_DIGEST = /^[a-z0-9][a-z0-9._/:@-]*@sha256:[a-f0-9]{64}$/i;
const FORBIDDEN_KEY = /(?:auth|credential|password|secret|token|api.?key)/i;
const FORBIDDEN_VALUE = /(?:--(?:api[-_]?key|auth(?:entication)?|credential|password|secret|token)(?:=|$)|\bbearer\s+[a-z0-9._~+/-]+=*)/i;
const PROFILE_KEYS = new Set(['id', 'version', 'executableSha256', 'dockerSha256', 'command', 'args', 'env', 'isolation', 'verified',
  'image', 'executable', 'agentWorkspace', 'dockerEndpoint', 'cliAdapter']);
const CLI_ADAPTER_KEYS = new Set(['catalogId', 'version', 'binaryPath', 'binarySha256', 'attestation']);
const CLI_VERSION = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,127}$/;
export const CLI_ADAPTER_ATTESTATION = 'operator/packager-declared';

const agentCliIds = new Set(CLI_DISCOVERY_CATALOG
  .filter(entry => entry.category === 'official' || entry.category === 'multi-provider' || entry.category === 'local-runtime')
  .map(entry => entry.id));

/** Validate an operator/packager declaration; this is not vendor authenticity evidence. */
export function isValidCliAdapter(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) return false;
  const keys = Reflect.ownKeys(value);
  if (keys.some(key => typeof key !== 'string' || !CLI_ADAPTER_KEYS.has(key))) return false;
  if (keys.length !== CLI_ADAPTER_KEYS.size || keys.some(key => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return !descriptor || !Object.hasOwn(descriptor, 'value');
  })) return false;
  return typeof value.catalogId === 'string' && agentCliIds.has(value.catalogId)
    && typeof value.version === 'string' && CLI_VERSION.test(value.version)
    && typeof value.binaryPath === 'string' && /^\/(?!.*(?:^|\/)\.\.?(?:\/|$))(?!.*\/\/)[^\0]+$/.test(value.binaryPath)
    && !value.binaryPath.endsWith('/')
    && typeof value.binarySha256 === 'string' && /^[a-f0-9]{64}$/i.test(value.binarySha256)
    && value.attestation === CLI_ADAPTER_ATTESTATION;
}

function fail(code, message) {
  // Registry checks happen before the Docker/ACP agent process is launched.
  return Object.assign(new Error(message), {code, retryAllowed: false, effects: 'none'});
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
    // Keep ordinary JSON object semantics without assigning through a possible
    // magic property name. Forbidden credential/prototype keys are rejected below.
    result = {};
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== 'string') throw new TypeError('Profile objects cannot have symbol properties');
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !Object.hasOwn(descriptor, 'value')) throw new TypeError('Profile objects cannot contain accessors');
      if (FORBIDDEN_KEY.test(key)) throw fail('acp_profile_auth_forbidden', 'External authentication material is not allowed in ACP profiles');
      Object.defineProperty(result, key, {
        value: cloneSafe(descriptor.value, seen),
        enumerable: true,
        configurable: true,
        writable: true,
      });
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
    if (profile?.cliAdapter !== undefined && !isValidCliAdapter(profile.cliAdapter)) {
      throw fail('acp_profile_invalid', 'ACP CLI adapter declaration is invalid');
    }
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
    if (profile.cliAdapter && (profile.cliAdapter.binaryPath !== profile.executable
        || profile.cliAdapter.binarySha256.toLowerCase() !== profile.executableSha256.toLowerCase())) {
      throw fail('acp_profile_invalid', 'Declared CLI adapter must be the exact verified executable launched by the ACP profile');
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
