import { useMemo, useState } from 'react'
import type { Dz23AcpProfileDto, Dz23AcpRoutingCostSource, Dz23AcpRoutingMetadataDto, Dz23AcpRoutingMetadataInput } from '../../../shared/bridge'

interface Dz23AcpRoutingSettingsProps {
  profiles: Dz23AcpProfileDto[]
  metadata: Dz23AcpRoutingMetadataDto[]
  disabled: boolean
  onSave(input: Dz23AcpRoutingMetadataInput): Promise<Dz23AcpRoutingMetadataDto | { cancelled: true }>
  onRemove(profileId: string): Promise<boolean>
}

const costSources: Array<{ value: Dz23AcpRoutingCostSource; label: string }> = [
  { value: 'provider_price_table', label: 'Provider price table' },
  { value: 'operator_declared', label: 'Operator declared' },
  { value: 'local_execution', label: 'Local execution' },
  { value: 'subscription', label: 'Subscription' },
]
const complexities = [1, 2, 3, 4] as const
const dateAfterDays = (days: number) => {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return date.toISOString().slice(0, 10)
}

export default function Dz23AcpRoutingSettings({ profiles, metadata, disabled, onSave, onRemove }: Dz23AcpRoutingSettingsProps) {
  const [profileId, setProfileId] = useState('')
  const [vendor, setVendor] = useState('')
  const [model, setModel] = useState('')
  const [capabilities, setCapabilities] = useState('')
  const [supportedComplexity, setSupportedComplexity] = useState<Array<1 | 2 | 3 | 4>>([1])
  const [costSource, setCostSource] = useState<Dz23AcpRoutingCostSource>('operator_declared')
  const [usdPerDispatch, setUsdPerDispatch] = useState('0')
  const [evidenceReference, setEvidenceReference] = useState('')
  const [validUntil, setValidUntil] = useState(dateAfterDays(30))
  const [executableDigest, setExecutableDigest] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const metadataByProfile = useMemo(() => new Map(metadata.map(item => [item.profileId, item])), [metadata])
  const selectableProfiles = profiles.filter(profile => !metadataByProfile.has(profile.id))

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setNotice('')
    const amount = Number(usdPerDispatch)
    if (!profileId) return setError('Selecione um perfil.')
    if (!vendor.trim() || !model.trim()) return setError('Informe o provedor e o modelo declarados.')
    if (!supportedComplexity.length) return setError('Selecione ao menos uma complexidade suportada.')
    if (!Number.isFinite(amount) || amount < 0) return setError('O custo por chamada deve ser um número finito e não negativo.')
    if (!evidenceReference.trim()) return setError('Informe uma referência para esta declaração.')
    if (!validUntil || Number.isNaN(Date.parse(`${validUntil}T00:00:00Z`)) || validUntil < new Date().toISOString().slice(0, 10)) return setError('Escolha uma data de validade igual ou posterior a hoje.')

    setBusy(true)
    try {
      const result = await onSave({
        profileId,
        declaredVendor: vendor.trim(),
        declaredModel: model.trim(),
        capabilities: [...new Set(capabilities.split(',').map(value => value.trim()).filter(Boolean))],
        supportedComplexity: [...supportedComplexity].sort(),
        costSource,
        usdPerDispatch: amount,
        evidenceReference: { ref: evidenceReference.trim(), costSource, usdPerDispatch: amount },
        validUntil: new Date(`${validUntil}T23:59:59.999Z`).toISOString(),
        ...(executableDigest.trim() ? { executableDigest: executableDigest.trim() } : {}),
      })
      if ('cancelled' in result && result.cancelled) setNotice('Salvamento cancelado; nenhum dado foi alterado.')
      else {
        setNotice('Declaração de roteamento salva.')
        setProfileId('')
        setVendor('')
        setModel('')
        setCapabilities('')
        setSupportedComplexity([1])
        setCostSource('operator_declared')
        setUsdPerDispatch('0')
        setEvidenceReference('')
        setValidUntil(dateAfterDays(30))
        setExecutableDigest('')
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível salvar os metadados de roteamento.')
    } finally {
      setBusy(false)
    }
  }

  const remove = async (id: string) => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const removed = await onRemove(id)
      setNotice(removed ? 'Declaração removida.' : 'Remoção cancelada; os dados foram mantidos.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível remover os metadados de roteamento.')
    } finally {
      setBusy(false)
    }
  }

  return <section className="space-y-4" aria-labelledby="acp-routing-title">
    <div>
      <h2 id="acp-routing-title" className="text-base font-semibold text-fg">Declarações de roteamento ACP</h2>
      <p className="mt-1 text-xs text-muted">Estes dados são declarações do operador. O Parallax confere consistência e validade, mas não confirma o provedor/modelo real nem o custo efetivo. A seleção automática ainda não usa estas declarações.</p>
    </div>
    <form className="space-y-3 rounded-md border border-line p-3" onSubmit={save}>
      <label className="block space-y-1 text-sm">Perfil
        <select className="w-full rounded border border-line bg-bg px-2 py-1.5 text-fg" value={profileId} onChange={event => setProfileId(event.target.value)} disabled={disabled || busy || !selectableProfiles.length} required>
          <option value="">Selecione um perfil</option>
          {selectableProfiles.map(profile => <option key={profile.id} value={profile.id}>{profile.id} · {profile.version}</option>)}
        </select>
      </label>
      {!selectableProfiles.length && <p className="text-xs text-muted">Não há perfil sem declaração disponível.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm">Provedor declarado<input className="w-full rounded border border-line bg-bg px-2 py-1.5 text-fg" value={vendor} onChange={event => setVendor(event.target.value)} disabled={disabled || busy} maxLength={160} required /></label>
        <label className="space-y-1 text-sm">Modelo declarado<input className="w-full rounded border border-line bg-bg px-2 py-1.5 text-fg" value={model} onChange={event => setModel(event.target.value)} disabled={disabled || busy} maxLength={200} required /></label>
      </div>
      <label className="block space-y-1 text-sm">Capacidades da tarefa, separadas por vírgula<input className="w-full rounded border border-line bg-bg px-2 py-1.5 text-fg" value={capabilities} onChange={event => setCapabilities(event.target.value)} disabled={disabled || busy} placeholder="coding, review, research" /></label>
      <fieldset className="flex flex-wrap gap-x-4 gap-y-1" disabled={disabled || busy}>
        <legend className="mb-1 text-sm">Complexidades suportadas</legend>
        {complexities.map(level => <label key={level} className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={supportedComplexity.includes(level)} onChange={event => setSupportedComplexity(current => event.target.checked ? [...current, level].sort() : current.filter(value => value !== level))} />{level}</label>)}
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm">Origem do custo<select className="w-full rounded border border-line bg-bg px-2 py-1.5 text-fg" value={costSource} onChange={event => setCostSource(event.target.value as Dz23AcpRoutingCostSource)} disabled={disabled || busy}>{costSources.map(source => <option key={source.value} value={source.value}>{source.label}</option>)}</select></label>
        <label className="space-y-1 text-sm">USD por chamada<input className="w-full rounded border border-line bg-bg px-2 py-1.5 text-fg" type="number" min="0" step="any" value={usdPerDispatch} onChange={event => setUsdPerDispatch(event.target.value)} disabled={disabled || busy} required /></label>
      </div>
      <label className="block space-y-1 text-sm">Referência da evidência<input className="w-full rounded border border-line bg-bg px-2 py-1.5 text-fg" value={evidenceReference} onChange={event => setEvidenceReference(event.target.value)} disabled={disabled || busy} maxLength={500} required /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm">Válida até<input className="w-full rounded border border-line bg-bg px-2 py-1.5 text-fg" type="date" value={validUntil} onChange={event => setValidUntil(event.target.value)} disabled={disabled || busy} required /></label>
        <label className="space-y-1 text-sm">Hash do executável (opcional)<input className="w-full rounded border border-line bg-bg px-2 py-1.5 text-fg" value={executableDigest} onChange={event => setExecutableDigest(event.target.value)} disabled={disabled || busy} maxLength={256} /></label>
      </div>
      {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
      {notice && <p role="status" aria-live="polite" className="text-sm text-muted">{notice}</p>}
      <button type="submit" className="rounded bg-accent px-3 py-1.5 text-sm text-white disabled:opacity-50" disabled={disabled || busy || !selectableProfiles.length}>{busy ? 'Salvando…' : 'Salvar declaração'}</button>
    </form>
    <div>
      <h3 className="text-sm font-semibold text-fg">Declarações cadastradas</h3>
      {metadata.length === 0 ? <p className="mt-1 text-xs text-muted">Nenhuma declaração de roteamento.</p> : <ul className="mt-2 divide-y divide-line">
        {metadata.map(item => <li key={item.profileId} className="flex flex-wrap items-start justify-between gap-2 py-2 text-xs">
          <div><p className="font-medium text-fg">{item.profileId} · {item.declaredVendor} / {item.declaredModel}</p><p className="text-muted">Capacidades: {item.capabilities.join(', ') || 'nenhuma'} · Complexidades: {item.supportedComplexity.join(', ') || 'nenhuma'}</p><p className="text-muted">{item.costSource} · ${item.usdPerDispatch} / chamada · evidência: {item.evidenceReference.ref} · válida até {item.validUntil}{item.executableDigest ? ` · hash: ${item.executableDigest}` : ''}</p></div>
          <button type="button" className="rounded border border-line px-2 py-1 text-fg disabled:opacity-50" disabled={disabled || busy} onClick={() => void remove(item.profileId)}>{busy ? 'Processando…' : 'Remover'}</button>
        </li>)}
      </ul>}
    </div>
  </section>
}
