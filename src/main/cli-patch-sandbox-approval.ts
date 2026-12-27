import { CliPatchPreparations } from './cli-patch-preparations'

export interface PreparedCliPatchApprovalInput {
  projectId: string
  workspacePath: string
  missionId: string
  patchSha256: string
  patch: string
}

export interface PreparedCliPatchApprovalDependencies<T> {
  signal?: AbortSignal
  isWorkspaceCurrent: () => boolean
  readCurrentHead: (workspacePath: string, patch: string) => Promise<string>
  confirm: () => Promise<boolean>
  issue: (expectedBaseHead: string) => Promise<T>
}

/** Enforces the preview → owner consent → sandbox approval snapshot sequence. */
export async function approvePreparedCliPatch<T>(
  preparations: CliPatchPreparations,
  input: PreparedCliPatchApprovalInput,
  dependencies: PreparedCliPatchApprovalDependencies<T>,
): Promise<{status:'owner_declined'} | {status:'approved';value:T}> {
  const preparation=preparations.verify(input)
  if(!preparation) throw new Error('The CLI patch preparation expired, changed, or was already consumed; prepare the artifact again.')
  const reservation=preparations.reserve(preparation)
  if(!reservation) throw new Error('The CLI patch preparation is already being approved; wait for that approval to finish.')

  const recheck=async (when:string) => {
    dependencies.signal?.throwIfAborted()
    if(!dependencies.isWorkspaceCurrent()) throw new Error(`The selected project changed ${when} owner approval.`)
    if(!preparations.get(preparation)) throw new Error(`The CLI patch preparation expired ${when} owner approval; prepare the patch again.`)
    const currentHead=await dependencies.readCurrentHead(input.workspacePath,input.patch)
    if(!dependencies.isWorkspaceCurrent()) throw new Error(`The selected project changed ${when} owner approval.`)
    dependencies.signal?.throwIfAborted()
    if(currentHead!==preparation.head) throw new Error(`The project HEAD changed ${when} owner approval; prepare the CLI patch again.`)
  }

  let consumed=false
  try {
    await recheck('before')
    if(!await dependencies.confirm()) return {status:'owner_declined'}
    await recheck('during')
    dependencies.signal?.throwIfAborted()
    if(!preparations.consumeReserved(preparation,reservation)) throw new Error('The CLI patch preparation expired or was consumed concurrently; prepare again.')
    // Dispatch failure is ambiguous: the runtime may have persisted approval before the transport failed.
    // Keep the preparation consumed so a retry cannot create a second authorization for the same consent.
    consumed=true
    try {
      const value=await dependencies.issue(preparation.head)
      return {status:'approved',value}
    } catch(error) {
      throw new Error('Não foi possível confirmar o resultado da autorização no runtime. Ela pode ter sido registrada e permanecer válida por até 2 minutos; esta preparação foi consumida. Não solicite outra autorização agora. Aguarde 2 minutos, confira o estado do projeto e gere uma nova preparação antes de tentar novamente.',{cause:error})
    }
  } finally {
    if(!consumed) preparations.release(preparation,reservation)
  }
}
