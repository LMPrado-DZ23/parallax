import { describe, expect, it } from 'vitest'
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { discardParallaxMissionProposals, dz23ProjectStateDir, getParallaxMissionStatus, inspectDz23Runtime, listParallaxMissions, readDz23CliInventory, readParallaxMissionJobReceipts, searchParallaxWorkspace, verifyParallaxModel } from './dz23-mcp'
import { startProviderGatewayForModel } from './dz23-provider-gateway'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { createHash } from 'node:crypto'

const sourceRuntimeRoot = resolve(process.cwd(), 'integrations/agents-runtime')
// Always exercise the current source checkout; dist may be stale or concurrently rebuilt.
const runtimeRootForTests = sourceRuntimeRoot

describe('Parallax to DZ23 MCP process bridge', () => {
  it('verifies a selected API model through the budgeted DZ23 runtime and a one-call local gateway fixture', async () => {
    const tempRoot=await mkdtemp(`${tmpdir()}/parallax-dz23-provider-verify-`)
    let upstreamCalls=0
    const keys={list:()=>[{providerId:'openai',origin:'https://api.openai.com',encrypted:true}],
      keyFor:(providerId:string,url:URL)=>{expect(providerId).toBe('openai');expect(url.pathname).toBe('/v1/chat/completions');return 'fixture-api-secret'}}
    const gateway=await startProviderGatewayForModel({keys:keys as never,chatgpt:{} as never,providerId:'openai',model:'fixture-model',baseURL:'https://api.openai.com/v1',
      fetcher:async(url,init)=>{upstreamCalls++;expect(url).toBe('https://api.openai.com/v1/chat/completions');expect(new Headers(init?.headers).get('authorization')).toBe('Bearer fixture-api-secret')
        return new Response(JSON.stringify({choices:[{message:{content:'OK'}}],usage:{prompt_tokens:10,completion_tokens:1}}),{status:200,headers:{'content-type':'application/json'}})}})
    try {
      const result=await verifyParallaxModel({stateDir:join(tempRoot,'state'),providerId:'openai',model:'fixture-model',gateway,
        prices:{providerId:'openai',model:'fixture-model',inputPricePerMillionUsd:1,outputPricePerMillionUsd:2,dailyLimitUsd:0.1},
        runtimeRoot:runtimeRootForTests,env:{PARALLAX_DZ23_NODE:process.execPath,PATH:dirname(process.execPath)},timeoutMs:30_000})
      expect(result).toMatchObject({provider:'openai',model:'fixture-model',expectedReply:true})
      expect(result.verifiedAt).toMatch(/^\d{4}-\d\d-\d\dT/)
      expect(result.estimatedCostUsd).toBeTypeOf('number')
      expect(upstreamCalls).toBe(1)
      expect(JSON.stringify(result)).not.toContain('fixture-api-secret')
    } finally {
      await gateway.close()
      await rm(tempRoot,{recursive:true,force:true})
    }
  }, 40_000)

  it('starts the imported standalone Node runtime in read-only mode and closes without dispatch', async () => {
    const runtimeRoot = runtimeRootForTests
    const tempRoot = await mkdtemp(`${tmpdir()}/parallax-dz23-test-`)
    try {
      const status = await inspectDz23Runtime({ runtimeRoot, env: { PATH: dirname(process.execPath) }, tempRoot })
      expect(status.available).toBe(true)
      expect(status.nodeVersion).toMatch(/^v2[2-9]\./)
      expect(status.tools).toEqual(['budget_reservations_list', 'cli_inventory', 'mission_list', 'mission_staged_proposals', 'mission_status'])
      expect(await readdir(tempRoot)).toEqual([])
    } finally {
      await rm(tempRoot, {recursive: true, force: true})
    }
  }, 20_000)

  it('lists missions from a fresh read-only runtime connection without creating workspace files', async () => {
    const runtimeRoot = runtimeRootForTests
    const tempRoot = await mkdtemp(`${tmpdir()}/parallax-dz23-list-test-`)
    try {
      const missions = await listParallaxMissions({stateDir: `${tempRoot}/persistent-state`, runtimeRoot,
        projectId: 'parallax-probe', env: {PATH: dirname(process.execPath)}, limit: 5})
      expect(missions.total).toBe(0)
      expect(missions.missions).toEqual([])
    } finally {
      await rm(tempRoot, {recursive: true, force: true})
    }
  }, 20_000)

  it('reads the bounded local CLI inventory without executing discovered binaries', async () => {
    const tempRoot = await mkdtemp(`${tmpdir()}/parallax-dz23-cli-inventory-test-`)
    try {
      const inventory = await readDz23CliInventory({runtimeRoot: runtimeRootForTests,
        env: {PARALLAX_DZ23_NODE: process.execPath, PATH: dirname(process.execPath)}, tempRoot, timeoutMs: 30_000})
      expect(inventory.runtime).toEqual({nodeVersion: expect.stringMatching(/^v2[2-9]\./),
        tools: ['budget_reservations_list', 'cli_inventory', 'mission_list', 'mission_staged_proposals', 'mission_status']})
      expect(inventory.discovered.length).toBeGreaterThanOrEqual(40)
      expect(inventory.discovered.every((entry) => entry.agent_task_adapter === false)).toBe(true)
      expect(inventory.discovered.every((entry) => entry.version === null && ['not_applicable', 'not_checked', 'not_detected'].includes(entry.version_state))).toBe(true)
      expect(inventory.discovered.some((entry) => entry.id === 'codex-cli' && entry.aliases.includes('codex'))).toBe(true)
      expect(inventory.discovered.every((entry) => entry.matches.every((match) => !/[\\/]/.test(match.executable)))).toBe(true)
      expect(JSON.stringify(inventory)).not.toContain(tempRoot)
      expect(await readdir(tempRoot)).toEqual([])
    } finally {
      await rm(tempRoot, {recursive: true, force: true})
    }
  }, 35_000)

  it('does not start automatic backup writes from the read-only profile', async () => {
    const runtimeRoot = runtimeRootForTests
    const tempRoot = await mkdtemp(`${tmpdir()}/parallax-dz23-readonly-backup-`)
    const backupDir = join(tempRoot, 'backups')
    try {
      await listParallaxMissions({stateDir: join(tempRoot, 'state'), projectId: 'project-a', runtimeRoot,
        env: {PARALLAX_DZ23_NODE: process.execPath, PATH: dirname(process.execPath), DZ23_MEMORY_BACKUP_DIR: backupDir}})
      expect(existsSync(backupDir)).toBe(false)
    } finally {
      await rm(tempRoot, {recursive: true, force: true})
    }
  }, 30_000)

  it('discards staged proposals after restart through restricted maintenance mode without starting providers or missions', async () => {
    const tempRoot = await mkdtemp(`${tmpdir()}/parallax-dz23-proposal-maintenance-`)
    const stateDir = join(tempRoot, 'state')
    const projectId = 'parallax-proposal-maintenance'
    const missionId = 'mission-proposal-maintenance'
    const env = {PARALLAX_DZ23_NODE: process.execPath, PATH: dirname(process.execPath)}
    const runtimeMemoryModule = '../../integrations/agents-runtime/src/memory.js'
    const {ProjectMemory} = await import(runtimeMemoryModule)
    const memory = new ProjectMemory(stateDir)
    const content = 'const maintenanceFixture = true\n'
    const change = {path: 'src/maintenance-fixture.ts', baseSha256: 'a'.repeat(64),
      stagedSha256: createHash('sha256').update(content).digest('hex'), content}
    const proposal = {task_id: 'execute-1', title: 'Maintenance fixture', changes: [change]}
    const proposalDigest = createHash('sha256').update(JSON.stringify([proposal])).digest('hex')
    try {
      await memory.recordCheckpoint(projectId, missionId, {goal: 'discard staged fixture'})
      await memory.updateMission(projectId, missionId, {loop_state: {status: 'awaiting_acceptance'},
        task_state: {schema: 1, plan_hash: 'b'.repeat(64), checkpoint_version: 1,
          tasks: {'execute-1': {state: 'succeeded', title: proposal.title, staged_changes: [change]}}}})
      const receipt = await discardParallaxMissionProposals({stateDir, projectId, missionId,
        expectedDigest: proposalDigest, runtimeRoot: runtimeRootForTests, env, timeoutMs: 120_000})
      expect(receipt).toEqual({discarded: true, replayed: false, proposal_digest: proposalDigest, files: [change.path]})
      const stored = await memory.getMission(projectId, missionId)
      expect(stored?.task_state?.tasks['execute-1']).toMatchObject({state: 'succeeded', staged_proposal_status: 'discarded'})
      expect(stored?.task_state?.tasks['execute-1'].staged_changes).toBeUndefined()
      expect(stored?.loop_state?.status).toBe('awaiting_acceptance')
      expect(stored?.staged_proposal_discard?.actor_sha256).toBe(createHash('sha256').update('stdio').digest('hex'))
    } finally {
      await memory.close?.()
      await rm(tempRoot, {recursive: true, force: true})
    }
  }, 150_000)

  it('searches only the selected local project through the read-only MCP workspace tool', async () => {
    const tempRoot = await mkdtemp(`${tmpdir()}/parallax-dz23-search-`)
    const workspaceRoot = join(tempRoot, 'project,with-comma')
    const unrelatedRoot = join(tempRoot, 'unrelated-project')
    const stateDir = join(tempRoot, 'state')
    await mkdir(join(workspaceRoot, 'src'), {recursive: true})
    await mkdir(unrelatedRoot, {recursive: true})
    await writeFile(join(workspaceRoot, 'src', 'sample.ts'), 'const target = "parallax-local-search-marker";\nsecond line\n', 'utf8')
    await writeFile(join(workspaceRoot, '.env'), 'SEARCH_SECRET=parallax-local-search-marker\n', 'utf8')
    await writeFile(join(unrelatedRoot, 'other.ts'), 'parallax-local-search-marker\n', 'utf8')
    try {
      const result = await searchParallaxWorkspace({projectId: 'project-search', workspaceRoot, query: 'parallax-local-search-marker',
        stateDir, runtimeRoot: runtimeRootForTests, env: {PARALLAX_DZ23_NODE: process.execPath, PATH: dirname(process.execPath)}})
      expect(result.project_id).toBe('project-search')
      expect(result.results).toEqual([{path: 'src/sample.ts', line: 1, text: expect.stringContaining('parallax-local-search-marker')}])
      expect(JSON.stringify(result)).not.toContain('SEARCH_SECRET')
    } finally {
      await rm(tempRoot, {recursive: true, force: true})
    }
  }, 30_000)

  it('searches the actual Parallax checkout without walking outside its authorized root', async () => {
    const tempRoot = await mkdtemp(`${tmpdir()}/parallax-dz23-search-repo-`)
    try {
      const workspaceRoot = resolve(process.cwd(), 'src', 'main')
      const result = await searchParallaxWorkspace({projectId: 'parallax-checkout', workspaceRoot,
        // This symbol occurs near the start of the checkout listing. A late
        // match made this scope test depend on a full directory scan.
        query: 'selectDistinctAcpProfiles', maxResults: 1, stateDir: join(tempRoot, 'state'), runtimeRoot: runtimeRootForTests,
        env: {PARALLAX_DZ23_NODE: process.execPath, PATH: dirname(process.execPath)}, timeoutMs: 30_000})
      expect(result.project_id).toBe('parallax-checkout')
      expect(result.files_scanned).toBeGreaterThan(0)
      expect(result.results).toHaveLength(1)
      expect(result.results[0]?.text).toContain('selectDistinctAcpProfiles')
      const resultPath = result.results[0]?.path.replace(/\\/g, '/')
      expect(resultPath).toMatch(/^acp-profile-readiness(?:\.test)?\.ts$/)
      expect(resultPath).not.toMatch(/^\.\./)
    } finally {
      await rm(tempRoot, {recursive: true, force: true})
    }
  }, 90_000)

  it('lists SQLite missions from a verified snapshot without changing source DB or WAL files', async () => {
    const runtimeRoot = runtimeRootForTests
    const tempRoot = await mkdtemp(`${tmpdir()}/parallax-dz23-readonly-sqlite-`)
    const stateDir = join(tempRoot, 'sqlite-state')
    const transport = new StdioClientTransport({command: process.execPath,
      args: [resolve(runtimeRoot, 'src/index.js'), '--stdio'], cwd: runtimeRoot,
      env: {PATH: dirname(process.execPath), DZ23_STATE_DIR: stateDir, DZ23_MEMORY_STORE: 'sqlite-wal'}, stderr: 'pipe'})
    const client = new Client({name: 'parallax-readonly-sqlite-writer', version: '0.4.6'}, {capabilities: {}})
    try {
      await client.connect(transport)
      const created = await client.callTool({name: 'memory_checkpoint', arguments: {
        project_id: 'project-a', mission_id: 'mission-a', goal: 'read committed SQLite state',
      }})
      expect(created.isError).toBeFalsy()
      const sourceFiles = async () => {
        const files: Record<string, string> = {}
        for (const name of (await readdir(stateDir)).sort()) {
          if (name.endsWith('-shm')) continue
          const file = join(stateDir, name)
          if (!existsSync(file)) continue
          const stat = await lstat(file)
          if (stat.isFile()) files[name] = createHash('sha256').update(await readFile(file)).digest('hex')
        }
        return files
      }
      const before = await sourceFiles()
      const missions = await listParallaxMissions({stateDir, projectId: 'project-a', runtimeRoot,
        env: {PARALLAX_DZ23_NODE: process.execPath, PATH: dirname(process.execPath), DZ23_MEMORY_STORE: 'sqlite-wal'}, timeoutMs: 30_000})
      expect(missions.missions).toEqual([expect.objectContaining({project_id: 'project-a', mission_id: 'mission-a', goal: 'read committed SQLite state'})])
      expect(await sourceFiles()).toEqual(before)
    } finally {
      await client.close().catch(() => undefined)
      await transport.close().catch(() => undefined)
      await rm(tempRoot, {recursive: true, force: true})
    }
  }, 60_000)

  it('returns bounded status counts for a mission in the requested isolated project store', async () => {
    const runtimeRoot = runtimeRootForTests
    const tempRoot = await mkdtemp(`${tmpdir()}/parallax-dz23-status-`)
    const stateDir = join(tempRoot, 'persistent-state')
    const transport = new StdioClientTransport({command: process.execPath,
      args: [resolve(runtimeRoot, 'src/index.js'), '--stdio'], cwd: runtimeRoot,
      env: {PATH: dirname(process.execPath), DZ23_STATE_DIR: stateDir}, stderr: 'pipe'})
    const client = new Client({name: 'parallax-status-fixture', version: '0.4.6'}, {capabilities: {}})
    try {
      await client.connect(transport)
      const created = await client.callTool({name: 'memory_checkpoint', arguments: {
        project_id: 'parallax-0123456789abcdef0123456789abcdef', mission_id: 'status-check', goal: 'status goal',
        next_action: 'inspect recorded state', acceptance_criteria: ['criterion one'], completed_tasks: ['done one'],
        active_tasks: ['active one'], blocked_tasks: ['blocked one'],
      }})
      expect(created.isError).toBeFalsy()
      await client.close()
      await transport.close()
      const runtimeMemoryModule: string = '../../integrations/agents-runtime/src/memory.js'
      const {ProjectMemory} = await import(runtimeMemoryModule)
      const memory = new ProjectMemory(stateDir)
      const baseUsage = {calls: 1, failed_calls: 0, input_tokens: 10, output_tokens: 5, total_tokens: 15, unknown_cost_calls: 1}
      await memory.updateMission('parallax-0123456789abcdef0123456789abcdef', 'status-check', {usage: {...baseUsage, cost_usd: null}})
      await memory.updateMission('parallax-0123456789abcdef0123456789abcdef', 'status-check', {
        job_state: {schema:1, job_id:`job-${'a'.repeat(36)}`, state:'retry_wait', idempotency:{key_sha256:'d'.repeat(64),request_sha256:'e'.repeat(64)}},
        job_history: [{schema:1, job_id:`job-${'b'.repeat(36)}`, state:'superseded', superseded_by:`job-${'a'.repeat(36)}`, lease_token:'must-not-leak'}],
      })
      const baseContent = 'original source'
      const baseSha256 = createHash('sha256').update(baseContent).digest('hex')
      const proposedContent = 'staged source'
      const stagedSha256 = createHash('sha256').update(proposedContent).digest('hex')
      await memory.updateMission('parallax-0123456789abcdef0123456789abcdef', 'status-check', {
        task_state: {schema:1, plan_hash:'f'.repeat(64), tasks:{'task-1':{state:'succeeded',title:'Prepared change',
          staged_changes:[{path:'src/file.js',baseSha256,stagedSha256,baseContent,content:proposedContent}]}}},
      })
      for (const index of [1, 2]) {
        const id = `status-reservation-${index}`
        const reserved = await memory.reserveBudgetReservation({id, usage_id: id, day: new Date().toISOString().slice(0, 10), scope: 'mission',
          calls: 1, tokens: 10, input_tokens: 4, cost: 0.1, status: 'reserved', created_at: new Date().toISOString(),
          project_id: 'parallax-0123456789abcdef0123456789abcdef', mission_id: 'status-check', attempt_id: `attempt-${index}`,
          provider_call_id: `call-${index}`, provider: 'fixture', model: 'fixture-model'},
        {dailyCostUsd: 1, projectCostUsd: 1, missionCostUsd: 1, missionCalls: 5, missionTokens: 100})
        expect(reserved.ok).toBe(true)
      }
      const status = await getParallaxMissionStatus({stateDir, projectId: 'parallax-0123456789abcdef0123456789abcdef',
        missionId: 'status-check', runtimeRoot, env: {PARALLAX_DZ23_NODE: process.execPath, PATH: dirname(process.execPath)}, timeoutMs: 30_000})
      expect(status).toMatchObject({project_id: 'parallax-0123456789abcdef0123456789abcdef', mission_id: 'status-check',
        goal: 'status goal', next_action: 'inspect recorded state', usage: {...baseUsage, cost_usd: null},
        job_receipts: [{project_id:'parallax-0123456789abcdef0123456789abcdef',mission_id:'status-check',job_id:`job-${'b'.repeat(36)}`,status:'superseded',resumed_as:`job-${'a'.repeat(36)}`},
          {project_id:'parallax-0123456789abcdef0123456789abcdef',mission_id:'status-check',job_id:`job-${'a'.repeat(36)}`,status:'retry_wait',idempotency_key_sha256:'d'.repeat(64)}], job_receipts_truncated:false,
        staged_proposals:[{task_id:'task-1',title:'Prepared change',changes:[{path:'src/file.js',baseSha256,stagedSha256,baseContent,content:proposedContent}]}],
        active_reservations: {count: 2, calls: 2, tokens: 20, reserved_cost_usd: 0.2},
        provider_quota: 'not_reported', counts: {acceptance_criteria: 1, completed_tasks: 1, active_tasks: 1, blocked_tasks: 1}})
      await memory.updateMission('parallax-0123456789abcdef0123456789abcdef', 'status-check', {usage: {...baseUsage, cost_usd: 0, unknown_cost_calls: 0}})
      const knownZero = await getParallaxMissionStatus({stateDir, projectId: 'parallax-0123456789abcdef0123456789abcdef',
        missionId: 'status-check', runtimeRoot, env: {PARALLAX_DZ23_NODE: process.execPath, PATH: dirname(process.execPath)}, timeoutMs: 30_000})
      expect(knownZero.usage).toMatchObject({cost_usd: 0, unknown_cost_calls: 0})
      const receipts = await readParallaxMissionJobReceipts({stateDir, projectId:'parallax-0123456789abcdef0123456789abcdef',
        missionId:'status-check', runtimeRoot, env:{PARALLAX_DZ23_NODE:process.execPath, PATH:dirname(process.execPath)}, timeoutMs:30_000})
      expect(receipts).toEqual({missionFound:true, historyTruncated:false, jobReceipts:[
        {project_id:'parallax-0123456789abcdef0123456789abcdef',mission_id:'status-check',job_id:`job-${'b'.repeat(36)}`,status:'superseded',resumed_as:`job-${'a'.repeat(36)}`},
        {project_id:'parallax-0123456789abcdef0123456789abcdef',mission_id:'status-check',job_id:`job-${'a'.repeat(36)}`,status:'retry_wait',idempotency_key_sha256:'d'.repeat(64)},
      ]})
      await expect(readParallaxMissionJobReceipts({stateDir, projectId:'parallax-0123456789abcdef0123456789abcdef',
        missionId:'missing-mission', runtimeRoot, env:{PARALLAX_DZ23_NODE:process.execPath, PATH:dirname(process.execPath)}, timeoutMs:30_000}))
        .resolves.toEqual({missionFound:false,jobReceipts:[],historyTruncated:false})
    } finally {
      await client.close().catch(() => undefined)
      await transport.close().catch(() => undefined)
      await rm(tempRoot, {recursive: true, force: true})
    }
  }, 120_000)

  it('rejects mission dispatch over the real read-only stdio transport before any job is admitted', async () => {
    const runtimeRoot = runtimeRootForTests
    const tempRoot = await mkdtemp(`${tmpdir()}/parallax-dz23-readonly-dispatch-`)
    const stateDir = join(tempRoot, 'persistent-state')
    const transport = new StdioClientTransport({command: process.execPath,
      args: [resolve(runtimeRoot, 'src/index.js'), '--stdio', '--read-only'], cwd: runtimeRoot,
      env: {PATH: dirname(process.execPath), DZ23_STATE_DIR: stateDir}, stderr: 'pipe'})
    const client = new Client({name: 'parallax-readonly-dispatch-negative', version: '0.4.6'}, {capabilities: {}})
    try {
      await client.connect(transport)
      const listed = await client.listTools()
      expect(listed.tools.map((tool) => tool.name).sort()).toEqual(['budget_reservations_list', 'cli_inventory', 'mission_list', 'mission_staged_proposals', 'mission_status'])
      await expect(client.callTool({name: 'mission_start', arguments: {goal: 'must be rejected before admission'}})).rejects.toMatchObject({code: -32602})
      const missions = await listParallaxMissions({stateDir, projectId: 'parallax-0123456789abcdef0123456789abcdef',
        runtimeRoot, env: {PARALLAX_DZ23_NODE: process.execPath, PATH: dirname(process.execPath)}, timeoutMs: 30_000})
      expect(missions.total).toBe(0)
    } finally {
      await client.close().catch(() => undefined)
      await transport.close().catch(() => undefined)
      await rm(tempRoot, {recursive: true, force: true})
    }
  }, 60_000)

  it('lists missions only for the requested project and follows that project cursor', async () => {
    const runtimeRoot = runtimeRootForTests
    const tempRoot = await mkdtemp(`${tmpdir()}/parallax-dz23-pages-`)
    const stateDir = join(tempRoot, 'persistent-state')
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [resolve(runtimeRoot, 'src/index.js'), '--stdio'],
      cwd: runtimeRoot,
      env: { PATH: dirname(process.execPath), DZ23_STATE_DIR: stateDir },
      stderr: 'pipe',
    })
    const client = new Client({ name: 'parallax-mission-fixture', version: '0.4.6' }, { capabilities: {} })
    try {
      await client.connect(transport)
      for (const [project_id, mission_id] of [['project-a', 'mission-a'], ['project-a', 'mission-c'], ['project-b', 'mission-b']]) {
        const created = await client.callTool({ name: 'memory_checkpoint', arguments: { project_id, mission_id, goal: `${mission_id} goal` } })
        expect(created.isError).toBeFalsy()
      }
      await client.close()
      await transport.close()

      const env = { PARALLAX_DZ23_NODE: process.execPath, PATH: dirname(process.execPath) }
      const first = await listParallaxMissions({ stateDir, projectId: 'project-a', runtimeRoot, env, limit: 1, timeoutMs: 30_000 })
      expect(first.total).toBe(2)
      expect(first.missions).toHaveLength(1)
      expect(first.next_cursor).toBe('1')
      const second = await listParallaxMissions({ stateDir, projectId: 'project-a', runtimeRoot, env, limit: 1, cursor: first.next_cursor, timeoutMs: 30_000 })
      const projects = [...first.missions, ...second.missions].map((item) => (item as { project_id: string }).project_id)
      expect(projects).toEqual(['project-a', 'project-a'])
      expect(second.next_cursor).toBeUndefined()
      const foreign = await listParallaxMissions({ stateDir, projectId: 'project-b', runtimeRoot, env, limit: 5, timeoutMs: 30_000 })
      expect(foreign.total).toBe(1)
      expect(foreign.missions).toHaveLength(1)
      expect((foreign.missions[0] as { project_id: string }).project_id).toBe('project-b')
    } finally {
      await client.close().catch(() => undefined)
      await transport.close().catch(() => undefined)
      await rm(tempRoot, { recursive: true, force: true })
    }
  // Three independent runtime connections each have a 30 s connection and
  // request bound, in addition to fixture setup and process cleanup.
  }, 240_000)

  it('isolates a registered project from records in the legacy shared state root', async () => {
    const runtimeRoot = runtimeRootForTests
    const tempRoot = await mkdtemp(`${tmpdir()}/parallax-dz23-project-isolation-`)
    const projectId = 'parallax-0123456789abcdef0123456789abcdef'
    const stateRoot = join(tempRoot, 'profile-runtime')
    const projectState = dz23ProjectStateDir(stateRoot, projectId)
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [resolve(runtimeRoot, 'src/index.js'), '--stdio'],
      cwd: runtimeRoot,
      env: { PATH: dirname(process.execPath), DZ23_STATE_DIR: stateRoot },
      stderr: 'pipe',
    })
    const client = new Client({ name: 'parallax-legacy-state-fixture', version: '0.4.6' }, { capabilities: {} })
    try {
      await client.connect(transport)
      const created = await client.callTool({ name: 'memory_checkpoint', arguments: { project_id: projectId, mission_id: 'legacy-record', goal: 'must not cross into registered store' } })
      expect(created.isError).toBeFalsy()
      await client.close()
      await transport.close()

      const env = { PARALLAX_DZ23_NODE: process.execPath, PATH: dirname(process.execPath) }
      const isolated = await listParallaxMissions({ stateDir: projectState, projectId, runtimeRoot, env, timeoutMs: 30_000 })
      const legacy = await listParallaxMissions({ stateDir: stateRoot, projectId, runtimeRoot, env, timeoutMs: 30_000 })
      expect(isolated.total).toBe(0)
      expect(legacy.total).toBe(1)
      expect(dz23ProjectStateDir(stateRoot, `${projectId}-other`)).not.toBe(projectState)
    } finally {
      await client.close().catch(() => undefined)
      await transport.close().catch(() => undefined)
      await rm(tempRoot, { recursive: true, force: true })
    }
  }, 60_000)

  it('times out and closes a runtime that never completes the MCP handshake', async () => {
    const tempRoot = await mkdtemp(`${tmpdir()}/parallax-dz23-hang-`)
    const runtimeRoot = join(tempRoot, 'runtime')
    await mkdir(join(runtimeRoot, 'src'), { recursive: true })
    await writeFile(join(runtimeRoot, 'src/index.js'), 'process.stdin.resume()\n', 'utf8')
    try {
      await expect(listParallaxMissions({
        stateDir: join(tempRoot, 'state'), projectId: 'parallax-timeout', runtimeRoot,
        env: { PARALLAX_DZ23_NODE: process.execPath, PATH: dirname(process.execPath) }, timeoutMs: 100,
      })).rejects.toThrow('connection timed out')
    } finally {
      await rm(tempRoot, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 })
    }
  }, 60_000)

  it('rejects an out-of-range page size before starting the runtime', async () => {
    await expect(listParallaxMissions({stateDir: 'isolated', projectId: 'valid-id', limit: 201})).rejects.toThrow('limit must be an integer')
  })

  it('rejects unbounded cursors and non-absolute state locations before starting the runtime', async () => {
    await expect(listParallaxMissions({stateDir: `${tmpdir()}/state`, projectId: 'valid-id', cursor: '1;mission_start'})).rejects.toThrow('cursor must be a numeric')
    await expect(listParallaxMissions({stateDir: 'relative/state', projectId: 'valid-id'})).rejects.toThrow('stateDir must be an absolute')
    await expect(listParallaxMissions({stateDir: `${tmpdir()}/state`, projectId: '../other'})).rejects.toThrow('projectId must be a valid')
  })

  it('characterizes the real asynchronous mission input contracts without dispatching a job', async () => {
    const runtimeRoot = runtimeRootForTests
    const tempRoot = await mkdtemp(`${tmpdir()}/parallax-dz23-contract-`)
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [resolve(runtimeRoot, 'src/index.js'), '--stdio'],
      cwd: runtimeRoot,
      env: { PATH: dirname(process.execPath), DZ23_STATE_DIR: `${tempRoot}/state` },
      stderr: 'pipe',
    })
    const client = new Client({ name: 'parallax-contract-test', version: '0.4.6' }, { capabilities: {} })
    try {
      await client.connect(transport)
      const { tools } = await client.listTools()
      const byName = new Map(tools.map((tool) => [tool.name, tool]))
      const required = (name: string) => byName.get(name)?.inputSchema.required

      expect(required('mission_start')).toEqual(['goal'])
      expect(required('mission_status_job')).toEqual(['job_id'])
      expect(required('mission_pause')).toEqual(['job_id'])
      expect(required('mission_resume')).toEqual(['job_id'])
      expect(required('mission_cancel')).toEqual(['job_id'])
      expect(byName.get('mission_start')?.inputSchema.properties).toHaveProperty('acceptance_criteria')
      expect(byName.get('mission_start')?.inputSchema.properties).toHaveProperty('roles')
      expect(byName.get('mission_start')?.inputSchema.properties).toHaveProperty('plan')
      expect(byName.get('mission_status_job')?.inputSchema.properties).toHaveProperty('project_id')
      expect(byName.get('mission_status_job')?.inputSchema.properties).toHaveProperty('mission_id')
      expect(byName.get('mission_start')?.description).toContain('May consume provider credits')
      expect(await readdir(tempRoot)).toEqual([])
    } finally {
      await client.close().catch(() => undefined)
      await transport.close().catch(() => undefined)
      await rm(tempRoot, { recursive: true, force: true })
    }
  }, 20_000)
})
