import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import {StringDecoder} from 'node:string_decoder';
import {ToolError} from './errors.js';

import {safeRepository, runGit, gitCommandComplete, isProtectedName} from './workspace.js';
import {runSandboxProcess} from './sandbox-process.js';
// Patch validation in a throwaway copy. The original working tree is never written: the repository is
// cloned into a temporary folder, the diff is applied there and one command from the operator's allowlist
// runs in a bounded Docker tmpfs with a minimal environment and timeout. Off unless DZ23_SANDBOX_ENABLED.
import {runDocker, tail} from './sandbox-docker.js';
export {dockerProducerArgs, classifyDockerProducerExit, dockerSandboxArgs, dockerEndpointIsLocal} from './sandbox-docker.js';
let busy = false;
const GIT_LONG = cfg => ({...cfg, workspaceCommandTimeoutMs: Math.max(cfg.workspaceCommandTimeoutMs || 10_000, 120_000), workspaceMaxOutputChars: 1024 * 1024});
/** Paths a unified diff touches; refuses absolute paths, parent segments, .git and protected names. */
export function patchedFiles(patch) {
  const files = new Set();
  for (const line of String(patch).split(/\r?\n/)) {
    // Symlinks and submodules could point the copy at files outside it.
    if (/^(?:new file|deleted file|old|new) mode (?:120000|160000)\b|^index [0-9a-f]+\.\.[0-9a-f]+ (?:120000|160000)\b/.test(line)) {
      throw new ToolError('patch_denied', 'the patch creates or changes a symbolic link or submodule');
    }
    let match = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
    const paths = match ? [match[1], match[2]] : [];
    match = /^(?:\+\+\+|---) (?:[ab]\/)?(.+?)(?:\t.*)?$/.exec(line);
    if (match && match[1] !== '/dev/null') paths.push(match[1]);
    match = /^(?:rename|copy) (?:from|to) (.+)$/.exec(line);
    if (match) paths.push(match[1]);
    for (const file of paths) {
      const parts = file.split(/[\\/]/);
      if (path.isAbsolute(file) || /^[A-Za-z]:/.test(file) || parts.includes('..') || parts.some(part => part === '.git' || isProtectedName(part))) {
        throw new ToolError('patch_denied', 'the patch touches a protected or out-of-tree path', {path: file.slice(0, 200)});
      }
      files.add(parts.join('/'));
    }
  }
  if (!files.size) throw new ToolError('invalid_request', 'patch must be a unified diff');
  return [...files];
}
const MAX_PENDING_DIRECTORY_PATH_BYTES = 8 * 1024 * 1024;
const MAX_PENDING_DIRECTORY_COUNT = 4096;
export async function directoryBytes(root, limit, blockBytes, openDirectory = fs.opendir, readFileStat = fs.lstat) {
  let total = 0;
  let entriesSeen = 0;
  const pendingPathLimit = Math.min(MAX_PENDING_DIRECTORY_PATH_BYTES, Math.floor(limit / 16));
  let pendingPathBytes = Buffer.byteLength(root);
  if (pendingPathBytes > pendingPathLimit) throw new ToolError('sandbox_limit', 'Git object store exceeds the staging scan queue budget');
  const pending = [root];
  while (pending.length) {
    const current = pending.pop();
    pendingPathBytes -= Buffer.byteLength(current);
    const directory = await openDirectory(current);
    for await (const entry of directory) {
      if (++entriesSeen > 200_000) throw new ToolError('sandbox_limit', 'Git object store exceeds the staging scan entry limit');
      const file = path.join(current, entry.name);
      if (entry.isSymbolicLink()) throw new ToolError('sandbox_setup_failed', 'Git object store contains a symbolic link');
      if (entry.isDirectory()) {
        total += blockBytes;
        if (total > limit) return total;
        const pendingPathSize = Buffer.byteLength(file);
        if (pending.length >= MAX_PENDING_DIRECTORY_COUNT || pendingPathBytes + pendingPathSize > pendingPathLimit) {
          throw new ToolError('sandbox_limit', 'Git object store exceeds the staging scan queue budget');
        }
        pendingPathBytes += pendingPathSize;
        pending.push(file);
      }
      else if (entry.isFile()) {
        const size = (await readFileStat(file)).size;
        total += Math.max(blockBytes, Math.ceil(size / blockBytes) * blockBytes);
        if (total > limit) return total;
      } else throw new ToolError('sandbox_setup_failed', 'Git object store contains an unsupported filesystem entry');
    }
  }
  return total;
}
function gitEnvironment(cfg) {
  const env = {GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_NOSYSTEM: '1', LC_ALL: 'C'};
  for (const name of ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'TEMP', 'TMP']) if (process.env[name]) env[name] = process.env[name];
  if (cfg.gitConfigGlobalPath) env.GIT_CONFIG_GLOBAL = cfg.gitConfigGlobalPath;
  return env;
}
async function checkoutBytes(cfg, cwd, limit, blockBytes) {
  const args = ['-c', 'core.fsmonitor=false', '-c', 'core.pager=cat', '-c', 'core.hooksPath=', '-c', 'diff.external=', '--no-pager', 'ls-tree', '-r', '-l', '-z', 'HEAD'];
  return new Promise((resolve, reject) => {
    const child = spawn('git', args, {cwd, env: gitEnvironment(cfg), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true});
    const decoder = new StringDecoder('utf8');
    let carry = '';
    let total = 0;
    let count = 0;
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => child.kill('SIGKILL'), cfg.workspaceCommandTimeoutMs || 10_000);
    const fail = error => { if (settled) return; settled = true; clearTimeout(timer); child.kill('SIGKILL'); reject(error); };
    const consume = record => {
      if (!record) return;
      const tab = record.indexOf('\t');
      const fields = (tab < 0 ? record : record.slice(0, tab)).trim().split(/\s+/);
      if (fields.length !== 4 || (fields[3] !== '-' && !/^\d+$/.test(fields[3]))) throw new ToolError('sandbox_setup_failed', 'could not measure Git checkout size');
      if (fields[1] !== 'commit' && fields[3] === '-') throw new ToolError('sandbox_setup_failed', 'could not measure Git checkout size');
      const size = fields[3] === '-' ? 0 : Number(fields[3]);
      if (size > Number.MAX_SAFE_INTEGER / 2) throw new ToolError('sandbox_limit', 'repository checkout size cannot be represented safely');
      const filename = tab < 0 ? '' : record.slice(tab + 1);
      const directories = filename ? filename.split('/').length - 1 : 0;
      // A CRLF checkout can add at most one byte per input byte; reserve 2x per tracked blob.
      total += directories * blockBytes + Math.max(blockBytes, Math.ceil((size * 2) / blockBytes) * blockBytes);
      if (++count > 200_000 || total > limit) throw new ToolError('sandbox_limit', 'repository checkout exceeds the staging size limit');
    };
    child.stdout.on('data', chunk => {
      try {
        carry += decoder.write(chunk);
        let end;
        while ((end = carry.indexOf('\0')) !== -1) { consume(carry.slice(0, end)); carry = carry.slice(end + 1); }
        if (carry.length > 8192) throw new ToolError('sandbox_setup_failed', 'malformed Git tree response');
      } catch (error) { fail(error); }
    });
    child.stderr.on('data', chunk => { if (stderr.length < 4096) stderr += chunk.toString('utf8').slice(0, 4096 - stderr.length); });
    child.on('error', () => fail(new ToolError('git_unavailable', 'git is not installed or not on PATH')));
    child.on('close', code => {
      if (settled) return;
      clearTimeout(timer);
      try {
        carry += decoder.end();
        if (carry) consume(carry);
      } catch (error) { settled = true; reject(error); return; }
      settled = true;
      if (code !== 0) reject(new ToolError('sandbox_setup_failed', 'could not inspect repository checkout', {detail: tail(stderr, 1000)}));
      else resolve(total);
    });
  });
}
async function enforceStagingLimit(cfg, repo, patchBytes, {signal} = {}) {
  const max = cfg.sandboxMaxStagingBytes || 768 * 1024 * 1024;
  const unsupportedAttributes = await runGit(cfg, repo, ['grep', '-I', '-q', '-E', '-e', '(^|[[:space:]])[-!]?(working-tree-encoding|ident)(=|[[:space:]]|$)',
    'HEAD', '--', ':(glob)**/.gitattributes'], {signal});
  if(unsupportedAttributes.termination_failed)return {termination_failed:true};
  if(signal?.aborted)return {cancelled:true,termination_failed:unsupportedAttributes.termination_failed===true};
  if (unsupportedAttributes.timed_out || unsupportedAttributes.output_limit_exceeded || unsupportedAttributes.termination_failed) {
    throw new ToolError('sandbox_setup_failed', 'could not completely inspect Git checkout attributes');
  }
  if (unsupportedAttributes.code === 0) throw new ToolError('sandbox_setup_failed', 'Git checkout attributes with unbounded size conversion are not supported');
  if (unsupportedAttributes.code !== 1) throw new ToolError('sandbox_setup_failed', 'could not inspect Git checkout attributes');
  const objectsPath = await runGit(cfg, repo, ['rev-parse', '--git-path', 'objects'], {signal});
  if(objectsPath.termination_failed)return {termination_failed:true};
  if(signal?.aborted)return {cancelled:true,termination_failed:objectsPath.termination_failed===true};
  if (!gitCommandComplete(objectsPath)) throw new ToolError('sandbox_setup_failed', 'could not locate Git object store');
  const unresolvedObjects = path.resolve(repo, objectsPath.stdout.trim());
  if ((await fs.lstat(unresolvedObjects)).isSymbolicLink()) throw new ToolError('sandbox_setup_failed', 'Git object store must not be a symbolic link');
  const objects = await fs.realpath(unresolvedObjects);
  const alternates = await fs.readFile(path.join(objects, 'info', 'alternates'), 'utf8').catch(error => error.code === 'ENOENT' ? '' : Promise.reject(error));
  if (alternates.trim()) throw new ToolError('sandbox_setup_failed', 'Git object alternates are not supported by bounded staging');
  const gitDirPath = await runGit(cfg, repo, ['rev-parse', '--absolute-git-dir'], {signal});
  if(gitDirPath.termination_failed)return {termination_failed:true};
  if(signal?.aborted)return {cancelled:true,termination_failed:gitDirPath.termination_failed===true};
  const commonDirPath = await runGit(cfg, repo, ['rev-parse', '--git-common-dir'], {signal});
  if(commonDirPath.termination_failed)return {termination_failed:true};
  if(signal?.aborted)return {cancelled:true,termination_failed:commonDirPath.termination_failed===true};
  if (!gitCommandComplete(gitDirPath) || !gitCommandComplete(commonDirPath)) throw new ToolError('sandbox_setup_failed', 'could not locate Git metadata for staging estimate');
  const unresolvedGitDir = path.resolve(repo, gitDirPath.stdout.trim());
  const unresolvedCommonDir = path.resolve(repo, commonDirPath.stdout.trim());
  for (const candidate of new Set([unresolvedGitDir, unresolvedCommonDir])) {
    if ((await fs.lstat(candidate)).isSymbolicLink()) throw new ToolError('sandbox_setup_failed', 'Git metadata directory must not be a symbolic link');
  }
  const gitDir = await fs.realpath(unresolvedGitDir);
  const commonDir = await fs.realpath(unresolvedCommonDir);
  const metadata = [...new Set([unresolvedGitDir, unresolvedCommonDir])];
  const canonical = [];
  for (const candidate of metadata) {
    const real = await fs.realpath(candidate);
    if ((await fs.lstat(candidate)).isSymbolicLink()) throw new ToolError('sandbox_setup_failed', 'Git metadata directory must not be a symbolic link');
    if (!canonical.some(parent => { const relative = path.relative(parent, real); return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative)); })) canonical.push(real);
  }
  if (!canonical.some(parent => { const relative = path.relative(parent, objects); return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative)); })) canonical.push(objects);
  const stats = await fs.statfs(os.tmpdir()).catch(() => null);
  if (!Number.isSafeInteger(stats?.bsize) || stats.bsize <= 0) {
    throw new ToolError('sandbox_setup_failed', 'could not determine temp filesystem block size for bounded staging');
  }
  // Docker's /work tmpfs is Linux 4 KiB; use the larger host temp block size for both stages.
  const blockBytes = Math.max(stats.bsize, 4096);
  let metadataBytes = 0;
  for (const directory of canonical) {
    metadataBytes += await directoryBytes(directory, max - metadataBytes, blockBytes);
    if (metadataBytes > max) break;
  }
  const checkout = await checkoutBytes(cfg, repo, max, blockBytes);
  // Reserve 25% headroom for Git metadata/indexes, filesystem block rounding and the patch file.
  const estimated = Math.ceil((metadataBytes + checkout + patchBytes) * 1.25) + 16 * 1024 * 1024;
  if (estimated > max) throw new ToolError('sandbox_limit', 'repository staging estimate exceeds DZ23_SANDBOX_MAX_STAGING_BYTES',
    {estimated_bytes: estimated, max_bytes: max});
  return {estimated, gitDir, commonDir};
}
export async function patchValidate(cfg, {workspace, patch, command, timeout_ms, expectedSnapshot, signal} = {}) {
  const cancelledBeforeStart=()=>({mode:cfg.sandboxMode==='process'?'process':'docker',network:cfg.sandboxMode==='process'?'not_isolated':'none',
    applied:false,passed:false,cancel_requested:true,cancelled:true,termination_failed:false,cancelled_before_start:true,
    command,stdout:'',stderr:'',exit_code:null,timed_out:false,duration_ms:0});
  const cancellationAfterGit=result=>{
    if(result?.termination_failed===true) {
      preserveTmp=true;
      return {...cancelledBeforeStart(),cancelled:false,termination_failed:true};
    }
    return cancelledBeforeStart();
  };
  if (signal?.aborted) return cancelledBeforeStart();
  if (!cfg.sandboxEnabled) throw new ToolError('sandbox_disabled', 'patch validation is disabled; set DZ23_SANDBOX_ENABLED=true and DZ23_SANDBOX_COMMANDS');
  if (!(cfg.sandboxCommands || []).includes(command)) throw new ToolError('command_not_allowed', 'command must match one entry of DZ23_SANDBOX_COMMANDS exactly', {allowed: cfg.sandboxCommands || []});
  if (cfg.sandboxMode === 'process' && process.platform === 'win32' && !process.env.DZ23_WINDOWS_JOB_ADDON_PATH) {
    throw new ToolError('sandbox_setup_failed', 'Windows process sandbox requires a configured native Job Object addon');
  }
  const files = patchedFiles(patch);
  const patchBytes = Buffer.byteLength(patch, 'utf8');
  if (busy) throw new ToolError('sandbox_busy', 'another patch validation is running');
  busy = true;
  let tmp;
  let preserveTmp = false;
  try {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-sandbox-'));
    if (signal?.aborted) return cancelledBeforeStart();
    const home = path.join(tmp, 'home');
    await fs.mkdir(home);
    if (signal?.aborted) return cancelledBeforeStart();
    const gitConfigGlobalPath = path.join(home, 'gitconfig');
    await fs.writeFile(gitConfigGlobalPath, '');
    if (signal?.aborted) return cancelledBeforeStart();
    const sandboxCfg = {...cfg, gitConfigGlobalPath};
    const repository = await safeRepository(sandboxCfg, workspace, {signal});
    const {real, toplevel} = repository;
    preserveTmp ||= repository.termination_failed===true;
    if (signal?.aborted) return cancellationAfterGit(repository);
    const head = await runGit(sandboxCfg, toplevel, ['rev-parse', 'HEAD'], {signal});
    preserveTmp ||= head.termination_failed===true;
    if (signal?.aborted) return cancellationAfterGit(head);
    if (!gitCommandComplete(head)) throw new ToolError('git_no_commits', 'the repository has no readable commit to validate against');
    if (expectedSnapshot && (expectedSnapshot.workspace !== real || expectedSnapshot.repository !== toplevel ||
        expectedSnapshot.head !== head.stdout.trim())) {
      throw new ToolError('sandbox_approval_mismatch', 'workspace repository changed after patch validation was approved');
    }
    const long = GIT_LONG(sandboxCfg);
    const staging = await enforceStagingLimit(long, toplevel, patchBytes, {signal});
    preserveTmp ||= staging?.termination_failed===true;
    if(staging?.termination_failed) throw new ToolError('sandbox_setup_failed','Git process termination could not be confirmed during staging');
    if (signal?.aborted) return cancellationAfterGit(staging);
    const stagingEstimateBytes = staging.estimated;
    const patchFile = path.join(tmp, 'change.diff');
    await fs.writeFile(patchFile, patch.endsWith('\n') ? patch : `${patch}\n`);
    if (signal?.aborted) return cancelledBeforeStart();
    const timeoutMs = Math.min(timeout_ms || cfg.sandboxTimeoutMs || 300_000, cfg.sandboxTimeoutMs || 300_000);
    let result;
    if (cfg.sandboxMode === 'process') {
      const work = path.join(tmp, 'work');
      const cloned=await runGit(long, tmp, ['clone', '--no-hardlinks', '--no-checkout', '--quiet', toplevel, work], {signal});
      preserveTmp ||= cloned.termination_failed===true;
      if(signal?.aborted)return cancellationAfterGit(cloned);
      if (!gitCommandComplete(cloned)) throw new ToolError('sandbox_setup_failed', 'could not copy the repository');
      const checkedOut=await runGit(long, work, ['checkout', '--quiet', '--detach', head.stdout.trim()], {signal});
      preserveTmp ||= checkedOut.termination_failed===true;
      if(signal?.aborted)return cancellationAfterGit(checkedOut);
      if (!gitCommandComplete(checkedOut)) throw new ToolError('sandbox_setup_failed', 'could not check out HEAD');
      const check = await runGit(long, work, ['apply', '--check', '--whitespace=nowarn', patchFile], {signal});
      preserveTmp ||= check.termination_failed===true;
      if(signal?.aborted)return cancellationAfterGit(check);
      if (!gitCommandComplete(check)) throw new ToolError('patch_rejected', 'the patch does not apply to HEAD', {detail: tail(check.stderr || check.stdout, 2000)});
      const applied=await runGit(long, work, ['apply', '--whitespace=nowarn', patchFile], {signal});
      preserveTmp ||= applied.termination_failed===true;
      if(signal?.aborted)return cancellationAfterGit(applied);
      if (!gitCommandComplete(applied)) throw new ToolError('patch_rejected', 'the patch could not be applied');
      result = await runSandboxProcess(cfg, {command, work, home, timeoutMs, signal});
      preserveTmp = result.termination_failed === true;
    } else {
      const objectFormat = await runGit(sandboxCfg, toplevel, ['rev-parse', '--show-object-format'], {signal});
      preserveTmp ||= objectFormat.termination_failed===true;
      if(signal?.aborted)return cancellationAfterGit(objectFormat);
      if (!gitCommandComplete(objectFormat) || !['sha1', 'sha256'].includes(objectFormat.stdout.trim())) {
        throw new ToolError('sandbox_setup_failed', 'unsupported Git object format for Docker staging');
      }
      result = await runDocker(long, {commonDir: staging.commonDir, gitDir: staging.gitDir, head: head.stdout.trim(), objectFormat: objectFormat.stdout.trim(), patchFile,
        command, home, timeoutMs, signal});
      preserveTmp ||= result.cleanup_failed===true||result.termination_failed===true;
      if (result.cleanup_failed) throw new ToolError('sandbox_setup_failed', 'Docker sandbox container cleanup did not complete reliably', {
        cleanup_error: result.cleanup_error || 'docker_cleanup_unclassified', timed_out: result.timed_out});
      if (result.timed_out && !result.stage_ready) throw new ToolError('sandbox_setup_failed', 'Docker repository staging timed out');
      if (result.producer_failure === 'terminated') throw new ToolError('sandbox_setup_failed', 'Docker Git producer was terminated; the cause is not confirmed as a resource limit');
      if (result.producer_failure === 'git') throw new ToolError('sandbox_setup_failed', 'Docker producer could not read the repository Git objects');
      if (result.producer_failure) throw new ToolError('sandbox_setup_failed', 'Docker producer could not prepare the repository pack');
      if (result.spawn_error) throw new ToolError('sandbox_setup_failed', 'Docker could not start patch validation', {detail: result.spawn_error});
      if (result.stage_failure === 'limit') throw new ToolError('sandbox_limit', 'repository staging exceeded the Docker tmpfs limit', {detail: tail(result.stderr, 1000)});
      if (result.stage_failure === 'patch') throw new ToolError('patch_rejected', 'the patch does not apply to HEAD', {detail: tail(result.stderr, 2000)});
      if (result.stage_failure === 'git') throw new ToolError('sandbox_setup_failed', 'Docker sandbox image must include Git', {detail: 'Build the default image with npm run sandbox:build-image or choose an image with Git.'});
      if (result.stage_failure) throw new ToolError('sandbox_setup_failed', 'Docker could not prepare the bounded repository staging', {detail: tail(result.stderr, 1000)});
    }
    const {stage_failure: _stageFailure, stage_ready: _stageReady, producer_error: _producerError, ...runResult} = result;
    return {mode: cfg.sandboxMode === 'process' ? 'process' : 'docker', network: cfg.sandboxMode === 'process' ? 'not_isolated' : 'none',
      head: head.stdout.trim().slice(0, 40), files_changed: files, applied: true, command,
      passed: result.exit_code === 0 && !result.timed_out && !result.termination_failed && !result.output_limit_exceeded, ...runResult,
      staging_estimate_bytes: stagingEstimateBytes, staging_limit_bytes: cfg.sandboxMaxStagingBytes || 768 * 1024 * 1024,
      staging_enforcement: cfg.sandboxMode === 'process' ? 'preflight_estimate_only' : 'docker_work_tmpfs', original_workspace_modified: false};
  } catch(error) {
    if(error?.termination_failed===true)preserveTmp=true;
    throw error;
  } finally {
    if (tmp && !preserveTmp) await fs.rm(tmp, {recursive: true, force: true, maxRetries: 10, retryDelay: 200}).catch(() => undefined);
    busy = false;
  }
}
