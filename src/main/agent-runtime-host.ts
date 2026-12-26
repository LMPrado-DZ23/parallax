import { createHash } from 'node:crypto'
import path from 'node:path'
import { config, createMemoryStore, Router, createMcpHandler, createDefaultProviderAdapter, TOOL_POLICIES, toolEnabled } from './agent-runtime-entry.js'
import { createAgentRuntimeEnvironment, type AgentRuntimeRoutingEnvironment, type AgentRuntimeSandboxEnvironment } from './agent-runtime-environment'
import type { AcpDagExecutor, CliDagExecutor } from './agent-runtime-entry.js'

type Grant = { scopes: string[]; projectIds?: string[]; workspaceRoots?: string[]; tools?: string[] }
type Options = { userData: string; grants?: Record<string, Grant>; providerAdapter?: any; acpExecutor?: AcpDagExecutor; cliExecutor?: CliDagExecutor; cliInventory?: () => Promise<Array<{id:string;name:string;installed:boolean;adapter_state:'adapter_present'|'not_detected'|'detected_but_unavailable';version:string|null;authentication_state:'not_checked';mission_execution_state:'not_run';supported_roles:Array<'reviewer'|'worker'>}>>; routingEnvironment?: AgentRuntimeRoutingEnvironment; sandboxEnvironment?: AgentRuntimeSandboxEnvironment }

function principalForGrant(grantId: string): string {
  return `token:parallax-${createHash('sha256').update(grantId).digest('hex').slice(0, 24)}`
}

const TRUSTED_LOCAL_PRINCIPAL_TOOLS = new Set([
  'mission_task_reconciliation_preview', 'mission_task_reconciliation_open', 'mission_task_reconciliation_decide', 'mission_task_reconciliation_redrive', 'mission_task_dlq_redrive_preview', 'mission_task_dlq_redrive', 'mission_staged_proposals_discard',
  'budget_system_reconcile', 'budget_system_reconcile_decide', 'patch_validate_approve', 'patch_validate',
])

/** Main-process only. Grants are supplied by trusted composition, never by renderer/callers. */
export function createAgentRuntimeHost(options: Options) {
  let handler: any
  let runtimeRouter: any
  let memory: any
  let runtimeConfig: any
  let consentedDispatchBusy = false
  let closed = false
  const grants = options.grants ?? {}
  const providerAdapter = options.providerAdapter ?? createDefaultProviderAdapter({})
  const allowedRoots = [...new Set(Object.values(grants).flatMap(g => g.workspaceRoots ?? []).map(root => path.resolve(root)))]
  const allowedProjects = [...new Set(Object.values(grants).flatMap(g => g.projectIds ?? []))]
  const callable = (name: string, workspaceRoots = allowedRoots, scopes: Iterable<string> = []) => {
    const policy = TOOL_POLICIES[name]
    const scopeSet=new Set(scopes)
    const sandboxScope=name==='patch_validate'?'sandbox:execute':name==='patch_validate_approve'?'sandbox:approve':undefined
    return Boolean(policy && !policy.billable && (!sandboxScope||scopeSet.has(sandboxScope))
      && (policy.enabled_by !== 'DZ23_SANDBOX_ENABLED'||scopeSet.has('sandbox:execute'))
      && toolEnabled(name, { ...runtimeConfig,workspaceRoots }))
  }
  return {
    async init() {
      if (closed) throw new Error('Host shut down')
      if (handler) return
      if (!options.userData) throw new Error('userData is required')
      // Empty provider configuration and explicit empty roots: no inherited secrets or implicit capabilities.
      const env = createAgentRuntimeEnvironment({ userData: options.userData, workspaceRoots: allowedRoots,
        rotation: providerAdapter.rotation ?? [], routingEnvironment: options.routingEnvironment,sandboxEnvironment:options.sandboxEnvironment })
      const cfg = config(env)
      runtimeConfig = cfg
      memory = await createMemoryStore(cfg)
      runtimeRouter = new Router(cfg, memory, { providerAdapter })
      handler = createMcpHandler(runtimeRouter, memory, {
        ...(options.acpExecutor ? {acpExecutor: options.acpExecutor} : {}),
        ...(options.cliExecutor ? {cliExecutor: options.cliExecutor} : {}),
        ...(options.cliInventory ? {cliInventory: options.cliInventory} : {}),
      })
    },
    listTools() {
      if (!handler || closed) return []
      const permitted = new Set<string>()
      for (const grant of Object.values(grants)) {
        const context = {
          scopes: new Set(grant.scopes),
          projectIds: new Set(grant.projectIds ?? []),
          workspaceRoots: (grant.workspaceRoots ?? []).map(root => path.resolve(root)),
        }
        for (const tool of handler.listTools(context)) {
          if (callable(tool.name, context.workspaceRoots,context.scopes) && (!grant.tools || grant.tools.includes(tool.name))) permitted.add(tool.name)
        }
      }
      return handler.listTools({ scopes: new Set(Object.values(grants).flatMap(g => g.scopes)), projectIds: new Set(allowedProjects), workspaceRoots: allowedRoots })
        .filter((tool: { name: string }) => permitted.has(tool.name))
    },
    hasAcpExecutorInjection() { return !closed && typeof options.acpExecutor === 'function' },
    hasCliExecutorInjection() { return !closed && typeof options.cliExecutor === 'function' },
    async executeTool(name: string, args: unknown, grantId: string, signal?:AbortSignal) {
      if (!handler || closed) throw new Error('Host unavailable')
      const grant = grants[grantId]
      if (!grant) throw new Error('Tool is not authorized')
      const roots = (grant.workspaceRoots ?? []).map(root => path.resolve(root))
      if (!callable(name, roots,grant.scopes) || (grant.tools && !grant.tools.includes(name))) throw new Error('Tool is not authorized')
      const projects = grant.projectIds ?? []
      const trustedPrincipal = TRUSTED_LOCAL_PRINCIPAL_TOOLS.has(name)
        ? {authenticated: true, identity: principalForGrant(grantId), transport: 'trusted-desktop-host'}
        : {}
      return handler.executeTool(name, args, { ...trustedPrincipal, ...(signal?{signal}:{}), scopes: new Set(grant.scopes),
        projectIds: new Set(projects), workspaceRoots: roots })
    },
    identityForGrant(grantId:string){
      if(!grants[grantId]||closed) throw new Error('Grant is unavailable')
      return principalForGrant(grantId)
    },
    sandboxCommandAllowed(command:string,timeoutMs:number){
      if(closed||!runtimeConfig?.sandboxEnabled||!Array.isArray(runtimeConfig.sandboxCommands)||!runtimeConfig.sandboxCommands.includes(command)) return false
      const configuredTimeout=runtimeConfig.sandboxTimeoutMs||300_000
      return Number.isInteger(timeoutMs)&&timeoutMs>=5000&&timeoutMs<=1_800_000&&timeoutMs<=configuredTimeout
    },
    sandboxConfiguredTimeout(){
      return !closed&&runtimeConfig?.sandboxEnabled?Math.min(runtimeConfig.sandboxTimeoutMs||300_000,1_800_000):undefined
    },
    /** One-shot mission resume after trusted main-process owner consent. Never listed or callable through executeTool. */
    async executeConsentedMissionResume(args: { job_id: string; lease_token?: string }, grantId: string) {
      if (!handler || closed) throw new Error('Host unavailable')
      if (!args || typeof args !== 'object' || Array.isArray(args)
          || Object.keys(args).some(key => !['job_id', 'lease_token'].includes(key))
          || typeof args.job_id !== 'string' || args.job_id.length < 1 || args.job_id.length > 128
          || (args.lease_token !== undefined && (typeof args.lease_token !== 'string' || args.lease_token.length < 1 || args.lease_token.length > 512))) {
        throw new TypeError('Invalid mission resume request')
      }
      const grant = grants[grantId]
      if (!grant || !grant.scopes.includes('mission:control') || !grant.scopes.includes('memory:write')
          || grant.projectIds?.length !== 1) throw new Error('Mission resume is not authorized')
      // The extra delegate:execute scope exists only for this exact tool invocation, after the
      // trusted Electron caller has obtained native owner consent and confirmed the provider cost.
      return handler.executeTool('mission_resume', args, {
        scopes: new Set([...grant.scopes, 'delegate:execute']),
        projectIds: new Set(grant.projectIds),
        workspaceRoots: (grant.workspaceRoots ?? []).map(root => path.resolve(root)),
        transport: 'owner-consented-local',
      })
    },
    /** Single-call advisory dispatch after trusted desktop consent. Never listed as a regular host tool. */
    async executeConsentedBillableTool(input: {request_id:string;tool:'delegate'|'consensus'|'swarm_run';arguments:Record<string,unknown>}, grantId: string,
      confirm:(disclosure:{tool:'delegate'|'consensus'|'swarm_run';project_id:string;max_cost_usd:0.1})=>Promise<boolean>,signal?:AbortSignal) {
      if (!handler || closed) throw new Error('Host unavailable')
      signal?.throwIfAborted()
      if (consentedDispatchBusy) throw new Error('A consented billable dispatch is already in progress')
      if (!input || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(input.request_id)
          || !['delegate','consensus','swarm_run'].includes(input.tool) || !input.arguments || typeof input.arguments!=='object' || Array.isArray(input.arguments)) {
        throw new TypeError('Invalid consented billable dispatch request')
      }
      const grant=grants[grantId]
      if (!grant || !grant.scopes.includes('delegate:execute') || !grant.scopes.includes('mission:control') || !grant.tools?.includes(input.tool)
          || grant.projectIds?.length!==1 || !grant.projectIds[0]) throw new Error('Consented billable dispatch is not authorized')
      const args={...input.arguments}
      if (args.idempotency_key!==undefined && (typeof args.idempotency_key!=='string'||args.idempotency_key.length<8||args.idempotency_key.length>128||!/^[A-Za-z0-9._:-]+$/.test(args.idempotency_key))) throw new Error('Invalid dispatch idempotency key')
      if(args.idempotency_key===undefined) args.idempotency_key=input.request_id
      const projectId=typeof args.project_id==='string'?args.project_id:grant.projectIds[0]
      if (projectId!==grant.projectIds[0]) throw new Error('Consented billable dispatch is not authorized for this project')
      // The persisted BudgetLedger remains authoritative. Clamp its estimated-cost reservation
      // ceilings for this consent window; unknown prices remain denied by deny_unknown_cost.
      const budget=runtimeConfig?.budget
      const ledgerLimits=runtimeRouter?.budget?.limits
      if (!budget || typeof budget!=='object' || budget.policy!=='deny_unknown_cost'||!ledgerLimits||typeof ledgerLimits!=='object'||ledgerLimits.policy!=='deny_unknown_cost') throw new Error('Billable dispatch requires a fail-closed runtime cost policy')
      const old={allowPaid:runtimeConfig.allowPaid,missionCostUsd:budget.missionCostUsd,projectCostUsd:budget.projectCostUsd,dailyCostUsd:budget.dailyCostUsd,callCostUsd:budget.callCostUsd,
        ledgerMissionCostUsd:ledgerLimits.missionCostUsd,ledgerProjectCostUsd:ledgerLimits.projectCostUsd,ledgerDailyCostUsd:ledgerLimits.dailyCostUsd,ledgerCallCostUsd:ledgerLimits.callCostUsd}
      const cap=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)&&value>0?Math.min(value,0.1):0.1
      consentedDispatchBusy=true
      try {
        budget.missionCostUsd=cap(old.missionCostUsd);budget.projectCostUsd=cap(old.projectCostUsd)
        budget.dailyCostUsd=cap(old.dailyCostUsd);budget.callCostUsd=cap(old.callCostUsd)
        ledgerLimits.missionCostUsd=cap(old.ledgerMissionCostUsd);ledgerLimits.projectCostUsd=cap(old.ledgerProjectCostUsd)
        ledgerLimits.dailyCostUsd=cap(old.ledgerDailyCostUsd);ledgerLimits.callCostUsd=cap(old.ledgerCallCostUsd)
        // Cost estimation needs the same eligible paid targets the confirmed call would see.
        // Only the local cost_estimate tool runs before consent; the host remains single-flight.
        runtimeConfig.allowPaid=true
        const estimate=await handler.executeTool('cost_estimate',{tool:input.tool,...(typeof args.prompt==='string'?{prompt:args.prompt}:typeof args.goal==='string'?{prompt:args.goal}:{}),
          ...(typeof args.models==='number'?{models:args.models}:{}),...(typeof args.max_agents==='number'?{max_agents:args.max_agents}:{}),
          ...(Array.isArray(args.roles)?{roles:args.roles}:{}),...(typeof args.synthesis==='string'?{synthesis:args.synthesis}:{})},
          {scopes:new Set(grant.scopes),projectIds:new Set(grant.projectIds),workspaceRoots:(grant.workspaceRoots??[]).map(root=>path.resolve(root))})
        signal?.throwIfAborted()
        const estimateValue=estimate?.ok===true?estimate.value:undefined
        if (typeof estimateValue?.max_total_cost_usd!=='number'||!Number.isFinite(estimateValue.max_total_cost_usd)
            || estimateValue.max_total_cost_usd<0||estimateValue.max_total_cost_usd>0.1) throw new Error('Dispatch cost is unknown or exceeds the US$0.10 consent cap')
        if (await confirm({tool:input.tool,project_id:projectId,max_cost_usd:0.1})!==true) return {ok:false,error:{code:'owner_denied'}}
        signal?.throwIfAborted()
        return await handler.executeTool(input.tool,args,{authenticated:true,identity:principalForGrant(grantId),transport:'owner-consented-local',
          scopes:new Set(grant.scopes),projectIds:new Set(grant.projectIds),workspaceRoots:(grant.workspaceRoots??[]).map(root=>path.resolve(root)),...(signal?{signal}:{})})
      } finally {
        runtimeConfig.allowPaid=old.allowPaid;budget.missionCostUsd=old.missionCostUsd;budget.projectCostUsd=old.projectCostUsd
        budget.dailyCostUsd=old.dailyCostUsd;budget.callCostUsd=old.callCostUsd
        ledgerLimits.missionCostUsd=old.ledgerMissionCostUsd;ledgerLimits.projectCostUsd=old.ledgerProjectCostUsd
        ledgerLimits.dailyCostUsd=old.ledgerDailyCostUsd;ledgerLimits.callCostUsd=old.ledgerCallCostUsd;consentedDispatchBusy=false
      }
    },
    /** One-shot billable task redrive after native owner consent. Never listed in executeTool. */
    async executeConsentedMissionTaskRedrive(tool: 'mission_task_reconciliation_redrive'|'mission_task_dlq_redrive', args: Record<string, unknown>, grantId: string) {
      if (!handler || closed) throw new Error('Host unavailable')
      if (!['mission_task_reconciliation_redrive','mission_task_dlq_redrive'].includes(tool) || !args || typeof args!=='object' || Array.isArray(args)
          || Object.hasOwn(args,'lease_token') || typeof args.project_id!=='string' || typeof args.mission_id!=='string') {
        throw new TypeError('Invalid mission task redrive request')
      }
      const grant=grants[grantId]
      const required=['mission:reconcile','mission:reconcile:redrive','mission:control','memory:write','delegate:execute']
      if (!grant || required.some(scope=>!grant.scopes.includes(scope)) || grant.projectIds?.length!==1
          || !grant.projectIds.includes(args.project_id) || !grant.tools?.includes(tool)) throw new Error('Mission task redrive is not authorized')
      return handler.executeTool(tool,args,{
        authenticated:true,identity:principalForGrant(grantId),transport:'owner-consented-local',
        scopes:new Set(grant.scopes),projectIds:new Set(grant.projectIds),
        workspaceRoots:(grant.workspaceRoots??[]).map(root=>path.resolve(root)),
      })
    },
    async initializeProject(grantId: string, fields: { project_id: string; workspace: string; repository: string }) {
      if (!handler || closed) throw new Error('Host unavailable')
      const grant = grants[grantId]
      if (!grant || !grant.scopes.includes('memory:write') || !grant.projectIds?.includes(fields.project_id)) {
        throw new Error('Project initialization is not authorized')
      }
      return handler.executeTool('project_init', fields, {
        scopes: new Set(grant.scopes),
        projectIds: new Set(grant.projectIds),
        workspaceRoots: (grant.workspaceRoots ?? []).map(root => path.resolve(root)),
      })
    },
    refreshProviderProfiles(profiles: unknown[]) {
      if (closed || !handler || typeof providerAdapter.replaceProfiles !== 'function') return false
      try {
        providerAdapter.replaceProfiles(profiles)
      } catch (error) {
        // A failed refresh may include a credential revocation. Never keep old
        // targets routable when the authoritative catalog cannot be validated.
        providerAdapter.replaceProfiles([])
        if (Array.isArray(runtimeConfig?.rotation)) runtimeConfig.rotation.splice(0)
        runtimeRouter?.discoveryCache?.clear()
        throw error
      }
      const rotation = providerAdapter.rotation ?? []
      if (Array.isArray(runtimeConfig?.rotation)) runtimeConfig.rotation.splice(0, runtimeConfig.rotation.length, ...rotation)
      runtimeRouter?.discoveryCache?.clear()
      return true
    },
    async shutdown() { closed = true; handler = undefined; runtimeConfig = undefined; runtimeRouter = undefined; if (memory?.close) await memory.close(); memory = undefined }
  }
}
