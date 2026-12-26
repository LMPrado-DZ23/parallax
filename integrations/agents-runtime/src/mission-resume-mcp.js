import {ToolError} from './errors.js';

export function createMissionResumeRunner({authorizeProject, authorizeMissionJob, assertMissionJobLease, router, memory,
  withMissionStartGuard, assertNoErasureGuard, missionResumePersisted, missionResume, missionDeps}) {
  return async ({job_id, lease_token, project_id, mission_id, idempotency_key_sha256, max_calls}, ctx) => {
      if (project_id !== undefined || mission_id !== undefined || idempotency_key_sha256 !== undefined || max_calls !== undefined) {
        if (!project_id || !mission_id || !idempotency_key_sha256 || lease_token) throw new ToolError('invalid_argument', 'Complete persisted resume scope is required');
        authorizeProject(ctx, project_id);
        return withMissionStartGuard(memory, project_id, async () => {
          await assertNoErasureGuard(memory, project_id, mission_id);
          return missionResumePersisted(missionDeps, {job_id, project_id, mission_id, idempotency_key_sha256, max_calls});
        });
      }
      authorizeMissionJob(ctx, job_id);
      const scope = await assertMissionJobLease(router.cfg, job_id, lease_token);
      if (!scope) throw new ToolError('job_not_found', 'Mission job was not found');
      return withMissionStartGuard(memory, scope.project_id, async () => {
        await assertNoErasureGuard(memory, scope.project_id, scope.mission_id);
        return missionResume(missionDeps, job_id, {fence_token: lease_token, external_fence: Boolean(lease_token)});
      });
    };
}
