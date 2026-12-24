# Evidência — roteamento adaptativo em missões de provedores

Data: 2026-12-20
Repositório de trabalho: `LMPrado-DZ23/parallax`
Branch: `codex/v41-parallax-integration`
HEAD base: `8d431417d46bc350cce8addaf9552b6593a90d49`
Escopo: seleção adaptativa para missões de inferência via gateway de API/OAuth, com orçamento e alvos explicitamente consentidos. Não cobre roteamento de CLIs/ACP.

## Alterações locais desta fatia

- A UI oferece os modos manual e adaptativo e declara capacidades por tipo de tarefa e nível. Em adaptativo, executor e auditor são tarefas separadas, o auditor não pode usar o alvo do executor, e o runtime só escolhe entre alvos autorizados com capacidade correspondente.
- O consentimento valida declarações, limites de preço/orçamento e existência de candidatos de código e de pelo menos dois candidatos de revisão. Declaração do operador não é evidência de qualidade do modelo.
- O host constrói a lista de capacidades permitidas e remove configuração herdada de escalada fora do pool consentido; credenciais permanecem no gateway local.
- Alvos sem capacidade declarada podem permanecer na lista de alvos consentidos, mas não entram na elegibilidade adaptativa.
- `roadmap-420.test.js` tinha expectativa obsoleta de três sinais; foi ajustado para o contrato de sete sinais já implementado.

## Verificações executadas

- `rtk npm run typecheck` — PASS, exit code 0 (3 projetos TypeScript: app, node e MCP).
- `rtk npm run lint` — PASS, exit code 0 (`oxlint src scripts`).
- `rtk npm test -- --maxWorkers=4 src/main/dz23-mission-consent.test.ts src/main/dz23-runtime.test.ts` — PASS, 2 arquivos / 27 testes.
- Em `integrations/agents-runtime`: `node --test --test-concurrency=4 test/inference-routing-delegate.test.js test/mission-complexity-signals.test.js test/routing-complexity.test.js test/roadmap-420.test.js` — PASS, 66 testes.
- `git diff --check` — PASS, exit code 0; Git emitiu avisos de normalização CRLF/LF em arquivos preexistentes.

## Limites e estado

- Testes usam as dependências já presentes no checkout; `node_modules` é junction compartilhado. Não houve instalação de dependências.
- Nenhum provedor/API/CLI externo foi chamado. Nenhum custo, commit, push, publicação ou deploy.
- Os 132 requisitos da matriz continuam `NOT_VERIFIED`; esta fatia ainda não foi promovida a requisito verificado porque falta mapear IDs/critério e completar provas integradas e revisão exigida.
- CI remoto e build de distribuição não foram executados nesta fatia.
- G0 permanece aberto; estado global `NOT_RELEASE_READY`.

## Revalidação ampla do checkout de integração — 2026-12-20

- `rtk npm test -- --run --maxWorkers=4 --reporter=dot` → PASS, exit 0: 62 arquivos, 532 testes aprovados, 1 ignorado. A suíte em ambiente Node emitiu avisos de IndexedDB/localStorage indisponíveis nos testes de store; nenhum teste falhou. Isso não valida renderização Electron nem fluxo visual real.
- `rtk npm run build` → PASS, exit 0: typecheck dos projetos TS, build Vite e `scripts/build-electron.mjs`; artefatos de build locais ignorados pelo Git.
- `rtk npm run check:agents-runtime-bundle` → PASS, exit 0: bundle gerado; smoke confirmou verifier fail-closed, catálogo de 39 ferramentas MCP, descoberta de `mission_start` e zero missões despachadas.
- `git diff --check` → PASS, exit 0, com avisos de normalização de newline em arquivos locais preexistentes.
- Nenhuma execução de CLI ACP, chamada a provedor, instalação, commit, push ou publicação ocorreu nesta revalidação.
- Estas verificações ampliam a evidência de regressão local, mas não comprovam os critérios de integração real, UI executada, autoria/identidade de provedor, independência de modelo ou homologação exigidos por G00/ROUTE-01. Matriz V4.1 continua integralmente `NOT_VERIFIED`; progresso oficial permanece `0/132`.
