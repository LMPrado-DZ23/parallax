# G00 — crosswalk estático das funções MCP DZ23 e Parallax

## Baseline observado

- Parallax checkout: branch `codex/v41-parallax-integration`, HEAD
  `8d431417d46bc350cce8addaf9552b6593a90d49`.
- Runtime DZ23 integrado: definições em `integrations/agents-runtime/src/tools.js`,
  handlers/policies em `integrations/agents-runtime/src/mcp.js` e
  `integrations/agents-runtime/src/tool-policy.js`.
- MCP público Parallax: `src/mcp/server.ts`, cliente local em
  `src/mcp/runtime-bridge.ts`, host e autorização em `src/main/agent-runtime-host.ts`
  e composição Electron em `src/main/index.ts`.
- Matriz canônica V4.1: 132 requisitos, todos `NOT_VERIFIED`. Este crosswalk não
  muda estados nem aprova G00/G01.

## Classificação atual da superfície DZ23

| Operação DZ23 | Correspondência Parallax MCP | Estado da comparação |
| --- | --- | --- |
| `list_models` | `list_models`; schemas, inventário e eligibility ainda exigem comparação de saída | PARCIAL |
| `provider_inventory` | `provider_inventory`; inventário adaptado, não igualdade de todos os campos | PARCIAL |
| `discover_models` | `discover_models`; contrato de provedor/refresh adaptado | PARCIAL |
| `health_check`, `verify_model` | Sem operação pública equivalente encontrada | AUSENTE |
| `project_init` | Workspace é escolhido no Desktop e `initializeProject` roda no processo principal; não existe ferramenta pública MCP com o contrato DZ23 | PARCIAL |
| `mission_status` | `mission_status` do Parallax lê o registro de missões Parallax; `mission_status_job` lê projeção de job DZ23. Journal/outputs completos DZ23 não são equivalentes demonstrados | PARCIAL |
| `mission_staged_proposals` e discard | `mission_staged_proposals`, `mission_staged_proposal_read` e `mission_staged_proposals_discard`; requerem sessão Desktop/workspace selecionado | IMPLEMENTAÇÃO LOCAL; integração real NOT_VERIFIED |
| `mission_cancel_local` | `mission_cancel` usa ações Parallax/runtime com regras e confirmação próprias | PARCIAL |
| `memory_checkpoint` | `memory_checkpoint` público, projeto injetado pelo workspace selecionado e escopo local `memory:write`; teste do host comprova persistência/releitura | IMPLEMENTAÇÃO LOCAL VERIFICADA; sessão Electron/MCP real NOT_VERIFIED |
| `delegate`, `consensus`, `swarm_run` | Não há operação pública 1:1 com cada contrato; `ask_models`, `group_discussion`, `mission_start_provider` e `mission_start_acp` não provam equivalência de execução, memória, retries, contexto e cobrança | PARCIAL/AUSENTE POR OPERAÇÃO |
| `mission_start` | Dividido entre `mission_start_provider` e `mission_start_acp`; os caminhos API/OAuth e ACP têm consentimento e credenciais separados | PARCIAL |
| `mission_claim`, `mission_release` | Mesmos nomes; projeto vem do workspace selecionado e escopos incluem `mission:lease` + `memory:write` | IMPLEMENTAÇÃO LOCAL VERIFICADA; sessão Electron/MCP real NOT_VERIFIED |
| `mission_task_reconciliation_preview/open/decide/redrive` | Preview, abertura e decisão `confirmed_not_applied` são públicos; redrive agora usa execução one-shot fora do callable genérico, grant terceiro de reconciliação/redrive, identidade autenticada e consentimento nativo antes do possível dispatch. Runtime verifica decisão terminal, fencing e nova admissão de orçamento | IMPLEMENTAÇÃO/TESTES LOCAIS; PESSOAS DISTINTAS, ELECTRON ABERTO E CLIENTE EXTERNO NOT_VERIFIED |
| `mission_task_dlq_redrive_preview/redrive` | Preview público e redrive one-shot com grant `delegate:execute`, projeto selecionado e confirmação nativa; runtime confere plano/attempts/ledger, estado dead-letter, CAS e nova admissão de orçamento | IMPLEMENTAÇÃO/TESTES LOCAIS; ELECTRON ABERTO/CLIENTE EXTERNO NOT_VERIFIED |
| `handoff_export` | Mesmo nome; usa runtime selecionado | PARCIAL |
| `memory_erase_preview/confirm` | MCP público com escopo do workspace selecionado, grants separados de prévia/confirmação, revalidação de blockers antes do diálogo nativo e segunda checagem transacional no runtime; prévia/backup/challenge cobertos por testes locais | IMPLEMENTAÇÃO LOCAL; UI ELECTRON/CLIENTE EXTERNO NOT_VERIFIED |
| `budget_reservations_list` | Novo tool público de leitura paginada; o processo principal injeta projeto selecionado e o host aplica escopo `memory:read` | IMPLEMENTAÇÃO LOCAL; integração real NOT_VERIFIED |
| `budget_system_reservations_list/reconcile/reconcile_decide` | O inventário usa grant `admin:inventory` restrito; `budget_system_reconcile` e `budget_system_reconcile_decide` agora são MCP públicos com grants distintos de abertura/aprovação, atores autenticados distintos exigidos pelo runtime e confirmação nativa antes da escrita | IMPLEMENTAÇÃO LOCAL; HOMOLOGAÇÃO ELETRON/CLIENTE EXTERNO NOT_VERIFIED |
| `playbook_get`, `routing_explain`, `cost_estimate`, `account_status`, `cli_inventory` | Mesmo nome público; saída e comportamento precisam de comparação de schema e execução | PARCIAL |
| `workspace_read/search/git_readonly` | Operações públicas equivalentes por função, com IDs/projeções e validações Parallax | PARCIAL |
| `patch_validate/patch_validate_approve` | Sem ferramenta pública correspondente | AUSENTE |

## Interpretação

“Ausente” significa que não encontrei uma operação pública correspondente na
superfície MCP atual; não significa que todo fluxo correspondente inexista na UI ou
no host interno. “Parcial” não é paridade: nomes semelhantes, adaptadores diferentes
ou testes unitários isolados não provam compatibilidade de schema, estado, erros,
autorização, eventos, cancelamento ou cobrança.

O serviço MCP Parallax também mantém operações próprias de conversa, comparação,
debate, OAuth e destinos. Elas precisam continuar preservadas no inventário dos três
produtos; não substituem automaticamente funções do runtime DZ23.

## Método e limites

- Comparação estática dos handlers e schemas em `integrations/agents-runtime/src/tools.js`
  e `mcp.js` com o registro de tools em `src/mcp/server.ts`, e autorização em
  `src/main/index.ts` e `src/main/agent-runtime-host.ts`.
- A lista do MCP Parallax também é exercitada em `src/mcp/server.test.ts`; as alterações
  staged foram verificadas pela suíte MCP/bridge focada e por testes de projeção.
- Ainda não há comparação automatizada dos JSON Schemas completos para todos os tools do
  runtime, nem transcrições reais por cliente, host Electron ou chamadas de provedor.
- O parecer DeepSeek/Qwen e a homologação por clientes MCP comerciais continuam
  pendentes; nenhuma revisão inexistente é simulada.
- Nenhum estado da matriz é alterado por este crosswalk. IDs e critérios V4.1 não foram
  adicionados, removidos ou enfraquecidos.

## Próximas lacunas de paridade

Priorizar por operação e risco: consenso/swarm e validação sandbox, mais revisão
independente do fluxo de redrive. Cada operação exige schema
compatível, projeto selecionado, negação fora de escopo, confirmação nativa quando
necessária, teste runtime/bridge e revisão independente. G01 e G00 continuam abertos.

## Atualização após implementação local de `memory_checkpoint` e previews

- Alterações observadas no checkout `8d431417d46bc350cce8addaf9552b6593a90d49`:
  `src/mcp/server.ts`, `src/mcp/runtime-bridge.ts`,
  `src/main/dz23-mcp-runtime-bridge.ts`, `src/main/index.ts` e respectivos testes.
- As seis ferramentas novas foram registradas no inventário acima. Isso atualiza
  somente o status da superfície local; não altera a matriz V4.1.
- Verificação após inclusão de reconciliação global: 46 testes em 4 arquivos,
  typecheck e build passaram; `git diff --check`
  passou. A integração Electron + cliente MCP externo continua NOT_VERIFIED.
- `budget_system_reservations_list` usa apenas o grant `system-budget-inventory`
  com `admin:inventory`; testes negativos confirmam que o grant do workspace não
  chama essa ferramenta e que o grant de inventário não lê reservas por projeto.
- `budget_system_reconcile` e `_decide` usam grants Electron separados e a janela
  nativa confirma cada gravação. Os fluxos do runtime exigem que o ator aprovador
  seja diferente do ator da abertura; identidade de grant não prova pessoas
  diferentes nem autenticidade da evidência externa.
- `mission_task_reconciliation_open` e `_decide` são expostos pelo MCP público com
  escopo do projeto selecionado, grants e identidades de runtime separados, e
  confirmação nativa antes de gravar. A decisão pública só aceita
  `confirmed_not_applied`; o teste do runtime cobre ator diferente e falha fechada.
  Os testes focados (47/47), a suíte direta do runtime (42/42), typecheck, build e
  `git diff --check` passaram. Redrive continua ausente; Electron interativo e
  cliente MCP externo não foram homologados.
