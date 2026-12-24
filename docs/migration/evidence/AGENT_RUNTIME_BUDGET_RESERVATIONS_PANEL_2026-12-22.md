# Consulta de reservas de orçamento no painel Parallax — 2026-12-22

## Implementação

- O grant local `workspace-review`, já vinculado a um único `projectId`, anuncia também `budget_reservations_list` no painel genérico do runtime.
- A ferramenta mantém o escopo runtime existente `memory:read` e o filtro pelo projeto autorizado. Nenhum endpoint de inventário global ou ação de reconciliação/settlement foi adicionado.

## Verificações

- `node --preserve-symlinks node_modules/vitest/vitest.mjs run src/main/agent-runtime-host.test.ts src/renderer/src/components/AgentRuntimePanel.test.ts` — **PASS**, 2 arquivos/11 testes, exit code 0. O host lista a ferramenta; consulta do projeto atribuído retorna a lista vazia esperada; projeto fora do grant e grant sem autorização são negados.
- `node --test test/mcp.test.js` em `integrations/agents-runtime` — **PASS**, 5 testes, 0 falhas, exit code 0. O teste da reserva de projeto cria uma reserva ativa sintética, lê `total=1` e `status=submitted` e confirma que a reserva continua persistida após a inspeção.
- `npm run typecheck` — **PASS**, exit code 0.
- `npm run lint` — **PASS**, exit code 0.
- `npm run build` — **PASS**, exit code 0; Vite transformou 2.641 módulos e os bundles Electron foram gerados.
- `rtk git diff --check` — **PASS**, exit code 0.

## Limites

- A reserva não foi criada por uma missão faturável; o teste do runtime usa uma entrada sintética. Nenhum provedor, CLI, OAuth ou conta real foi chamado.
- A verificação de host prova descoberta, escopo e projeto; a inspeção não foi testada em UI instalada nem em cliente MCP comercial.
- A matriz V4.1 não foi alterada: **0/132 verificados**, 132 `NOT_VERIFIED`; G00 continua aberto.

## Estado

- Parallax `codex/v41-parallax-integration`, HEAD observado `8d431417d46bc350cce8addaf9552b6593a90d49`, árvore dirty preservada.
- Sem commit, push, CI remoto, publicação ou chamada paga.
