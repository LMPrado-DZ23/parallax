# G00 — crosswalk estático dos três repositórios

Data: 2026-12-22  
Destino: Parallax, branch `codex/v41-parallax-integration`, HEAD `8d431417d46bc350cce8addaf9552b6593a90d49`, árvore de trabalho dirty.  
Matriz: `outputs/PARALLAX_DZ23_MATRIZ_V4.1.csv`, SHA-256 `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704`, 132 linhas, 36 colunas.

## Resultado

Foram comparadas estaticamente as três árvores congeladas com o destino local. Os crosswalks localizaram correspondências de módulos e pontos de entrada para áreas importantes. Nenhum dos três resultados constitui prova de paridade integral: arquivos, símbolos e testes existentes não demonstram por si sós semântica equivalente nem execução dos testes citados.

| Origem | SHA observado | Correspondências localizadas | Limite que mantém G00 aberto |
|---|---|---|---|
| Parallax | `531cbf335d30c52bcfa5a916e218dae119d68a97` | Chat/MCP, inferência/OAuth, CLI Claude, trust, servidor local, anexos e secure storage mantêm pontos de entrada amostrados no destino. Testes com nomes correspondentes estão presentes. | Amostra não exaustiva. Arquivos tocados no destino precisam de revisão de diff e comportamento. `transport.test.ts` não foi associado a uma implementação concreta neste crosswalk. Nenhum teste foi executado pelo crosswalk. |
| DZ23 Subagents | `57233db61b4317b9678e217c326d8f7db9fbdb5f` | Origem: `src/tools.js` / `src/mcp.js`; destino: `integrations/agents-runtime/src/tools.js` / `mcp.js`, mais a fachada `plugins/parallax/server/parallax-mcp.cjs`. Testes relevantes existem nos dois lados. | Não foi produzido inventário exaustivo de exportações e ferramentas, cotejo atual símbolo a símbolo ou comparação integral de schemas, autorização, cancelamento, erros, persistência, empacotamento e clientes. Nenhum teste foi executado pelo crosswalk. |
| AI Bridge | `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a` | Mapeados proxy/inferência, catálogo e modelos, OAuth, clientes desktop, UI, métricas/logs e launchers para módulos correspondentes em `integrations/provider-bridge` e hosts do Parallax. | Os 11 módulos Python comparáveis diferem da origem. Não houve comparação exaustiva de funções públicas, contratos, formatos persistidos e casos de falha, nem exercício de UI/clientes/contas reais pelo crosswalk. Inferência via Bridge e execução de CLI como agente são capacidades separadas. |

## Parallax — amostra de evidência estrutural

- Origem: `src/mcp/jobs.ts`, `src/mcp/server.ts`, `src/renderer/src/store/index.ts`, `src/renderer/src/lib/providers/index.ts`, `src/main/chatgpt.ts`, `src/main/backend.ts`, `src/main/oauth.ts`, `src/main/cli-agents.ts`, `src/main/claude-code.ts`, `src/main/trust.ts`, `src/server/local-server.ts`, `src/main/attachments.ts`, `src/main/seal.ts`.
- Destino: os mesmos caminhos existem; `src/mcp/server.ts` contém a fachada ampliada para runtime e ferramentas de missão. `src/main/cli-agents.ts` usa o catálogo compartilhado de descoberta e expõe `cachedSnapshot()`.
- A revisão local dos diffs mostrou alterações nestes arquivos selecionados: `src/main/cli-agents.ts`, `src/main/cli-agents.test.ts` e `src/mcp/server.ts`. A ausência de diff em um caminho selecionado é apenas ausência de alteração local aparente, não um teste de equivalência.
- Testes presentes identificados: `src/mcp/jobs.test.ts`, `src/mcp/server.test.ts`, `src/renderer/src/store/readiness.test.ts`, `src/main/chatgpt.test.ts`, `src/main/backend.test.ts`, `src/main/oauth.test.ts`, `src/main/cli-agents.test.ts`, `src/main/claude-code.test.ts`, `src/main/trust.test.ts`, `src/main/attachments.test.ts`, `src/main/seal.test.ts`, `src/server/local-server.test.ts`. O crosswalk não os executou.

## Requisitos e classificação

- **G00 — PARCIAL:** checkouts/SHA e árvore dirty identificados; inventário e paridade não reconciliados por completo.
- **G01 — NOT_VERIFIED:** correspondências de superfície MCP encontradas; negociação, schemas completos, erros, progresso e cancelamento não comparados de ponta a ponta.
- **U03 — NOT_VERIFIED:** existência de correspondências não prova equivalência por operação.
- **A01 — PARCIAL:** inventários amostrais registrados; inventários completos de funções e capacidades ainda faltam.
- **U07, A05, H14, DEST-01…DEST-04 — NOT_VERIFIED:** os crosswalks encontram áreas relacionadas, mas não comprovam comportamento completo, destino real suportado, versão instalada nem paridade.

IDs citados acima são referências para investigação. Nenhum deles é promovido por este documento.

## Próximas verificações G00

1. Extrair listas completas de ferramentas MCP, exportações e operações por superfície nos três SHAs de origem e na árvore de destino observada.
2. Ligar cada função pública e capacidade da UI a um símbolo/contrato do destino ou marcar `MISSING` / `NOT_VERIFIED`, incluindo versões, formatos persistidos e erros.
3. Para cada correspondência, comparar schemas e semântica, encontrar teste comportamental correspondente e executar as suítes aplicáveis no checkout correto.
4. Resolver funções sem equivalente por implementação aditiva ou registrar bloqueio de paridade; não remover o requisito nem aceitar presença de código como equivalência.
5. Obter a auditoria independente exigida e então reconciliar cada linha canônica da matriz com os critérios de aceite e evidências.

## Proveniência e limitações

Os três crosswalks foram leituras estáticas somente; não editaram arquivos nem executaram testes. Os SHA das origens são commits limpos congelados. O destino estava dirty e seus achados descrevem a árvore corrente, não um commit atribuível. Os testes listados precisam de execução reproduzível. Nenhum provedor externo foi chamado. Nenhum commit, push ou CI remoto foi realizado.

**Status G00: ABERTO. Progresso formal da matriz: 0/132 requisitos verificados (0%).**

## Rechecagem reproduzível da superfície MCP do DZ23 — 2026-12-22

### Evidência executada no destino

- Extração estática do snapshot DZ23: 28 nomes distintos `name` em `source-dz23-current/src/tools.js`.
- Extração estática do snapshot Parallax: 45 nomes `name` em `integrations/agents-runtime/src/tools.js`.
- A fachada testada de `src/mcp/server.ts` declara 27 chamadas estáticas `server.registerTool(...)`; essa contagem não inclui ferramentas registradas por outros caminhos.
- `src/mcp/server.test.ts` declara um conjunto esperado de **32** nomes para `client.listTools()`. A extração encontrou 32 nomes esperados.
- Comando executado na raiz do Parallax: `node --preserve-symlinks node_modules/vitest/vitest.mjs run src/mcp/server.test.ts` — **PASS**, 1 arquivo e 13 testes, exit code 0, Vitest 5.0.3. O teste compara a lista real retornada pelo servidor com os 32 nomes esperados.

### Diferença de nomes entre a superfície DZ23 de origem e a fachada Parallax testada

Pela comparação de nomes apenas, 17 das 28 ferramentas DZ23 constam na superfície Parallax esperada e 11 não constam:

`consensus`, `delegate`, `health_check`, `memory_checkpoint`, `mission_claim`, `mission_release`, `mission_start`, `patch_validate`, `project_init`, `swarm_run`, `verify_model`.

A fachada Parallax tem 15 nomes que não existem com o mesmo nome na origem DZ23: `acp_profiles`, `ask_models`, `cli_inventory`, `configure_keys`, `desktop_target_action`, `desktop_targets`, `get_results`, `group_discussion`, `list_projects`, `mission_start_acp`, `mission_start_provider`, `provider_catalog`, `provider_gateway_status`, `provider_oauth_begin`, `provider_oauth_cancel`.

Essa contagem não classifica equivalência nem ausência funcional. Em particular, `mission_start_provider` e `mission_start_acp` podem representar rotas separadas que cobrem parte do propósito de `mission_start`; ainda é necessário comparar schemas, executor, auditor, permissões, estado, custo, erros, cancelamento e recuperação. `health_check` e `verify_model` têm custo potencial e não podem ser exercitados neste objetivo sem autorização de gasto; a preservação da operação pode ser provada por testes locais determinísticos sem chamar provedores.

### Distinção entre a fachada Parallax e o runtime DZ23 empacotado

Uma revisão independente identificou que a diferença de nomes acima é especificamente a diferença com a **fachada MCP `parallax`**. O repositório também contém o MCP do runtime DZ23 em `integrations/agents-runtime/src/tools.js` / `src/mcp.js`. O conjunto da origem está contido pelo nome no runtime integrado observado (28 nomes da origem, 45 no runtime). Isso prova retenção declarativa dos nomes no runtime, não acesso pelo mesmo endpoint, mesma política de autorização, nem paridade de contrato/semântica.

Evidência local correlata:

- `electron-builder.yml` configura `dist/dz23-runtime` como recurso `dz23-runtime`; `package.json` tem os gates `build:agents-runtime`, `check:agents-runtime-bundle` e `dist:win` que constroem e validam o bundle antes da distribuição Windows.
- `src/main/dz23-mcp.ts` inicia um cliente MCP para o runtime e contém a rota local de `verify_model`. `src/main/dz23-mcp.test.ts` testa MCP stdio local e chama `memory_checkpoint` numa fixture SQLite; o teste de contrato também confirma o schema de `mission_start` no runtime real local sem admitir um job.
- O host Electron `createAgentRuntimeHost` expõe tools conforme grants; seu teste confirma que ferramentas pagas e execução genérica `delegate`/`mission_start` não ficam disponíveis a um grant de inventário. Inícios de missão pela fachada Parallax passam pelas rotas de consentimento próprias.
- A evidência local de bundle `G00_RUNTIME_BUNDLE_SMOKE_2026-12-22.md` registra 39 tools descobertas em configuração mínima, a partir de 45 definições de origem; seis ficam condicionadas a raízes de workspace, sandbox ou binding de controle local confiável. O smoke prova startup/listagem do bundle naquela configuração, não habilitação de todos os tools.

## Revalidação executada do bundle e da superfície Electron — 2026-12-22

- `npm run check:agents-runtime-bundle` — **PASS**, exit code 0. O comando executou `npm run build:agents-runtime` e `node scripts/smoke-agents-runtime-bundle.mjs`; a saída confirmou bundle criado, verifier falha de forma fechada, **39 ferramentas MCP listadas**, `mission_start` descobrível e nenhuma missão iniciada. Nenhum provedor foi chamado.
- SHA-256 do bundle local produzido em `dist/dz23-runtime/src/index.js`: `3541B7A0AD413116AEBE632718A5A63866BCBDC11E27D6631A0AC0B4B3D861C8`; tamanho 20.946.667 bytes. Esse é um artefato gerado de trabalho e não um instalador Electron homologado.
- `node --preserve-symlinks node_modules/vitest/vitest.mjs run src/main/agent-runtime-host.test.ts src/main/dz23-mcp.test.ts src/main/dz23-mcp-runtime-bridge.test.ts` — **PASS**, 3 arquivos/34 testes, exit code 0. As suítes cobrem grants do host, leitura/controlos de missão e bridge MCP; fixtures/testes locais não equivalem a uma missão real de produção.
- `node --preserve-symlinks node_modules/vitest/vitest.mjs run src/mcp/server.test.ts` — **PASS**, 1 arquivo/13 testes, exit code 0. A fachada Parallax lista o conjunto próprio de ferramentas testado, distinto do MCP filho DZ23.
- A UI `src/renderer/src/components/AgentRuntimePanel.tsx` permite chamar tools que o host anuncia em `listTools()`. A composição Electron fixa `AGENT_RUNTIME_TOOLS` e grants em `src/main/index.ts`; o teste `src/main/agent-runtime-host.test.ts` confirma que execução paga e `delegate` não entram no grant de inventário. `Dz23Missions.tsx` apresenta fluxos de missão Parallax. Portanto, bundling e teste do runtime filho não provam que todas as operações do runtime ficam expostas na superfície de produto; permanece necessário mapear por ferramenta o runtime MCP, IPC, UI e política de consentimento.
- A saída `rtk git diff --check` não apresentou whitespace errors; o comando encerrou com exit code 0. Branch/HEAD continuam `codex/v41-parallax-integration` / `8d431417d46bc350cce8addaf9552b6593a90d49`; o bundle gerado não alterou o inventário Git rastreado além da árvore dirty já existente.

**Conclusão atualizada:** retenção dos módulos MCP no bundle local = comprovada; acesso unificado e autorizado a todas as operações através da experiência Parallax = **NOT_VERIFIED**. O gate G00 continua aberto.

## Fatia local: checkpoint de memória no painel do runtime

### Mudança

- `src/main/index.ts` adiciona `memory_checkpoint` ao allowlist `AGENT_RUNTIME_TOOLS` do grant `workspace-review`. O grant existente associa um `projectId` e a raiz de workspace do processo principal, com o escopo `memory:write`.
- O painel `AgentRuntimePanel` já renderiza e envia ferramentas anunciadas por `host.listTools()`; assim, a ferramenta entra no fluxo genérico do painel quando as permissões do host a autorizam. Não foi criado um caminho genérico para ferramentas pagas.
- `src/main/agent-runtime-host.test.ts` cobre listagem para o grant autorizado, gravação e leitura de volta de ID/goal/summary/next_action/status, rejeição de outro projeto e rejeição de grant sem escrita.

### Verificação executada

- `node --preserve-symlinks node_modules/vitest/vitest.mjs run src/main/agent-runtime-host.test.ts src/renderer/src/components/AgentRuntimePanel.test.ts` — **PASS**, 2 arquivos/11 testes, exit code 0.
- `npm run typecheck` — **PASS**, exit code 0 (`tsc` renderer/main/MCP).
- `npm run lint` — **PASS**, exit code 0 (`oxlint src scripts`).
- `npm run build` — **PASS**, exit code 0: TypeScript, Vite com 2.641 módulos e bundles Electron main/server/preload.
- `rtk git diff --check` — **PASS**, exit code 0.
- Revisão estática independente desta fatia: nenhum achado de segurança; recomendou verificar mais campos no readback. A asserção foi ampliada a summary/next_action/status e a suíte de 11 testes passou novamente.

### Limites

Esta fatia torna `memory_checkpoint` acessível no painel Electron somente dentro do grant existente; não cria endpoint público MCP nem altera as outras dez ferramentas DZ23 sem correspondência no MCP principal. Não foram chamados provedores. Build e testes usam fixtures/ambiente local; não provam experiência visual instalada, paridade total ou os 132 critérios. A matriz canônica permanece com 132 linhas `NOT_VERIFIED`; percentual oficial não muda.

Portanto, **não é correto dizer que essas 11 funções foram removidas do runtime integrado**. A questão aberta é quais são preservadas e acessíveis como capacidades do produto Parallax, por quais superfícies e autorizações. `consensus`, `delegate`, `health_check`, `memory_checkpoint`, `mission_claim`, `mission_release`, `patch_validate`, `project_init`, `swarm_run` e `verify_model` constam no runtime integrado; vários não aparecem na ferramenta-list pública do plugin e alguns são bloqueados por grants genéricos. `mission_start` está presente no runtime e é consumido internamente, mas as rotas Parallax dividem a execução em contratos ACP e provider; equivalência completa ainda não foi estabelecida.

### Consequência

As diferenças de ferramenta-list passam a ser itens explícitos do crosswalk de contratos. Para cada operação, classificar: (a) equivalente demonstrada por outra superfície Parallax; (b) capacidade mantida apenas no MCP/runtime interno; (c) compatibilidade de contrato ainda necessária; ou (d) lacuna real. Este resultado **não altera** estados da matriz, porque o teste comprova os catálogos MCP e a comparação textual não comprova semântica equivalente nem acessibilidade integral da capacidade ao usuário.

## Revalidação read-only dos SHAs de origem — 2026-12-22

- `git ls-remote https://github.com/LMPrado-DZ23/parallax HEAD refs/heads/main` — exit 0; remoto `HEAD` e `main` = `531cbf335d30c52bcfa5a916e218dae119d68a97`.
- `git ls-remote https://github.com/LMPrado-DZ23/dz23-subagents-universal-mcp HEAD refs/heads/main` — exit 0; remoto `HEAD` e `main` = `57233db61b4317b9678e217c326d8f7db9fbdb5f`.
- `git ls-remote https://github.com/LMPrado-DZ23/ai-bridge HEAD refs/heads/main` — exit 0; remoto `HEAD` e `main` = `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a`.
- Cópias locais read-only em `work/source-parallax-main-clean`, `work/source-dz23-current` e `work/source-ai-bridge-current` correspondem a esses SHAs e cada uma apresentou `git status --porcelain` vazio.
- A confirmação fecha somente a incerteza de atualidade das três revisões-base neste instante. Não valida paridade funcional, não valida o destino dirty e não muda a matriz: G00 continua aberto, 132/132 `NOT_VERIFIED`.
- Operações foram consultas Git read-only; nenhum fetch, checkout, edição de origem, push ou chamada a provedor foi feito.

## Busca adicional da fonte auxiliar CLI-01–CLI-05 — 2026-12-22

- Busca de nomes e conteúdos por `DZ23_ADENDO_V3.1_DELEGACAO_REAL_ENTRE_CLIS`, `CLI-01…CLI-05` e SHA planejado `5fc913930cb81942740a7addf123c71de4775e7e72ab815b8235f35f4510634e` em `Documents\Codex`, `Documents`, `Downloads` e `.codex\attachments` não encontrou o artefato original. Os únicos hits de conteúdo foram os próprios documentos V4.1 e este registro de congelamento.
- O executável 7-Zip está instalado, mas os caminhos de anexos anteriores `Downloads\prompt master.7z` e `Downloads\dz23-subagents-universal-mcp-main.zip` não existem neste ambiente (`7z l` retornou “cannot find the file specified” para ambos). Não foi extraído nem alterado arquivo algum.
- `D:\IA-Workspace\Memoria-Compartilhada` continua ausente.
- Resultado: o hash planejado do adendo CLI não pode ser validado nem a fonte ser reconstruída com confiança. CLI-01–CLI-05 permanecem dependentes do artefato original. As demais trilhas continuam independentes e devem avançar com a matriz disponível.
