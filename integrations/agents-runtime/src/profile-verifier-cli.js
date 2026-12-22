import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {createDockerAcpProfileVerifier} from './docker-acp-profile-verifier.js';

const MAX_INPUT_BYTES = 256 * 1024;

/** Run the production profile verifier and preserve uncertainty about cleanup. */
export async function verifyAcpProfileForCli(profile, verifyProfile = createDockerAcpProfileVerifier()) {
  try {
    return {verified: await verifyProfile(profile) === true, cleanupConfirmed: true};
  } catch (error) {
    return {verified: false, cleanupConfirmed: error?.code !== 'docker_acp_profile_cleanup_unconfirmed'
      && error?.effects !== 'unknown'};
  }
}

async function readProfileInput(input) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of input) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buffer.byteLength;
    if (bytes > MAX_INPUT_BYTES) throw new RangeError('profile input exceeds limit');
    chunks.push(buffer);
  }
  return JSON.parse(Buffer.concat(chunks, bytes).toString('utf8'));
}

/** Stdin-only bounded CLI protocol. It emits no profile data or verifier errors. */
export async function runProfileVerifierCli({stdin = process.stdin, stdout = process.stdout, verifyProfile} = {}) {
  let result;
  try {
    const profile = await readProfileInput(stdin);
    result = await verifyAcpProfileForCli(profile, verifyProfile);
  } catch {
    result = {verified: false, cleanupConfirmed: true};
  }
  stdout.write(`${JSON.stringify(result)}\n`);
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await runProfileVerifierCli();
  if (!result.verified || !result.cleanupConfirmed) process.exitCode = 1;
}
