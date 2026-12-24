# G01 — checkpoint de memória DZ23 via MCP

## Entrega

O Parallax MCP expõe `memory_checkpoint` para persistir um handoff local limitado
na memória da missão selecionada. A ferramenta aceita resumo, objetivo, próxima
ação, status, listas de tarefas/decisões/evidências, testes e modo de merge,
seguindo os limites do contrato do runtime. Não chama provedores.

O cliente MCP fornece `mission_id`, mas o projeto é sempre injetado no processo
principal a partir do workspace selecionado. O token de lease opcional preserva
o fencing de uma missão reivindicada. O host exige a concessão local e o
escopo `memory:write`; o teste do host confirma persistência e leitura subsequente
do checkpoint, além de rejeitar projeto fora da concessão.

## Evidências

- `npx vitest run src/mcp/server.test.ts src/mcp/runtime-bridge.test.ts src/main/dz23-mcp-runtime-bridge.test.ts src/main/agent-runtime-host.test.ts`
  — PASS, 4 arquivos, 45 testes, 0 falhas, exit code 0.
- `npm run typecheck` — PASS, exit code 0.
- `npm run build` — PASS: typecheck, Vite renderer e bundles Electron main/preload,
  exit code 0.
- `git diff --check` — PASS, exit code 0; Git reportou avisos de normalização
  CRLF/LF em arquivos alterados preexistentes.

## Limites

O cliente MCP e o servidor HTTP foram exercitados com fixtures locais. O host
runtime local testa persistência real em armazenamento temporário. Ainda não foi
testado em sessão Electron aberta com cliente externo nem homologado em artefato
instalado. A matriz V4.1 não é promovida por esta evidência isolada.

## Checkout

- Branch: `codex/v41-parallax-integration`
- SHA base observado: `8d431417d46bc350cce8addaf9552b6593a90d49` (sem commit neste bloco)
- Worktree preservado; sem commit ou push.
