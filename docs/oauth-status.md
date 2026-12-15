# Conexões oficiais por login — estado da execução

Branch: `oauth-v1`. Baseline: typecheck 0; 93 testes passando.
Data: 2026-12-14.

Este documento registra **o que existe, o que foi provado e o que está bloqueado**.
Nenhum conector é declarado homologado sem login real; os testes abaixo são
determinísticos (servidor de identidade falso), não smoke com conta real.

## Resumo

| ID | Provedor | Implementação | Teste determinístico | Login real | Status |
|----|----------|---------------|----------------------|------------|--------|
| OAUTH-01 | OpenAI / ChatGPT | preservado (já existia) | 9 testes (`chatgpt.test.ts`) | não executado | BLOCKED — sem conta autorizada nesta sessão |
| OAUTH-02 | Google / Gemini | **completo por ADC** (credencial de usuário) | 4 testes (`oauth.test.ts`) | não | IMPLEMENTADO / falta login do gcloud |
| OAUTH-03 | GitHub Copilot | conector OIDC definido, desligado | — | não | BLOCKED — GitHub OAuth App e prova de isolamento do SDK |
| OAUTH-04 | OpenRouter | completo (PKCE sem client id) | 7 testes (`oauth.test.ts`) | não executado | IMPLEMENTADO / BLOCKED só na homologação |
| OAUTH-05 | Hugging Face | conector com escopo `inference-api` | coberto no teste OIDC genérico | não | BLOCKED — client id + backend para secret |
| OAUTH-06 | Qwen / Qwen Code | conector desligado | — | não | BLOCKED — sem integração de terceiro documentada |
| OAUTH-07 | Claude Platform | conector desligado | — | não | BLOCKED — Linked billing em beta, elegibilidade + backend |

## O que foi construído

- `src/main/oauth.ts` — motor de conexões: authorization code + PKCE, loopback em
  `127.0.0.1`, validação de `state`, troca de código, cofre cifrado (o mesmo
  `safeStorage` do resto do app), renovação com *single-flight* por provedor,
  revogação, e credencial **presa a uma origem**: `credentials()` recusa qualquer
  URL fora de `apiOrigin`.
- `src/main/backend.ts` — `prepareUpstream` aprende a origem `oauth`; a credencial
  é anexada no processo principal, nunca no renderer.
- `src/main/index.ts` — instancia o motor, registra `oauth:list/connect/cancel/
  disconnect/forget`, e passa o motor para o transporte HTTP.
- `src/preload/index.ts` + `src/shared/bridge.ts` — ponte tipada, sem expor tokens.
- `src/renderer/src/components/settings/OAuthSection.tsx` — bloco "Conexão
  oficial" no editor do provedor: status, conta, fonte de consumo, escopos,
  Conectar/Reconectar/Desconectar e último erro. Conector sem client id mostra
  **Indisponível** e o motivo, com o botão desligado.
- `src/renderer/src/lib/providers/openai.ts` — quando o provedor está conectado
  por OAuth, o adapter pede a credencial ao main (`source: 'oauth'`) em vez de
  ler a chave salva. Chave manual continua funcionando como alternativa.
- `store.providerProblem` — provedor conectado por OAuth deixa de exigir chave
  salva, então o botão **Buscar modelos** e o seletor passam a funcionar só com
  a conta conectada.
- Ao concluir a conexão, o catálogo é buscado automaticamente e entra no seletor
  (`listModels` com a credencial OAuth), sem pedir chave.
- OpenRouter: depois do connect, o app lê `/api/v1/key` (best effort) e mostra
  **uso e limite** da chave criada (`US$ 1,25 de US$ 10,00`), sem invalidar a
  conexão se a leitura falhar.
- Troca de conta: se outra conta autorizar no mesmo slot, o resultado traz
  `switchedFrom` e a UI avisa "Conta trocada: antes X, agora Y". O segredo
  anterior é substituído, nunca somado.

## Transporte (o elo adapter → main → provedor)

`src/main/transport.test.ts` — 4 testes com o transporte real
(`prepareUpstream`), sem rede:

- requisição com `source: 'oauth'` recebe `Authorization: Bearer` do conector e
  **não** usa a chave manual salva para o mesmo provedor;
- `source: 'key'` continua usando a chave manual;
- processo sem motor OAuth falha explícito em vez de cair na chave;
- origem diferente da emitida é recusada pelo conector.

Cabeçalhos perigosos do renderer (`cookie`, `origin`) continuam removidos antes
de sair — verificado no mesmo teste.

## Ajustes de idioma desta rodada

Três blocos que ainda estavam em inglês na tela de provedores foram traduzidos:
descrição do "Usar seu plano ChatGPT", nota sobre limites semanais e o estado
vazio da lista de modelos ("Nenhum modelo ainda."). O status "Connected. Found N
models." também virou português.

## OAUTH-04 · OpenRouter (o único com fluxo completo)

Documentação: <https://openrouter.ai/docs/guides/overview/auth/oauth> (PKCE,
`/auth` + `/api/v1/auth/keys`, sem client id).

Fluxo implementado:
1. `GET https://openrouter.ai/auth?callback_url=http://127.0.0.1:<porta>/oauth/callback&code_challenge=<S256>&code_challenge_method=S256&state=<32 bytes>`
2. Callback conferido por `state`; callback inválido falha na hora (não fica pendurado).
3. `POST https://openrouter.ai/api/v1/auth/keys` com `code`, `code_verifier`, `code_challenge_method`.
4. A chave devolvida é cifrada em `oauth.json` e presa a `https://openrouter.ai`.

Prova determinística (`src/main/oauth.test.ts`): verifica que o `code_challenge`
enviado é o SHA-256 do `code_verifier` usado na troca; que a credencial só sai
para a origem do conector; que `state` forjado e recusa do usuário são tratados;
que desconectar apaga o segredo.

**O que falta para PASS:** um login real em uma conta OpenRouter, um modelo na
lista e uma resposta pelo chat. Não foi feito porque não há conta autorizada
nesta sessão.

## OAUTH-01 · ChatGPT

Já existia no snapshot (`src/main/chatgpt.ts`: registro dinâmico de cliente,
PKCE, validação de ID token, refresh, revogação). Foi preservado sem alteração de
comportamento e continua coberto por `chatgpt.test.ts` (9 testes). O bloco OAuth
genérico não interfere nele: o ChatGPT tem seção própria.

**O que falta para PASS:** login real com conta elegível.

## OAUTH-02 · Google Cloud por ADC

Documentação: <https://docs.cloud.google.com/gemini/platform/models/start/gcp-auth?hl=pt-br>
(credencial de usuário via Application Default Credentials).

Implementado no mesmo motor, com uma variante `adc`:

1. lê `GOOGLE_APPLICATION_CREDENTIALS` ou o arquivo padrão do gcloud
   (`%APPDATA%\gcloud\application_default_credentials.json` no Windows);
2. exige `type: "authorized_user"` — `service_account` é recusado, porque não é
   uma conexão de conta;
3. renova o token em `https://oauth2.googleapis.com/token` com o
   `client_id`/`client_secret`/`refresh_token` que já estão no arquivo do
   usuário (o Parallax não empacota segredo nenhum);
4. prende o Bearer a `https://generativelanguage.googleapis.com`;
5. mostra o projeto (`quota_project_id`) como conta e a fonte de consumo.

O botão Conectar não abre navegador: ele valida a credencial e faz um refresh.
Sem arquivo, a UI mostra a instrução exata do gcloud — verificado no app
instalado (a mensagem vem do processo principal pelo IPC). Desconectar só
remove do Parallax; revogar o token do ADC quebraria o próprio gcloud.

**O que falta para PASS:** o usuário rodar `gcloud auth application-default login`,
habilitar a Gemini API no projeto e conectar.

## OAUTH-02/03/05/06/07 · bloqueios concretos

| ID | Dependência que falta | Onde o conector está |
|----|-----------------------|----------------------|
| 02 Google | nada a registrar: usa o ADC do usuário; falta `gcloud auth application-default login` + Gemini API habilitada | implementado (`flavour: 'adc'`), origem `generativelanguage.googleapis.com` |
| 03 Copilot | GitHub OAuth App registrado e prova de que o Copilot SDK roda sem ferramentas operacionais no debate | `defaultConnectors()`, desligado com motivo |
| 05 Hugging Face | app OAuth registrado e, se exigir secret, backend autorizado (secret não entra no Electron) | `defaultConnectors()`, escopo `inference-api` |
| 06 Qwen | integração de terceiro documentada; a franquia OAuth do Qwen Code terminou em 15/04/2026 | desligado; alternativa é QwenCloud/Model Studio ou OpenRouter com chave |
| 07 Anthropic | Linked billing em beta: organização elegível, termos aceitos, backend autorizado e aprovação do responsável de faturamento | desligado com motivo |

Nenhum desses foi "meio implementado": o conector existe, o app mostra o motivo e
o botão não abre o navegador. Sem client id, `signIn` devolve erro antes de tocar
a rede (teste: "conector sem client id fica bloqueado").

## Regressão do grupo

`src/renderer/src/lib/group9.test.ts` — 9 participantes, 2 rodadas, fixture
determinística. Verifica que:
- cada participante vê apenas as próprias 2 falas como `assistant`;
- as 16 falas dos outros chegam como `user` com `[Nome]:` — nenhuma das 18 se perde;
- o número de rodadas vem das configurações, não do número de participantes;
- `@handle` seleciona quem responde (e prefixo de 3+ letras atinge o grupo).

O motor, a ordem de turnos e os limites não foram alterados.

## OAUTH-07 — Claude via Claude Code oficial (separado do OAuth da Claude Platform)

O OAuth da Claude Platform continua **BLOCKED** (linked billing em beta, elegibilidade e backend).

A rota implementada é outra, permitida pelos termos: o Parallax executa o **binário do Claude Code
que já está instalado** e o usuário entra nele pelo fluxo oficial da Anthropic. O app não oferece login
do Claude.ai, não lê `~/.claude/.credentials.json` e não intermedeia token.

| Item | Estado |
|---|---|
| Ponte no main (`src/main/claude-code.ts`) | feito — detect do binário nativo, `auth status`, stream com `--tools ""`/`--strict-mcp-config`/`--no-session-persistence`, cwd temporário, cancelamento por árvore |
| Preset **Plano Claude** (fable/opus/sonnet/haiku, sem chave) | feito, entra por padrão |
| Card em Ajustes com versão, login e **fonte real** | feito — mostra `api_key`/`ANTHROPIC_API_KEY` quando for o caso |
| Proteção contra travamento | feito — watchdog de 240 s e mensagem específica para a precedência da chave |
| Isolamento do CLI | feito — `--safe-mode` (sem hooks, plugins ou CLAUDE.md do usuário), `--tools ""`, `--strict-mcp-config`, sem `--bare` |
| Smoke real (A4) | **PASS** no build cujo código é o de `e379127` (ver "Resultado da homologação" abaixo); o código da 0.4.4 difere apenas nas correções de redação, cobertas por testes |

Testes: `src/main/claude-code.test.ts` (12), `readiness` (5, inclui plano Claude sem chave).

### Resultado da homologação (14/12/2026)

O dono removeu as entradas de gateway do `~/.claude/settings.json` e concluiu o login oficial.
Estado lido do próprio CLI (sem dado de conta): `loggedIn: true`, `authMethod: claude.ai`,
`apiProvider: firstParty`, CLI 2.1.332.

| Verificação | Resultado |
|---|---|
| card em Ajustes | "Versão 2.1.332 · login ativo · fonte: **Assinatura Claude**" (`smoke-claude-card.txt` + `.png`) |
| resposta real no chat | **PASS** — Sonnet, "ok", **7,0 s** até o primeiro token, **7,1 s** no total, 4 tokens (`smoke-claude-chat.txt`) |
| CLI deslogado simulado (config isolado) | **PASS** — "O Claude Code não está logado…", provedor e modelo **não** mudaram (`smoke-claude-loggedout.txt`) |
| grupo misto, 1 rodada | **PASS** — Fable (assinatura, 5,2 s / 161 tokens) respondeu e o Demo falou em seguida citando o Fable (`smoke-claude-group.txt`) |
| Salvar .md | **PASS** — arquivo de 5.301 caracteres, 9 cabeçalhos, com as 8 seções do template (`smoke-d-plano.md`) |
| síntese da conversa | ver `docs/smoke-c4-sintese.md` e `docs/smoke-d-plano.md` |

Evidências: `parallax-build/smoke-claude-card.txt`, `smoke-claude-chat.txt`,
`smoke-claude-loggedout.txt`, `smoke-claude-group.txt`, `smoke-d-plano.md`
(+ prints `smoke-claude-*.png`). Todas recapturadas no build cujo código é o de `e379127`; os
commits posteriores só tocaram documentação.

Suíte no commit da release 0.4.4: **154 testes, 0 falhas, 0 pulados**; `typecheck` exit 0; `lint` (oxlint) 0 erros/0 avisos.

**Status: PASS** para "Claude via Claude Code oficial", separado do OAuth da Claude Platform.

## IAs pelas CLIs instaladas (branch `cli-providers`, 14/12/2026)

O OAuth do Google no Parallax continua dando 400 (Vertex desligada no projeto). A alternativa entregue: o Parallax
detecta sozinho as CLIs de IA do PC e roda cada uma com o login dela, sem shell, numa pasta temporária vazia, sem MCP
e sem chaves de outros provedores no ambiente. Ele não lê credencial de nenhuma CLI.

Critério para uma CLI ser usada: um turno sem interação pedindo para ler um **arquivo canário fora da pasta** não
pode devolver o conteúdo nem executar ferramenta. Evidência: `parallax-build\smoke-cli-agents.txt`.

| CLI | Versão testada | Flags | Canário | Situação |
|---|---|---|---|---|
| Gemini CLI | 0.71.1 | `-p "" -o stream-json --approval-mode plan --allowed-mcp-server-names <nenhum> -e none` | bloqueado ("Path not in workspace") | **PASS** |
| Qwen Code | 0.29.1 | `-p "" -o stream-json --approval-mode plan --safe-mode --max-tool-calls 0` | primeira chamada de ferramenta aborta | **PASS** |
| Codex CLI | 0.172.0 | `exec --json --sandbox read-only --ephemeral --ignore-user-config -` | shell bloqueado pela política | **PASS** |
| Cursor Agent | 2026.12.10 | `--mode plan` e `--mode ask` | **vazou o canário nos dois** | NÃO USADA |
| OpenCode | 1.19.6 | `--agent plan` | leitura externa recusada, mas carrega MCP/plugins do usuário | NÃO USADA |
| GitHub Copilot CLI | 1.0.121 | `--available-tools=` | sem ferramentas, mas a conversa só entra como argumento (visível a outros processos) | NÃO USADA |
| Grok CLI | 1.0.104 | `--permission-mode plan`, `--sandbox enabled` | leu o canário mesmo com sandbox | NÃO USADA |
| Kimi Code | 2.8.1 | — | não aceita plan com `-p` | NÃO USADA |
| Mistral Vibe / Cline / Aider / gh | — | — | sem modo comprovado / yolo / edita repositório / não é chat | NÃO USADAS |
| Ollama | 0.40.16 | API local `localhost:11434/v1` | — | adicionado automaticamente pelo preset |

## Google via Vertex — BLOCKED (continua)

A rota foi decidida (Vertex AI OpenAI-compatible), mas a API está **desligada** no projeto.
Prova em 14/12/2026, com o ADC do próprio dono:

```
POST https://aiplatform.googleapis.com/v1/projects/<projeto>/locations/global/endpoints/openapi/chat/completions
→ 403 PERMISSION_DENIED "Agent Platform API has not been used in project … or it is disabled"
→ details[0].reason = SERVICE_DISABLED
```

Enquanto isso, o endpoint Gemini OpenAI-compatible (`generativelanguage…/v1beta/openai`)
responde **400 INVALID_ARGUMENT** para token OAuth — ele é documentado para chave de API.
Por isso a conexão Google por ADC aparece "Conectado" mas o catálogo falha; a causa real
agora é exibida na mensagem (B1). Dependência: habilitar `aiplatform.googleapis.com` +
billing no projeto e então implementar B2/B3/B4.

## Smoke determinístico no app instalado (provedor simulado)

Não é homologação: é o fluxo real do produto com um provedor de mentira,
servido localmente por `scripts/mock-oauth-server.mjs` (IdP + API compatível com
OpenAI). O app foi aberto com um perfil descartável
(`PARALLAX_USER_DATA`) e três variáveis apontando para o servidor local; nada
disso existe num install normal.

O que foi executado no app instalado, clicando na interface:

1. Adicionar provedor → OpenRouter → **Conectar**
2. resultado: **"Conectado · 2 modelos"**, saldo **US$ 0,42 de US$ 20,00** (lido de `/api/v1/key`)
3. catálogo importado: **"2 de 2 modelos aparecem no seletor"** (Mock Fast, Mock Smart)
4. Nova conversa já abre com Mock Fast → mensagem enviada → resposta
   **"Olá do mock OAuth."** com métricas reais (13 ms até o primeiro token,
   238 ms no total, 5 tokens, 22 tok/s)
5. transporte: `http.start` com `source: 'oauth'` devolveu `head 200`, 6 chunks
   e `end` — a API só aceitava o Bearer emitido pelo fluxo

Isso prova o encadeamento inteiro (OAuth → cofre → catálogo → seletor → chat →
streaming). **Não** prova o OpenRouter real: o host era `127.0.0.1`. Para PASS,
o mesmo roteiro precisa rodar contra a conta do usuário.

### Conversa em grupo com o conector recém-criado

No mesmo perfil descartável, após conectar:

1. **Nova conversa em grupo** abriu com **Mock Fast + Mock Smart**, os dois
   vindos do provedor conectado por OAuth;
2. adicionei **Demo · Conciso** pelo botão "+" do grupo — três participantes,
   dois do conector novo e um provedor local sem OAuth;
3. a mensagem "Grupo misto com OAuth" gerou resposta dos dois modelos OAuth
   pelo adapter existente e, na sequência, a fala do participante demo.

Ordem de turnos, rodadas e o motor do debate não foram alterados: o teste usa
as mesmas funções (`groupTurns`) cobertas por `group9.test.ts`.

## Comandos usados

```
npm run typecheck                  # exit 0
node node_modules/vitest/vitest.mjs run   # 154 passed, 0 skipped
npx vitest run src/main/oauth.test.ts src/renderer/src/lib/group9.test.ts
npm run build && npx asar pack ... # instala em %LOCALAPPDATA%\Programs\Parallax
```

O `packaging.test.ts` constrói em `.cache/test-tmp` porque o binário do esbuild
não consegue gravar em `%TEMP%` nesta máquina (Acesso negado).

## Estado do push

`oauth-v1` foi publicada e integrada à `main` do fork na release 0.4.4 (tag `v0.4.4`).
