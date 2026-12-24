import {createRequire} from 'node:module';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {ToolError} from './errors.js';

// Native addons are always loaded by absolute path, so the Electron executable
// is a stable CommonJS base even when this module is bundled into Parallax.
const require = createRequire(process.execPath);
export function resolveNativeWorkspacePackageRoot({moduleUrl, resourcesPath, cwd = process.cwd()} = {}) {
  if (typeof moduleUrl === 'string' && moduleUrl.length) {
    return path.resolve(path.dirname(fileURLToPath(moduleUrl)), '..');
  }
  if (typeof resourcesPath === 'string' && resourcesPath.length) {
    return path.join(resourcesPath, 'app.asar.unpacked', 'integrations', 'agents-runtime');
  }
  return path.resolve(cwd, 'integrations', 'agents-runtime');
}

export function resolveNativeWorkspaceAddonPath() {
  const configured = process.env.DZ23_WORKSPACE_NATIVE_ADDON;
  if (configured !== undefined) return path.isAbsolute(configured) ? configured : null;
  const target = `${process.platform}-${process.arch}`;
  if (target !== 'win32-x64' && target !== 'linux-x64') return null;
  const filename = 'dz23_workspace_napi.node';
  const packageRoot = resolveNativeWorkspacePackageRoot({resourcesPath: process.resourcesPath});
  const candidates = [
    process.resourcesPath && path.join(process.resourcesPath, 'app.asar.unpacked', 'integrations', 'agents-runtime', 'native', 'prebuilds', target, filename),
    path.resolve(process.cwd(), 'integrations', 'agents-runtime', 'native', 'prebuilds', target, filename),
    path.resolve(process.cwd(), 'native', 'prebuilds', target, filename),
    path.join(packageRoot, 'native', 'prebuilds', target, filename),
  ].filter(Boolean);
  return candidates.find(candidate => path.isAbsolute(candidate) && fsSync.existsSync(candidate)) ?? null;
}

export function nativeWorkspaceEnabled() {
  const backend = process.env.DZ23_WORKSPACE_BACKEND;
  if (backend === undefined || backend === 'js') return false;
  if (backend === 'native') return true;
  throw new ToolError('workspace_backend_unavailable', 'DZ23_WORKSPACE_BACKEND must be js or native');
}

export function openNativeWorkspace(root, identity) {
  const addonPath = resolveNativeWorkspaceAddonPath();
  if (!addonPath || !path.isAbsolute(addonPath)) {
    throw new ToolError('workspace_backend_unavailable', 'native workspace backend is not installed or configured');
  }
  let WorkspaceRoot;
  let workspaceAbiVersion;
  try {
    ({WorkspaceRoot, workspaceAbiVersion} = require(addonPath));
  } catch {
    throw new ToolError('workspace_backend_unavailable', 'native workspace backend could not be loaded');
  }
  let compatible = false;
  try { compatible = typeof WorkspaceRoot === 'function' && typeof workspaceAbiVersion === 'function' && workspaceAbiVersion() === 2; } catch {}
  if (!compatible) throw new ToolError('workspace_backend_unavailable', 'native workspace backend has an incompatible interface');
  let handle;
  try { handle = new WorkspaceRoot(root, identity.device, identity.inode); }
  catch { throw new ToolError('workspace_denied', 'workspace root could not be securely opened'); }
  return handle;
}

export function closeNativeWorkspace(handle) {
  if (handle && typeof handle.close === 'function') handle.close();
}

export async function resolveNativeWorkspace(cfg, workspace, relative = '.') {
  const invalid = value => typeof value !== 'string' || !value || value.includes('\0') || value.split(/[\\/]/).includes('..');
  if (invalid(workspace) || /^(?:\\\\|\/\/)/.test(workspace)) {
    throw new ToolError('workspace_denied', 'workspace path is not allowed');
  }
  if (invalid(relative) || /^(?:\\\\|\/\/)/.test(relative) || path.isAbsolute(relative) || relative.includes(':')) {
    throw new ToolError('workspace_denied', 'relative workspace path required');
  }
  if (!cfg.workspaceRoots?.length) throw new ToolError('workspace_denied', 'DZ23_WORKSPACE_ROOTS is not configured');
  const requested = path.resolve(workspace);
  const fold = value => process.platform === 'win32' ? value.toLowerCase() : value;
  const candidates = await Promise.all(cfg.workspaceRoots.map(async configured => {
    const lexicalRoot = path.resolve(configured);
    const before = await fs.stat(lexicalRoot, {bigint: true}).catch(() => null);
    const root = await fs.realpath(lexicalRoot).catch(() => null);
    if (!root || !before) return null;
    const after = await fs.stat(root, {bigint: true}).catch(() => null);
    if (!after || before.dev !== after.dev || before.ino !== after.ino) return null;
    const requestedReal = await fs.realpath(requested).catch(() => null);
    if (!requestedReal) return null;
    const prefix = fold(root).replace(/[\\/]+$/, '') + path.sep;
    const inside = fold(requestedReal) === fold(root) || fold(requestedReal).startsWith(prefix);
    if (!inside) return null;
    const rootPath = path.relative(root, requestedReal);
    return {root, rootIdentity: {device: String(before.dev), inode: String(before.ino)}, workspacePath: rootPath, lexicalLength: root.length};
  }));
  const selected = candidates.filter(Boolean).sort((a, b) => b.lexicalLength - a.lexicalLength)[0];
  if (!selected) throw new ToolError('workspace_denied', 'path is outside configured workspace roots');
  const nativePath = selected.workspacePath ? path.join(selected.workspacePath, relative) : relative;
  return {root: selected.root, rootIdentity: selected.rootIdentity, workspacePath: selected.workspacePath, nativePath, shown: nativePath || '.'};
}

export function nativeEntries(handle, relative, maxEntries, protectedName) {
  return handle.list(relative || '.', maxEntries)
    .filter(entry => !protectedName(entry.name))
    .map(entry => ({name: entry.name, type: entry.kind === 'directory' ? 'directory' : 'file', nativeKind: entry.kind}));
}
