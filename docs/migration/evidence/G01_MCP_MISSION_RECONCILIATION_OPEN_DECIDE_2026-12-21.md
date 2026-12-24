# G01 — Reconciliação de tarefa de missão via MCP público

## Implementação local

O MCP público do Parallax agora expõe `mission_task_reconciliation_open` e `mission_task_reconciliation_decide`, além das prévias já existentes. Ambas recebem o `mission_id`; o processo Electron injeta o `project_id` do workspace atualmente selecionado. O bridge restringe as chaves, IDs, UUIDs, digests, sequência, motivo e tipo de evidência.

A abertura e a decisão recebem grants locais diferentes, escopos de escrita/reconciliação e identidades de runtime diferentes. O host do Electron mostra confirmação nativa antes da gravação. A decisão exposta aceita somente `confirmed_not_applied`; exige `resolves_action_id` e digest esperado. Conforme o runtime, esta decisão libera somente a reserva correspondente, mantendo a tarefa incerta, sem sucesso, desbloqueio de dependentes ou dispatch. O runtime trata digest como vínculo de metadados, não autenticidade da evidência.

`mission_task_reconciliation_redrive` continua sem exposição pública nesta fatia: o contrato do runtime permite nova chamada faturável. Nenhuma chamada a provedor foi feita.

## Evidência executada

- `npm run typecheck` — PASS, exit 0.
- `npx vitest run src/main/agent-runtime-host.test.ts src/mcp/server.test.ts src/mcp/runtime-bridge.test.ts src/main/dz23-mcp-runtime-bridge.test.ts` — PASS, 4 arquivos, 47 testes, exit 0.
- Em `integrations/agents-runtime`: `node --test test/mission-task-reconciliation.test.js` — PASS, 42 testes, exit 0; inclui filesystem e SQLite, CAS concorrente, ator aprovador diferente, falta de escopo, reserva correspondente e fail-closed.
- `npm run build` — PASS; typecheck, renderer Vite e bundles Electron concluídos.
- `git diff --check` — PASS, com avisos conhecidos de normalização CRLF/LF em arquivos alterados.

## Limites e status

Os testes exercitam MCP, bridge e runtime com fixtures locais. Não comprovam um cliente MCP externo real, Electron interativo, identidade de pessoas diferentes ou operação sobre uma reserva real. A confirmação nativa foi verificada por inspeção do fluxo/integração local, sem homologação manual de UI. Revisão independente não foi obtida: o serviço de subagentes recusou novo spawn com `agent thread limit reached`.

Esta evidência não altera estados da matriz V4.1. A matriz segue 132/132 `NOT_VERIFIED`; G00 permanece aberto. Não houve commit, push, publicação, deploy ou custo de provedor.
