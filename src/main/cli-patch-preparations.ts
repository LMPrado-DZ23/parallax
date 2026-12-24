import { createHash, randomUUID } from 'node:crypto'

export interface CliPatchPreparationInput {
  projectId: string
  workspacePath: string
  missionId: string
  patchSha256: string
  head: string
}

export interface CliPatchPreparation extends CliPatchPreparationInput {
  expiresAt: number
}

const TTL_MS = 10 * 60_000
const MAX_PREPARATIONS = 256

function key(value: CliPatchPreparationInput): string {
  return [value.projectId, value.workspacePath, value.missionId, value.patchSha256].join('\0')
}

/** Ephemeral binding from a reviewed CLI diff to the Git base captured by desktop preparation. */
export class CliPatchPreparations {
  private readonly records = new Map<string, CliPatchPreparation>()
  private readonly reservations = new Map<string, string>()

  constructor(private readonly now: () => number = Date.now) {}

  remember(input: CliPatchPreparationInput): CliPatchPreparation {
    this.prune()
    const id=key(input)
    if(this.reservations.has(id)) throw new Error('This CLI patch preparation is currently being approved.')
    this.records.delete(id)
    if (this.records.size >= MAX_PREPARATIONS) throw new Error('Too many pending CLI patch preparations; prepare the patch again after an earlier validation.')
    const record = {...input, expiresAt: this.now() + TTL_MS}
    this.records.set(key(input), record)
    return {...record}
  }

  get(input: CliPatchPreparationInput): CliPatchPreparation | undefined {
    this.prune()
    const record = this.records.get(key(input))
    return record ? {...record} : undefined
  }

  verify(input: Omit<CliPatchPreparationInput, 'head'> & {patch: string}): CliPatchPreparation | undefined {
    const digest=createHash('sha256').update(input.patch,'utf8').digest('hex')
    if(digest!==input.patchSha256) return undefined
    return this.get({...input,head:''})
  }

  consume(input: CliPatchPreparationInput): boolean {
    this.prune()
    const id=key(input)
    if(this.reservations.has(id)) return false
    return this.records.delete(id)
  }

  /** Claims a live preparation synchronously before an async owner-consent dialog can race. */
  reserve(input: CliPatchPreparation): string | undefined {
    const id=key(input)
    const current=this.get(input)
    if(!current||current.expiresAt!==input.expiresAt||current.head!==input.head||this.reservations.has(id)) return undefined
    const token=randomUUID()
    this.reservations.set(id,token)
    return token
  }

  release(input: CliPatchPreparation, token: string): boolean {
    const id=key(input)
    if(this.reservations.get(id)!==token) return false
    this.reservations.delete(id)
    return true
  }

  consumeReserved(input: CliPatchPreparation, token: string): boolean {
    const id=key(input)
    if(this.reservations.get(id)!==token) return false
    const current=this.get(input)
    if(!current||current.expiresAt!==input.expiresAt||current.head!==input.head) {
      this.reservations.delete(id)
      return false
    }
    this.reservations.delete(id)
    return this.records.delete(id)
  }

  private prune(): void {
    const now = this.now()
    for (const [id, record] of this.records) if (record.expiresAt <= now) {
      this.records.delete(id)
      this.reservations.delete(id)
    }
  }
}

