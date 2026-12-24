/** Readiness for an explicitly selected ACP profile. Inputs must come from the
 * main-process profile registry and local capability checks, never the renderer.
 * This helper does not discover, launch, or authenticate agents.
 */
export type AcpProfileCheck = {
  profileId: string
  executable: 'available' | 'missing' | 'unknown'
  authentication: 'ready' | 'required' | 'unknown'
  protocol: 'supported' | 'unsupported' | 'unknown'
}

export type AcpReadiness =
  | { ready: true; profileId: string }
  | { ready: false; profileId: string | null; reason: 'selection-required' | 'profile-not-found' | 'ambiguous-profile' | 'executable-missing' | 'authentication-required' | 'protocol-unsupported' | 'checks-incomplete' }

/** Resolve the exact selected identities without silently substituting another profile. */
export function selectDistinctAcpProfiles<T extends {id:string}>(profiles:readonly T[], ids:readonly (string | undefined)[]):T[] {
  if (ids.some(id => !id) || new Set(ids).size !== ids.length) throw new Error('Distinct ACP profile IDs are required')
  return ids.map(id => {
    const matches=profiles.filter(profile=>profile.id===id)
    if (matches.length!==1) throw new Error('Selected ACP profile is missing or ambiguous')
    return matches[0]
  })
}

export function acpProfileReadiness(selectedProfileId: string | null | undefined, checks: readonly AcpProfileCheck[]): AcpReadiness {
  if (typeof selectedProfileId !== 'string' || !selectedProfileId.trim()) {
    return { ready: false, profileId: null, reason: 'selection-required' }
  }
  // IDs are opaque. Do not normalize them or fall back to another profile.
  const matches = checks.filter((check) => check.profileId === selectedProfileId)
  if (!matches.length) return { ready: false, profileId: selectedProfileId, reason: 'profile-not-found' }
  if (matches.length !== 1) return { ready: false, profileId: selectedProfileId, reason: 'ambiguous-profile' }
  const check = matches[0]
  const blocked = (reason: Extract<AcpReadiness, { ready: false }>['reason']): AcpReadiness => ({ ready: false, profileId: selectedProfileId, reason })
  if (check.executable === 'missing') return blocked('executable-missing')
  if (check.authentication === 'required') return blocked('authentication-required')
  if (check.protocol === 'unsupported') return blocked('protocol-unsupported')
  if (check.executable !== 'available' || check.authentication !== 'ready' || check.protocol !== 'supported') return blocked('checks-incomplete')
  return { ready: true, profileId: selectedProfileId }
}
