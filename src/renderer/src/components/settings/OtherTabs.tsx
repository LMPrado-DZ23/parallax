import { useRef, useState } from 'react'
import { ChevronDown, Download, ExternalLink, Upload } from 'lucide-react'
import { downloadJson } from '../../lib/format'
import { DEFAULT_GROUP_INSTRUCTIONS, DEFAULT_MASTER_PROMPT } from '../../lib/prompt'
import { REPO_URL, bridge, openExternal, runtime } from '../../lib/platform'
import type { Session, SpeakingOrder, Theme, ProviderConfig } from '../../lib/types'
import { exportSnapshot, modelLabel, useStore } from '../../store'
import { ModelPicker } from '../ModelPicker'
import { Button, Logo, Segmented, SettingRow, Switch, cn, inputClass } from '../ui'

const PAGES_URL = 'https://houchen181.github.io/parallax/'

export function FeaturesTab() {
  const features = useStore((s) => s.settings.features)
  const updateFeatures = useStore((s) => s.updateFeatures)
  return (
    <div className="p-6">
      <p className="mb-2 text-sm text-muted">Liga ou desliga os recursos multi-modelo. As mudanças valem na hora.</p>
      <SettingRow
        title="Visualização dividida"
        description="Abra várias conversas lado a lado. Ctrl+clique em uma conversa na barra lateral, ou use o botão de divisão ao lado dela."
      >
        <Switch label="Visualização dividida" checked={features.splitView} onChange={(v) => updateFeatures({ splitView: v })} />
      </SettingRow>
      <SettingRow
        title="Envio em transmissão"
        description={
          <>
            Com mais de uma conversa aberta, uma mensagem vai para todas de uma vez. Use o botão de antena em um painel para deixá-lo
            de fora. {!features.splitView && <span className="text-warn">Requer visualização dividida.</span>}
          </>
        }
      >
        <Switch
          label="Envio em transmissão"
          checked={features.broadcast}
          disabled={!features.splitView}
          onChange={(v) => updateFeatures({ broadcast: v })}
        />
      </SettingRow>
      <SettingRow
        title="Comparar respostas"
        description={
          <>
            Adiciona um botão Comparar às mensagens em transmissão: as respostas lado a lado com velocidade, tamanho e diferenças palavra a palavra.{' '}
            {!(features.splitView && features.broadcast) && <span className="text-warn">Requer envio em transmissão.</span>}
          </>
        }
      >
        <Switch
          label="Comparar respostas"
          checked={features.compare}
          disabled={!(features.splitView && features.broadcast)}
          onChange={(v) => updateFeatures({ compare: v })}
        />
      </SettingRow>
      <SettingRow
        title="Conversas em grupo"
        description="Coloque vários modelos em uma conversa. Eles se revezam, veem o que os outros disseram e podem responder uns aos outros."
      >
        <Switch label="Conversas em grupo" checked={features.groupChat} onChange={(v) => updateFeatures({ groupChat: v })} />
      </SettingRow>
      <SettingRow title="Modelos de demonstração" description="Modelos simulados que funcionam sem chave de API, úteis para experimentar.">
        <Switch label="Modelos de demonstração" checked={features.demoProvider} onChange={(v) => updateFeatures({ demoProvider: v })} />
      </SettingRow>
    </div>
  )
}

export function GroupTab() {
  const group = useStore((s) => s.settings.group)
  const enabled = useStore((s) => s.settings.features.groupChat)
  const update = useStore((s) => s.updateGroupSettings)
  return (
    <div className="p-6">
      {!enabled && <p className="mb-3 rounded-lg bg-warn-soft px-3 py-2 text-[13px] text-warn">As conversas em grupo estão desligadas em Recursos.</p>}
      <p className="mb-2 text-sm text-muted">Padrões para conversas em grupo. Cada conversa pode mudar rodadas e ordem no botão de opções.</p>
      <SettingRow title="Rodadas após cada mensagem" description="Quantas vezes cada modelo fala depois que você envia algo. Com 2 ou mais, os modelos respondem uns aos outros.">
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => update({ rounds: n })}
              className={cn('size-8 rounded-lg border text-sm', group.rounds === n ? 'border-accent bg-accent-soft text-accent' : 'border-line hover:bg-hover')}
            >
              {n}
            </button>
          ))}
        </div>
      </SettingRow>
      <SettingRow title="Ordem de fala" description="Em ordem segue a lista de participantes; aleatória muda a ordem a cada rodada.">
        <Segmented<SpeakingOrder>
          value={group.order}
          onChange={(order) => update({ order })}
          options={[
            { value: 'sequential', label: 'Em ordem' },
            { value: 'random', label: 'Aleatória' },
          ]}
        />
      </SettingRow>
      <SettingRow title="Informar aos modelos quem está na conversa" description="Acrescenta a lista dos outros participantes às instruções de cada modelo.">
        <Switch label="Anunciar participantes" checked={group.announceRoster} onChange={(v) => update({ announceRoster: v })} />
      </SettingRow>
      <SettingRow
        title="Instrução do grupo"
        description="O que cada IA deve fazer ao falar no debate. Vazio usa o texto padrão em português."
      >
        <div className="w-full space-y-2">
          <textarea
            value={group.instructions ?? ''}
            onChange={(event) => update({ instructions: event.target.value })}
            placeholder={DEFAULT_GROUP_INSTRUCTIONS}
            rows={3}
            className={cn(inputClass, 'w-full resize-y leading-relaxed')}
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-subtle">
              {(group.instructions ?? '').length.toLocaleString('pt-BR')} caracteres
            </span>
            <Button size="sm" variant="ghost" onClick={() => update({ instructions: undefined })} disabled={!group.instructions}>
              Restaurar padrão
            </Button>
          </div>
        </div>
      </SettingRow>
      <div className="mt-4 rounded-xl border border-line bg-sidebar px-4 py-3 text-[13px] leading-relaxed text-muted">
        Todo modelo vê a conversa inteira. As respostas anteriores dele vão como turnos dele, e o resto chega com o nome de quem falou,
        como <span className="font-mono">[Usuário]: …</span> ou <span className="font-mono">[Claude Opus 5.5]: …</span>. Comece uma
        mensagem com <span className="font-mono">@nome</span> para ouvir só um modelo.
      </div>
    </div>
  )
}

function DefaultModelButton() {
  const defaultModel = useStore((s) => s.settings.defaultModel)
  const providers = useStore((s) => s.providers)
  const updateSettings = useStore((s) => s.updateSettings)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const provider = providers.find((p) => p.id === defaultModel?.providerId)
  return (
    <>
      <Button onClick={(e) => setAnchor(e.currentTarget)}>
        <span className="max-w-48 truncate">{defaultModel ? modelLabel(provider, defaultModel.modelId) : 'Automático'}</span>
        <ChevronDown className="size-3.5" />
      </Button>
      <ModelPicker
        anchor={anchor}
        open={!!anchor}
        onClose={() => setAnchor(null)}
        selected={defaultModel}
        align="end"
        onSelect={(ref) => updateSettings({ defaultModel: ref })}
      />
    </>
  )
}

export function GeneralTab() {
  const settings = useStore((s) => s.settings)
  const update = useStore((s) => s.updateSettings)
  return (
    <div className="p-6">
      <SettingRow title="Tema">
        <Segmented<Theme>
          value={settings.theme}
          onChange={(theme) => update({ theme })}
          options={[
            { value: 'system', label: 'Sistema' },
            { value: 'light', label: 'Claro' },
            { value: 'dark', label: 'Escuro' },
          ]}
        />
      </SettingRow>
      <SettingRow title="Enviar com Enter" description="Quando desligado, Enter quebra a linha e Ctrl+Enter envia.">
        <Switch label="Enviar com Enter" checked={settings.sendOnEnter} onChange={(v) => update({ sendOnEnter: v })} />
      </SettingRow>
      <SettingRow title="Mostrar estatísticas da resposta" description="Tempo até o primeiro token, tempo total, contagem de tokens e velocidade sob cada resposta.">
        <Switch label="Mostrar estatísticas da resposta" checked={settings.showMetrics} onChange={(v) => update({ showMetrics: v })} />
      </SettingRow>
      <SettingRow title="Modelo padrão" description="Usado em novas conversas. Muda para o último modelo que você escolheu.">
        <DefaultModelButton />
      </SettingRow>
      <SettingRow
        title="Temperatura"
        description="Deixe em Padrão do provedor a menos que você saiba que precisa. Modelos de raciocínio mais novos da Claude e da OpenAI ignoram ou rejeitam esse valor, então o Parallax só o envia onde ele é aceito no Claude."
      >
        <div className="flex items-center gap-3">
          {settings.temperature != null && (
            <>
              <input
                type="range"
                min={0}
                max={2}
                step={0.1}
                value={settings.temperature}
                onChange={(e) => update({ temperature: Number(e.target.value) })}
                className="w-28 accent-[var(--accent)]"
              />
              <span className="w-8 text-right font-mono text-sm">{settings.temperature.toFixed(1)}</span>
            </>
          )}
          <Button size="sm" onClick={() => update({ temperature: settings.temperature == null ? 0.7 : null })}>
            {settings.temperature == null ? 'Padrão do provedor' : 'Redefinir'}
          </Button>
        </div>
      </SettingRow>
      <SettingRow
        title="Máximo de tokens de saída"
        description="Limite máximo de uma resposta. O Claude exige um limite (o Parallax o reduz ao máximo de cada modelo); os outros provedores só recebem se a opção de Compatibilidade disser isso."
      >
        <input
          type="number"
          min={256}
          step={1024}
          value={settings.maxOutputTokens}
          onChange={(e) => update({ maxOutputTokens: Math.max(256, Number(e.target.value) || 256) })}
          className={cn(inputClass, 'h-8 w-28 py-1 text-right font-mono')}
        />
      </SettingRow>
      <div className="pt-4">
        <div className="text-sm font-medium">Instrução mestre</div>
        <p className="mb-2 mt-0.5 text-[13px] text-muted">
          Vale em toda conversa, chat, grupo, síntese e no MCP. As camadas somam: mestre → instrução da conversa → persona do
          participante → regras do grupo. Uma conversa pode ignorar a mestre nas opções dela.
        </p>
        <textarea
          value={settings.defaultSystemPrompt}
          onChange={(e) => update({ defaultSystemPrompt: e.target.value })}
          placeholder={DEFAULT_MASTER_PROMPT}
          className={cn(inputClass, 'min-h-24 resize-y')}
        />
        <div className="mt-1 flex items-center justify-between gap-3 text-[11px]">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => update({ defaultSystemPrompt: DEFAULT_MASTER_PROMPT })}
            disabled={settings.defaultSystemPrompt === DEFAULT_MASTER_PROMPT}
          >
            Usar sugestão
          </Button>
          <span className="shrink-0 font-mono text-subtle">
            {settings.defaultSystemPrompt.length.toLocaleString('pt-BR')} caracteres · ~
            {Math.ceil(settings.defaultSystemPrompt.length / 4).toLocaleString('pt-BR')} tokens
          </span>
        </div>
      </div>
    </div>
  )
}

interface ImportFile {
  app?: string
  sessions?: Session[]
  providers?: ProviderConfig[]
}

export function DataTab() {
  const importSessions = useStore((s) => s.importSessions)
  const deleteAllSessions = useStore((s) => s.deleteAllSessions)
  const resetSettings = useStore((s) => s.resetSettings)
  const count = useStore((s) => Object.values(s.sessions).filter((x) => x.messages.length > 0).length)
  const fileInput = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState<string | null>(null)

  return (
    <div className="p-6">
      <p className="mb-2 text-sm text-muted">
        {runtime === 'desktop'
          ? 'As conversas ficam neste computador. As chaves de API são criptografadas pelo Windows e nunca entram nas exportações.'
          : runtime === 'local'
            ? 'As conversas ficam neste navegador. Chaves de API e logins do ChatGPT são guardados pelo servidor local do Parallax e nunca entram nas exportações.'
            : 'Conversas e chaves de API ficam somente neste navegador. As exportações nunca incluem chaves de API.'}
      </p>
      <SettingRow title="Exportar conversas" description={`Baixa todas as ${count} conversas, suas configurações e a lista de provedores em JSON.`}>
        <Button onClick={() => downloadJson(`parallax-${new Date().toISOString().slice(0, 10)}.json`, exportSnapshot())}>
          <Download className="size-4" /> Exportar
        </Button>
      </SettingRow>
          <SettingRow title="Importar conversas" description="Adiciona conversas de uma exportação do Parallax. As conversas existentes são mantidas.">
        <>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (!file) return
              try {
                const data = JSON.parse(await file.text()) as ImportFile
                if (data.app !== 'parallax' || !Array.isArray(data.sessions)) throw new Error('Este arquivo não é uma exportação do Parallax.')
                const added = importSessions(data.sessions, data.providers)
                setMessage(`Imported ${added} chat${added === 1 ? '' : 's'}.`)
              } catch (err) {
                setMessage(`Falha na importação: ${err instanceof Error ? err.message : String(err)}`)
              }
            }}
          />
          <Button onClick={() => fileInput.current?.click()}>
            <Upload className="size-4" /> Importar
          </Button>
        </>
      </SettingRow>
      {message && <p className="py-2 text-sm text-muted">{message}</p>}
      <SettingRow title="Excluir todas as conversas" description="Remove todas as conversas. Provedores, chaves e configurações permanecem.">
        <Button
          variant="danger"
          onClick={() => {
            if (window.confirm('Excluir todas as conversas? Isso não pode ser desfeito.')) deleteAllSessions()
          }}
        >
          Excluir tudo
        </Button>
      </SettingRow>
      <SettingRow title="Redefinir configurações" description="Restaura recursos, conversa em grupo e configurações gerais para o padrão.">
        <Button
          variant="danger"
          onClick={() => {
            if (window.confirm('Redefinir todas as configurações para o padrão?')) resetSettings()
          }}
        >
          Redefinir
        </Button>
      </SettingRow>
    </div>
  )
}

function LinkButton({ href, children }: { href: string; children: string }) {
  return (
    <Button onClick={() => openExternal(href)}>
      {children} <ExternalLink className="size-3.5" />
    </Button>
  )
}

export function AboutTab() {
  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center gap-4">
        <Logo className="size-14" />
        <div>
          <div className="text-xl font-semibold">Parallax</div>
          <div className="text-sm text-muted">
            Version {__APP_VERSION__} ·{' '}
            {runtime === 'desktop' ? `desktop (Electron ${bridge?.versions.electron})` : runtime === 'local' ? 'web, rodando neste computador' : 'web'}
          </div>
        </div>
      </div>
      <p className="max-w-xl text-sm leading-relaxed text-muted">
        Um prompt, muitos modelos. O Parallax roda Claude, GPT, Gemini e qualquer modelo compatível com OpenAI lado a lado, envia um
        prompt para todos, compara as respostas e deixa vários modelos conversarem em uma única conversa em grupo.
      </p>
      <p className="max-w-xl text-sm leading-relaxed text-muted">
        Não existe servidor do Parallax. Suas mensagens vão direto deste aplicativo para os provedores que você configurou, usando suas próprias chaves de API.
      </p>
      <div className="flex flex-wrap gap-2">
        <LinkButton href={REPO_URL}>Código no GitHub</LinkButton>
        <LinkButton href={`${REPO_URL}/releases/latest`}>Baixar para Windows</LinkButton>
        {runtime !== 'web' && <LinkButton href={PAGES_URL}>Versão web</LinkButton>}
        <LinkButton href={`${REPO_URL}/issues`}>Relatar um problema</LinkButton>
      </div>
    </div>
  )
}
