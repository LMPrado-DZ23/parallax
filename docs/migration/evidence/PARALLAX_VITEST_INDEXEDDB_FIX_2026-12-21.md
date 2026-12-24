# Parallax Vitest IndexedDB fixture — 2026-12-21

## Estado

- Branch: `codex/v41-parallax-integration`
- HEAD: `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7` (a correção permanece local, sem commit).
- O checkout já continha numerosas alterações; elas foram preservadas.

## Falha reproduzida

`vitest.config.mts` usa `environment: 'node'`. O teste `src/renderer/src/store/cli-scan.test.ts` importava o store persistido sem substituir `idb-keyval`. O timer de 500 ms em `src/renderer/src/store/index.ts` acionava `idbSet`, que tentou acessar `indexedDB` indisponível no ambiente Node.

Comando antes da correção: `npm test -- --run src/renderer/src/store/cli-scan.test.ts` → FAIL; os quatro asserts passavam, mas uma exceção não tratada `ReferenceError: indexedDB is not defined` foi capturada pelo Vitest.

## Correção

O teste agora fornece mocks assíncronos de `get`, `set` e `del` do pacote `idb-keyval` antes de importar o store. Isso isola o teste de descoberta de CLIs da persistência IndexedDB, sem alterar a implementação de produção nem declarar a persistência testada por esta fixture.

Uma revisão independente read-only confirmou que a causa está na incompatibilidade entre o ambiente Node e a persistência real, recomendou o mock restrito ao teste e não alegou que a falha era preexistente. A reprodução e reteste foram feitos pelo executor.

## Verificação após a correção

- `npm test -- --run src/renderer/src/store/cli-scan.test.ts` → PASS, 1 arquivo, 4 testes, exit 0.
- `npm test` → PASS, 69 arquivos, 600 testes passaram, 1 ignorado, 0 erros, exit 0; duração 183.09 s. O aviso de `localStorage` indisponível em Node continua aparecendo, sem erro de teste.
- `npm run lint` → PASS, exit 0.
- `npm run typecheck` → PASS, exit 0 (tsconfig principal, Node e MCP).

## Limites

Esta correção e estes gates não verificam execução real das CLIs, persistência IndexedDB em navegador/Electron, a integração completa dos três projetos, nem requisitos da matriz V4.1. Contagem bruta da matriz segue 0/132; percentual oficial e ETA seguem `NOT_VERIFIED`.
