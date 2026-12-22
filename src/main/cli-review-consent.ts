import { createHash } from 'node:crypto'
import type { CliAgents } from './cli-agents'
import type { AgentRuntimeCallResult, AgentRuntimeWorkspace } from '../shared/bridge'

export type CliReviewStartRequest = {
  project_id: string
  mission_id: string
  goal: string
  prompt: string
  cli_id: string
  acceptance_criteria?: string[]
  idempotency_key?: string
  lease_token?: string
}

type RuntimeHost = {
  hasCliExecutorInjection(): boolean
  listTools(): Array<{name: string}>
  executeTool(name: string, args: Record<string, unknown>, grantId: string): Promise<any>
}

export async function runConsentedCliMissionReview(options: {
  host: RuntimeHost
  cliAgents: Pick<CliAgents, 'scan'>
  workspace: AgentRuntimeWorkspace
  grantId: string
  request: CliReviewStartRequest
  confirm: (disclosure: {cliName: string; cliId: string; version?: string; projectName: string; missionId: string; promptChars: number; promptSha256: string}) => Promise<boolean>
  isWorkspaceCurrent: () => boolean
}): Promise<AgentRuntimeCallResult> {
  const {host, cliAgents, workspace, grantId, request} = options
  if (!host.hasCliExecutorInjection() || !host.listTools().some(tool => tool.name === 'cli_mission_review_start')
      || request.project_id !== workspace.projectId
      || typeof request.mission_id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(request.mission_id)
      || typeof request.goal !== 'string' || !request.goal.trim() || request.goal.length > 8000 || request.goal.includes('\0')
      || typeof request.prompt !== 'string' || !request.prompt.trim() || request.prompt.length > 32000 || request.prompt.includes('\0')
      || typeof request.cli_id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(request.cli_id)) {
    throw new Error('A solicitação de revisão CLI é inválida ou não pertence ao projeto selecionado.')
  }
  const cli = (await cliAgents.scan(true)).find(candidate => candidate.id === request.cli_id)
  if (!cli?.usable) throw new Error('A CLI selecionada não está instalada e utilizável; nenhuma chamada foi despachada.')
  const approved = await options.confirm({cliName: cli.name, cliId: cli.id, ...(cli.version ? {version: cli.version} : {}),
    projectName: workspace.displayName, missionId: request.mission_id, promptChars: request.prompt.length,
    promptSha256: createHash('sha256').update(request.prompt, 'utf8').digest('hex')})
  if (!approved) return {ok: true, value: {status: 'owner_declined', project_id: workspace.projectId, mission_id: request.mission_id}}
  if (!options.isWorkspaceCurrent()) throw new Error('O projeto selecionado mudou durante a confirmação; nenhuma revisão foi enviada.')
  const currentCli = (await cliAgents.scan(true)).find(candidate => candidate.id === request.cli_id)
  if (!currentCli?.usable || currentCli.version !== cli.version || currentCli.path !== cli.path) {
    throw new Error('A CLI mudou ou deixou de ser utilizável durante a confirmação; nenhuma revisão foi enviada.')
  }
  const result = await host.executeTool('cli_mission_review_start', {...request, project_id: workspace.projectId}, grantId)
  if (result?.ok === false) return {ok: false, error: {code: result.error?.code, message: result.error?.message || 'A revisão CLI foi recusada pelo runtime.'}}
  return {ok: true, value: result?.value}
}
