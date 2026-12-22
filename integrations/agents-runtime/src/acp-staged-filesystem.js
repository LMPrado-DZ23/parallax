import path from 'node:path';
import {createHash} from 'node:crypto';
import {ToolError} from './errors.js';
import {closeNativeWorkspace, nativeWorkspaceEnabled, openNativeWorkspace, resolveNativeWorkspace} from './native-workspace.js';
import {isProtectedName} from './workspace.js';
import {maskSecrets} from './privacy.js';

const denied = () => new ToolError('workspace_denied', 'ACP staged file access is not authorized');
const digest = value => createHash('sha256').update(value).digest('hex');

function utf8(bytes) {
  try {
    const text = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
    if (!Buffer.from(text, 'utf8').equals(bytes)) throw denied();
    return text;
  } catch {
    throw denied();
  }
}

function validateRelative(root, requested) {
  if (typeof requested !== 'string' || !path.isAbsolute(requested) || requested.includes('\0')
      || /^(?:\\\\|\/\/)/.test(requested) || /^[a-z][a-z0-9+.-]*:\/\//i.test(requested)
      || requested.split(/[\\/]/).includes('..')) throw denied();
  const relative = path.relative(root, path.resolve(requested));
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw denied();
  if (relative.split(/[\\/]/).some(isProtectedName)) throw denied();
  return relative.split(path.sep).join('/');
}

/**
 * Pure in-memory overlay used by the production native-backed broker and unit tests.
 * `readOriginal` is a trusted, handle-relative reader; this function never writes files.
 */
export function createAcpStagedOverlay({workspaceRoot, readOriginal, maxFileBytes,
  maxTotalBytes = 4 * 1024 * 1024, maxFiles = 128, closeWorkspace = () => {}} = {}) {
  if (typeof workspaceRoot !== 'string' || !path.isAbsolute(workspaceRoot) || typeof readOriginal !== 'function') {
    throw new TypeError('absolute workspaceRoot and trusted readOriginal callback are required');
  }
  for (const [name, value, max] of [
    ['maxFileBytes', maxFileBytes, 5 * 1024 * 1024],
    ['maxTotalBytes', maxTotalBytes, 64 * 1024 * 1024],
    ['maxFiles', maxFiles, 2048]
  ]) {
    if (!Number.isSafeInteger(value) || value < 1 || value > max) throw new RangeError(`${name} is outside the permitted range`);
  }

  const bases = new Map();
  const changes = new Map();
  let cachedBaseBytes = 0;
  let discarded = false;
  let workspaceClosed = false;
  const ensureActive = () => { if (discarded) throw denied(); };
  const resolve = requested => {
    ensureActive();
    return validateRelative(workspaceRoot, requested);
  };
  const readBytes = async (relative, signal) => {
    if (signal?.aborted) throw new ToolError('cancelled', 'ACP file request was cancelled');
    let bytes;
    try { bytes = await readOriginal(relative, {maxBytes: maxFileBytes, signal}); }
    catch { throw denied(); }
    ensureActive();
    if (signal?.aborted) throw new ToolError('cancelled', 'ACP file request was cancelled');
    if (!Buffer.isBuffer(bytes) || bytes.byteLength > maxFileBytes) throw denied();
    return Buffer.from(bytes);
  };
  const readBase = async (relative, signal) => {
    let base = bases.get(relative);
    if (!base) {
      if (bases.size >= maxFiles) throw new ToolError('workspace_limit', 'ACP staged file limit exceeded');
      const bytes = await readBytes(relative, signal);
      if (cachedBaseBytes + bytes.byteLength > maxTotalBytes) throw new ToolError('workspace_limit', 'ACP staged baseline byte limit exceeded');
      const content = utf8(bytes);
      base = {bytes, content, sha256: digest(bytes)};
      bases.set(relative, base);
      cachedBaseBytes += bytes.byteLength;
    }
    return base;
  };
  const totalStagedBytes = (replacingPath, replacementBytes) => {
    let total = replacementBytes;
    for (const [relative, change] of changes) if (relative !== replacingPath) total += change.bytes;
    return total;
  };

  return {
    async readTextFile({path: requested, line = 1, limit = 10_000, signal} = {}) {
      if (!Number.isSafeInteger(line) || line < 1 || line > 10_000 || !Number.isSafeInteger(limit) || limit < 0 || limit > 10_000) throw denied();
      const relative = resolve(requested);
      const change = changes.get(relative);
      const base = change ? null : await readBytes(relative, signal);
      if (signal?.aborted) throw new ToolError('cancelled', 'ACP file request was cancelled');
      const content = change?.content ?? maskSecrets(utf8(base));
      const lines = content.split(/\r?\n/);
      const start = Math.max(line, 1) - 1;
      return lines.slice(start, start + limit).join('\n');
    },
    async writeTextFile({path: requested, content, signal} = {}) {
      if (signal?.aborted) throw new ToolError('cancelled', 'ACP file request was cancelled');
      if (typeof content !== 'string') throw denied();
      const bytes = Buffer.from(content, 'utf8');
      if (bytes.byteLength > maxFileBytes || maskSecrets(content) !== content) throw denied();
      const relative = resolve(requested);
      const base = await readBase(relative, signal);
      if (signal?.aborted) throw new ToolError('cancelled', 'ACP file request was cancelled');
      if (maskSecrets(base.content) !== base.content) throw denied();
      if (content === base.content) {
        changes.delete(relative);
        return true;
      }
      if (!changes.has(relative) && changes.size >= maxFiles) throw new ToolError('workspace_limit', 'ACP staging file limit exceeded');
      if (totalStagedBytes(relative, bytes.byteLength) > maxTotalBytes) throw new ToolError('workspace_limit', 'ACP staging byte limit exceeded');
      changes.set(relative, {content, bytes: bytes.byteLength, sha256: digest(bytes), baseSha256: base.sha256});
      return true;
    },
    listChanges() {
      ensureActive();
      return [...changes.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([relative, change]) => ({
        path: relative, baseSha256: change.baseSha256, stagedSha256: change.sha256,
        baseContent: bases.get(relative).content, content: change.content
      }));
    },
    discard() {
      if (discarded) return;
      changes.clear();
      bases.clear();
      cachedBaseBytes = 0;
      discarded = true;
      if (!workspaceClosed) {
        workspaceClosed = true;
        closeWorkspace();
      }
    }
  };
}

/** Native, root-pinned broker. ACP writes remain in memory and never touch the project. */
export async function createAcpStagedFilesystem({cfg, workspace, maxFileBytes, maxTotalBytes = 4 * 1024 * 1024, maxFiles = 128} = {}) {
  if (!cfg || typeof workspace !== 'string' || !path.isAbsolute(workspace)) {
    throw new TypeError('cfg and an absolute workspace path are required');
  }
  if (!nativeWorkspaceEnabled()) throw new ToolError('workspace_backend_unsupported', 'ACP staged filesystem requires the native workspace backend');
  const target = await resolveNativeWorkspace(cfg, workspace, '.');
  const handle = openNativeWorkspace(target.root, target.rootIdentity);
  const workspaceRoot = path.resolve(target.root, target.workspacePath);
  const fileLimit = maxFileBytes ?? cfg.workspaceMaxFileBytes ?? 256 * 1024;
  return createAcpStagedOverlay({workspaceRoot, maxFileBytes: fileLimit, maxTotalBytes, maxFiles,
    readOriginal: async (relative, {maxBytes}) => handle.read(path.join(target.workspacePath, relative), maxBytes),
    closeWorkspace: () => closeNativeWorkspace(handle)});
}
