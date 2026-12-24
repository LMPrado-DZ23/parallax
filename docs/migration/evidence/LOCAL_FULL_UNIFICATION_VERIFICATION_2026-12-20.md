# Regressão local consolidada da integração Parallax + DZ23 + AI Bridge

Data: 2026-12-20
Worktree: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`
Branch: `codex/v41-parallax-integration`
HEAD: `8d431417d46bc350cce8addaf9552b6593a90d49`

## Parallax

- `rtk npm run typecheck` — PASS, exit 0 (projetos app/node/MCP).
- `rtk npm run lint` — PASS, exit 0 (`oxlint src scripts`).
- `rtk npm test -- --run --maxWorkers=4 --reporter=dot` — PASS, exit 0, 62 arquivos, 532 aprovados, 1 ignorado. Houve avisos de IndexedDB/localStorage indisponíveis no ambiente de teste Node; nenhum teste falhou.
- `rtk npm run build` — PASS, exit 0; typecheck, Vite produção e empacotamento Electron local.

## Runtime DZ23 integrado

- `npm test -- --test-concurrency=4` em `integrations/agents-runtime` — PASS, exit 0, 1.023 aprovados, 30 ignorados, 0 falhas, 1.053 testes, duração reportada 560.993 s.
- Os 30 ignorados são condicionados pelo addon Windows Job Object não configurado/disponível no processo, incluindo cenários de lançamento/cancelamento/limpeza de CLIs. Não contam como prova de execução real nem como aprovação desses gates.
- `rtk npm run check:agents-runtime-bundle` — PASS, exit 0; bundle do runtime gerado e smoke confirmou verifier fail-closed, 39 ferramentas MCP, `mission_start` detectável e nenhuma missão despachada.

## AI Bridge

- `python -m pytest -q -p no:cacheprovider --basetemp C:\Users\lmpra\Documents\Codex\2026-12-09\pre\artifacts\provider-bridge-continuation-2026-12-20` em `integrations/provider-bridge` — PASS, exit 0, 279 aprovados em 26,83 s. O pytest reportou aviso de configuração futura do escopo de fixture async. Sem login nem chamadas a provedores reais.

## Limites de evidência

- As suítes usam mocks/fixtures onde os próprios testes assim definem; seus resultados não provam OAuth real, cobrança real, uso com modelos reais, identidade de CLI, UX visual, instalador executado ou CI remoto.
- O bundle smoke não despachou missão. Nenhum provedor externo ou CLI ACP foi invocado neste bloco.
- `git diff --check` — PASS, exit 0; avisos CRLF/LF preexistentes persistem.
- Nenhum pacote foi instalado; `node_modules` continua sendo uma junction compartilhada.
- Sem commit, push, publicação, deploy ou gasto externo.
- Matriz V4.1 permaneceu intocada: 132 IDs únicos, todos `NOT_VERIFIED`. Resultado: 0/132 verificados, 132 pendentes, 0%, `NOT_RELEASE_READY`.
- A suíte inteira melhora a evidência de regressão, mas não supre o crosswalk semântico e os artefatos específicos exigidos por cada critério da matriz.

## Roteamento adaptativo ACP em missões — 2026-12-21

- Integração local no processo principal/MCP/UI: seleção adaptativa de perfis executor/revisor, cálculo determinístico por complexidade/capacidade/custo declarado, consentimento nativo e revalidação do catálogo/rota antes do despacho; o binding persistido inclui hash da decisão. O fluxo manual existente continua suportado.
- `rtk npm test -- --run --maxWorkers=4 --reporter=dot` — PASS, exit 0, 63 arquivos, 542 aprovados, 1 ignorado. Foram observados avisos de IndexedDB/localStorage e keystore ausentes no ambiente Node dos testes; não houve falha de teste.
- `rtk npm run build` — PASS, exit 0; inclui typecheck app/node/MCP, bundle Vite e empacotamento Electron.
- `rtk npm run lint` — PASS, exit 0 (`oxlint src scripts`).
- `git diff --check` — PASS, exit 0; há avisos de normalização CRLF/LF.
- Limites: não foi executada missão ACP real nem autenticação de provedor. Identidade do modelo e custo são metadados declarados pelo operador; independência do revisor está marcada apenas como `declared_distinct_only`. Testes unitários e build não comprovam modelo/cobrança reais nem revisão independente.
- Branch `codex/v41-parallax-integration`, HEAD `8d431417d46bc350cce8addaf9552b6593a90d49`. Sem commit ou push. A matriz canônica não foi alterada e continua 0/132 verificados, 132 pendentes, `NOT_RELEASE_READY`.

## Canonicalização idempotente de candidatos ACP — 2026-12-21

- Ajustado `src/main/dz23-acp-adaptive-route.ts` para ordenar candidatos por `profileId` antes da política e da lista de exclusões. Isso remove dependência da ordem de entrada, que não integra a identidade da missão adaptativa.
- Regressão adicionada em `src/main/dz23-acp-adaptive-route.test.ts`: inverter a ordem do pool deve produzir decisão e exclusões idênticas.
- `rtk npm test -- --run --maxWorkers=4 src/main/dz23-acp-adaptive-route.test.ts src/main/dz23-acp-mission-request.test.ts src/main/dz23-acp-mission-bindings.test.ts src/main/dz23-acp-profile-routing.test.ts src/mcp/server.test.ts src/mcp/runtime-bridge.test.ts` — PASS, exit 0, 6 arquivos, 56 testes aprovados.
- `rtk npm run typecheck` — PASS, exit 0 (app, node e MCP).
- `git diff --check -- src/main/dz23-acp-adaptive-route.ts src/main/dz23-acp-adaptive-route.test.ts` — PASS, exit 0.
- Revisão independente da mudança atual — NOT_AVAILABLE: spawn rejeitado por limite de threads de agentes. Nenhuma revisão foi simulada. Requer revisão nova antes do gate independente.
- Sem execução ACP real, gasto, commit ou push. Matriz V4.1 inalterada: 0/132 verificados, 132 pendentes.
