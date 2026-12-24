# G01 — inventário global de reservas via MCP

## Entrega

A fachada MCP do Parallax agora oferece `budget_system_reservations_list`, uma
consulta paginada e somente leitura das reservas não liquidadas de chamadas de
sistema. O retorno segue o schema do runtime e pode conter provedor/modelo,
custo reservado, estado de tentativa e digests/identidade opaca de auditoria;
não contém credenciais, prompts nem corpos enviados ao provedor.

O Electron cria o grant separado `system-budget-inventory`, limitado a
`admin:inventory`, sem projetos/workspaces e com allowlist de uma ferramenta.
O grant regular do workspace não recebe `admin:inventory`; o grant de inventário
não pode consultar reservas por projeto. A ferramenta não chama provedores nem
liquida/libera reservas.

## Evidências

- `npx vitest run src/mcp/server.test.ts src/mcp/runtime-bridge.test.ts src/main/dz23-mcp-runtime-bridge.test.ts src/main/agent-runtime-host.test.ts`
  — PASS, 4 arquivos, 45 testes, 0 falhas, exit code 0.
- `npm run typecheck` — PASS, exit code 0.
- `npm run build` — PASS: typecheck, Vite renderer e bundles Electron main/preload,
  exit code 0.
- `node --test test/mcp.test.js test/http-security.test.js test/system-provider-attempts.test.js`
  em `integrations/agents-runtime` — PASS, 37 testes, 0 falhas, exit code 0;
  inclui autorização `admin:inventory`, leitura somente leitura, integridade
  dos eventos e reconciliações terminais nos dois adaptadores de armazenamento.
- `git diff --check` — PASS, exit code 0; Git reportou avisos de normalização
  CRLF/LF em arquivos alterados preexistentes.

## Limites

Os testes MCP/HTTP usam fixtures controladas; o teste do host exercita armazenamento
local temporário e políticas reais de grant. Ainda não foi homologada uma sessão
Electron com cliente MCP externo nem inventário com reserva real. Reconciliação
global (`budget_system_reconcile` e `budget_system_reconcile_decide`) permanece
fora desta fatia e não foi exposta.

## Checkout

- Branch: `codex/v41-parallax-integration`
- SHA base: `8d431417d46bc350cce8addaf9552b6593a90d49` (sem commit neste bloco)
- Sem push, publicação ou chamada de provedor.
