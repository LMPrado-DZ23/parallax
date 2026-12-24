# Verificação focal de contratos MCP/ACP — 2026-12-19

- Checkout sob teste: `work/parallax-unification`, branch `codex/v41-parallax-integration`, SHA `8d431417d46bc350cce8addaf9552b6593a90d49`.
- Comando: `node_modules/.bin/vitest run src/mcp/server.test.ts src/mcp/runtime-bridge.test.ts src/mcp/runtime-bridge.integration.test.ts`.
- Resultado: **PASS**, 3 arquivos / 15 testes; Vitest reportou duração 19.87s. Os testes leem o código-fonte deste checkout; runner/dependências Node resolvem do `node_modules` compartilhado já instalado no ambiente.
- Escopo coberto: contratos do servidor MCP Parallax, bridge MCP para runtime DZ23 e integração focal desse bridge. Nenhum processo de agente foi despachado por provedor externo nesta verificação.
- Limite: parcial para G01. Não cobre todos os clientes e CLIs listados no GOAL, todas as versões de schema, negociação entre clientes reais, UX/progresso/cancelamento ponta a ponta nem compatibilidade de instalações. G01 permanece `NOT_VERIFIED`.
- Sem edição da matriz canônica, commit, push, chamada paga ou alteração do app instalado.
