import {createHash, randomUUID} from 'node:crypto';
import {execFile as nodeExecFile} from 'node:child_process';
import {promisify} from 'node:util';
import {lstat, open, mkdtemp, readFile, rm} from 'node:fs/promises';
import {constants as fsConstants} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createDockerAcpProcessAdapter} from './docker-acp-process.js';
import {isValidCliAdapter} from './acp-profile-registry.js';
import {dockerEndpointIsLocal} from './sandbox.js';

const execFile = promisify(nodeExecFile);
const HASH = /^[a-f0-9]{64}$/i;
const DIGEST = /@sha256:([a-f0-9]{64})$/i;
const SAFE_ID = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/;
const IMAGE_ID = /^sha256:[a-f0-9]{64}$/i;
const envFor = (platform, source = process.env) => Object.fromEntries(Object.entries(source)
  .filter(([key, value]) => value !== undefined && /^(?:SYSTEMROOT|SYSTEMDRIVE|WINDIR|TEMP|TMP|TMPDIR)$/i.test(key)
    && (platform !== 'win32' || /^(?:SYSTEMROOT|SYSTEMDRIVE|WINDIR|TEMP|TMP)$/i.test(key))));
const digestOf = image => DIGEST.exec(image)?.[1]?.toLowerCase();
const error = (code, message) => Object.assign(new Error(message), {code, retryAllowed: false});

async function sha256File(file, io) {
  const h = await io.open(file, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
  try {
    const stat = await h.stat();
    if (!stat.isFile()) throw new Error('not a regular file');
    const hash = createHash('sha256');
    for await (const chunk of h.createReadStream({autoClose: false})) hash.update(chunk);
    return hash.digest('hex');
  } finally { await h.close(); }
}

/** Build a fail-closed verifier. Docker commands use execFile argv, a pinned local endpoint,
 * a minimal host environment, and never start a container or ask Docker to pull an image. */
export function createDockerAcpProfileVerifier({runDocker, io = {lstat, open, readFile, mkdtemp, rm}, tmpRoot = os.tmpdir(),
  timeoutMs = 5000, env = process.env, platform = process.platform, hashFile = file => sha256File(file, io)} = {}) {
  if (runDocker !== undefined && typeof runDocker !== 'function') throw new TypeError('runDocker must be a function');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 60_000) throw new TypeError('invalid Docker verifier timeout');
  const run = runDocker ?? ((command, args, options) => execFile(command, args, options));
  const safeEnv = Object.freeze(envFor(platform, env));
  return async function verifyProfile(profile) {
    let createAttempted = false;
    let createReceiptKnown = false;
    let createdContainerId;
    let containerName;
    let tempDir;
    let primaryError;
    try {
      if (!profile || typeof profile !== 'object' || profile.verified !== true || !SAFE_ID.test(profile.id ?? '')
          || !HASH.test(profile.dockerSha256 ?? '') || !HASH.test(profile.executableSha256 ?? '')
          || typeof profile.command !== 'string' || !path.isAbsolute(profile.command)
          || typeof profile.dockerEndpoint !== 'string' || !dockerEndpointIsLocal(profile.dockerEndpoint)
          || !(profile.dockerEndpoint.startsWith('unix://') || profile.dockerEndpoint.startsWith('npipe://'))
          || typeof profile.image !== 'string' || !(digestOf(profile.image) || IMAGE_ID.test(profile.image))) return false;
      if (profile.cliAdapter !== undefined && !isValidCliAdapter(profile.cliAdapter)) return false;
      if (profile.cliAdapter && (profile.cliAdapter.binaryPath !== profile.executable
          || profile.cliAdapter.binarySha256.toLowerCase() !== profile.executableSha256.toLowerCase())) return false;
      // Constructor validates all fields using the production adapter contract; its launcher is not invoked.
      createDockerAcpProcessAdapter({profile, workspace: platform === 'win32' ? 'C:\\dz23-profile-check' : '/dz23-profile-check', hostPlatform: platform});
      const docker = await io.lstat(profile.command);
      if (!docker.isFile() || docker.isSymbolicLink() || docker.size < 1) return false;
      if (await hashFile(profile.command) !== profile.dockerSha256.toLowerCase()) return false;
      const base = ['--host', profile.dockerEndpoint];
      await run(profile.command, [...base, 'info'], {timeout: timeoutMs, windowsHide: true, shell: false, env: safeEnv, maxBuffer: 1024 * 1024});
      if (IMAGE_ID.test(profile.image)) {
        const inspected = await run(profile.command, [...base, 'image', 'inspect', '--format', '{{.Id}}', profile.image],
          {timeout: timeoutMs, windowsHide: true, shell: false, env: safeEnv, maxBuffer: 4096});
        if (String(inspected.stdout ?? '').trim().toLowerCase() !== profile.image.toLowerCase()) return false;
      } else {
        const inspected = await run(profile.command, [...base, 'image', 'inspect', '--format', '{{json .RepoDigests}}', profile.image],
          {timeout: timeoutMs, windowsHide: true, shell: false, env: safeEnv, maxBuffer: 1024 * 1024});
        const repoDigests = JSON.parse(String(inspected.stdout ?? ''));
        if (!Array.isArray(repoDigests) || !repoDigests.some(item => item === profile.image)) return false;
      }
      containerName = `dz23-acp-profile-${randomUUID()}`;
      createAttempted = true;
      const created = await run(profile.command, [...base, 'create', '--pull=never', '--network', 'none', '--name', containerName, '--entrypoint', '/bin/true', profile.image],
        {timeout: timeoutMs, windowsHide: true, shell: false, env: safeEnv, maxBuffer: 4096});
      const containerId = String(created.stdout ?? '').trim();
      if (!/^[a-f0-9]{12,64}$/i.test(containerId)) return false;
      createReceiptKnown = true;
      createdContainerId = containerId;
      tempDir = await io.mkdtemp(path.join(tmpRoot, 'dz23-acp-profile-'));
      const copied = path.join(tempDir, 'executable');
      await run(profile.command, [...base, 'cp', `${containerName}:${profile.executable}`, copied],
        {timeout: timeoutMs, windowsHide: true, shell: false, env: safeEnv, maxBuffer: 4096});
      const entry = await io.lstat(copied);
      if (!entry.isFile() || entry.isSymbolicLink() || entry.size < 1) return false;
      if (await hashFile(copied) !== profile.executableSha256.toLowerCase()) return false;
      return true;
    } catch (cause) {
      primaryError = cause;
      return false;
    } finally {
      let cleanupOk = true;
      if (createAttempted) {
        try {
          const docker = ['--host', profile.dockerEndpoint];
          if (createReceiptKnown && createdContainerId) {
            // The create receipt is authoritative for this invocation. Remove
            // by ID directly so a delayed `ps` listing cannot leave an orphan.
            await run(profile.command, [...docker, 'rm', '--force', createdContainerId],
              {timeout: timeoutMs, windowsHide: true, shell: false, env: safeEnv, maxBuffer: 4096});
            const remaining = await run(profile.command, [...docker, 'ps', '-aq', '--filter', `id=${createdContainerId}`],
              {timeout: timeoutMs, windowsHide: true, shell: false, env: safeEnv, maxBuffer: 4096});
            if (String(remaining.stdout ?? '').trim()) cleanupOk = false;
          } else {
            // A failed/timed-out create can still have created the deterministically
            // named container. Ask Docker to remove that exact generated name
            // directly; then require a fresh listing to confirm its absence.
            await run(profile.command, [...docker, 'rm', '--force', containerName],
              {timeout: timeoutMs, windowsHide: true, shell: false, env: safeEnv, maxBuffer: 4096});
            const remaining = await run(profile.command, [...docker, 'ps', '-aq', '--filter', `name=${containerName}`],
              {timeout: timeoutMs, windowsHide: true, shell: false, env: safeEnv, maxBuffer: 4096});
            if (String(remaining.stdout ?? '').trim()) cleanupOk = false;
          }
        } catch { cleanupOk = false; }
      }
      if (tempDir) {
        try { await io.rm(tempDir, {recursive: true, force: true}); }
        catch { cleanupOk = false; }
      }
      if (!cleanupOk) throw error('docker_acp_profile_cleanup_unconfirmed', 'Docker ACP profile verification cleanup could not be confirmed');
      void primaryError;
    }
  };
}
