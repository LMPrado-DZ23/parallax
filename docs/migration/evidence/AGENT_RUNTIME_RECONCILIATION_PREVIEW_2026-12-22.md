# Prévia de reconciliação no painel Parallax — 2026-12-22

## Implementação

- O grant local do painel agora anuncia `mission_task_reconciliation_preview` e `mission_task_dlq_redrive_preview`, ambas rotas de leitura somente definidas pelo runtime.
- O grant recebe apenas o escopo `mission:reconcile` necessário às prévias. O allowlist não inclui as ações mutáveis `mission_task_reconciliation_open`, `mission_task_reconciliation_decide` ou ferramentas de redrive.
- O host confiável fornece ao runtime um principal local autenticado derivado do ID de grant **somente** para as duas prévias. Chamadas comuns de ferramenta não recebem `authenticated:true` nem `identity` por essa alteração. Isso autentica as prévias no limite do processo principal; **não identifica uma pessoa, não prova que houve aprovação humana e não estabelece auditor independente**.

## Verificações executadas

- `node --preserve-symlinks node_modules/vitest/vitest.mjs run src/main/agent-runtime-host.test.ts src/renderer/src/components/AgentRuntimePanel.test.ts` — **PASS**, 2 arquivos/11 testes, exit code 0.
- `npm run typecheck` — **PASS**, exit code 0.
- `npm run lint` — **PASS**, exit code 0.
- `npm run build` — **PASS**, exit code 0; typecheck, Vite (2.641 módulos) e bundles Electron foram construídos.
- `node --test test/mission-task-reconciliation.test.js test/mission-dlq-redrive.test.js` em `integrations/agents-runtime` — **PASS**, 56 testes aprovados, 0 falhas; inclui preview/open, CAS, autorização de aprovador, armazenamento filesystem e SQLite WAL. A suíte usa fixtures locais e não prova cliente MCP comercial nem missão em instalação do usuário.
- `rtk git diff --check` — **PASS**, exit code 0.

## Cobertura e limites

- O teste do host prova que ambas as prévias são listadas sob o grant, que chamadas válidas chegam aos handlers correspondentes, e que grant sem escopo e projeto não associado continuam negados.
- A resposta `mission_reconciliation_stale` usada nos ensaios refere-se a missões sem tentativa incerta/dead-letter; ela prova o despacho local aos handlers e a validação fail-closed do estado, não uma reconciliação positiva de ledger de produção.
- Os testes confirmam que `mission_task_reconciliation_open`, `mission_task_reconciliation_decide`, `mission_task_reconciliation_redrive` e `mission_task_dlq_redrive` não entram no catálogo do painel. Após as duas prévias com erro stale, `mission_list` permanece com a mesma única missão de checkpoint.
- Grant desconhecido já é negado em `agent-runtime-host.test.ts`; depois do `host.shutdown()`, a descoberta é vazia e chamadas são recusadas. Grants existem apenas na composição em memória do processo principal e são substituídos quando o usuário troca de workspace; não há um mecanismo independente de TTL ou persistência de grants nesta integração.
- Revisão separada dos trechos fornecidos aprovou condicionalmente o escopo após o principal ser limitado a essas duas ferramentas; o revisor não acessou o checkout e não executou testes. Não é revisão independente do diff nem homologação.
- As suítes do runtime `mission-task-reconciliation.test.js` e `mission-dlq-redrive.test.js` cobrem a lógica de domínio com fixtures, mas nenhuma ferramenta mutável de reconciliação foi exposta pelo painel nesta fatia.
- Nenhum provedor, missão real, sistema externo ou conta autenticada foi chamado. A identidade de modelo, a independência humana do auditor, a interface visual instalada e a integração via cliente MCP comercial permanecem `NOT_VERIFIED`.
- A matriz V4.1 não foi alterada: 132/132 registros continuam `NOT_VERIFIED`, portanto progresso formal **0/132 (0%)**. G00 continua aberto.

## Estado do checkout

- Branch `codex/v41-parallax-integration`; HEAD observado antes da edição `8d431417d46bc350cce8addaf9552b6593a90d49`.
- Há alterações anteriores na árvore de trabalho; todas foram preservadas. Sem commit, push, CI remoto ou publicação.

## Próximo passo

Reconciliar, por requisito V4.1, as superfícies públicas, embutidas e de produto. Para a família de reconciliação, projetar fluxo explícito de operador/aprovador com identidades distintas antes de expor mutações ou redrive; manter a prévia read-only disponível enquanto essa autoridade não existir.
