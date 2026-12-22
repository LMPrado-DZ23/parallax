import crypto from 'node:crypto';
import {ForbiddenError, ToolError} from './errors.js';
import {missionCancelOwnedLocal} from './mission-manager.js';

const ID = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/;

export function validateLocalMissionControl(value) {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).sort().join(',') !== 'missionId,ownerCapability,projectId' ||
      typeof value.projectId !== 'string' || !ID.test(value.projectId) || typeof value.missionId !== 'string' || !ID.test(value.missionId) ||
      typeof value.ownerCapability !== 'string' || !/^[a-f0-9]{64}$/.test(value.ownerCapability)) {
    throw new TypeError('localMissionControl must be a valid single-mission host capability');
  }
  return Object.freeze({...value});
}

export async function cancelLocalMissionControl(memory, control, {project_id, mission_id, owner_capability}, ctx = {}) {
  if (!control) throw new ToolError('mission_local_control_denied', 'Parallax local mission control is not enabled');
  if (ctx.projectIds && !ctx.projectIds.has(project_id)) throw new ForbiddenError(['project:access']);
  const actual = Buffer.from(owner_capability, 'hex'), expected = Buffer.from(control.ownerCapability, 'hex');
  if (actual.length !== 32 || !crypto.timingSafeEqual(actual, expected)) {
    throw new ToolError('mission_local_control_denied', 'Parallax local mission control capability is invalid');
  }
  if (project_id !== control.projectId || mission_id !== control.missionId) {
    throw new ToolError('mission_local_control_scope', 'Parallax local mission control is bound to a different mission');
  }
  return {...await missionCancelOwnedLocal(memory, project_id, mission_id), project_id, mission_id};
}
