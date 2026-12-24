# INT-04 — cruzamento provisório dos catálogos CLI — 2026-12-20

## Estado

**PARCIAL / draft; não é promoção da matriz V4.1.** O `ID atômico vinculado` permanece `PENDENTE_G00`, pois a reconciliação integral da origem do requisito e os critérios atômicos ainda não foram aprovados.

## Critério canônico consultado

`outputs/PARALLAX_DZ23_MATRIZ_V4.1.csv`, linha cujo ID é `INT-04`, área `Melhoria`, título `Catálogo único de CLIs`; aceite: “Normalizar aliases, resolução de binário, recursos e versões sem fundir contas.”

## Evidência de código

1. `integrations/agents-runtime/src/cli-discovery-catalog.js` mantém um catálogo amplo de IDs, aliases, rótulos e categorias. Exemplos: `codex-cli` → `codex`, `gemini-cli` → `gemini`, `qwen-code` → `qwen`. `discoverCliExecutables` em `integrations/agents-runtime/src/cli-providers.js` resolve PATH e locais conhecidos de pacotes sem iniciar o executável. A projeção `cliDiscoverySummary` retorna basename e estados de resposta textual/execução, autenticação e verificação; não retorna versão.
2. `src/main/cli-agents.ts` define `CLI_DEFINITIONS` a partir da linha 370 e `CliAgents.inspectRaw` executa `--version`, extrai a versão e consulta `--help` quando há flags de segurança obrigatórias. O resultado da interface usa IDs distintos em exemplos como `codex`, `gemini` e `qwen`; esse catálogo também contém regras de assento, login, faturamento e elegibilidade que não existem no inventário MCP.
3. `src/shared/bridge.ts` mantém dois contratos: `CliAgentInfo` (inclui versão, usabilidade e login) e `Dz23CliInventoryEntry` (descoberta sanitizada, autenticação `not_checked`, task adapter indisponível e sem versão). São projeções de finalidades distintas, não uma fonte única comprovada.

## Testes observados

- `integrations/agents-runtime/test/cli-discovery.test.js`: testa aliases, detecção em PATH e caminhos npm conhecidos, não execução de fixtures e sanitização de caminho absoluto. Asserções existentes mantêm `agent_task_adapter=false`; não há teste de versão nesse catálogo.
- `src/main/cli-agents.test.ts`, bloco `describe('detecção')` e teste “scan marca instalada, usável e motivo”: fixture de processo responde a `--version` e `--help`; o teste verifica a versão `1.2.3` e elegibilidade. Há também testes de segurança da versão ligada ao hash do executável. Isso comprova a lógica da fixture, não todas as CLIs reais nem uma fonte catalogada única.
- A suíte completa no checkout ativo passou: `npm test -- --reporter=dot`, exit 0, 59 arquivos, 505 aprovados e 1 ignorado. O `node_modules` é junction compartilhado; esta evidência não é instalação limpa.

## Avaliação provisória

| Parte | Estado | Limite da prova |
|---|---|---|
| Aliases e descoberta ampla | Parcialmente coberto | O runtime descobre, mas a interface tem outra definição; equivalência de identidades não está garantida. |
| Resolução de executável | Parcialmente coberto | Os dois caminhos resolvem binários para suas próprias operações; não há projeção comum verificada para todos os consumidores. |
| Recursos/capacidade | Parcialmente coberto | O runtime distingue descoberta, resposta textual e execução; a interface distingue usabilidade de assento. Os conceitos não estão normalizados em um contrato único. |
| Versão | Parcialmente coberto | A interface inspeciona `--version`; o inventário MCP não a transporta. |
| Isolamento de conta | Parcialmente coberto | A interface informa forma de cobrança/login por definição; não foi provado que a unificação não conflita IDs, credenciais ou estados entre os catálogos. |

## Próxima fatia recomendada

Definir um registro-base compartilhado, compatível com os IDs persistidos já existentes, e adaptadores separados para as operações de interface e MCP. Primeiro produzir tabela explícita de equivalência (`canonical ID`, IDs legados, aliases, origem da versão, capacidade por consumidor, autenticação independente). Depois migrar um subconjunto sem alterar IDs gravados nem fundir contas; validar descobertas em fixtures Windows/POSIX, versões ausentes/saídas inválidas, binário trocado, limite de tempo, credenciais isoladas e schemas MCP/UI. Só ampliar o registro depois de regressão aprovada.

## Implementação incremental desta revisão

- `src/shared/cli-discovery-catalog.mjs` agora é o registro-base compartilhado e registra `desktop_id` para identidades que também têm CLI de assento na interface. IDs MCP/runtime legados permanecem os mesmos. `integrations/agents-runtime/src/cli-discovery-catalog.js` reexporta esse contrato para compatibilidade com o pacote runtime.
- `src/main/cli-agents.ts` mantém as definições de política/assento e deriva `binaries` do registro compartilhado. O módulo falha fechado na carga se uma definição de assento não tiver vínculo. Não copia estado de login, billing, credenciais ou elegibilidade para execução de missão.
- `src/main/cli-agents.test.ts` valida unicidade dos `desktop_id` e igualdade dos aliases entre definições de assento e catálogo. `integrations/agents-runtime/test/cli-discovery.test.js` também valida unicidade dos IDs de assento compartilhados.
- Verificações após a alteração de aliases e após a fonte compartilhada passar para `.mjs`: teste focado de assentos PASS (81 aprovados, 1 ignorado); teste de paridade do registro PASS; descoberta runtime PASS (3/3); suíte completa final PASS (59 arquivos, 506 aprovados, 1 ignorado); lint, typecheck, bundle MCP/smoke (39 ferramentas) e build PASS. O Junction compartilhado permanece; instalação limpa não provada.

## Limites

- Não executei CLIs durante este cruzamento.
- Não provei versão real de todas as CLIs, equivalência entre catálogos, nem comportamento de atualização/rollback de IDs.
- A parte de aliases/identidade entre catálogos foi alterada; a matriz canônica não foi alterada.
- Estado histórico antes do reteste abaixo: versões não eram parte do resultado do inventário MCP. Isso foi parcialmente corrigido no reteste de contrato; vendor, billing e metadados completos ainda não vêm de um único registro.
- Revisão independente não obtida: a ferramenta de spawn informou `agent thread limit reached`. A validação automatizada e revisão local não equivalem à revisão independente exigida para fechar o requisito.
- Branch de referência: `codex/v41-parallax-integration`; HEAD observado: `8d431417d46bc350cce8addaf9552b6593a90d49`.

## Reteste do contrato de versão MCP (2026-12-20)

- O catálogo compartilhado mantém IDs/aliases do runtime e vínculo `desktop_id` para os CLIs de assento correspondentes. `CliAgents.cachedSnapshot()` expõe somente uma cópia defensiva do último scan concluído; o handler `listCliInventory` não inicia scan nem processo. A projeção runtime associa versões reportadas pelo snapshot e expressa `not_checked`, `not_detected`, `not_reported` e `not_applicable` sem inferir autenticação ou capacidade de execução.
- Os próximos passos agora distinguem `desktop_cli_version_scan_required` (`not_checked`) de `check_cli_version_output` (`not_reported`). Quando ausente, permanece `install_cli_then_refresh`; demais estados seguem a verificação de adaptador textual/política. `agent_task_adapter` continua falso e `authentication_state` permanece `not_checked`.
- Testes: `node --test integrations/agents-runtime/test/cli-discovery.test.js integrations/agents-runtime/test/schema.test.js` PASS, 16/16; `npx vitest run src/main/cli-agents.test.ts src/main/dz23-mcp-runtime-bridge.test.ts src/main/dz23-mcp.test.ts --reporter=dot` PASS, 107 aprovados, 1 ignorado; `npx vitest run src/mcp/runtime-bridge.integration.test.ts --reporter=verbose` PASS, 1/1; `npm test -- --reporter=dot` PASS, 59 arquivos, 507 aprovados, 1 ignorado; `npm run typecheck`, `npm run lint`, `npm run check:agents-runtime-bundle` e `npm run build` PASS (exit 0). Bundle smoke lista 39 ferramentas; não iniciou missão.
- A primeira suíte completa antes da atualização da fixture teve 1 falha em `src/mcp/runtime-bridge.integration.test.ts` porque seu inventário sintético ainda usava o contrato anterior. Após atualizar a fixture e executar o teste isoladamente, ele passou; a suíte completa foi repetida sequencialmente e passou. Os avisos de ambiente de IndexedDB/credential store em testes renderer não impediram aprovação.
- Limite: nenhuma CLI real foi executada neste reteste e nenhuma versão real foi coletada. No runtime stdio isolado não há snapshot desktop, então versões aplicáveis ficam `not_checked`; versão reportada por fixtures prova apenas a transformação/validação do contrato. A matriz canônica continua sem promoção; `INT-04` permanece parcial e revisão independente permanece pendente.
- Checkout: `codex/v41-parallax-integration`, HEAD `8d431417d46bc350cce8addaf9552b6593a90d49`; mudanças locais não commitadas. Dependências vieram do junction compartilhado `C:\Users\lmpra\Documents\Codex\dyad\parallax-inventory\node_modules`; instalação limpa não foi verificada.

## Correção do vínculo de fonte de versão (2026-12-20)

- O teste adversarial de paridade revelou que `claude-code` tem identidade de provedor `desktop_id=claude-code`, mas não pertence ao scan genérico `CliAgents`; Claude usa `ClaudeCode.status()` separado. Tratar esse ID como se fosse atualizado pelo scan genérico produziria o próximo passo enganoso `desktop_cli_version_scan_required`.
- A entrada compartilhada agora registra explicitamente `version_source: unavailable` para Claude Code. O inventário preserva o `desktop_id` de identidade, informa `version_state=not_applicable`, mantém versão nula e não sugere uma varredura que não pode atualizá-la. Outros vínculos de desktop precisam corresponder a um `CLI_DEFINITIONS` conhecido; o teste de paridade falha quando surge vínculo órfão sem exceção explícita.
- Evidência após a correção: testes runtime de descoberta/schema PASS (16/16); testes Vitest afetados PASS (3 arquivos, 107 aprovados, 1 ignorado); suíte completa PASS (59 arquivos, 507 aprovados, 1 ignorado); typecheck, lint, bundle MCP/smoke e build PASS (exit 0). Smoke continuou com 39 ferramentas e sem iniciar missão.
- Continua não verificado: versão obtida pelo detector próprio de Claude Code e integração real de todas as CLIs. A ressalva é intencional; esta mudança evita atribuir ao scan genérico uma versão que ele não lê.
