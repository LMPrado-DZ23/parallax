# G01 — MCP público de apagamento de memória

## Implementação local

O MCP público do Parallax agora oferece `memory_erase_preview` e `memory_erase_confirm` para memória do projeto selecionado, com escopo opcional de missão. O Electron injeta o projeto selecionado e usa grants separados: a prévia exige leitura + apagamento; a confirmação permite somente apagar no projeto autorizado.

A confirmação MCP faz uma nova prévia imediatamente antes de abrir o diálogo nativo. Se a prévia atual sinalizar job ativo, lease vivo ou estado ativo órfão, a chamada retorna bloqueada sem abrir confirmação nem apagar. Se estiver desimpedida, o diálogo apresenta o escopo e contagens; apenas a escolha explícita “Erase memory” envia o challenge original, de uso único e com expiração, ao runtime. O runtime volta a verificar atividade dentro das travas e reescreve backups automáticos configurados antes de apagar. A operação não altera arquivos do workspace. Backups manuais fora dos diretórios configurados continuam `NOT_VERIFIED`.

## Verificações executadas

- `npm run typecheck` — PASS, exit 0.
- `npx vitest run src/main/agent-runtime-host.test.ts src/mcp/server.test.ts src/mcp/runtime-bridge.test.ts src/main/dz23-mcp-runtime-bridge.test.ts` — PASS, 4 arquivos, 48 testes, exit 0. As confirmações usam mocks; nenhuma exclusão real foi chamada pelo MCP público.
- Em `integrations/agents-runtime`: `node --test test/memory-erase-tools.test.js test/memory-erase-filesystem.test.js test/memory-erasure-startup.test.js test/memory-erasure-snapshot.test.js test/memory-erasure-backups.test.js` — PASS, 27 testes, exit 0. Testam stores temporários, challenge de uso único, bloqueio de atividade, reescrita de backup e recuperação de falhas.
- `npm run build` — PASS; typecheck, renderer Vite e bundles Electron concluídos.
- `git diff --check` — PASS, com avisos de normalização CRLF/LF em arquivos existentes.

## Limites

O fluxo do diálogo nativo está implementado no processo Electron, mas não houve homologação manual com Electron aberto nem cliente MCP externo. Os testes de runtime operam em dados temporários e não comprovam comportamento do ambiente instalado do usuário. Nenhum dado real foi apagado. Não houve commit, push, publicação, deploy ou chamada paga.

Esta evidência não promove IDs da matriz V4.1. O estado continua 132/132 `NOT_VERIFIED`; G00 e homologação integrada permanecem abertos.

## Follow-up de integração Electron — 2026-12-21

- A auditoria do checkout em 2026-12-21 encontrou que a versão anterior da evidência cobria schemas/bridge e runtime, mas não comprovava composição do fluxo MCP na main Electron. O gap foi corrigido em `src/main/index.ts`: grants separados de prévia/confirmação, injeção do projeto selecionado, prévia atual antes do diálogo nativo, bloqueio antes do diálogo e confirmação final somente após escolha explícita.
- Após essa correção: `npm run typecheck` PASS; os quatro testes focados MCP/host/bridge PASS (48/48); `npm run build` PASS; `git diff --check` PASS. A suíte runtime de apagamento já registrada (27/27 em stores temporários) não foi alterada por essa correção.
- Isto comprova compilação e contrato local, não interação visual real no Electron nem cliente MCP externo. Nenhum dado real foi apagado. A matriz não foi alterada.
