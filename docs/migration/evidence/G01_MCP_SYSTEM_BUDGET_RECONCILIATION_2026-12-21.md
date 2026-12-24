# G01 — Reconciliação do orçamento global via MCP

## Escopo implementado localmente

No checkout Parallax, branch `codex/v41-parallax-integration`, base observada `8d431417d46bc350cce8addaf9552b6593a90d49`, foram expostas as operações MCP `budget_system_reconcile` e `budget_system_reconcile_decide`.

A abertura registra uma revisão de tentativa potencialmente ambígua e não repete chamada ao provedor. A decisão aceita `confirmed_not_applied` sem uso, ou `confirmed_applied` somente com uso validado. Uma janela nativa do Electron pede confirmação antes de cada gravação. O runtime exige ator autenticado distinto entre abertura e aprovação. Grants Electron separados não provam que sejam pessoas diferentes; hashes de evidência também não comprovam autenticidade da fonte.

Os grants não recebem IDs de projeto nem raízes de workspace. A decisão que confirma aplicação pode alterar contabilização local/liberar reserva; não foi executada contra reserva real neste bloco.

## Verificações locais

- `npx vitest run src/mcp/server.test.ts src/mcp/runtime-bridge.test.ts src/main/dz23-mcp-runtime-bridge.test.ts src/main/agent-runtime-host.test.ts` — PASS, 4 arquivos, 46 testes.
- `npm run typecheck` — PASS.
- `npm run build` — PASS (typecheck, renderer Vite e bundles Electron).
- `git diff --check` — PASS; relatou avisos de normalização CRLF/LF em arquivos existentes.
- `npm run check:goal-sources` em `integrations/agents-runtime` — PASS, `checked=3 mismatches=0`.

## Limites da evidência

Testes locais de servidor, bridge e host não comprovam interação com aplicativo Electron aberto, cliente MCP de terceiros, identidade humana separada nem efeito correto sobre reserva real. Essas verificações permanecem `NOT_VERIFIED`. Não houve chamada paga nem chamada a provedor. A revisão independente DeepSeek/Qwen continua pendente; não foi simulada.

Este artefato não promove IDs na matriz canônica V4.1. A matriz permanece 132/132 `NOT_VERIFIED`; G00 e homologação integrada continuam abertos.
