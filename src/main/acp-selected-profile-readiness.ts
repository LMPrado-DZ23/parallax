import { selectDistinctAcpProfiles } from './acp-profile-readiness'

export type AcpSelectedProfilesRequest = { profileIds: string[] }
export type AcpSelectedProfilesReadiness = {
  ready: boolean
  checks: Array<{ profileId: string; ready: boolean }>
  detail: string
}

type Catalog = {
  list(): Promise<readonly { id: string }[]>
  resolve(id: string): Promise<{ id: string }>
}

/** Resolve only registered, explicitly selected identities through the real verifier.
 * Readiness describes local profile verification only. It grants no dispatch permission
 * and establishes no provider authentication or monetary budget.
 */
export async function verifySelectedAcpProfiles(input: unknown, catalog: Catalog): Promise<AcpSelectedProfilesReadiness> {
  const blocked = (detail: string): AcpSelectedProfilesReadiness => ({ ready: false, checks: [], detail })
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== 1 || !('profileIds' in input)) return blocked('Seleção ACP inválida.')
  const ids = input.profileIds
  if (!Array.isArray(ids) || ids.length < 2 || ids.length > 64 ||
      !ids.every(id => typeof id === 'string' && /^parallax-acp-[a-f0-9]{32}$/.test(id)) ||
      new Set(ids).size !== ids.length) return blocked('Selecione pelo menos dois perfis ACP distintos.')
  try {
    const selected = selectDistinctAcpProfiles(await catalog.list(), ids)
    const checks: AcpSelectedProfilesReadiness['checks'] = []
    // Verification may start a local isolation container. Avoid concurrent launches.
    for (const profile of selected) {
      try {
        const resolved = await catalog.resolve(profile.id)
        checks.push({ profileId: profile.id, ready: resolved.id === profile.id })
      } catch {
        checks.push({ profileId: profile.id, ready: false })
      }
    }
    return { ready: checks.every(check => check.ready), checks,
      detail: 'Verificação local dos perfis selecionados concluída. O despacho exige consentimento próprio.' }
  } catch {
    return blocked('Perfis ausentes, ambíguos ou catálogo indisponível.')
  }
}
