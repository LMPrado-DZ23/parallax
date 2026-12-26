import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAgentRuntimeHost } from './agent-runtime-host'
import { createAgentRuntimeProvider } from './agent-runtime-provider'

const roots: string[] = []
async function tempRoot() {
  const root = await mkdtemp(path.join(tmpdir(), 'parallax-agent-runtime-'))
  roots.push(root)
  return root
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('Agent runtime host', () => {
  it('reports desktop CLI mission adapter presence without claiming authentication or a completed mission', async () => {
    const host = createAgentRuntimeHost({userData: await tempRoot(),
      grants: {inventory: {scopes: ['provider:discover'], tools: ['cli_inventory']}},
      cliInventory: async () => [{id: 'codex', name: 'Codex CLI', installed: true, adapter_state: 'adapter_present', version: '0.172.0',
        authentication_state: 'not_checked', mission_execution_state: 'not_run', supported_roles: ['reviewer', 'worker']}]})
    try {
      await host.init()
      const result = await host.executeTool('cli_inventory', {}, 'inventory')
      expect(result.ok).toBe(true)
      expect(result.value.desktop_task_adapters).toEqual([{id: 'codex', name: 'Codex CLI', installed: true, adapter_state: 'adapter_present',
        version: '0.172.0', authentication_state: 'not_checked', mission_execution_state: 'not_run', supported_roles: ['reviewer', 'worker']}])
    } finally { await host.shutdown() }
  })

  it('exposes durable CLI review only with trusted injection and the dedicated CLI scope', async () => {
    const workspace = await tempRoot()
    const tools = ['cli_mission_review_start']
    const base = { projectIds: ['project-cli'], workspaceRoots: [workspace], tools }
    const hidden = createAgentRuntimeHost({userData: await tempRoot(), grants: {review: {...base, scopes: ['mission:control', 'memory:write', 'cli:execute']}}})
    try {
      await hidden.init()
      expect(hidden.listTools().map((tool: {name: string}) => tool.name)).not.toContain('cli_mission_review_start')
    } finally { await hidden.shutdown() }

    const noScope = createAgentRuntimeHost({userData: await tempRoot(), grants: {review: {...base, scopes: ['mission:control', 'memory:write']}},
      cliExecutor: async () => ({status: 'completed', provider: 'cli', model: 'codex', content: 'test'})})
    try {
      await noScope.init()
      expect(noScope.listTools().map((tool: {name: string}) => tool.name)).not.toContain('cli_mission_review_start')
      await expect(noScope.executeTool('cli_mission_review_start', {project_id: 'project-cli', mission_id: 'review-1', goal: 'Review', prompt: 'Check', cli_id: 'codex'}, 'review')).rejects.toThrow('Forbidden')
    } finally { await noScope.shutdown() }

    const enabled = createAgentRuntimeHost({userData: await tempRoot(), grants: {review: {...base, scopes: ['mission:control', 'memory:write', 'cli:execute']}},
      cliExecutor: async () => ({status: 'completed', provider: 'cli', model: 'codex', content: 'test'})})
    try {
      await enabled.init()
      expect(enabled.listTools().map((tool: {name: string}) => tool.name)).toContain('cli_mission_review_start')
      expect(enabled.hasCliExecutorInjection()).toBe(true)
    } finally { await enabled.shutdown() }
  })

  it('keeps sandbox tools hidden by default and exposes approval/execution only to distinct configured grants',async()=>{
    const workspace=await tempRoot()
    const grants={
      executor:{scopes:['sandbox:execute'],projectIds:['project-a'],workspaceRoots:[workspace],tools:['patch_validate']},
      approver:{scopes:['sandbox:approve'],projectIds:['project-a'],workspaceRoots:[workspace],tools:['patch_validate_approve']},
    }
    const disabled=createAgentRuntimeHost({userData:await tempRoot(),grants})
    try{await disabled.init();expect(disabled.listTools().map((tool:{name:string})=>tool.name)).not.toEqual(expect.arrayContaining(['patch_validate','patch_validate_approve']));expect(disabled.sandboxConfiguredTimeout()).toBeUndefined()}
    finally{await disabled.shutdown()}
    const enabled=createAgentRuntimeHost({userData:await tempRoot(),grants,sandboxEnvironment:{DZ23_SANDBOX_ENABLED:'true',DZ23_SANDBOX_COMMANDS:'npm test;;node --test',DZ23_SANDBOX_MODE:'docker'}})
    try{
      await enabled.init()
      const listed=enabled.listTools().map((tool:{name:string})=>tool.name)
      expect(listed).toContain('patch_validate');expect(listed).toContain('patch_validate_approve')
      expect(enabled.sandboxCommandAllowed('npm test',300000)).toBe(true)
      expect(enabled.sandboxCommandAllowed('npm test',1800000)).toBe(false)
      expect(enabled.sandboxCommandAllowed('npm run build',300000)).toBe(false)
      expect(enabled.sandboxConfiguredTimeout()).toBe(300000)
      expect(enabled.identityForGrant('executor')).not.toBe(enabled.identityForGrant('approver'))
      await expect(enabled.executeTool('patch_validate_approve',{workspace,patch:'',command:'npm test',executor_identity:enabled.identityForGrant('executor')},'executor')).rejects.toThrow('not authorized')
    }finally{await enabled.shutdown()}
  })

  it('does not inherit ambient provider configuration and keeps paid tools denied', async () => {
    const oldProviders = process.env.DZ23_PROVIDERS
    const oldSentinel = process.env.DZ23_SENTINEL_API_KEY
    process.env.DZ23_PROVIDERS = 'sentinel'
    process.env.DZ23_SENTINEL_API_KEY = 'synthetic-test-credential'
    const host = createAgentRuntimeHost({
      userData: await tempRoot(),
      grants: { inventory: { scopes: ['admin:inventory'] } },
    })
    try {
      await host.init()
      const names = host.listTools().map((tool: { name: string }) => tool.name)
      expect(names).toContain('provider_inventory')
      expect(names).not.toContain('delegate')
      expect(names).not.toContain('mission_start')
      expect(names).not.toContain('mission_resume')
      expect(names).not.toContain('verify_model')
      const inventory = await host.executeTool('provider_inventory', {}, 'inventory')
      expect(inventory.ok).toBe(true)
      expect(Array.isArray(inventory.value)).toBe(true)
      expect(inventory.value.some((item: { provider: string }) => item.provider === 'sentinel')).toBe(false)
      expect(inventory.value.every((item: { credential_configured: boolean; enabled: boolean }) => !item.credential_configured && !item.enabled)).toBe(true)
      expect(JSON.stringify(inventory)).not.toContain('synthetic-test-credential')
      await expect(host.executeTool('delegate', { prompt: 'test' }, 'inventory')).rejects.toThrow('not authorized')
      await expect(host.executeTool('mission_start', { goal: 'test' }, 'inventory')).rejects.toThrow('not authorized')
      await expect(host.executeTool('provider_inventory', {}, 'unknown')).rejects.toThrow('not authorized')
    } finally {
      await host.shutdown()
      if (oldProviders === undefined) delete process.env.DZ23_PROVIDERS
      else process.env.DZ23_PROVIDERS = oldProviders
      if (oldSentinel === undefined) delete process.env.DZ23_SENTINEL_API_KEY
      else process.env.DZ23_SENTINEL_API_KEY = oldSentinel
    }
  })

  it('revokes routable targets when an authoritative catalog refresh is invalid', async () => {
    const complete=vi.fn(async()=>({content:'unexpected'}))
    const adapter=createAgentRuntimeProvider([{name:'OpenAI',protocol:'openai',auth_type:'api_key',auth:{has_key:true},models:[{id:'gpt-test'}]}],complete)
    const target=adapter.parseTarget(adapter.rotation[0])
    const host=createAgentRuntimeHost({userData:await tempRoot(),providerAdapter:adapter})
    try {
      await host.init()
      expect(()=>host.refreshProviderProfiles([{name:'oversized',auth_type:'api_key',auth:{has_key:true},models:Array.from({length:2001},(_,i)=>({id:`model-${i}`}))}])).toThrow(/limit/)
      expect(adapter.rotation).toEqual([])
      await expect(adapter.call(target,[])).rejects.toMatchObject({kind:'configuration_error'})
      expect(complete).not.toHaveBeenCalled()
      expect(host.refreshProviderProfiles([{name:'OpenAI',protocol:'openai',auth_type:'api_key',auth:{has_key:true},models:[{id:'gpt-test'}]}])).toBe(true)
      expect(adapter.rotation).toHaveLength(1)
    } finally { await host.shutdown() }
  })

  it('keeps owner-consented dispatch closed when a priced candidate cannot be estimated', async () => {
    const workspace=await tempRoot()
    const host=createAgentRuntimeHost({userData:await tempRoot(),grants:{billable:{scopes:['workspace:read','git:read','memory:read','memory:write','mission:control','provider:discover','delegate:execute'],
      projectIds:['project-workspace-a'],workspaceRoots:[workspace],tools:['delegate','consensus','swarm_run']}}})
    let prompted=false
    try {
      await host.init()
      await expect(host.executeConsentedBillableTool({request_id:'123e4567-e89b-42d3-a456-426614174000',tool:'delegate',
        arguments:{project_id:'project-workspace-a',prompt:'No provider calls during this test'}},'billable',async()=>{prompted=true;return true}))
        .rejects.toThrow(/cost is unknown/i)
      expect(prompted).toBe(false)
      expect(host.listTools().map((tool:{name:string})=>tool.name)).not.toContain('delegate')
    } finally { await host.shutdown() }
  })

  it('rejects a priced dispatch above the consent cap before prompting or calling a provider', async () => {
    let providerCalls=0
    const adapter=createAgentRuntimeProvider([{name:'OpenAI',protocol:'openai',auth_type:'api_key',auth:{has_key:true},models:[{id:'gpt-test'}]}],async()=>{
      providerCalls++
      return {content:'provider stub must not run'}
    })
    const target=adapter.rotation[0]
    expect(target).toBeTruthy()
    const host=createAgentRuntimeHost({userData:await tempRoot(),providerAdapter:adapter,routingEnvironment:{DZ23_PRICES:JSON.stringify({
      [target!]:{input_per_million_usd:100,output_per_million_usd:100},
    })},grants:{billable:{scopes:['workspace:read','git:read','memory:read','memory:write','mission:control','provider:discover','delegate:execute'],
      projectIds:['project-workspace-a'],workspaceRoots:[await tempRoot()],tools:['delegate','consensus','swarm_run']}}})
    let prompted=false
    try {
      await host.init()
      await expect(host.executeConsentedBillableTool({request_id:'123e4567-e89b-42d3-a456-426614174002',tool:'delegate',
        arguments:{project_id:'project-workspace-a',prompt:'preflight only'}},'billable',async()=>{prompted=true;return true}))
        .rejects.toThrow(/exceeds the US\$0\.10 consent cap/i)
      expect(prompted).toBe(false)
      expect(providerCalls).toBe(0)
    } finally { await host.shutdown() }
  })


  it('rejects workspace reads outside the root granted by trusted composition', async () => {
    const userData = await tempRoot()
    const workspace = await tempRoot()
    const outside = await tempRoot()
    const host = createAgentRuntimeHost({
      userData,
      grants: { review: { scopes: ['workspace:read'], workspaceRoots: [workspace] } },
    })
    try {
      await host.init()
      expect(host.listTools().map((tool: { name: string }) => tool.name)).toContain('workspace_read')
      await expect(host.executeTool('workspace_read', { workspace: outside, path: '.' }, 'review')).rejects.toThrow()
    } finally {
      await host.shutdown()
    }
  })

  it('lists missions only for the selected project and keeps execution controls outside the workspace grant', async () => {
    const workspace = await tempRoot()
    const host = createAgentRuntimeHost({
      userData: await tempRoot(),
      grants: {
        review: {
          scopes: ['workspace:read', 'memory:read', 'memory:write', 'mission:control', 'mission:lease', 'mission:reconcile'],
          projectIds: ['project-workspace-a'],
          workspaceRoots: [workspace],
          tools: ['mission_list', 'mission_status', 'mission_status_job', 'mission_pause', 'mission_cancel', 'memory_checkpoint',
            'mission_task_reconciliation_preview', 'mission_task_dlq_redrive_preview', 'budget_reservations_list', 'mission_claim', 'mission_release',
            'mission_staged_proposals', 'mission_staged_proposals_discard', 'workspace_read'],
        },
        workspaceOnly: {
          scopes: ['workspace:read'],
          projectIds: [],
          workspaceRoots: [workspace],
          tools: ['workspace_read'],
        },
        projectWithoutReconciliation: {
          scopes: ['memory:read'],
          projectIds: ['project-workspace-a'],
          workspaceRoots: [workspace],
          tools: ['mission_task_reconciliation_preview', 'mission_task_dlq_redrive_preview'],
        },
        systemInventory: {
          scopes: ['admin:inventory'],
          projectIds: [],
          workspaceRoots: [],
          tools: ['budget_system_reservations_list'],
        },
        systemReview: {
          scopes: ['budget:reconcile'],
          projectIds: [],
          workspaceRoots: [],
          tools: ['budget_system_reconcile'],
        },
        systemApproval: {
          scopes: ['budget:reconcile', 'budget:reconcile:approve'],
          projectIds: [],
          workspaceRoots: [],
          tools: ['budget_system_reconcile_decide'],
        },
        missionReview: {
          scopes: ['memory:write', 'mission:reconcile'], projectIds: ['project-workspace-a'], workspaceRoots: [],
          tools: ['mission_task_reconciliation_open'],
        },
        missionApproval: {
          scopes: ['memory:write', 'mission:reconcile', 'mission:reconcile:approve'], projectIds: ['project-workspace-a'], workspaceRoots: [],
          tools: ['mission_task_reconciliation_decide'],
        },
        erasurePreview: {
          scopes: ['memory:read', 'memory:erase'], projectIds: ['project-workspace-a'], workspaceRoots: [],
          tools: ['memory_erase_preview'],
        },
        erasureConfirm: {
          scopes: ['memory:erase'], projectIds: ['project-workspace-a'], workspaceRoots: [],
          tools: ['memory_erase_confirm'],
        },
        missionRedrive: {
          scopes: ['mission:reconcile', 'mission:reconcile:redrive', 'mission:control', 'memory:write', 'delegate:execute'],
          projectIds: ['project-workspace-a'], workspaceRoots: [],
          tools: ['mission_task_reconciliation_redrive', 'mission_task_dlq_redrive'],
        },
      },
    })
    try {
      await host.init()
      const names = host.listTools().map((tool: { name: string }) => tool.name)
      expect(names).toContain('mission_list')
      expect(names).toContain('mission_status')
      expect(names).toContain('mission_status_job')
      expect(names).toContain('mission_pause')
      expect(names).toContain('mission_cancel')
      expect(names).toContain('memory_checkpoint')
      expect(names).toContain('memory_erase_preview')
      expect(names).toContain('memory_erase_confirm')
      expect(names).toContain('mission_task_reconciliation_preview')
      expect(names).toContain('mission_task_dlq_redrive_preview')
      expect(names).toContain('budget_reservations_list')
      expect(names).toContain('budget_system_reservations_list')
      expect(names).toContain('budget_system_reconcile')
      expect(names).toContain('budget_system_reconcile_decide')
      expect(names).toContain('mission_claim')
      expect(names).toContain('mission_release')
      expect(names).toContain('mission_staged_proposals')
      expect(names).toContain('mission_staged_proposals_discard')
      expect(names).not.toContain('project_init')
      expect(names).not.toContain('mission_start')
      expect(names).not.toContain('mission_resume')
      expect(names).toContain('mission_task_reconciliation_open')
      expect(names).toContain('mission_task_reconciliation_decide')
      expect(names).not.toContain('mission_task_reconciliation_redrive')
      expect(names).not.toContain('mission_task_dlq_redrive')
      await host.initializeProject('review', {
        project_id: 'project-workspace-a', workspace, repository: workspace,
      })
      const listed = await host.executeTool('mission_list', { project_id: 'project-workspace-a' }, 'review')
      expect(listed.ok).toBe(true)
      expect(listed.value).toMatchObject({ missions: [], total: 0 })
      const reservations = await host.executeTool('budget_reservations_list', {project_id: 'project-workspace-a'}, 'review')
      expect(reservations).toMatchObject({ok: true, value: {reservations: [], total: 0}})
      const systemReservations = await host.executeTool('budget_system_reservations_list', {limit: 10, offset: 0}, 'systemInventory')
      expect(systemReservations).toMatchObject({ok: true, value: {scope: 'system', reservations: [], total: 0}})
      await expect(host.executeTool('budget_system_reservations_list', {limit: 10}, 'review')).rejects.toThrow('not authorized')
      await expect(host.executeTool('budget_reservations_list', {project_id: 'project-workspace-a'}, 'systemInventory')).rejects.toThrow('not authorized')
      await expect(host.executeTool('budget_system_reconcile', {}, 'systemApproval')).rejects.toThrow('not authorized')
      await expect(host.executeTool('budget_system_reconcile_decide', {}, 'systemReview')).rejects.toThrow('not authorized')
      await expect(host.executeTool('mission_task_reconciliation_open', {}, 'missionApproval')).rejects.toThrow('not authorized')
      await expect(host.executeTool('mission_task_reconciliation_decide', {}, 'missionReview')).rejects.toThrow('not authorized')
      await expect(host.executeTool('memory_erase_preview', {}, 'erasureConfirm')).rejects.toThrow('not authorized')
      await expect(host.executeTool('memory_erase_confirm', {}, 'erasurePreview')).rejects.toThrow('not authorized')
      await expect(host.executeTool('mission_task_reconciliation_redrive', {}, 'missionRedrive')).rejects.toThrow('not authorized')
      await expect(host.executeConsentedMissionTaskRedrive('mission_task_reconciliation_redrive', {project_id:'project-workspace-a',mission_id:'mission-a'}, 'review')).rejects.toThrow('not authorized')
      const redriveNotFound=await host.executeConsentedMissionTaskRedrive('mission_task_dlq_redrive', {
        project_id:'project-workspace-a',mission_id:'mission-redrive-missing',action_id:'dlq-redrive-a',expected_task_digest:'a'.repeat(64),
        task_id:'task-a',task_attempt_id:'11111111-1111-4111-8111-111111111111',task_generation:1,plan_hash:'b'.repeat(64),expected_sequence:0,
        expected_call_set_digest:'c'.repeat(64),nodes:[{id:'task-a',prompt:'review'}],reason:'verified safe retry',evidence_kind:'test_fixture',evidence_digest:'d'.repeat(64),
      },'missionRedrive')
      expect(redriveNotFound).toMatchObject({ok:false})
      await expect(host.executeTool('budget_reservations_list', {project_id: 'project-workspace-b'}, 'review')).rejects.toThrow('Forbidden')
      await expect(host.executeTool('budget_reservations_list', {project_id: 'project-workspace-a'}, 'workspaceOnly')).rejects.toThrow('not authorized')
      const checkpoint = await host.executeTool('memory_checkpoint', {
        project_id: 'project-workspace-a', mission_id: 'mission-checkpoint-a',
        goal: 'Persist a project-scoped handoff', summary: 'The runtime host is connected.',
        next_action: 'Review the saved checkpoint.', status: 'active',
      }, 'review')
      expect(checkpoint.ok).toBe(true)
      const checkpointStatus = await host.executeTool('mission_status', {
        project_id: 'project-workspace-a', mission_id: 'mission-checkpoint-a',
      }, 'review')
      expect(checkpointStatus.value).toMatchObject({
        state: {
          mission_id: 'mission-checkpoint-a', goal: 'Persist a project-scoped handoff',
          summary: 'The runtime host is connected.', next_action: 'Review the saved checkpoint.', status: 'active',
        },
      })
      const staged=await host.executeTool('mission_staged_proposals',{project_id:'project-workspace-a',mission_id:'mission-checkpoint-a'},'review')
      expect(staged).toMatchObject({ok:true,value:{project_id:'project-workspace-a',mission_id:'mission-checkpoint-a',proposals:[]}})
      await expect(host.executeTool('mission_staged_proposals',{project_id:'project-workspace-b',mission_id:'mission-checkpoint-a'},'review')).rejects.toThrow('Forbidden')
      await expect(host.executeTool('mission_staged_proposals_discard',{project_id:'project-workspace-a',mission_id:'mission-checkpoint-a',expected_digest:'a'.repeat(64)},'workspaceOnly')).rejects.toThrow('not authorized')
      await expect(host.executeTool('memory_checkpoint', {
        project_id: 'project-workspace-b', mission_id: 'mission-cross-project', goal: 'Must be rejected',
      }, 'review')).rejects.toThrow()
      await expect(host.executeTool('memory_checkpoint', {
        project_id: 'project-workspace-a', mission_id: 'mission-checkpoint-denied', goal: 'No write grant',
      }, 'workspaceOnly')).rejects.toThrow('not authorized')
      const reconciliationPreview = await host.executeTool('mission_task_reconciliation_preview', {
        project_id: 'project-workspace-a', mission_id: 'mission-not-uncertain', task_id: 'task-a',
        task_attempt_id: '00000000-0000-4000-8000-000000000001', task_generation: 1,
        plan_hash: 'a'.repeat(64), expected_sequence: 0,
      }, 'review')
      expect(reconciliationPreview).toMatchObject({ok: false, error: {code: 'mission_reconciliation_stale'}})
      const dlqPreview = await host.executeTool('mission_task_dlq_redrive_preview', {
        project_id: 'project-workspace-a', mission_id: 'mission-not-dead-letter', task_id: 'task-a',
        task_attempt_id: '00000000-0000-4000-8000-000000000001', task_generation: 1,
        plan_hash: 'a'.repeat(64), expected_sequence: 0, nodes: [{id: 'task-a', prompt: 'Check task state'}],
      }, 'review')
      expect(dlqPreview).toMatchObject({ok: false, error: {code: 'mission_reconciliation_stale'}})
      await expect(host.executeTool('mission_task_reconciliation_preview', {
        project_id: 'project-workspace-a', mission_id: 'mission-not-uncertain', task_id: 'task-a',
        task_attempt_id: '00000000-0000-4000-8000-000000000001', task_generation: 1,
        plan_hash: 'a'.repeat(64), expected_sequence: 0,
      }, 'workspaceOnly')).rejects.toThrow('not authorized')
      await expect(host.executeTool('mission_task_reconciliation_preview', {
        project_id: 'project-workspace-a', mission_id: 'mission-not-uncertain', task_id: 'task-a',
        task_attempt_id: '00000000-0000-4000-8000-000000000001', task_generation: 1,
        plan_hash: 'a'.repeat(64), expected_sequence: 0,
      }, 'projectWithoutReconciliation')).rejects.toThrow('Forbidden')
      await expect(host.executeTool('mission_task_reconciliation_preview', {
        project_id: 'project-workspace-b', mission_id: 'mission-not-uncertain', task_id: 'task-a',
        task_attempt_id: '00000000-0000-4000-8000-000000000001', task_generation: 1,
        plan_hash: 'a'.repeat(64), expected_sequence: 0,
      }, 'review')).rejects.toThrow('Forbidden')
      await expect(host.executeTool('mission_task_dlq_redrive_preview', {
        project_id: 'project-workspace-b', mission_id: 'mission-not-dead-letter', task_id: 'task-a',
        task_attempt_id: '00000000-0000-4000-8000-000000000001', task_generation: 1,
        plan_hash: 'a'.repeat(64), expected_sequence: 0, nodes: [{id: 'task-a', prompt: 'Check task state'}],
      }, 'review')).rejects.toThrow('Forbidden')
      await expect(host.executeTool('mission_task_dlq_redrive_preview', {
        project_id: 'project-workspace-a', mission_id: 'mission-not-dead-letter', task_id: 'task-a',
        task_attempt_id: '00000000-0000-4000-8000-000000000001', task_generation: 1,
        plan_hash: 'a'.repeat(64), expected_sequence: 0, nodes: [{id: 'task-a', prompt: 'Check task state'}],
      }, 'projectWithoutReconciliation')).rejects.toThrow('Forbidden')
      const afterPreviews = await host.executeTool('mission_list', { project_id: 'project-workspace-a' }, 'review')
      expect(afterPreviews).toMatchObject({ok: true, value: {total: 1, missions: [expect.objectContaining({mission_id: 'mission-checkpoint-a'})]}})
      const otherProject = await host.executeTool('mission_list', { project_id: 'project-workspace-b' }, 'review')
      expect(otherProject).toMatchObject({ ok: true, value: { missions: [] } })
      const lease = await host.executeTool('mission_claim', {project_id:'project-workspace-a',mission_id:'mission-lease-a',identity:'test',lease_ms:10000}, 'review')
      expect(lease.ok).toBe(true)
      expect(lease.value).toMatchObject({project_id:'project-workspace-a',mission_id:'mission-lease-a',identity:'test'})
      const leaseToken=(lease.value as {token:string}).token
      const released=await host.executeTool('mission_release', {project_id:'project-workspace-a',mission_id:'mission-lease-a',token:leaseToken}, 'review')
      expect(released).toMatchObject({ok:true,value:{released:true,project_id:'project-workspace-a',mission_id:'mission-lease-a'}})
      await expect(host.executeTool('mission_claim', {project_id:'project-workspace-b',mission_id:'mission-lease-b',identity:'test'}, 'review')).rejects.toThrow('Forbidden')
      await expect(host.executeTool('mission_claim', {project_id:'project-workspace-a',mission_id:'mission-lease-a',identity:'test'}, 'workspaceOnly')).rejects.toThrow('not authorized')
      await expect(host.executeTool('mission_resume', {job_id:'job-1'}, 'review')).rejects.toThrow('not authorized')
      await expect(host.executeConsentedMissionResume({job_id:'job-1'}, 'review')).resolves.toMatchObject({ok:false,error:{code:'job_not_found'}})
      await expect(host.executeConsentedMissionResume({job_id:'job-1'}, 'workspaceOnly')).rejects.toThrow('not authorized')
      await expect(host.executeConsentedMissionResume({job_id:'job-1',extra:'invalid'} as never, 'review')).rejects.toThrow('Invalid mission resume request')
      await expect(host.executeTool('mission_cancel', { job_id: 'job-1' }, 'review')).resolves.toMatchObject({ ok: false, error: { code: 'job_not_found' } })
      await expect(host.executeTool('mission_cancel', { job_id: 'job-1' }, 'workspaceOnly')).rejects.toThrow('not authorized')
      await expect(host.executeTool('project_init', { project_id: 'project-workspace-a' }, 'review')).rejects.toThrow('not authorized')
      await expect(host.initializeProject('review', { project_id: 'project-workspace-b', workspace, repository: workspace })).rejects.toThrow('not authorized')
    } finally {
      await host.shutdown()
    }
  }, 60_000)

  it('makes shutdown terminal for tool discovery and calls', async () => {
    const host = createAgentRuntimeHost({ userData: await tempRoot() })
    await host.init()
    await host.shutdown()
    expect(host.listTools()).toEqual([])
    await expect(host.executeTool('provider_inventory', {}, 'missing')).rejects.toThrow(/unavailable/i)
    await expect(host.init()).rejects.toThrow('shut down')
  })

  it('accepts only trusted ACP executor composition without opening billable mission dispatch', async () => {
    let executorCalls = 0
    const host = createAgentRuntimeHost({
      userData: await tempRoot(),
      acpExecutor: async () => { executorCalls++; return {status: 'completed', content: 'fixture'} },
      grants: { review: {
        scopes: ['mission:control', 'memory:write', 'delegate:execute'],
        projectIds: ['project-a'],
        tools: ['mission_start', 'mission_resume'],
      } },
    })
    try {
      await host.init()
      expect(host.hasAcpExecutorInjection()).toBe(true)
      expect(host.listTools().map((tool: { name: string }) => tool.name)).not.toContain('mission_start')
      await expect(host.executeTool('mission_start', {project_id: 'project-a', goal: 'test'}, 'review')).rejects.toThrow('not authorized')
      expect(executorCalls).toBe(0)
    } finally {
      await host.shutdown()
      expect(host.hasAcpExecutorInjection()).toBe(false)
    }
  })

  it('uses bridge profiles for local model discovery while keeping billable execution disabled', async () => {
    let completionCalls = 0
    const complete = async () => { completionCalls++; throw new Error('completion must remain unavailable in this read-only test') }
    const adapter = createAgentRuntimeProvider([
      { name: 'Codex Account', auth_type: 'oauth', auth: { connected: true }, models: [{ id: 'codex-main' }] },
    ], complete)
    const host = createAgentRuntimeHost({
      userData: await tempRoot(),
      providerAdapter: adapter,
      grants: { discovery: {
        scopes: ['provider:discover'],
        tools: ['list_models', 'discover_models', 'routing_explain', 'cost_estimate'],
      } },
    })
    try {
      await host.init()
      const names = host.listTools().map((tool: { name: string }) => tool.name)
      expect(names).toContain('list_models')
      expect(names).toContain('routing_explain')
      expect(names).toContain('cost_estimate')
      expect(names).toContain('discover_models')
      expect(names).not.toContain('delegate')
      expect(names).not.toContain('verify_model')
      const discovery = await host.executeTool('discover_models', { provider: adapter.rotation[0].split(':')[0] }, 'discovery')
      expect(discovery.ok).toBe(true)
      expect(discovery.value[0].models).toEqual(expect.arrayContaining([expect.objectContaining({id:'codex-main'})]))
      await expect(host.executeTool('discover_models', {}, 'missing-grant')).rejects.toThrow('not authorized')
      const routing = await host.executeTool('routing_explain', {}, 'discovery')
      expect(routing.ok).toBe(true)
      expect(routing.value.targets).toEqual(expect.arrayContaining([expect.objectContaining({
        target: expect.stringContaining('codex-main'), eligible: false, reason: 'mixed_not_allowed',
      })]))
      const estimate = await host.executeTool('cost_estimate', { tool: 'delegate', prompt: 'review' }, 'discovery')
      expect(estimate.ok).toBe(true)
      expect(estimate.value).toMatchObject({ targets: [], max_total_cost_usd: null })
      expect(estimate.value.note).toMatch(/No eligible targets/)
      expect(completionCalls).toBe(0)
    } finally {
      await host.shutdown()
    }
  })
})
