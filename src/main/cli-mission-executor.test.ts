import { describe, expect, it, vi } from 'vitest'
import type { CliAgentEvent, CliAgentTurn } from '../shared/bridge'
import type { CliAgents } from './cli-agents'
import { createCliMissionExecutor, listCliMissionAdapterStatus } from './cli-mission-executor'

type CliStream = CliAgents['stream']

const input = {
  task: { id: 'review-1', role: 'reviewer', cli_id: 'codex', prompt: 'Review the supplied diff.' },
  job: { id: 'job-1', project_id: 'project-1', mission_id: 'mission-1', goal: 'Review a change.' },
}

describe('createCliMissionExecutor', () => {
  it('lists only supported desktop CLI mission adapters without paths, authentication claims, or execution claims', async () => {
    const scan = vi.fn(async () => [
      {id: 'codex', name: 'Codex CLI', installed: true, usable: true, version: '0.172.0', canLogin: true, path: 'C:\\private\\codex.exe'},
      {id: 'gemini', name: 'Gemini CLI', installed: true, usable: false, version: '3.2.1', canLogin: true, path: 'C:\\private\\gemini.cmd'},
      {id: 'opencode', name: 'OpenCode', installed: true, usable: true, version: '1.2.3', canLogin: true, path: 'C:\\private\\opencode.exe'},
      {id: 'qwen', name: 'Qwen Code', installed: false, usable: false, canLogin: false},
    ])
    const inventory = await listCliMissionAdapterStatus({scan} as never)
    expect(scan).toHaveBeenCalledOnce()
    expect(inventory.map(item => item.id)).toEqual(['codex', 'gemini', 'qwen'])
    expect(inventory).toMatchObject([
      {id: 'codex', installed: true, adapter_state: 'adapter_present', version: '0.172.0', authentication_state: 'not_checked', mission_execution_state: 'not_run'},
      {id: 'gemini', installed: true, adapter_state: 'detected_but_unavailable', version: '3.2.1'},
      {id: 'qwen', installed: false, adapter_state: 'not_detected', version: null},
    ])
    expect(JSON.stringify(inventory)).not.toContain('C:\\private')
    expect(inventory.every(item => item.supported_roles.includes('reviewer') && item.supported_roles.includes('worker'))).toBe(true)
  })

  it('runs an explicit reviewer CLI with only bounded text context and returns its completed output', async () => {
    const stream = vi.fn<CliStream>(async (_id, _cliId, turn, emit) => {
      expect(turn.seat).toBe('Parallax review seat (codex)')
      expect(turn.messages[0].content).toContain('Review request and supplied evidence:\nReview the supplied diff.')
      emit({ type: 'delta', text: 'No issue found.' })
      emit({ type: 'done' })
    })
    const cancel = vi.fn()
    const whenClean = vi.fn(async () => undefined)
    const run = createCliMissionExecutor({ stream, cancel, whenClean } as never)

    await expect(run({ ...input, signal: new AbortController().signal })).resolves.toMatchObject({
      status: 'completed', content: 'No issue found.', provider: 'cli', model: 'codex',
    })
    expect(stream).toHaveBeenCalledOnce()
    expect(stream.mock.calls[0][1]).toBe('codex')
    expect(cancel).not.toHaveBeenCalled()
    expect(whenClean).toHaveBeenCalledOnce()
    expect(whenClean).toHaveBeenCalledWith(stream.mock.calls[0][0])
  })

  it('runs a text-only patch author and requires a unified diff result', async () => {
    let seenTurn: CliAgentTurn | undefined
    const run = createCliMissionExecutor({
      stream: async (_id: string, _cliId: string, turn: CliAgentTurn, emit: (event: CliAgentEvent) => void) => {
        seenTurn = turn
        emit({ type: 'delta', text: 'diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-old\n+new\n' })
        emit({ type: 'done' })
      }, cancel: vi.fn(), whenClean: async () => undefined,
    } as never)
    await expect(run({ ...input, task: { ...input.task, role: 'worker' }, signal: new AbortController().signal }))
      .resolves.toMatchObject({ status: 'completed', content: expect.stringContaining('diff --git') })
    expect(seenTurn?.seat).toContain('patch author')
    expect(seenTurn?.systemPrompt).toContain('no tools or project filesystem access')
    expect(seenTurn?.systemPrompt).toContain('unapplied textual diff proposal only')
    expect(seenTurn?.systemPrompt).toContain('does not provide workspace access, apply patches, or run validation commands')
    expect(seenTurn?.systemPrompt).toContain('separate trusted workflow')

    const proseOnly = createCliMissionExecutor({
      stream: async (_id: string, _cliId: string, _turn: CliAgentTurn, emit: (event: CliAgentEvent) => void) => {
        emit({ type: 'delta', text: 'I would change the file.' })
        emit({ type: 'done' })
      }, cancel: vi.fn(), whenClean: async () => undefined,
    } as never)
    await expect(proseOnly({ ...input, task: { ...input.task, role: 'worker' }, signal: new AbortController().signal }))
      .rejects.toMatchObject({ code: 'cli_invalid_patch' })
  })

  it('stops retaining and cancels an oversized CLI output stream', async () => {
    const cancel=vi.fn()
    const run=createCliMissionExecutor({stream:async(_id:string,_cliId:string,_turn:CliAgentTurn,emit:(event:CliAgentEvent)=>void)=>{
      emit({type:'delta',text:'x'.repeat(64_001)})
      emit({type:'delta',text:'z'.repeat(5_000_000)})
      emit({type:'done'})
    },cancel,whenClean:async()=>undefined} as never)
    await expect(run({...input,signal:new AbortController().signal})).rejects.toMatchObject({code:'cli_output_too_large'})
    expect(cancel).toHaveBeenCalledOnce()
  })

  it('rejects unsafe or incomplete worker diffs before reporting completion', async () => {
    for (const patch of [
      'diff --git a/../outside b/../outside\n--- a/../outside\n+++ b/../outside\n@@ -1 +1 @@\n-old\n+new\n',
      '--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-old\n',
    ]) {
      const run = createCliMissionExecutor({stream:async (_id:string,_cliId:string,_turn:CliAgentTurn,emit:(event:CliAgentEvent)=>void)=>{
        emit({type:'delta',text:patch}); emit({type:'done'})
      },cancel:vi.fn(),whenClean:async()=>undefined} as never)
      await expect(run({...input,task:{...input.task,role:'worker'},signal:new AbortController().signal}))
        .rejects.toMatchObject({code:'cli_invalid_patch'})
    }
  })

  it('accepts a valid unified diff that creates a new file without git metadata', async () => {
    const patch = '--- /dev/null\n+++ b/src/new.ts\n@@ -0,0 +1 @@\n+export const value = 1\n'
    const run = createCliMissionExecutor({stream:async (_id:string,_cliId:string,_turn:CliAgentTurn,emit:(event:CliAgentEvent)=>void)=>{
      emit({type:'delta',text:patch}); emit({type:'done'})
    },cancel:vi.fn(),whenClean:async()=>undefined} as never)
    await expect(run({...input,task:{...input.task,role:'worker'},signal:new AbortController().signal}))
      .resolves.toMatchObject({status:'completed',content:patch})
  })

  it('rejects executor roles, malformed CLI IDs, and oversized task input before launching', async () => {
    const stream = vi.fn()
    const run = createCliMissionExecutor({ stream, cancel: vi.fn(), whenClean: vi.fn() } as never)

    await expect(run({ ...input, task: { ...input.task, role: 'qa' }, signal: new AbortController().signal })).rejects.toMatchObject({ code: 'cli_mission_invalid' })
    await expect(run({ ...input, task: { ...input.task, cli_id: '--unsafe' }, signal: new AbortController().signal })).rejects.toMatchObject({ code: 'cli_mission_invalid' })
    await expect(run({ ...input, task: { ...input.task, prompt: 'x'.repeat(64_001) }, signal: new AbortController().signal })).rejects.toMatchObject({ code: 'cli_mission_invalid' })
    expect(stream).not.toHaveBeenCalled()
  })

  it('fails closed on CLI errors and incomplete output without calling another executor', async () => {
    const errorRun = createCliMissionExecutor({
      stream: async (_id: string, _cliId: string, _turn: CliAgentTurn, emit: (event: CliAgentEvent) => void) => emit({ type: 'error', message: 'quota exceeded' }),
      cancel: vi.fn(), whenClean: async () => undefined,
    } as never)
    await expect(errorRun({ ...input, signal: new AbortController().signal })).rejects.toMatchObject({ code: 'cli_execution_failed' })

    const incompleteRun = createCliMissionExecutor({
      stream: async (_id: string, _cliId: string, _turn: CliAgentTurn, emit: (event: CliAgentEvent) => void) => emit({ type: 'delta', text: 'partial only' }),
      cancel: vi.fn(), whenClean: async () => undefined,
    } as never)
    await expect(incompleteRun({ ...input, signal: new AbortController().signal })).rejects.toMatchObject({ code: 'cli_invalid_result' })
  })

  it('waits for cleanup even when the CLI stream rejects', async () => {
    const whenClean = vi.fn(async () => undefined)
    const run = createCliMissionExecutor({
      stream: async () => { throw new Error('transport failed') }, cancel: vi.fn(), whenClean,
    } as never)
    await expect(run({...input, signal:new AbortController().signal})).rejects.toThrow('transport failed')
    expect(whenClean).toHaveBeenCalledOnce()
  })

  it('propagates cancellation to the CLI and waits for its cleanup before settling', async () => {
    let emit: ((event: CliAgentEvent) => void) | undefined
    let resolveStream: (() => void) | undefined
    const cancel = vi.fn(() => {
      emit?.({ type: 'error', message: 'cancelled' })
      resolveStream?.()
    })
    const whenClean = vi.fn(async () => undefined)
    const run = createCliMissionExecutor({
      stream: (_id: string, _cliId: string, _turn: CliAgentTurn, onEvent: (event: CliAgentEvent) => void) => new Promise<void>(resolve => { emit = onEvent; resolveStream = resolve }),
      cancel, whenClean,
    } as never)
    const controller = new AbortController()
    const pending = run({ ...input, signal: controller.signal })
    await Promise.resolve()
    controller.abort()

    await expect(pending).rejects.toMatchObject({ code: 'cli_cancelled' })
    expect(cancel).toHaveBeenCalledOnce()
    expect(whenClean).toHaveBeenCalledOnce()
  })
})
