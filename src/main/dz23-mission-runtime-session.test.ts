import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, parse, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { Dz23MissionRuntimeSession, selectRecoveredMissionReceipt } from './dz23-mission-runtime-session'
import type { Dz23MissionRuntimeSessionOptions } from './dz23-mission-runtime-session'
import { validateDz23AcpMissionStartRequest } from './dz23-acp-mission-request'

const sessions: Dz23MissionRuntimeSession[] = []
const dirs: string[] = []
async function setup(projectId = 'session-test', options: Partial<Dz23MissionRuntimeSessionOptions> = {}) {
  const stateDir = await mkdtemp(resolve(tmpdir(), 'dz23-session-test-')); dirs.push(stateDir)
  const session = new Dz23MissionRuntimeSession({projectId, stateDir, runtimeRoot: resolve(process.cwd(), 'integrations/agents-runtime'), timeoutMs: 15_000, ...options})
  sessions.push(session); return session
}
afterEach(async () => { for (const s of sessions.splice(0)) await s.close(); for (const d of dirs.splice(0)) await rm(d,{recursive:true,force:true}) })

describe('Dz23MissionRuntimeSession', () => {
  it('binds an actual stdio runtime after maintenance has already started it', async () => {
    const projectId = `parallax-${'b'.repeat(32)}`
    // The real runtime validates the complete profile catalog during startup.
    // Binding alone does not resolve or execute these Docker profiles.
    const profile = {version:'1', executableSha256:'a'.repeat(64), dockerSha256:'b'.repeat(64),
      command:resolve(process.execPath), args:[], env:{}, isolation:{filesystem:'read_only',network:'restricted'},
      verified:true, image:`sha256:${'c'.repeat(64)}`, executable:'/agent', agentWorkspace:'/workspace',
      dockerEndpoint:process.platform === 'win32' ? 'npipe:////./pipe/docker_engine' : 'unix:///var/run/docker.sock'}
    const session = await setup(projectId, {timeoutMs:60_000, env:{...process.env, PARALLAX_DZ23_NODE:process.execPath},
      workspaceRoots:[resolve(tmpdir(), 'parallax-acp-workspace')],
      acpMission:{projectId, profiles:[{...profile,id:'executor-v1'}, {...profile,id:'reviewer-v1'}],
        taskProfiles:{execute:'executor-v1',review:'reviewer-v1'}}})
    const internal = session as unknown as {localMissionControlMissionId?:string; ensureStarted:()=>Promise<void>;
      bindNativeMissionSession:()=>Promise<void>}
    await internal.ensureStarted()
    internal.localMissionControlMissionId = 'mission-stdio'
    await internal.bindNativeMissionSession()
    await internal.bindNativeMissionSession()
  }, 150_000)
  it('binds native ACP only after a mission scope exists, once per connection', async () => {
    const projectId = `parallax-${'a'.repeat(32)}`
    const session = await setup(projectId, {workspaceRoots:[resolve(tmpdir(), 'parallax-acp-workspace')],
      acpMission:{projectId, profiles:[{id:'executor-v1'}, {id:'reviewer-v1'}],
        taskProfiles:{execute:'executor-v1',review:'reviewer-v1'}}})
    const internal = session as unknown as {localMissionControlMissionId?:string; nativeBoundMissionId?:string;
      client: unknown; bindNativeMissionSession:()=>Promise<void>}
    const callTool = vi.fn().mockResolvedValue({content:[{type:'text',text:'{"version":1,"bound":true}'}]})
    internal.client = {callTool}
    try {
      await expect(internal.bindNativeMissionSession()).rejects.toThrow('Native mission scope')
      internal.localMissionControlMissionId = 'mission-1'
      await internal.bindNativeMissionSession()
      await internal.bindNativeMissionSession()
      expect(callTool).toHaveBeenCalledTimes(1)
      expect(callTool).toHaveBeenCalledWith(expect.objectContaining({name:'parallax_private_native_session_bind',
        arguments:expect.objectContaining({projectId,missionId:'mission-1'})}))
      internal.localMissionControlMissionId = 'mission-2'
      await expect(internal.bindNativeMissionSession()).rejects.toThrow('different mission')
    } finally { internal.client = undefined }
  })
  it.each(['cancel','pause','resume','close'] as const)('rejects invalid status receipts before %s can act', async action => {
    const session=await setup()
    const internal=session as unknown as {jobs:Map<string,{project_id:string;mission_id:string;lease_token:string;status:string;ownedBySession:boolean}>
      ensureStarted:()=>Promise<void>;call:(name:string,args:Record<string,unknown>)=>Promise<unknown>}
    const job={project_id:'session-test',mission_id:'mission-status',lease_token:'private-token',status:'running',ownedBySession:true}
    internal.jobs.set('job-expected',job)
    vi.spyOn(internal,'ensureStarted').mockResolvedValue()
    const call=vi.spyOn(internal,'call')
    try {
      for(const receipt of [null,[],{project_id:'session-test',mission_id:'mission-status',job_id:'job-other',status:'completed'},
        {project_id:'session-test',mission_id:'mission-status',job_id:'job-expected',status:'invented'},
        {project_id:'other',mission_id:'mission-status',job_id:'job-expected',status:'paused'}]) {
        call.mockResolvedValueOnce(receipt)
        if(action==='close') await expect(session.close()).resolves.toMatchObject({cleanupConfirmed:false})
        else await expect(session[action]('job-expected')).rejects.toThrow()
        expect(job.status).toBe('running')
      }
      expect(call.mock.calls.every(([name])=>name==='mission_status_job')).toBe(true)
    } finally {internal.jobs.clear()}
  })

  it('rejects invalid pause receipts and exposes only the documented fields',async()=>{
    const session=await setup()
    const internal=session as unknown as {jobs:Map<string,{project_id:string;mission_id:string;lease_token:string;status:string;ownedBySession:boolean}>
      ensureStarted:()=>Promise<void>;call:(name:string,args:Record<string,unknown>)=>Promise<unknown>}
    const job={project_id:'session-test',mission_id:'mission-pause',lease_token:'private-token',status:'running',ownedBySession:true}
    internal.jobs.set('job-expected',job)
    vi.spyOn(internal,'ensureStarted').mockResolvedValue()
    const call=vi.spyOn(internal,'call')
    const status={project_id:job.project_id,mission_id:job.mission_id,job_id:'job-expected',status:'running'}
    try {
      for (const receipt of [null,[],{job_id:'job-expected',status:'invented',pause_requested:true},
        {job_id:'job-other',status:'running',pause_requested:true},{job_id:'job-expected',status:'running'}]) {
        call.mockResolvedValueOnce(status).mockResolvedValueOnce(receipt)
        await expect(session.pause('job-expected')).rejects.toThrow(/invalid mission_pause receipt/)
        expect(job.status).toBe('running')
      }
      call.mockResolvedValueOnce(status).mockResolvedValueOnce({job_id:'job-expected',status:'running',pause_requested:true,lease_token:'private-token',extra:'internal'})
      await expect(session.pause('job-expected')).resolves.toEqual({job_id:'job-expected',status:'running',pause_requested:true})
    } finally {internal.jobs.clear()}
  })

  it('rejects malformed resume receipts and does not expose internal fields',async()=>{
    const session=await setup()
    const internal=session as unknown as {jobs:Map<string,{project_id:string;mission_id:string;lease_token:string;status:string;ownedBySession:boolean}>
      ensureStarted:()=>Promise<void>;call:(name:string,args:Record<string,unknown>)=>Promise<unknown>}
    const oldJob=`job-${'1'.repeat(36)}`,newJob=`job-${'2'.repeat(36)}`
    const job={project_id:'session-test',mission_id:'mission-resume',lease_token:'private-token',status:'paused',ownedBySession:true}
    internal.jobs.set(oldJob,job)
    vi.spyOn(internal,'ensureStarted').mockResolvedValue()
    const call=vi.spyOn(internal,'call')
    const status={project_id:job.project_id,mission_id:job.mission_id,job_id:oldJob,status:'paused'}
    const receipt={project_id:job.project_id,mission_id:job.mission_id,job_id:newJob,status:'queued',lease_token:'new-private-lease-token'}
    try {
      for(const invalid of [null,[],{...receipt,project_id:'other'},{...receipt,status:'invented'},{...receipt,job_id:oldJob}]) {
        call.mockResolvedValueOnce(status).mockResolvedValueOnce(invalid)
        await expect(session.resume(oldJob)).rejects.toThrow(/invalid or out-of-scope mission_resume receipt/)
        expect(internal.jobs.size).toBe(1)
      }
      call.mockResolvedValueOnce(status).mockResolvedValueOnce({...receipt,extra:'internal'})
      await expect(session.resume(oldJob)).resolves.toEqual({project_id:job.project_id,mission_id:job.mission_id,job_id:newJob,status:'queued'})
      expect(internal.jobs.get(newJob)?.lease_token).toBe(receipt.lease_token)
    } finally {internal.jobs.clear()}
  })

  it('validates status again after a cancellation lease is lost',async()=>{
    const session=await setup()
    const internal=session as unknown as {jobs:Map<string,{project_id:string;mission_id:string;lease_token:string;status:string;ownedBySession:boolean}>
      ensureStarted:()=>Promise<void>;call:(name:string,args:Record<string,unknown>)=>Promise<unknown>}
    const job={project_id:'session-test',mission_id:'mission-status',lease_token:'private-token',status:'running',ownedBySession:true}
    internal.jobs.set('job-expected',job)
    vi.spyOn(internal,'ensureStarted').mockResolvedValue()
    vi.spyOn(internal,'call')
      .mockResolvedValueOnce({project_id:'session-test',mission_id:'mission-status',job_id:'job-expected',status:'running'})
      .mockRejectedValueOnce(Object.assign(new Error('lost'),{code:'mission_lease_lost'}))
      .mockResolvedValueOnce({project_id:'session-test',mission_id:'mission-status',job_id:'job-other',status:'cancelled'})
    try {
      await expect(session.cancel('job-expected')).rejects.toMatchObject({code:'mission_status_receipt_invalid'})
      expect(job.status).toBe('running')
    } finally {internal.jobs.clear()}
  })
  it('rejects malformed or mismatched job status receipts without corrupting local diagnostics', async () => {
    const session = await setup()
    const internals = session as unknown as {jobs: Map<string, {project_id:string; mission_id:string; lease_token:string; status:string; ownedBySession:boolean}>
      ensureStarted: () => Promise<void>; call: (name:string, args:Record<string, unknown>) => Promise<unknown>}
    const job = {project_id:'session-test', mission_id:'mission-status', lease_token:'private-token', status:'running', ownedBySession:true}
    internals.jobs.set('job-expected', job)
    vi.spyOn(internals, 'ensureStarted').mockResolvedValue()
    const call = vi.spyOn(internals, 'call')
    try {
      for (const receipt of [null, [], {project_id:'session-test', mission_id:'mission-status', job_id:'job-other', status:'completed'},
        {project_id:'session-test', mission_id:'mission-status', job_id:'job-expected', status:'invented'}]) {
        call.mockResolvedValueOnce(receipt)
        await expect(session.status('job-expected')).rejects.toMatchObject({code:'mission_status_receipt_invalid'})
        expect(job.status).toBe('running')
      }
      call.mockResolvedValueOnce({project_id:'session-test', mission_id:'mission-status', job_id:'job-expected', status:'completed', lease_token:'private-token'})
      const status = await session.status('job-expected')
      expect(status).toMatchObject({job_id:'job-expected', status:'completed'})
      expect(status).not.toHaveProperty('lease_token')
      expect(job.status).toBe('completed')
      expect(call).toHaveBeenCalledWith('mission_status_job', {job_id:'job-expected', project_id:'session-test', mission_id:'mission-status'})
    } finally { internals.jobs.clear() }
  })
  it('persists optional repository and branch through the bundled project_init runtime path', async () => {
    const projectId = `project-init-${'a'.repeat(32)}`
    const repository = 'https://example.invalid/parallax.git'
    const branch = 'feature/project-metadata'
    // This exercises a real cold Node/MCP process and a persisted write.
    // Give each protocol request its own integration-test budget.
    const session = await setup(projectId, {timeoutMs: 60_000})

    await (session as unknown as { ensureStarted: () => Promise<void> }).ensureStarted()
    await (session as unknown as { call: (name: string, args: Record<string, unknown>) => Promise<unknown> })
      .call('project_init', { project_id: projectId, repository, branch })

    const persisted = JSON.parse(await readFile(resolve(dirs[dirs.length - 1], 'projects', projectId, 'project.json'), 'utf8'))
    expect(persisted).toMatchObject({ project_id: projectId, repository, branch })
  }, 150_000)

  it('discards staged proposals only for its bound project and a valid reviewed digest', async () => {
    const s = await setup()
    vi.spyOn(s as unknown as {ensureStarted: () => Promise<void>}, 'ensureStarted').mockResolvedValue()
    const call = vi.spyOn(s as unknown as {call: (name: string, args: Record<string, unknown>) => Promise<unknown>}, 'call')
      .mockResolvedValue({discarded: true, replayed: false, proposal_digest: 'a'.repeat(64), files: ['src/a.ts']})
    await expect(s.discardStagedProposals('mission-discard', 'a'.repeat(64))).resolves.toEqual({discarded: true,
      replayed: false, proposal_digest: 'a'.repeat(64), files: ['src/a.ts']})
    expect(call).toHaveBeenCalledWith('mission_staged_proposals_discard', {project_id: 'session-test',
      mission_id: 'mission-discard', expected_digest: 'a'.repeat(64)})
    await expect(s.discardStagedProposals('../outside', 'a'.repeat(64))).rejects.toThrow(/invalid staged proposal discard request/)
    await expect(s.discardStagedProposals('mission-discard', 'wrong')).rejects.toThrow(/invalid staged proposal discard request/)
    expect(call).toHaveBeenCalledTimes(1)
  })

  it('exports only a bounded handoff bound to its project and requested mission', async () => {
    const s = await setup()
    vi.spyOn(s as unknown as {ensureStarted: () => Promise<void>}, 'ensureStarted').mockResolvedValue()
    const call = vi.spyOn(s as unknown as {call: (name: string, args: Record<string, unknown>) => Promise<unknown>}, 'call')
      .mockResolvedValue({project_id:'session-test',mission_id:'handoff-1',markdown:'# Mission handoff\n'})
    await expect(s.exportHandoff('handoff-1')).resolves.toEqual({project_id:'session-test',mission_id:'handoff-1',markdown:'# Mission handoff\n'})
    expect(call).toHaveBeenCalledWith('handoff_export',{project_id:'session-test',mission_id:'handoff-1'})
    await expect(s.exportHandoff('../other')).rejects.toThrow(/invalid mission handoff/)
    call.mockResolvedValueOnce({project_id:'different-project',mission_id:'handoff-1',markdown:'# wrong scope'})
    await expect(s.exportHandoff('handoff-1')).rejects.toThrow(/out-of-scope/)
  })

  it('requires synchronous trusted authorization before spawning', async () => {
    const s = await setup()
    const mission = {project_id:'session-test',goal:'x',plan:{nodes:[{id:'a',role:'reviewer',prompt:'review',executor:'acp'}]}}
    await expect(s.startMission(mission, undefined as never)).rejects.toThrow()
    await expect(s.startMission(mission, () => false)).rejects.toThrow(/authorized/)
  })
  it('admits the app-built offline ACP executor and independent read-only reviewer plan without a provider gateway', async () => {
    const projectId=`parallax-${'c'.repeat(32)}`
    const workspace=resolve(tmpdir(),'parallax-acp-workspace')
    const acpMission={projectId,profiles:[{id:`parallax-acp-${'1'.repeat(32)}`},{id:`parallax-acp-${'2'.repeat(32)}`}],
      taskProfiles:{execute:`parallax-acp-${'1'.repeat(32)}`,review:`parallax-acp-${'2'.repeat(32)}`}}
    const session=await setup(projectId,{workspaceRoots:[workspace],acpMission})
    vi.spyOn(session as unknown as {ensureStarted:()=>Promise<void>},'ensureStarted').mockResolvedValue()
    vi.spyOn(session as unknown as {bindNativeMissionSession:()=>Promise<void>},'bindNativeMissionSession').mockResolvedValue()
    const call=vi.spyOn(session as unknown as {call:(name:string,args:Record<string,unknown>)=>Promise<unknown>},'call')
      .mockImplementation(async name=>name==='mission_start'
        ? {project_id:projectId,mission_id:'offline-acp',job_id:`job-${'e'.repeat(36)}`,lease_token:'offline-acp-lease-token',status:'queued'}
        : {project_id:projectId,mission_id:'offline-acp',job_id:`job-${'e'.repeat(36)}`,status:'cancelled'})
    const prepared=validateDz23AcpMissionStartRequest({project_id:projectId,goal:'Make a staged local change',executor_profile_id:acpMission.taskProfiles.execute,
      reviewer_profile_id:acpMission.taskProfiles.review},'offline-acp')
    await expect(session.startMission(prepared.mission,()=>true)).resolves.toMatchObject({project_id:projectId,mission_id:'offline-acp',status:'queued'})
    expect(call).toHaveBeenCalledWith('mission_start',expect.objectContaining({plan:{nodes:[
      expect.objectContaining({executor:'acp',acp_policy:'STAGED_EXECUTION'}),
      expect.objectContaining({executor:'acp',acp_policy:'READ_ONLY_REVIEW',depends_on:['execute']}),
    ]}}))
    await expect(session.close()).resolves.toMatchObject({cleanupConfirmed:true})
  })
  it('uses a private bound capability to cancel a persisted replay without exposing a stale lease', async () => {
    const missionId='local-control-mission'
    const session=await setup('session-test',{localMissionControlMissionId:missionId})
    vi.spyOn(session as unknown as {ensureStarted:()=>Promise<void>},'ensureStarted').mockResolvedValue()
    let cancelled=false
    const call=vi.spyOn(session as unknown as {call:(name:string,args:Record<string,unknown>)=>Promise<unknown>},'call')
      .mockImplementation(async(name)=>name==='mission_start'
        ? {project_id:'session-test',mission_id:missionId,job_id:`job-${'9'.repeat(36)}`,persisted:true,status:'queued'}
        : name==='mission_status_job'
          ? {project_id:'session-test',mission_id:missionId,job_id:`job-${'9'.repeat(36)}`,status:cancelled?'cancelled':'queued'}
          : (cancelled=true,{project_id:'session-test',mission_id:missionId,job_id:`job-${'9'.repeat(36)}`,status:'cancelled'}))
    const result=await session.startMission({project_id:'session-test',mission_id:missionId,goal:'local cancel',plan:{nodes:[{id:'review',role:'reviewer',prompt:'review',executor:'acp'}]}},()=>true)
    await expect(session.cancel(result.job_id)).resolves.toMatchObject({status:'cancelled'})
    expect(call).toHaveBeenCalledWith('mission_cancel_local',expect.objectContaining({project_id:'session-test',mission_id:missionId,
      owner_capability:expect.stringMatching(/^[a-f0-9]{64}$/)}))
  })
  it('pauses only its live project-bound job and does not expose the runtime lease token', async () => {
    const s=await setup()
    vi.spyOn(s as unknown as {ensureStarted:()=>Promise<void>},'ensureStarted').mockResolvedValue()
    const jobId=`job-${'7'.repeat(36)}`
    let statusReads=0
    const call=vi.spyOn(s as unknown as {call:(name:string,args:Record<string,unknown>)=>Promise<unknown>},'call')
      .mockImplementation(async(name)=>name==='mission_start'
        ? {project_id:'session-test',mission_id:'pause-live',job_id:jobId,lease_token:'private-live-lease-token',status:'queued'}
        : name==='mission_status_job'
          ? {project_id:'session-test',mission_id:'pause-live',job_id:jobId,status:statusReads++===0?'running':'completed'}
          : {job_id:jobId,status:'running',pause_requested:true})
    await s.startMission({project_id:'session-test',mission_id:'pause-live',goal:'pause this exact job',plan:{nodes:[{id:'review',role:'reviewer',prompt:'review',executor:'acp'}]}},()=>true)
    await expect(s.pause(jobId)).resolves.toEqual({job_id:jobId,status:'running',pause_requested:true})
    expect(call).toHaveBeenCalledWith('mission_pause',{job_id:jobId})
    await expect(s.pause(`job-${'8'.repeat(36)}`)).rejects.toThrow(/not owned/)
  })
  it('resumes a paused in-session job as a new internally fenced job without forwarding its lease token', async () => {
    const s=await setup()
    vi.spyOn(s as unknown as {ensureStarted:()=>Promise<void>},'ensureStarted').mockResolvedValue()
    const oldJob=`job-${'5'.repeat(36)}`,newJob=`job-${'6'.repeat(36)}`
    let oldStatusReads=0
    const call=vi.spyOn(s as unknown as {call:(name:string,args:Record<string,unknown>)=>Promise<unknown>},'call')
      .mockImplementation(async(name,args)=>name==='mission_start'
        ? {project_id:'session-test',mission_id:'resume-live',job_id:oldJob,lease_token:'private-live-lease-token',status:'queued'}
        : name==='mission_status_job'
          ? {project_id:'session-test',mission_id:'resume-live',job_id:args.job_id,
              status:args.job_id===oldJob?(oldStatusReads++===0?'running':'paused'):'completed'}
          : name==='mission_pause'
            ? {job_id:oldJob,status:'running',pause_requested:true}
            : {project_id:'session-test',mission_id:'resume-live',job_id:newJob,lease_token:'new-private-lease-token',status:'queued'})
    await s.startMission({project_id:'session-test',mission_id:'resume-live',goal:'pause then resume',plan:{nodes:[{id:'review',role:'reviewer',prompt:'review',executor:'acp'}]}},()=>true)
    await s.pause(oldJob)
    await expect(s.resume(oldJob)).resolves.toEqual({project_id:'session-test',mission_id:'resume-live',job_id:newJob,status:'queued'})
    expect(call).toHaveBeenCalledWith('mission_resume',{job_id:oldJob})
    await expect(s.status(newJob)).resolves.toMatchObject({status:'completed'})
  })
  it('preserves a confirmed paused job when the app closes its runtime session', async () => {
    const s=await setup()
    vi.spyOn(s as unknown as {ensureStarted:()=>Promise<void>},'ensureStarted').mockResolvedValue()
    const jobId=`job-${'2'.repeat(36)}`
    let reads=0
    const call=vi.spyOn(s as unknown as {call:(name:string,args:Record<string,unknown>)=>Promise<unknown>},'call')
      .mockImplementation(async(name)=>name==='mission_start'
        ? {project_id:'session-test',mission_id:'pause-shutdown',job_id:jobId,lease_token:'private-live-lease-token',status:'queued'}
        : name==='mission_status_job'
          ? {project_id:'session-test',mission_id:'pause-shutdown',job_id:jobId,status:reads++===0?'running':'paused'}
          : {job_id:jobId,status:'running',pause_requested:true})
    await s.startMission({project_id:'session-test',mission_id:'pause-shutdown',goal:'preserve pause',plan:{nodes:[{id:'review',role:'reviewer',prompt:'review',executor:'acp'}]}},()=>true)
    await s.pause(jobId)
    await expect(s.close()).resolves.toEqual({cleanupConfirmed:true,unresolvedMissionIds:[]})
    expect(call.mock.calls.some(([name])=>name==='mission_cancel' || name==='mission_cancel_local')).toBe(false)
  })
  it('refuses to resume a persisted replay that was not attached through the recovery binding', async () => {
    const s=await setup('session-test',{localMissionControlMissionId:'resume-replayed'})
    vi.spyOn(s as unknown as {ensureStarted:()=>Promise<void>},'ensureStarted').mockResolvedValue()
    const call=vi.spyOn(s as unknown as {call:(name:string,args:Record<string,unknown>)=>Promise<unknown>},'call')
      .mockResolvedValue({project_id:'session-test',mission_id:'resume-replayed',job_id:`job-${'4'.repeat(36)}`,persisted:true,status:'paused'})
    const started=await s.startMission({project_id:'session-test',mission_id:'resume-replayed',goal:'replayed job',plan:{nodes:[{id:'review',role:'reviewer',prompt:'review',executor:'acp'}]}},()=>true)
    await expect(s.resume(started.job_id)).rejects.toThrow(/explicitly recovered project-bound/)
    expect(call.mock.calls.some(([name])=>name==='mission_resume')).toBe(false)
  })
  it('resumes an exactly recovered paused project job without forwarding an old lease token', async () => {
    const missionId='resume-recovered'
    const s=await setup('session-test',{localMissionControlMissionId:missionId})
    vi.spyOn(s as unknown as {ensureStarted:()=>Promise<void>},'ensureStarted').mockResolvedValue()
    const oldJob=`job-${'3'.repeat(36)}`,newJob=`job-${'9'.repeat(36)}`
    const call=vi.spyOn(s as unknown as {call:(name:string,args:Record<string,unknown>)=>Promise<unknown>},'call')
      .mockImplementation(async(name)=>name==='mission_start'
        ? {project_id:'session-test',mission_id:missionId,job_id:oldJob,lease_token:'',persisted:true,status:'paused'}
        : name==='mission_status_job'
          ? {project_id:'session-test',mission_id:missionId,job_id:oldJob,status:'paused'}
          : {project_id:'session-test',mission_id:missionId,job_id:newJob,lease_token:'fresh-private-lease-token',status:'queued'})
    await s.startMission({project_id:'session-test',mission_id:missionId,goal:'resume exact recovered job',plan:{nodes:[{id:'review',role:'reviewer',prompt:'review',executor:'acp'}]}},()=>true)
    const jobs=(s as unknown as {jobs:Map<string,{recoveredLocally?:boolean}>}).jobs
    jobs.get(oldJob)!.recoveredLocally=true
    await expect(s.resume(oldJob)).resolves.toEqual({project_id:'session-test',mission_id:missionId,job_id:newJob,status:'queued'})
    expect(call).toHaveBeenCalledWith('mission_resume',{job_id:oldJob})
  })
  it('rejects provider-router missions before starting the runtime', async () => {
    const s = await setup()
    await expect(s.startMission({project_id:'session-test',goal:'route via provider',plan:{nodes:[{id:'a',prompt:'work'}]}},() => true))
      .rejects.toThrow(/ACP-only plan/)
  })
  it('rejects an ACP execution role before connecting because the current ACP contract is review-only', async () => {
    const s = await setup()
    const ensureStarted = vi.spyOn(s as unknown as {ensureStarted: () => Promise<void>}, 'ensureStarted')
    await expect(s.startMission({project_id:'session-test',goal:'implement a change',plan:{nodes:[
      {id:'implement',role:'backend',prompt:'write code',executor:'acp'},
    ]}},() => true)).rejects.toThrow(/mission plan node outside DZ23 schema/)
    expect(ensureStarted).not.toHaveBeenCalled()
  })
  it('accepts a provider executor and independent reviewer only when gateway, prices, and exact targets agree', async () => {
    const projectId = 'parallax-0123456789abcdef0123456789abcdef'
    const gateway = {url:'http://127.0.0.1:49152/v1/request',token:'e'.repeat(64),routes:[
      {providerId:'openai',origin:'https://api.openai.com',baseURL:'https://api.openai.com/v1',paths:{GET:[],POST:['/v1/chat/completions']},models:['gpt-executor'],auth:{providerId:'openai',header:'authorization',prefix:'Bearer ',source:'key' as const}},
      {providerId:'anthropic',origin:'https://api.anthropic.com',baseURL:'https://api.anthropic.com/v1',paths:{GET:[],POST:['/v1/messages']},models:['claude-reviewer'],auth:{providerId:'anthropic',header:'x-api-key',source:'key' as const}},
    ]}
    const missionBudget = {targets:[
      {providerId:'openai',model:'gpt-executor',inputPricePerMillionUsd:2,outputPricePerMillionUsd:8},
      {providerId:'anthropic',model:'claude-reviewer',inputPricePerMillionUsd:3,outputPricePerMillionUsd:15},
    ],dailyLimitUsd:0.1,callLimitUsd:0.05}
    const s = await setup(projectId,{providerGateway:gateway,missionBudget})
    vi.spyOn(s as unknown as {ensureStarted: () => Promise<void>}, 'ensureStarted').mockResolvedValue()
    const call = vi.spyOn(s as unknown as {call: (name: string, args: Record<string, unknown>) => Promise<unknown>}, 'call')
      .mockImplementation(async (name, _args) => name === 'mission_start'
        ? {project_id:projectId,mission_id:'two-model-review',job_id:`job-${'d'.repeat(36)}`,lease_token:'lease-token-long-enough',status:'queued'}
        : {project_id:projectId,mission_id:'two-model-review',job_id:`job-${'d'.repeat(36)}`,status:'completed'})
    const mission = {project_id:projectId,mission_id:'two-model-review',goal:'execute then independently review',plan:{nodes:[
      {id:'execute',role:'worker',prompt:'make the requested change',target:'openai:gpt-executor'},
      {id:'review',role:'reviewer',task_type:'review',prompt:'audit the executor output',target:'anthropic:claude-reviewer',depends_on:['execute']},
    ]}}
    await expect(s.startMission(mission,() => true)).resolves.toMatchObject({project_id:projectId,mission_id:'two-model-review',status:'queued'})
    expect(call).toHaveBeenCalledTimes(1)
    expect(call.mock.calls[0]?.[1]).toMatchObject({plan:{nodes:[
      {id:'execute',target:'openai:gpt-executor'}, {id:'review',target:'anthropic:claude-reviewer'},
    ]}})
    await s.status(`job-${'d'.repeat(36)}`)
    await expect(s.close()).resolves.toMatchObject({cleanupConfirmed:true})
  })
  it('admits auto targets only for a separately authorized adaptive provider mission', async () => {
    const projectId = 'parallax-0123456789abcdef0123456789abcdef'
    const gateway = {url:'http://127.0.0.1:49152/v1/request',token:'e'.repeat(64),routes:[
      {providerId:'openai',origin:'https://api.openai.com',baseURL:'https://api.openai.com/v1',paths:{GET:[],POST:['/v1/chat/completions']},models:['small','large'],auth:{providerId:'openai',header:'authorization',source:'key' as const}},
    ]}
    const missionBudget = {routingMode:'adaptive' as const,targets:[
      {providerId:'openai',model:'small',inputPricePerMillionUsd:1,outputPricePerMillionUsd:2,complexityByTaskType:{general:[1,2] as Array<1|2|3|4>,review:[1,2] as Array<1|2|3|4>}},
      {providerId:'openai',model:'large',inputPricePerMillionUsd:3,outputPricePerMillionUsd:4,complexityByTaskType:{general:[3,4] as Array<1|2|3|4>,review:[3,4] as Array<1|2|3|4>}},
    ],dailyLimitUsd:0.1,callLimitUsd:0.05}
    const s = await setup(projectId,{providerGateway:gateway,missionBudget})
    const internal = s as unknown as {validate(args:unknown):void}
    const mission = {project_id:projectId,mission_id:'adaptive-review',goal:'execute and review',plan:{nodes:[
      {id:'work',role:'worker',prompt:'execute',target:'auto'},
      {id:'review',role:'reviewer',prompt:'review',target:'auto',depends_on:['work']},
    ]}}
    expect(() => internal.validate(mission)).not.toThrow()
    expect(() => internal.validate({...mission,plan:{nodes:mission.plan.nodes.map(n=>({...n,target:'openai:small'}))}})).toThrow(/routing mode/)
  })
  it('rejects a provider mission before dispatch when executor and reviewer targets are the same', async () => {
    const projectId = 'parallax-0123456789abcdef0123456789abcdef'
    const route = {providerId:'openai',origin:'https://api.openai.com',baseURL:'https://api.openai.com/v1',paths:{GET:[],POST:['/v1/chat/completions']},models:['gpt-same','gpt-other'],auth:{providerId:'openai',header:'authorization',prefix:'Bearer ',source:'key' as const}}
    const gateway = {url:'http://127.0.0.1:49152/v1/request',token:'f'.repeat(64),routes:[route]}
    const missionBudget = {targets:[
      {providerId:'openai',model:'gpt-same',inputPricePerMillionUsd:2,outputPricePerMillionUsd:8},
      {providerId:'openai',model:'gpt-other',inputPricePerMillionUsd:2,outputPricePerMillionUsd:8},
    ],dailyLimitUsd:0.1,callLimitUsd:0.05}
    const s = await setup(projectId,{providerGateway:gateway,missionBudget})
    const call = vi.spyOn(s as unknown as {call: (name: string, args: Record<string, unknown>) => Promise<unknown>}, 'call')
    const mission = {project_id:projectId,mission_id:'same-target-review',goal:'must use independent reviewer',plan:{nodes:[
      {id:'execute',role:'worker',prompt:'execute',target:'openai:gpt-same'},
      {id:'other-work',role:'worker',prompt:'another task',target:'openai:gpt-other'},
      {id:'review',role:'reviewer',prompt:'review',target:'openai:gpt-same',depends_on:['execute']},
    ]}}
    await expect(s.startMission(mission,() => true)).rejects.toThrow(/two distinct models|different provider:model/i)
    expect(call).not.toHaveBeenCalled()
  })
  it('blocks duplicate starts and reports the mission for reconciliation when the start receipt is uncertain', async () => {
    const s = await setup()
    // This case stubs the runtime RPC below; keep the unit test independent of a real child-process startup.
    vi.spyOn(s as unknown as {ensureStarted: () => Promise<void>}, 'ensureStarted').mockResolvedValue()
    const call = vi.spyOn(s as unknown as {call: (name: string, args: Record<string, unknown>) => Promise<unknown>}, 'call')
      .mockRejectedValue(new Error('simulated response timeout'))
    const mission = {project_id:'session-test',mission_id:'ambiguous-start',goal:'test uncertain start',plan:{nodes:[{id:'a',role:'reviewer',prompt:'review',executor:'acp'}]}}
    await expect(s.startMission(mission, () => true)).rejects.toMatchObject({code:'mission_start_outcome_unknown',missionId:'ambiguous-start'})
    const callArgs = call.mock.calls[0]?.[1]
    expect(callArgs?.idempotency_key).toMatch(/^parallax-[a-f0-9]{64}$/)
    const keyHash = createHash('sha256').update(String(callArgs?.idempotency_key)).digest('hex')
    await expect(s.startMission({...mission,goal:'must not dispatch twice'}, () => true)).rejects.toThrow(/session is closed/)
    expect(call).toHaveBeenCalledTimes(1)
    const stateDir = (s as unknown as {options:{stateDir:string}}).options.stateDir
    const runtimeMemoryModule: string = '../../integrations/agents-runtime/src/memory.js'
    const {ProjectMemory} = await import(runtimeMemoryModule)
    const memory = new ProjectMemory(stateDir)
    await memory.recordCheckpoint('session-test','ambiguous-start',{goal:'fixture for exact receipt reconciliation'})
    await memory.updateMission('session-test','ambiguous-start',{job_state:{schema:1,job_id:`job-${'f'.repeat(36)}`,state:'running',
      idempotency:{schema:1,key_sha256:keyHash,request_sha256:'e'.repeat(64)}}})
    await expect(s.reconcileStart('ambiguous-start')).resolves.toEqual({missionId:'ambiguous-start',outcome:'admitted',
      evidence:'exact_idempotency_receipt',jobs:[{job_id:`job-${'f'.repeat(36)}`,status:'running'}]})
    call.mockResolvedValueOnce({project_id:'session-test',mission_id:'ambiguous-start',job_id:`job-${'f'.repeat(36)}`,status:'running'})
      .mockResolvedValueOnce({project_id:'session-test',mission_id:'ambiguous-start',job_id:`job-${'f'.repeat(36)}`,status:'cancelled'})
    await expect(s.cancel(`job-${'f'.repeat(36)}`)).resolves.toMatchObject({status:'cancelled'})
    expect(call.mock.calls.at(-1)?.[0]).toBe('mission_cancel')
    call.mockResolvedValue({project_id:'session-test',mission_id:'ambiguous-start',job_id:`job-${'f'.repeat(36)}`,status:'completed'})
    await expect(s.status(`job-${'f'.repeat(36)}`)).resolves.toMatchObject({status:'completed'})
    await expect(s.startMission({...mission,goal:'still must not dispatch twice'}, () => true)).rejects.toThrow(/session is closed/)
    expect(call.mock.calls.filter(([name]) => name === 'mission_start')).toHaveLength(1)
    await expect(s.close()).resolves.toEqual({cleanupConfirmed:true,unresolvedMissionIds:[]})
  }, 60_000)
  it.each([
    {job_id:'', lease_token:'lease-token-long-enough', status:'queued'},
    {job_id:`job-${'a'.repeat(36)}`, lease_token:'', status:'queued'},
    {job_id:`job-${'a'.repeat(36)}`, lease_token:'lease-token-long-enough', status:'unknown'},
  ])('fails closed for malformed mission_start receipt %#', async receipt => {
    const s = await setup()
    vi.spyOn(s as unknown as {ensureStarted: () => Promise<void>}, 'ensureStarted').mockResolvedValue()
    vi.spyOn(s as unknown as {call: (name: string, args: Record<string, unknown>) => Promise<unknown>}, 'call')
      .mockResolvedValue({project_id:'session-test',mission_id:'bad-receipt',...receipt})
    await expect(s.startMission({project_id:'session-test',mission_id:'bad-receipt',goal:'malformed receipt',
      plan:{nodes:[{id:'a',role:'reviewer',prompt:'review',executor:'acp'}]}}, () => true))
      .rejects.toMatchObject({code:'mission_start_outcome_unknown',missionId:'bad-receipt'})
  })
  it.each(['retry_wait', 'superseded'])('accepts persisted idempotent receipt status %s', async status => {
    const s = await setup()
    vi.spyOn(s as unknown as {ensureStarted: () => Promise<void>}, 'ensureStarted').mockResolvedValue()
    const call = vi.spyOn(s as unknown as {call: (name: string, args: Record<string, unknown>) => Promise<unknown>}, 'call')
      .mockResolvedValueOnce({project_id:'session-test',mission_id:'replayed-receipt',job_id:`job-${'c'.repeat(36)}`,
        status, persisted:true})
      .mockResolvedValue({project_id:'session-test',mission_id:'replayed-receipt',status:'completed'})
    await expect(s.startMission({project_id:'session-test',mission_id:'replayed-receipt',goal:'persisted receipt',
      plan:{nodes:[{id:'a',role:'reviewer',prompt:'review',executor:'acp'}]}}, () => true)).resolves.toMatchObject({status})
    await s.close()
    expect(call.mock.calls.some(([name]) => name === 'mission_cancel')).toBe(false)
  })
  it('reports known nonterminal mission IDs when close cannot verify cleanup', async () => {
    const s = await setup()
    vi.spyOn(s as unknown as {ensureStarted: () => Promise<void>}, 'ensureStarted').mockResolvedValue()
    const call = vi.spyOn(s as unknown as {call: (name: string, args: Record<string, unknown>) => Promise<unknown>}, 'call')
      .mockResolvedValue({project_id:'session-test',mission_id:'cleanup-unverified',job_id:`job-${'b'.repeat(36)}`,
        lease_token:'lease-token-long-enough',status:'queued'})
    await s.startMission({project_id:'session-test',mission_id:'cleanup-unverified',goal:'cleanup evidence',
      plan:{nodes:[{id:'a',role:'reviewer',prompt:'review',executor:'acp'}]}}, () => true)
    call.mockRejectedValue(new Error('status unavailable'))
    await expect(s.close()).resolves.toEqual({cleanupConfirmed:false,unresolvedMissionIds:['cleanup-unverified']})
  })
  it('rejects cross-project arguments before connecting', async () => {
    const s = await setup()
    await expect(s.startMission({project_id:'other',goal:'x'}, () => true)).rejects.toThrow(/project scope/)
  })
  it('binds runtime workspace tools to the explicitly registered project root', async () => {
    const tempRoot = await mkdtemp(resolve(tmpdir(), 'dz23-session-workspace-')); dirs.push(tempRoot)
    const workspace = resolve(tempRoot, 'registered-project')
    const outside = resolve(tempRoot, 'other-project')
    await mkdir(workspace, {recursive: true})
    await mkdir(outside, {recursive: true})
    await writeFile(resolve(workspace, 'allowed.txt'), 'parallax-root-marker', 'utf8')
    await writeFile(resolve(outside, 'forbidden.txt'), 'parallax-root-marker', 'utf8')
    const s = await setup('session-workspace', {workspaceRoots: [workspace], timeoutMs: 60_000})
    const internal = s as unknown as {ensureStarted(): Promise<void>; call(name: string, args: Record<string, unknown>): Promise<unknown>}
    await internal.ensureStarted()
    const result = await internal.call('workspace_search', {workspace, query: 'parallax-root-marker', max_results: 10}) as {results?: Array<{path: string}>}
    expect(result.results?.map((entry) => entry.path)).toContain('allowed.txt')
    await expect(internal.call('workspace_search', {workspace: outside, query: 'parallax-root-marker', max_results: 10}))
      .rejects.toMatchObject({code: 'workspace_denied'})
  }, 150_000)
  it('rejects a workspace root outside the non-root absolute path contract during composition', async () => {
    const stateDir = await mkdtemp(resolve(tmpdir(), 'dz23-session-invalid-workspace-')); dirs.push(stateDir)
    expect(() => new Dz23MissionRuntimeSession({projectId: 'session-invalid-root', stateDir,
      workspaceRoots: [parse(stateDir).root], runtimeRoot: resolve(process.cwd(), 'integrations/agents-runtime')})).toThrow(/non-root/)
  })
  it('bounds a stalled runtime handshake and cleans its child before returning', async () => {
    const tempRoot = await mkdtemp(resolve(tmpdir(), 'dz23-session-hang-')); dirs.push(tempRoot)
    const runtimeRoot = resolve(tempRoot, 'runtime')
    await mkdir(resolve(runtimeRoot, 'src'), {recursive: true})
    await writeFile(resolve(runtimeRoot, 'src/index.js'), 'process.stdin.resume()\n', 'utf8')
    const session = new Dz23MissionRuntimeSession({projectId:'session-test',stateDir:resolve(tempRoot,'state'),runtimeRoot,
      env:{PARALLAX_DZ23_NODE:process.execPath,PATH:dirname(process.execPath)},timeoutMs:250})
    sessions.push(session)
    await expect(session.startMission({project_id:'session-test',goal:'hang',plan:{nodes:[{id:'a',role:'reviewer',prompt:'review',executor:'acp'}]}},()=>true)).rejects.toThrow(/handshake timed out/)
    await expect(session.startMission({project_id:'session-test',goal:'retry must not spawn',plan:{nodes:[{id:'a',role:'reviewer',prompt:'review',executor:'acp'}]}},()=>true)).rejects.toThrow(/session is closed/)
  })
  it('keeps one runtime, fails closed for ACP without executor and hides lease token', async () => {
    const s = await setup('session-test', {timeoutMs: 90_000})
    const started = await s.startMission({project_id:'session-test',mission_id:'closed-fail',goal:'closed fail test',plan:{nodes:[{id:'a',role:'reviewer',prompt:'review',executor:'acp'}]}}, () => true)
    expect(started).not.toHaveProperty('lease_token')
    let state = await s.status(started.job_id)
    for (let attempt = 0; attempt < 20 && !['failed','completed','awaiting_acceptance'].includes(String(state.status)); attempt++) {
      await new Promise(resolve => setTimeout(resolve, 50))
      state = await s.status(started.job_id)
    }
    expect(state).not.toHaveProperty('lease_token')
    expect(state.project_id).toBe('session-test')
    expect(state.mission_id).toBe('closed-fail')
    expect(state.status).toBe('failed')
  }, 240_000)
  // Real runtime startup and cleanup can be slow on a loaded Windows host.
  it('keeps cancellation scoped to its owned terminal job and confirms runtime cleanup', async () => {
    const s = await setup('session-test', {timeoutMs: 90_000})
    const started = await s.startMission({project_id:'session-test',mission_id:'cancel-me',goal:'cancel test',plan:{nodes:[{id:'a',role:'reviewer',prompt:'review',executor:'acp'}]}}, () => true)
    let state = await s.status(started.job_id)
    for (let attempt = 0; attempt < 40 && !['completed','awaiting_acceptance','failed','failed_safe','cancelled','deadline_exceeded'].includes(String(state.status)); attempt++) {
      await new Promise(resolve => setTimeout(resolve, 50))
      state = await s.status(started.job_id)
    }
    expect(['completed','awaiting_acceptance','failed','failed_safe','cancelled','deadline_exceeded']).toContain(state.status)
    expect(await s.cancel(started.job_id)).not.toHaveProperty('lease_token')
    const result = await s.close()
    expect(result.cleanupConfirmed).toBe(true)
  }, 240_000)
})

describe('recovered mission receipt identity',()=>{
  it('requires one active receipt matching the durable job',()=>{
    const paused={job_id:'job-a',status:'paused'}
    expect(selectRecoveredMissionReceipt([paused],'JOB-A')).toEqual(paused)
    expect(()=>selectRecoveredMissionReceipt([paused],'job-b')).toThrow(/durable receipt/)
    expect(()=>selectRecoveredMissionReceipt([paused,{job_id:'job-b',status:'running'}])).toThrow(/unambiguous/)
    expect(()=>selectRecoveredMissionReceipt([{job_id:'job-a',status:'completed'}])).toThrow(/unambiguous/)
  })
})
