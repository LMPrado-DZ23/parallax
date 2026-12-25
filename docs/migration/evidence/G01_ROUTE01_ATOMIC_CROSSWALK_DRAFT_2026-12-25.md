# G01 / ROUTE-01 — reconciliação candidata

Estado DRAFT / NOT_VERIFIED. Nenhum vínculo abaixo foi aprovado como átomo canônico. Referência de trabalho `235afffe4a064b08ff5f170bc977a5ff03864e00`, branch `codex/v41-parallax-integration`, com alterações locais. Os resultados desta nota cobrem o worktree executado, não apenas o SHA base.

Fontes normativas `specs/v4.1/PARALLAX_DZ23_MATRIZ_V4.1.csv`, linhas G01 e ROUTE-01, `PARALLAX_DZ23_GOAL_MASTER_V4.1.txt`, `PARALLAX_V41_ADENDO_ROTEAMENTO_COMPLEXIDADE.txt`. Aliases G01 vêm do rascunho `evidence/g00-inputs/G00_ATOMS_G00_G02_U01_U06_DRAFT.md`. IDs locais R01-C são propostas desta nota, sem efeito no denominador.

## G01 — vínculos candidatos

| Alias V31:P:G01 | Resultado ou disposição proposta | Evidência / residual |
|---|---|---|
| 01 | Glossário compartilhado de entidades | Revisar equivalência dos termos nos contratos; inspeção pendente. |
| 02 | Revisão MCP declarada e negociável | `dz23-mcp-runtime-bridge.test.ts`; verificar revisão em cliente real. |
| 03 | Schemas de entrada e saída versionados | `original-tool-compatibility.test.ts`; cobertura por ferramenta pendente. |
| 04 | Erros JSON-RPC compatíveis | Mesmo arquivo de compatibilidade; confirmar casos por cliente. |
| 05 | Negociação e listagem/chamada MCP | `dz23-mcp-runtime-bridge.test.ts`; clientes externos pendentes. |
| 06 | Cancelamento e notificações conforme revisão | Subchecks separados propostos; mapear testes específicos de cada operação. |
| 07 | Condição de cobertura por três clientes reais | Gate de homologação, sem execução real nesta nota. |
| 08 | Condição Codex e Claude Code autorizados | Condicional à disponibilidade e autorização, registrar perfil. |
| 09 | Condição de cliente independente adicional | Evidência por cliente pendente. |
| 10 | Fixtures e smoke reais | Separar evidência de fixture de smoke real. |
| 11 | Matriz OS/runtime/arquitetura | Cobertura por perfil ainda incompleta. |
| 12 | stdout exclusivo de protocolo stdio | Propor teste de transporte com linhas válidas e diagnóstico em stderr. |
| 13 | Contrato e compatibilidade testados | Agregado dos resultados anteriores, sem dupla contagem. |
| 14 | Breaking changes versionadas | Comparação de versões e política de compatibilidade pendentes. |
| 15 | Clientes DZ23 utilizados | Inventário condicional por cliente efetivamente utilizado. |
| 16 | Outros clientes best effort | Condição de escopo, sem transformar em aprovação obrigatória universal. |

Cada número acima expande o alias completo `V31:P:G01:NN`. A relação com G01 é temática até revisão de ator, objeto, condição e resultado. Os testes citados são evidência parcial de contratos locais, incluindo fixtures, sem provar homologação de clientes.

## ROUTE-01 — propostas de resultados independentes

| Candidato | Resultado observável | Vínculo de evidência / residual |
|---|---|---|
| R01-C01 | Calcular score dos sete sinais e limites | `routing-complexity.test.js` passou; sinais do envelope real ainda incompletos. |
| R01-C02 | Sinal ausente ou inválido impede nível 1; risco truncado força nível 4 | Mesmo teste, casos de limites e risco; verificar origem confiável por adaptador. |
| R01-C03 | Excluir candidato incompatível, sem autenticação, autorização, disponibilidade ou preço válido | `routing-complexity.test.js`, `dz23-acp-profile-routing.test.ts`; verificação real de identidade pendente. |
| R01-C04 | Selecionar menor custo comparável e desempatar por ID ordinal | Mesmos testes; preço declarado localmente não é faturamento observado. |
| R01-C05 | Limitar escalada a uma tentativa após falha elegível sem efeito | `acp-mission-executor.test.js` possui fixture local; conferir resultado e cadeia durável por adaptador. |
| R01-C06 | Impedir nova tentativa com efeito incerto ou saldo esgotado | Fixture ACP para resultado incerto; cobertura de saldo por classe pendente. |
| R01-C07 | Separar executor e auditor com identidade distinta | `dz23-acp-adaptive-route.test.ts` e `dz23-acp-profile-routing.test.ts`; identidade declarada apenas. |
| R01-C08 | Isolar contexto e escopo do auditor | Evidência ponta a ponta por cliente pendente. |
| R01-C09 | Separar inferência API/OAuth de execução CLI e suas autoridades | Testes locais por classe e autorização a reconciliar. |
| R01-C10 | Explicar seleção, exclusões, custo e gatilho de escalada | `dz23-acp-adaptive-route.test.ts`; prova de apresentação e versões reais pendente. |

R01-C05/C06 citam testes existentes do executor como candidatos, sem execução nesta rodada. Separar condição, teste e requisito antes de aceitar splits ou equivalências. Falta revisão independente de cada resultado e cobertura completa do adendo.

## Execução local desta rodada

- `python -B scripts/inspect-v41-matrix.py docs/migration/specs/v4.1/PARALLAX_DZ23_MATRIZ_V4.1.csv` — exit 0, 132 IDs únicos, 132 NOT_VERIFIED, zero IDs atômicos vinculados; SHA-256 `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704`.
- `node integrations/agents-runtime/scripts/verify-g00-atomization-parity.mjs <outputs locais>` — exit 0, 823 IDs de origem, missing 0, unexpected 0, recommendation_mismatches 0, 4 schemas. Paridade estrutural apenas.
- `node node_modules/vitest/vitest.mjs run src/main/dz23-acp-adaptive-route.test.ts src/main/dz23-acp-profile-routing.test.ts src/main/dz23-mcp-runtime-bridge.test.ts src/mcp/original-tool-compatibility.test.ts --no-cache --maxWorkers=1` — exit 0, 4 arquivos, 53 testes passaram.
- Em `integrations/agents-runtime`, `node --test test/mission-complexity-signals.test.js test/routing-complexity.test.js` — exit 0, 16/16 passaram.

Nenhuma aprovação independente foi realizada nesta rodada. Não alterar a matriz, o denominador ou o progresso até revisar os vínculos e completar a evidência por perfil. G01 e ROUTE-01 permanecem NOT_VERIFIED.
