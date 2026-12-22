import {describe, expect, it, vi} from 'vitest'
import {Dz23MemoryErasureCoordinator, type Dz23MemoryErasurePreview, type Dz23MemoryErasureReceipt} from './dz23-memory-erasure'

const preview = (patch: Partial<Dz23MemoryErasurePreview> = {}): Dz23MemoryErasurePreview => ({
  scope:'project',challenge:'A'.repeat(32),expires_in_seconds:300,missions_checked:2,live_leases:0,active_jobs:0,
  orphaned_active_state:false,blocked:false,automatic_backups:'configured; will be validated and rewritten on confirmation',
  external_manual_backups:'NOT_VERIFIED',...patch,
})
const receipt: Dz23MemoryErasureReceipt = {erased:true,scope:'project',removed_entries:8,removed_missions:2,receipts_removed:1,
  usage_removed:3,expired_lease_records_removed:0,automatic_backups:{status:'rewritten',files_seen:2,files_rewritten:2},
  external_manual_backups:'NOT_VERIFIED'}

describe('Dz23MemoryErasureCoordinator', () => {
  it('hides the runtime challenge from renderer data and requires owner approval before confirming', async () => {
    const session = {previewMemoryErasure:vi.fn().mockResolvedValue(preview()),confirmMemoryErasure:vi.fn().mockResolvedValue(receipt)}
    const coordinator = new Dz23MemoryErasureCoordinator(() => session)
    const summary = await coordinator.preview('parallax-project-1234567890abcdef')
    expect(summary).not.toHaveProperty('challenge')
    await expect(coordinator.confirm('parallax-project-1234567890abcdef', false)).resolves.toEqual({status:'cancelled'})
    expect(session.confirmMemoryErasure).not.toHaveBeenCalled()
    await coordinator.preview('parallax-project-1234567890abcdef')
    await expect(coordinator.confirm('parallax-project-1234567890abcdef', true)).resolves.toEqual({status:'erased',receipt})
    expect(session.confirmMemoryErasure).toHaveBeenCalledWith('A'.repeat(32))
  })

  it('spends a blocked preview and never confirms while active jobs, leases or orphaned state exist', async () => {
    const session = {previewMemoryErasure:vi.fn().mockResolvedValue(preview({live_leases:1,blocked:true})),confirmMemoryErasure:vi.fn()}
    const coordinator = new Dz23MemoryErasureCoordinator(() => session)
    const result = await coordinator.preview('parallax-project-1234567890abcdef')
    expect(result.blocked).toBe(true)
    await expect(coordinator.confirm('parallax-project-1234567890abcdef', true)).resolves.toMatchObject({status:'blocked'})
    expect(session.confirmMemoryErasure).not.toHaveBeenCalled()
    await expect(coordinator.confirm('parallax-project-1234567890abcdef', true)).rejects.toThrow(/Preview expired or missing/)
  })

  it('expires the challenge, scopes it to one project and supports explicit preview discard', async () => {
    let now = 1_000
    const session = {previewMemoryErasure:vi.fn().mockResolvedValue(preview()),confirmMemoryErasure:vi.fn().mockResolvedValue(receipt)}
    const coordinator = new Dz23MemoryErasureCoordinator(() => session, () => now)
    await coordinator.preview('parallax-project-1234567890abcdef')
    await expect(coordinator.confirm('parallax-project-abcdef1234567890', true)).rejects.toThrow(/Preview expired or missing/)
    now += 300_001
    await expect(coordinator.confirm('parallax-project-1234567890abcdef', true)).rejects.toThrow(/Preview expired or missing/)
    await coordinator.preview('parallax-project-1234567890abcdef')
    coordinator.discard('parallax-project-1234567890abcdef')
    await expect(coordinator.confirm('parallax-project-1234567890abcdef', true)).rejects.toThrow(/Preview expired or missing/)
    expect(session.confirmMemoryErasure).not.toHaveBeenCalled()
  })

  it('fails closed on inconsistent block summaries and malformed post-erasure receipts', async () => {
    const badPreview = {scope:'project',challenge:'A'.repeat(32),expires_in_seconds:300,missions_checked:0,live_leases:1,active_jobs:0,
      orphaned_active_state:false,blocked:false,automatic_backups:'none',external_manual_backups:'NOT_VERIFIED'}
    const session = {previewMemoryErasure:vi.fn().mockResolvedValue(badPreview),confirmMemoryErasure:vi.fn()}
    const coordinator = new Dz23MemoryErasureCoordinator(() => session)
    await expect(coordinator.preview('parallax-project-1234567890abcdef')).rejects.toThrow(/inconsistent blocking/)
    session.previewMemoryErasure.mockResolvedValue(preview())
    session.confirmMemoryErasure.mockResolvedValue({...receipt,automatic_backups:{status:'rewritten',files_seen:1,files_rewritten:2}})
    await coordinator.preview('parallax-project-1234567890abcdef')
    await expect(coordinator.confirm('parallax-project-1234567890abcdef',true)).rejects.toThrow(/result is invalid/)
  })
})
