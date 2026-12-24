import { describe, expect, it } from 'vitest'
import { linkPreparedCliPatchApproval } from './cli-patch-approval-link'

describe('linkPreparedCliPatchApproval', () => {
  it('attaches the preparation identity only to the exact diff and selected workspace', () => {
    const args={workspace:'C:/project',patch:'exact diff',command:'npm test'}
    const artifact={missionId:'cli-patch-12345678',sha256:'a'.repeat(64),content:'exact diff'}
    expect(linkPreparedCliPatchApproval(args,'C:/project',artifact)).toEqual({...args,
      cli_mission_id:artifact.missionId,cli_patch_sha256:artifact.sha256})
    const altered={...args,patch:'altered diff'}
    const otherWorkspace={...args}
    expect(linkPreparedCliPatchApproval(altered,'C:/project',artifact)).toBe(altered)
    expect(linkPreparedCliPatchApproval(otherWorkspace,'C:/other',artifact)).toBe(otherWorkspace)
  })
})
