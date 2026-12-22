import fs from 'node:fs/promises';
import path from 'node:path';
import {ForbiddenError, ToolError} from './errors.js';
import {missionProject} from './mission-manager.js';
import {resolveWorkspace} from './workspace.js';

export async function authorizeWorkspace(cfg, ctx, requested) {
  // Project- and filesystem-scoped tokens need the workspace boundary; root-only tokens remain valid on loopback.
  if (!ctx.projectIds && !ctx.workspaceRoots) return requested;
  if (!ctx.workspaceRoots?.length) throw new ForbiddenError(['workspace:root']);
  let base;
  try { base = await resolveWorkspace(cfg, requested); } catch { throw new ForbiddenError(['workspace:root']); }
  const allowed = await Promise.all(ctx.workspaceRoots.map(root => fs.realpath(path.resolve(root)).catch(() => null)));
  const equal = root => process.platform === 'win32' ? root?.toLowerCase() === base.root.toLowerCase() : root === base.root;
  if (!allowed.some(equal)) throw new ForbiddenError(['workspace:root']);
  // Pass the canonical target on to the read. Re-resolving the caller's original symlink/junction
  // would permit it to be swapped after this check.
  return base.real;
}

export function authorizeMissionJob(ctx, jobId) {
  if (!ctx.projectIds) return;
  const projectId = missionProject(jobId);
  if (!projectId || !ctx.projectIds.has(projectId)) throw new ToolError('job_not_found', 'Mission job was not found in this process');
}
