# G01 — tools MCP de missão e propostas staged

## Escopo

Expõe leases e ciclo de revisão/descarte das propostas staged do runtime DZ23 na
fachada MCP do Parallax. O projeto é injetado pelo processo principal a partir do
workspace selecionado; o cliente MCP não escolhe outro projeto. O host limita a
concessão por ferramentas, escopos e um único projeto autorizado. A lease coordena
harnesses e não é autenticação.

## Alterações

- Registradas as duas ferramentas e schemas no servidor MCP público.
- Atualizados os allowlists e validações do cliente e do servidor HTTP local.
- A concessão `workspace-review` recebeu `mission:lease`; o processo principal injeta
  o ID do workspace selecionado antes de despachar as chamadas ao host.
- Documentado que o token retornado é segredo operacional necessário ao chamador.
- Adicionados testes de anúncio/despacho MCP, validação HTTP e autorização por escopo
  e projeto no host.
- Adicionado manifesto staged sem conteúdo e leitura por arquivo/parte em Base64,
  mantendo cada saída abaixo do limite geral do bridge e vinculada ao digest.
- O descarte revalida o digest em runtime e exige confirmação nativa antes da mutação;
  o ator de auditoria é criado pelo host confiável.
- Exposta consulta paginada e somente leitura das reservas de orçamento do projeto
  selecionado; o cliente MCP não pode substituir o `project_id`.

## Evidências locais

- `npx vitest run src/main/dz23-mcp-staged-proposals.test.ts src/main/agent-runtime-host.test.ts src/main/dz23-mcp-runtime-bridge.test.ts src/mcp/runtime-bridge.test.ts src/mcp/server.test.ts`
  — PASS, 5 arquivos, 46 testes, 0 falhas, exit code 0.
- `node --test integrations/agents-runtime/test/mission-acp-dispatch.test.js`
  — PASS, 8 testes, 0 falhas, exit code 0; inclui digest, estado terminal, ator e replay do descarte.
- `npm run typecheck` — PASS, exit code 0.
- `npm run build` — PASS: typecheck, Vite renderer build e Electron main/preload bundles, exit code 0.
- `git diff --check` — PASS, exit code 0; o Git imprimiu avisos de normalização CRLF/LF
  em arquivos já alterados no worktree, sem erro de whitespace.
- Revisão independente somente leitura do diff atual — sem achado de segurança
  confirmado. O revisor não executou testes nem uma sessão MCP real; esta revisão não
  é homologação funcional. O agente confirmou o HEAD e os controles de projeto,
  confirmação nativa, digest, limites e validação de hashes/caminhos.

## Limites

Os testes MCP/HTTP usam callbacks controladas. O teste do host executa o runtime
local com armazenamento temporário para claim/release e leitura de manifestos, e
verifica rejeição de projeto não autorizado e concessão sem escopo. O teste de
runtime exercita descarte real sobre SQLite/memória local temporária. Ainda não foi
homologada uma sessão com Electron real e cliente MCP externo. Nenhum requisito da
matriz V4.1 é marcado como concluído por esta evidência isolada; G00 e a paridade
completa seguem abertos.

## Estado do checkout

- Branch: `codex/v41-parallax-integration`
- HEAD: `8d431417d46bc350cce8addaf9552b6593a90d49` (sem commit neste bloco)
- As alterações locais preexistentes foram preservadas.
