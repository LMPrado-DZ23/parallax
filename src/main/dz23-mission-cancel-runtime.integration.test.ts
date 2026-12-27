import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, it } from 'vitest'
import { Dz23MissionRuntimeSession } from './dz23-mission-runtime-session'

it('accepts the real local mission_cancel receipt without exposing the lease', async () => {
  const root = await mkdtemp(join(tmpdir(), 'parallax-cancel-integration-'))
  const projectId = `parallax-${'c'.repeat(32)}`
  const missionId = 'cancel-receipt-integration'
  const fixtureRoot = join(root, 'runtime')
  await mkdir(join(fixtureRoot, 'src'), {recursive:true})
  const serverUrl = pathToFileURL(resolve('integrations/agents-runtime/src/server.js')).href
  const gate = join(root, 'continue')
  // Run the real server with a controllable, local executor. The dependent node
  // remains pending when pause is requested, without any provider calls.
  await writeFile(join(fixtureRoot, 'src/index.js'), `
    import {serve} from ${JSON.stringify(serverUrl)};
    import {access} from 'node:fs/promises';
    await serve(process.argv.slice(2), {acpExecutor: async () => {
      const deadline = Date.now() + 30000;
      while (Date.now() < deadline) {
        try { await access(${JSON.stringify(gate)}); return {status:'completed',content:'local fixture'}; }
        catch { await new Promise(resolve => setTimeout(resolve, 20)); }
      }
      throw new Error('Local fixture gate timed out');
    }});
  `)
  const session = new Dz23MissionRuntimeSession({
    projectId,
    stateDir: join(root, 'state'),
    runtimeRoot: fixtureRoot,
    env: { PARALLAX_DZ23_NODE: process.execPath, PATH: dirname(process.execPath) },
    timeoutMs: 60_000,
  })
  try {
    const started = await session.startMission({
      project_id: projectId,
      mission_id: missionId,
      goal: 'Exercise local cancellation without a provider',
      plan: { nodes: [{ id: 'review', role: 'reviewer', prompt: 'Review locally', executor: 'acp' },
        { id: 'next', role: 'reviewer', prompt: 'Review next', executor: 'acp', depends_on: ['review'] }] },
    }, () => true)
    await session.pause(started.job_id)
    await writeFile(gate, 'continue')
    const pauseDeadline = Date.now() + 30_000
    let paused = await session.status(started.job_id)
    while (['queued', 'running', 'retry_wait', 'iteration_completed'].includes(String(paused.status)) && Date.now() < pauseDeadline) {
      await new Promise(resolvePoll => setTimeout(resolvePoll, 100))
      paused = await session.status(started.job_id)
    }
    expect(paused.status, JSON.stringify(paused)).toBe('paused')
    const receipt = await session.cancel(started.job_id)
    expect(receipt).toEqual({ job_id: started.job_id, status: 'cancelled' })
    expect(receipt).not.toHaveProperty('lease_token')
    const deadline = Date.now() + 30_000
    let status = await session.status(started.job_id)
    while (['queued', 'running', 'retry_wait', 'iteration_completed', 'cancelling'].includes(String(status.status)) && Date.now() < deadline) {
      await new Promise(resolvePoll => setTimeout(resolvePoll, 100))
      status = await session.status(started.job_id)
    }
    expect(status).toMatchObject({ job_id: started.job_id, project_id: projectId, mission_id: missionId })
    expect(status.status).toBe('cancelled')
  } finally {
    try {
      expect(await session.close()).toMatchObject({ cleanupConfirmed: true })
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }
}, 150_000)
