# Autenticação OAuth

O AI Bridge aceita dois tipos de credencial por provedor:

| `auth.kind` | Onde fica o segredo | Quando usar |
|---|---|---|
| `api_key` (padrão) | keyring do SO | qualquer API OpenAI-compatible com chave |
| `oauth` | keyring isolado do Parallax; sessão de CLI somente após autorização explícita | contas OAuth compatíveis com o adaptador do provedor |

```json
{
  "name": "Codex",
  "base_url": "",
  "auth": { "kind": "oauth", "source": "codex", "credential_mode": "parallax" },
  "models": [{ "id": "gpt-6-luna", "label": "GPT-6 Luna" }]
}
```

`base_url` vazio = usa o padrão da fonte. `protocol` é inferido pela fonte
(`responses` para Codex, `anthropic` para Claude, `chat` para o resto) e pode ser
forçado no provedor (`"protocol": "responses"`).

## Origem da credencial OAuth

1. **OAuth próprio do Parallax (padrão)** — a UI abre o navegador
   (`oauth_login.begin`), usa callback local na URL registrada do client e troca o
   `code` por tokens (PKCE S256). O token é guardado no keyring do Parallax; nunca
   é gravado no arquivo de autenticação da CLI:
   - Codex: `http://localhost:1455/auth/callback` (a mesma do `codex login`)
   - Claude: `http://localhost:54545/callback`
   - Gemini: `http://localhost:8085/oauth2callback`
   - qualquer outra: porta livre em `127.0.0.1` ou `auth.redirect_uri` do provedor
   Depois de abrir o navegador, a UI faz *polling* de `oauth_status` a cada 2 s e atualiza
   sozinha quando o callback chega. O único passo humano é escolher a conta na página do provedor.
2. **Sessão existente de CLI (opcional e explícita)** — o botão “Autorizar leitura da sessão CLI”
   habilita o Parallax a ler o arquivo local daquela fonte. Sem essa ação, o Parallax não consulta
   o arquivo. Por padrão, um token renovado fica no keyring do Parallax e não é escrito de volta
   na CLI. Para Codex, Claude, Gemini e Wrangler, um segundo comando, “Autorizar gravação de tokens
   renovados na CLI”, permite sincronizar tokens rotacionados ao arquivo daquela CLI. Essa opção
   começa desativada, exige consentimento separado por perfil, e pode ser revogada sem desativar
   a leitura. A revogação aguarda a renovação já iniciada terminar e impede gravações posteriores;
   ela não apaga nem restaura automaticamente tokens que já tenham sido gravados no arquivo CLI.
   O estado expõe falha de sincronização sem mostrar tokens. “Revogar acesso à sessão
   CLI” desativa as duas permissões e elimina o token derivado guardado no keyring do Parallax.
3. **Erro acionável** — sem sessão autorizada e sem login próprio concluído, o proxy responde `401` com a
   instrução exata (`codex login`, `claude`, `gemini`, `gh auth login`…).

Tokens OAuth não vão para `config.json`, logs ou renderer. O estado exposto inclui
somente `connected`, `source`, `credential_mode`, `expires_at` e `account_id`.

## Fontes incluídas

| `source` | CLI / arquivo | Renova? | Protocolo / base URL |
|---|---|---|---|
| `codex` | `codex login` → `~/.codex/auth.json` (ChatGPT) | sim, `auth.openai.com/oauth/token` | `responses` · `chatgpt.com/backend-api/codex` |
| `claude` | Claude Code → `~/.claude/.credentials.json` | sim, `console.anthropic.com/v1/oauth/token` | `anthropic` · `api.anthropic.com/v1` |
| `gemini` | gemini-cli → `~/.gemini/oauth_creds.json` | sim, `oauth2.googleapis.com/token` | `chat` · `generativelanguage.googleapis.com/v1beta/openai` |
| `gcloud` | `gcloud auth application-default login` → ADC | sim (refresh_token do ADC) | `chat` · você informa o `base_url` (ex.: endpoint OpenAI-compat do Vertex) |
| `huggingface` | `huggingface-cli login` → `~/.cache/huggingface/token` | não (token estático) | `chat` · `router.huggingface.co/v1` |
| `cloudflare` | `wrangler login` → `default.toml` (TOML) | sim, `dash.cloudflare.com/oauth2/token` | `chat` · informe `base_url` com `accounts/<id>/ai/v1` |
| `copilot` | `gh auth login` → `hosts.yml` (ou `GH_TOKEN`) | não | `chat` · `api.githubcopilot.com` (envia headers de editor) |

Variáveis de override: `CODEX_HOME`, `AI_BRIDGE_CLAUDE_CREDENTIALS`,
`AI_BRIDGE_GEMINI_CREDENTIALS`, `AI_BRIDGE_GCLOUD_ADC`, `AI_BRIDGE_HF_TOKEN_FILE`,
`AI_BRIDGE_WRANGLER_CONFIG`, `AI_BRIDGE_GH_HOSTS`.

### O que ainda não é suportado (e por quê)

| CLI | Status | Motivo |
|---|---|---|
| Cursor / Windsurf | ❌ | não expõem API pública de inferência para terceiros; a sessão OAuth só serve ao editor |
| Amazon Q Developer | ❌ | API proprietária do Q + AWS SSO device flow (SigV4); exige adaptador dedicado |
| Cloudflare Wrangler | ✅ | somente após opt-in lê o `default.toml`; tokens renovados ficam no keyring do Parallax; `base_url` precisa do `account_id` |
| Firebase / Gemini Code Assist | ⏳ | mesmo OAuth do Google; dá para apontar via `gcloud` (ADC) quando o endpoint de inferência for OpenAI-compatible |
| GitHub Copilot | ⚠️ | funciona com o token do `gh`, mas o uso fora do editor é sensível nos termos do GitHub; valide antes de usar em produção |

## Adicionar uma CLI nova (adaptador genérico)

Crie uma subclasse de `OAuthSource` em `ai_bridge/oauth.py` e registre em `SOURCES`:

```python
class MinhaCliSource(OAuthSource):
    name = 'minhacli'
    default_base_url = 'https://api.exemplo.com/v1'
    default_protocol = 'chat'
    token_url = 'https://api.exemplo.com/oauth/token'
    client_id = 'client-publico-do-cli'
    scope = 'inference'
    def credentials_path(self): return _home('.minhacli', 'tokens.json')
    def load(self): ...      # devolve Token(access_token=..., refresh_token=..., expires_at=...)
    def save(self, token): ...  # legado da fonte; o fluxo Parallax não grava de volta na CLI
```

Se o CLI só grava `access_token` sem refresh, o token vale até expirar — nesse caso
`save()` pode ser no-op e o usuário refaz o login quando cair.

## Fluxo de login próprio (PKCE)

```python
from ai_bridge import oauth_login, config
provider = config.get_provider('Codex')
begun = oauth_login.begin(provider, 'http://127.0.0.1:38771/oauth/callback')
# abra begun['url']; o callback local valida o estado e grava o token no keyring do Parallax
```

Na UI isso é o botão **“Entrar com …”** (`get_oauth_login_url` do bridge).

## Na interface

- **Adicionar provedor → Autenticação**: `API key` ou `OAuth (reaproveitar login da CLI)`.
- Escolhendo OAuth, o campo de chave some e aparece a **Fonte OAuth** (codex, claude,
  gemini, gcloud, huggingface, copilot) + botão **Entrar com…**.
- A lista de provedores mostra o estado (`OAuth · codex ✓` ou `— sem sessão`) e um
  botão **Entrar** quando não há sessão, ou **Reautenticar** quando há: a reautenticação
  força o refresh e, se o refresh falhar, cai direto no login do navegador.
- **Testar conexão** em provedor OAuth valida/renova a sessão em vez de chamar `/models`.
- Presets prontos: `Codex (OAuth)`, `Claude Code (OAuth)`, `Gemini (OAuth)`, `Hugging Face (OAuth)`.

O botão "Entrar com…" salva o provedor antes de abrir o navegador quando ele ainda é novo,
porque o callback precisa encontrar o provedor salvo para saber qual fonte usar.


## Notas de campo (testado com sessão real)

- **Codex/ChatGPT (Responses)**: o backend exige `"store": false` e **streaming**
  (`"stream": true`). O bridge já injeta `store: false` quando o cliente omite; para
  não-stream o próprio backend responde `Stream must be set to true` (clientes Codex
  sempre streamam).
- **Formato do `input`**: precisa ser uma lista de itens
  (`[{"type":"message","role":"user","content":[{"type":"input_text","text":"..."}]}]`),
  não uma string — é o formato que o Codex envia.
- **DeepSeek via API key**: `/v1/messages` (Anthropic) e `/chat/completions` funcionam;
  atenção a `max_tokens` baixo, que pode ser consumido por `reasoning_content` e devolver
  `content` vazio.

## Testes

```bash
python -m pytest tests/test_oauth.py tests/test_proxy_oauth.py -v
```

Os testes usam fixtures (`tmp_path` + `CODEX_HOME`/`AI_BRIDGE_*`), nunca credenciais reais.

## Por que não usamos cookies de navegador

Foi avaliado integrar um coletor de cookies (por exemplo a extensão GPL-3.0
`buigiathanh/Cookie_Editor`) para usar a cota de uma IA logada no navegador. **Decisão: não.**

| Motivo | Detalhe |
|---|---|
| Segurança | cookie de sessão do ChatGPT/Claude/Gemini é credencial da conta inteira, sem escopo; guardá-lo no app quebra o modelo atual (segredo só no keyring/arquivo da CLI) e amplia o dano de qualquer bug |
| Termos de uso | automação com sessão web viola os termos de OpenAI/Anthropic/Google e pode suspender a conta |
| Fragilidade | Cloudflare, rotação de cookie, device binding e captcha derrubam o fluxo; a ponte do ChatGPT Web já falhou aqui por budget (28k de transporte vs 43,7k de payload) |
| Licença | o Cookie_Editor é GPL-3.0; incorporá-lo a um projeto MIT cria conflito de licença (só caberia como ferramenta externa, sem código embutido) |
| Extensão de navegador | exigiria permissão de ler cookies de todos os sites, um custo de confiança desproporcional para um app desktop |
| Alternativa correta | reaproveitar a sessão OAuth da própria CLI (seção 1) — mesma conta, mesma cota, dentro das regras do provedor |

Se algum dia isso for revisitado, deve ser um módulo **opt-in, separado e explicitamente
não suportado**, sem persistir cookies e sem entrar no núcleo do proxy — nunca embutido no
aplicativo distribuído.

## Cookie de sessão (opt-in)

Além de API key e OAuth, um provedor pode usar `auth.kind = "cookie"`: você exporta os
cookies de um site com a extensão [Cookie Editor](https://chromewebstore.google.com/detail/cookie-editor/ookdjilphngeeeghgngjabigmpepanpl)
e cola no AI Bridge. O valor vai **para o keyring**, nunca para `config.json`, e é enviado no
cabeçalho `Cookie:` apenas para a URL base configurada. A UI tem o botão **Instalar Cookie Editor**
dentro do passo de autenticação.

**Use apenas em endpoints que realmente aceitam cookie** (gateways internos, proxies da sua
empresa). Não funciona como atalho para a cota web de ChatGPT/Claude/Gemini: esses backends não
são OpenAI-compatíveis, exigem prova de navegador e ficam atrás de Cloudflare. Para a cota web
de ChatGPT existe o `codex-chatgpt-web` (automação de navegador, com as regras e limites da conta).
