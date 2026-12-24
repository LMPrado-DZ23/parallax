# G01 — Redrive de tarefas pelo MCP público

## Implementação local

O MCP público agora expõe `mission_task_reconciliation_redrive` e `mission_task_dlq_redrive`. Ambas passam por validação estrita de IDs, digests, geração, sequência, plano, nós, motivo e evidência. O Electron injeta o projeto atualmente selecionado.

A execução billable não passa pelo callable genérico do host. O método one-shot do processo principal aceita apenas esses dois nomes e requer grant contendo `mission:reconcile`, `mission:reconcile:redrive`, `mission:control`, `memory:write` e `delegate:execute`, limitado a um projeto. A composição Electron pede consentimento nativo antes da execução. Para reconciliação, o grant tem identidade distinta das grants de abertura e decisão; isso não comprova pessoas humanas distintas. O runtime mantém as verificações de decisão terminal / estado DLQ, fencing, CAS, ausência de lease externo e nova admissão de orçamento. Nenhuma chamada de provedor foi iniciada nesta sessão.

O diálogo avisa que o redrive pode gerar custo e que não há teto total finito verificado para o grafo. Os limites e reservas do runtime ainda são aplicados por chamada. Isso é uma capacidade local, não autorização para uma chamada efetuada aqui.

## Verificações executadas

- `npm run typecheck` — PASS, exit 0.
- `npx vitest run src/main/agent-runtime-host.test.ts src/mcp/server.test.ts src/mcp/runtime-bridge.test.ts src/main/dz23-mcp-runtime-bridge.test.ts` — PASS, 4 arquivos, 49 testes, exit 0.
- Em `integrations/agents-runtime`: `node --test test/mission-task-reconciliation.test.js test/mission-dlq-redrive.test.js` — PASS, 56 testes, exit 0. Usa stores e adaptadores locais/fixtures; não chama provedor real.
- `npm run build` e `git diff --check` — PASS (incluídos no fechamento do bloco).

## Limites e status

O teste de host redrive usa uma missão inexistente para provar que a rota one-shot alcança o runtime sem executar dispatch; a suíte runtime cobre as condições de redrive com fixtures. Não houve interação em Electron aberto, cliente MCP comercial ou chamada real a provedor. Assim, o consentimento nativo compilou, mas ainda não foi homologado visualmente. A matriz V4.1 não foi alterada e permanece 132/132 `NOT_VERIFIED`.
