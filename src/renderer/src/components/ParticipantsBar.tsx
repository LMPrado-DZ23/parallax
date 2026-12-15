import { useState } from 'react'
import { ChevronDown, Plus, SlidersHorizontal, Trash2, VolumeX, Volume2, Replace } from 'lucide-react'
import { handleFor } from '../lib/prompt'
import { GROUP_TEMPLATES } from '../lib/groupTemplates'
import { ROLE_PRESETS } from '../lib/roles'
import type { Participant, Session, SpeakingOrder } from '../lib/types'
import { modelLabel, nameAfterModelChange, useStore } from '../store'
import { ModelPicker } from './ModelPicker'
import { Avatar, Button, IconButton, Popover, Segmented, Switch, cn, inputClass } from './ui'

function ParticipantEditor({
  session,
  participant,
  anchor,
  onClose,
}: {
  session: Session
  participant: Participant
  anchor: HTMLElement | null
  onClose: () => void
}) {
  const update = useStore((s) => s.updateParticipant)
  const remove = useStore((s) => s.removeParticipant)
  const provider = useStore((s) => s.providers.find((p) => p.id === participant.providerId))
  const providers = useStore((s) => s.providers)
  const [picker, setPicker] = useState<HTMLElement | null>(null)

  return (
    <Popover anchor={anchor} open onClose={onClose} className="w-80 p-3">
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Avatar color={participant.color} name={participant.name} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">{participant.name}</div>
            <div className="truncate text-xs text-muted">
              {provider?.name ?? 'Provedor removido'} · {modelLabel(provider, participant.modelId)}
            </div>
          </div>
        </div>
        <Button size="sm" className="w-full" onClick={(e) => setPicker(e.currentTarget)}>
          <Replace className="size-3.5" /> Trocar IA ou modelo
        </Button>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted">
            Nome <span className="font-normal text-subtle">(mention with @{handleFor(participant.name) || 'name'})</span>
          </span>
          <input
            className={inputClass}
            value={participant.name}
            onChange={(e) => update(session.id, participant.id, { name: e.target.value })}
            onBlur={(e) => {
              if (!e.target.value.trim()) update(session.id, participant.id, { name: modelLabel(provider, participant.modelId) })
            }}
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted">Persona ou instruções extras</span>
          <div className="mb-1.5 flex flex-wrap gap-1">
            {ROLE_PRESETS.map((role) => (
              <button
                key={role.id}
                type="button"
                title={role.prompt}
                onClick={() => update(session.id, participant.id, { systemPrompt: role.prompt })}
                className="rounded-full border border-line px-2 py-0.5 text-[11px] text-muted hover:bg-hover hover:text-fg"
              >
                {role.label}
              </button>
            ))}
          </div>
          <textarea
            className={cn(inputClass, 'min-h-20 resize-y')}
            placeholder="ex.: Você é um revisor criterioso que procura falhas nas respostas dos outros."
            value={participant.systemPrompt ?? ''}
            onChange={(e) => update(session.id, participant.id, { systemPrompt: e.target.value })}
          />
        </label>
        <div className="flex justify-between gap-2">
          <Button size="sm" onClick={() => update(session.id, participant.id, { muted: !participant.muted })}>
            {participant.muted ? <Volume2 className="size-3.5" /> : <VolumeX className="size-3.5" />}
            {participant.muted ? 'Deixar falar' : 'Ficar de fora'}
          </Button>
          <Button
            size="sm"
            variant="danger"
            onClick={() => {
              remove(session.id, participant.id)
              onClose()
            }}
          >
            <Trash2 className="size-3.5" /> Remover
          </Button>
        </div>
      </div>
      <ModelPicker
        anchor={picker}
        open={!!picker}
        onClose={() => setPicker(null)}
        selected={{ providerId: participant.providerId, modelId: participant.modelId }}
        onSelect={(ref) => {
          const next = providers.find((p) => p.id === ref.providerId)
          const others = session.participants.filter((p) => p.id !== participant.id).map((p) => p.name)
          const name = nameAfterModelChange(participant.name, modelLabel(provider, participant.modelId), modelLabel(next, ref.modelId), others)
          update(session.id, participant.id, { ...ref, name })
          setPicker(null)
        }}
      />
    </Popover>
  )
}

function GroupOptions({ session, anchor, onClose }: { session: Session; anchor: HTMLElement | null; onClose: () => void }) {
  const global = useStore((s) => s.settings.group)
  const updateSession = useStore((s) => s.updateSession)
  const applyTemplate = useStore((s) => s.applyGroupTemplate)
  const rounds = session.rounds ?? global.rounds
  const order = session.order ?? global.order
  return (
    <Popover anchor={anchor} open onClose={onClose} align="end" className="w-72 p-3">
      <div className="space-y-4">
        <div>
          <div className="mb-1.5 text-xs font-medium text-muted">Modelo de objetivo</div>
          <div className="grid grid-cols-2 gap-1.5">
            {GROUP_TEMPLATES.map((template) => (
              <button
                key={template.id}
                type="button"
                title={template.description}
                onClick={() => applyTemplate(session.id, template.id)}
                className="rounded-lg border border-line px-2 py-1.5 text-left text-[11px] leading-tight hover:bg-hover"
              >
                {template.name}
              </button>
            ))}
          </div>
          <p className="mt-1 text-[11px] leading-snug text-subtle">
            Define rodadas, papéis de cada assento e o que a síntese entrega. Tudo continua editável.
          </p>
          <label className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-muted">
            Ignorar a instrução mestre nesta conversa
            <Switch
              label="Ignorar a instrução mestre"
              checked={session.ignoreMaster === true}
              onChange={(value) => updateSession(session.id, { ignoreMaster: value })}
            />
          </label>
        </div>
        <div>
          <div className="mb-1.5 text-xs font-medium text-muted">Rodadas após cada mensagem</div>
          <div className="flex items-center gap-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => updateSession(session.id, { rounds: n })}
                className={cn(
                  'size-8 rounded-lg border text-sm',
                  rounds === n ? 'border-accent bg-accent-soft text-accent' : 'border-line hover:bg-hover',
                )}
              >
                {n}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-subtle">Cada modelo fala uma vez por rodada, então eles podem responder uns aos outros.</p>
        </div>
        <div>
          <div className="mb-1.5 text-xs font-medium text-muted">Ordem de fala</div>
          <Segmented<SpeakingOrder>
            value={order}
            onChange={(value) => updateSession(session.id, { order: value })}
            options={[
              { value: 'sequential', label: 'Em ordem' },
              { value: 'random', label: 'Aleatória' },
            ]}
          />
        </div>
        <p className="text-xs leading-relaxed text-subtle">
          Comece a mensagem com <span className="font-mono">@nome</span> para ouvir apenas modelos específicos.
        </p>
      </div>
    </Popover>
  )
}

export function ParticipantsBar({ session }: { session: Session }) {
  const addParticipant = useStore((s) => s.addParticipant)
  const [adding, setAdding] = useState<HTMLElement | null>(null)
  const [editing, setEditing] = useState<{ id: string; anchor: HTMLElement } | null>(null)
  const [options, setOptions] = useState<HTMLElement | null>(null)
  const editingParticipant = editing ? session.participants.find((p) => p.id === editing.id) : undefined

  return (
    <div className="flex min-w-0 items-center gap-1">
      <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
        {session.participants.map((p) => (
          <button
            key={p.id}
            type="button"
            title={`${p.name}${p.muted ? ' (de fora)' : ''} — clique para trocar a IA, renomear ou remover`}
            aria-label={`${p.name}: trocar a IA, renomear ou remover`}
            onClick={(e) => setEditing({ id: p.id, anchor: e.currentTarget })}
            className={cn(
              'flex shrink-0 items-center gap-1.5 rounded-full border border-line py-0.5 pl-0.5 pr-2.5 text-xs hover:bg-hover',
              p.muted && 'opacity-45',
            )}
          >
            <Avatar color={p.color} name={p.name} size="sm" />
            <span className="max-w-28 truncate">{p.name}</span>
            <ChevronDown className="size-3 shrink-0 text-subtle" aria-hidden="true" />
          </button>
        ))}
      </div>
      <IconButton label="Adicionar um modelo a esta conversa" onClick={(e) => setAdding(e.currentTarget)}>
        <Plus className="size-4" />
      </IconButton>
      <IconButton label="Opções da conversa em grupo" onClick={(e) => setOptions(e.currentTarget)}>
        <SlidersHorizontal className="size-4" />
      </IconButton>
      <ModelPicker
        anchor={adding}
        open={!!adding}
        onClose={() => setAdding(null)}
        onSelect={(ref) => addParticipant(session.id, ref)}
      />
      {editing && editingParticipant && (
        <ParticipantEditor
          session={session}
          participant={editingParticipant}
          anchor={editing.anchor}
          onClose={() => setEditing(null)}
        />
      )}
      {options && <GroupOptions session={session} anchor={options} onClose={() => setOptions(null)} />}
    </div>
  )
}
