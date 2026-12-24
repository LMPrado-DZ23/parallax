# G01 — pré-visualizações de reconciliação via MCP

## Entrega

A fachada MCP pública do Parallax agora expõe duas operações somente leitura do
runtime DZ23: `mission_task_reconciliation_preview` e
`mission_task_dlq_redrive_preview`. As entradas seguem os contratos do runtime,
incluindo identidade da tentativa, geração, hash do plano e sequência esperada;
DLQ exige o DAG original. Nenhuma das operações altera estado ou inicia chamadas
a provedores.

O cliente MCP não seleciona o projeto. O processo principal injeta o workspace
atualmente selecionado, e a concessão do host limita as operações ao projeto
autorizado. O bridge rejeita argumentos desconhecidos e valida limites básicos;
o runtime continua responsável pela validação semântica e autorização final.

## Evidências

- `npx vitest run src/mcp/server.test.ts src/mcp/runtime-bridge.test.ts src/main/dz23-mcp-runtime-bridge.test.ts src/main/agent-runtime-host.test.ts`
  — PASS, 4 arquivos, 44 testes, 0 falhas, exit code 0.
- `npm run typecheck` — PASS, exit code 0.
- `npm run build` — PASS: typecheck, Vite renderer e bundles Electron main/preload,
  exit code 0.
- `git diff --check` — PASS, exit code 0; Git reportou avisos de normalização
  CRLF/LF em arquivos alterados preexistentes.

## Limites

Os testes usam o cliente MCP e bridge HTTP local com respostas controladas; ainda
não foi executada uma sessão com Electron aberto e cliente MCP externo contra um
projeto com tarefa real incerta ou tarefa em DLQ. Esta fatia não homologa a
reconciliação em produção e não conclui requisitos da matriz V4.1 por si só.

## Checkout

- Branch: `codex/v41-parallax-integration`
- SHA observado: `8d431417d46bc350cce8addaf9552b6593a90d49` (sem commit neste bloco)
- As alterações existentes do worktree foram preservadas.
