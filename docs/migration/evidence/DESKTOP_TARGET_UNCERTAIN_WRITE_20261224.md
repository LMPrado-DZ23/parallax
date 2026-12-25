# Confirmação de alterações em destinos locais

O controlador MCP de destinos registra `unconfirmed` quando a escrita pode ter ocorrido, mas a resposta falha ou não confirma sucesso. Uma repetição do mesmo request ID reutiliza o resultado e evita nova escrita automática. O registro em memória permanece limitado ao processo atual.

EVIDENCE: `npm test -- --maxWorkers=1 src/main/dz23-mcp-desktop-target.test.ts src/mcp/runtime-bridge.integration.test.ts` | PASS | exit 0 | 13/13.

EVIDENCE: `npm run typecheck` e `npm run lint` | PASS | exit 0.

Os testes do controlador usam callbacks locais. Nenhum perfil real de Claude Code, Claude Desktop ou Codex foi alterado neste bloco. Não houve promoção de requisito na matriz.

O controlador agora copia os valores validados da requisição antes de iniciar a confirmação. Uma mutação posterior do objeto do chamador não altera o destino autorizado nem a identidade do recibo.

EVIDENCE: `npm test -- --maxWorkers=1 src/main/dz23-mcp-desktop-target.test.ts` | PASS | exit 0 | 13/13. Typecheck e lint também passaram.
