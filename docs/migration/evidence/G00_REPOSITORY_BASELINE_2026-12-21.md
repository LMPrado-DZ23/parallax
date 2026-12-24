# G00 — repository baseline and frozen source references

Observation method: local Git checkouts plus read-only `git ls-remote` checks of each repository's `refs/heads/main`. No checkout, reset, fetch, commit, push or remote mutation was performed during this observation.

## Repository identities and revisions

| Role | Checkout | Origin | Local branch | Local HEAD | Local tree | Working tree | Remote main |
|---|---|---|---|---|---|---|---|
| Destination | `work/parallax-unification` | `LMPrado-DZ23/parallax` | `codex/v41-parallax-integration` | `8d431417d46bc350cce8addaf9552b6593a90d49` | `09a7d841c25fba2c718251d00da3daaffabffbf4` | Dirty; 255 porcelain entries; branch reports ahead 41 of `origin/main` | `531cbf335d30c52bcfa5a916e218dae119d68a97` |
| Clean destination reference | `work/source-parallax-main-clean` | `LMPrado-DZ23/parallax` | detached HEAD | `531cbf335d30c52bcfa5a916e218dae119d68a97` | `80e56f7e6a0f3908b5be872d98eceedb1f77e2fa` | Clean | `531cbf335d30c52bcfa5a916e218dae119d68a97` |
| DZ23 source | `work/source-dz23-current` | `LMPrado-DZ23/dz23-subagents-universal-mcp` | `main` | `57233db61b4317b9678e217c326d8f7db9fbdb5f` | `e57af3118057abea5895ce2ba11c075d3fc31009` | Clean | `57233db61b4317b9678e217c326d8f7db9fbdb5f` |
| AI Bridge source | `work/source-ai-bridge-current` | `LMPrado-DZ23/ai-bridge` | `main` | `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a` | `7bb64cbe8cd5fc94992ae0b141ad96cf35c10216` | Clean | `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a` |

## Evidence

- `git -C <checkout> rev-parse --show-toplevel`, `remote get-url origin`, `branch --show-current`, `rev-parse HEAD`, `show -s --format=%T HEAD`, `status --porcelain` and `status --short --branch` were run for all four checkouts.
- `git ls-remote <repository> refs/heads/main` was run for all three repositories. Exit code 0; each clean source checkout matches its observed remote `main` head. The destination work branch is based on an older `main` and retains its own existing commits and dirty changes.
- No file contents, credentials or private diffs were sent to an external reviewer. The independent DeepSeek and Qwen plan/GOAL reviews remain pending; the multi-agent spawn tool reported `agent thread limit reached` during this session.

## G00 status and limits

This freezes repository identities and Git revisions for the next comparison pass. It does not complete G00: full source-to-destination function inventories, source test/build baselines, prior local work reconciliation, canonical matrix reconciliation, native/installed artifact inventory, and independent plan/GOAL reviews remain outstanding. No matrix row is promoted and no requirement progress is claimed from this baseline alone. Preserve the 255-entry destination worktree; do not replace it with the clean reference checkout.

## Source test baselines

| Source | Command and environment | Result |
|---|---|---|
| DZ23 Subagents | `npm test`, inherited process environment | FAIL, 292 passed / 1 failed. `test/advanced.test.js` expected its fixture alias to win, but an inherited provider variable took precedence. No credential value was printed or added to evidence. |
| DZ23 Subagents | `Remove-Item Env:TOGETHER_API_KEY -ErrorAction SilentlyContinue; npm test` (only the test process environment) | PASS, 293 passed / 0 failed, exit 0. No provider calls were made. This isolates the prior failure to ambient test configuration, not a source code change. |
| AI Bridge | `python -m pytest -q` | All tests completed, but process exit 1 during Pytest temporary-directory cleanup with Windows `PermissionError` under the shared default temp path. |
| AI Bridge | `python -m pytest -q --basetemp C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\pytest-ai-bridge-g00-repeat-20261221` | PASS, 227 passed, exit 0, 9.04 seconds. |
| Clean Parallax reference | `npm test -- --maxWorkers=3` | NOT_RUN: exit 1 because `vitest` is absent from the clean checkout's PATH (no `node_modules` dependency install was performed). |

These are test baselines only; they do not prove cross-repository feature parity. The clean Parallax baseline is still missing, as are source builds and full function/test inventories.

## Follow-up — worktree revalidation after DAG editor slice

- Rechecked the destination worktree after the local provider mission DAG editor, pure plan builder and tests were added. Branch is still `codex/v41-parallax-integration` at `8d431417d46bc350cce8addaf9552b6593a90d49`; `git status --porcelain=v1` now returns 266 entries. The earlier table's 255 entries is a historical count from the initial baseline, not the current count.
- `git diff --check` exits 0, with line-ending normalization warnings in pre-existing dirty files. No dirty entry was reset, staged by this follow-up or committed.
- Latest local verification: `npm test -- --maxWorkers=3` PASS (67 files, 573 passed, 1 skipped); `npm run build` PASS; targeted provider plan/consent tests PASS (18/18); focused Oxlint PASS.
- The task review subagent request returned `agent thread limit reached`. Independent review is still pending, not simulated.
- The canonical V4.1 matrix remains at 132 rows and all 132 states remain `NOT_VERIFIED`. G00 is still incomplete: source inventories and semantic parity, native/installed artifact reconciliation, full cross-client checks and required independent review have not been proven.

## Follow-up — clean Parallax test and build baseline (2026-12-21)

- The original clean reference at `work/source-parallax-main-clean` was not modified. Its `package-lock.json` SHA-256 and the destination lock SHA-256 are identical: `174DB87E43EC1D4187C43082C38BA81E17E738ABE5A68CD376F1AA1D4E84782B`.
- Created a disposable source archive copy from clean reference SHA `531cbf335d30c52bcfa5a916e218dae119d68a97` at `work/parallax-g00-source-test-baf8ededbe5e48e9b9a651f471ab676b` and linked its `node_modules` to the already installed `dyad/parallax-inventory/node_modules`; no dependency install or network provider request occurred. The test-only `TOGETHER_API_KEY` environment variable was removed for the test process and restored afterward.
- In that copy, `npm test -- --maxWorkers=3`: PASS, 25 files; 259 passed, 1 skipped (260 total), exit 0, duration 43.13 s.
- In the same copy, `npm run build`: PASS, exit 0; included all TypeScript typechecks, production Vite renderer build, and Electron main/server/preload bundles.
- A first test command was issued from the parent directory and failed before collection with npm `ENOENT` for `work/package.json`; it was rerun from the correct disposable copy and the result above is the valid baseline.
- This closes the missing clean Parallax test/build baseline under the exact source lockfile and the existing installed dependency tree. It does not establish byte-for-byte package installation equivalence, runtime provider/CLI behavior, or feature parity. The clean source checkout remains at zero porcelain entries; the temporary copy is separate.

## Revalidação atual do G00 (2026-12-21, apêndice)

- Destino rechecado: branch `codex/v41-parallax-integration`, SHA `8d431417d46bc350cce8addaf9552b6593a90d49`, 269 entradas porcelain. Sem commit, push ou descarte.
- Revalidações independentes read-only dos snapshots limpos produziram inventários de Parallax, DZ23 e AI Bridge; os relatórios são resumos por famílias, não ledger atômico. Os três agentes não editaram nem executaram testes; o revisor AI Bridge foi explícito em deixar IDs NOT_VERIFIED por não confirmar mapeamento exato.
- A suíte da fonte DZ23 limpa, em execução com ambiente herdado, falhou em 1/293 porque `TOGETHER_API_KEY` já presente no processo prevaleceu sobre o alias da fixture. O runner exibiu a credencial na mensagem de asserção. O valor foi omitido de todos os documentos. O proprietário foi avisado para rotacionar a chave.
- O checkout local de DZ23 com alterações em `test/advanced.test.js`, `test/memory-io.test.js` e `PUBLIC_FILES.json` passou `npm test`: 292 pass, 0 fail, 1 skip (293 total). `npm run check`: 101 JavaScript verificados, 0 problemas; `npm run check:public`: PASS (150 tracked, 149 listados); `npm run check:release`: PASS (149 arquivos; sem padrões correspondentes de segredo). O código do runtime não foi alterado naquele checkout.
- A fonte limpa DZ23 passou `npm run check`, `check:public` e `check:release` também. O teste fonte em processo isolado, com as variáveis de credencial relevantes removidas e restauradas, já consta no histórico como 293 pass; esta execução sem isolamento reproduziu a contaminação ambiental.
- Matriz canônica: 132 linhas e IDs únicos, 0 `VERIFIED`, 128 vínculos `PENDENTE_G00` e 4 linhas com referência não vazia; o denominador atômico e a cobertura de cada uma dessas quatro linhas também não estão aprovados. Nenhuma linha promovida.
- Estes resultados não fecham G00: falta ligar critérios/IDs às funções, interfaces, testes executados e contextos de homologação completos; comparar artefatos/nativos e fechar os pareceres independentes DeepSeek/Qwen do Plano/GOAL.

## Reexecução AI Bridge de origem (2026-12-21)

- No checkout limpo `work/source-ai-bridge-current`, branch `main`, SHA `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a`: `python -m pytest -q --basetemp <diretório temporário exclusivo> -p no:cacheprovider` — PASS, 227 testes, exit 0, 11,22 s. O pytest emitiu warning de configuração futura de escopo do `pytest-asyncio`; não falhou.
- A execução foi local e com fixtures/testes do repositório. Não prova OAuth, inferência ou chamadas de API reais, nem paridade no Parallax. Nenhum gasto externo foi realizado.
- Este resultado reproduz o baseline de 227 testes já registrado e não fecha G00.

## Reexecução de scripts no checkout limpo DZ23 (2026-12-21)

- Checkout: `work/source-dz23-current`; `git status --porcelain=v1` vazio; HEAD `57233db61b4317b9678e217c326d8f7db9fbdb5f`, correspondente ao `main` observado para o repositório fonte no congelamento acima.
- Manifesto fixado: `@dz23/subagents-universal-mcp@4.4.1`; scripts confirmados em `package.json`: `check=node scripts/check.mjs`, `check:public=node scripts/audit-public-files.mjs`, `check:release=node scripts/release-check.mjs`.
- `npm run check`: PASS, exit 0; `Syntax checked: 101 JavaScript files. Lint: 0 problems.`
- `npm run check:public`: PASS, exit 0; `PUBLIC_FILES_AUDIT=PASS tracked=150 listed=149` (preservado exatamente como reportado pelo script; não inferir paridade funcional deste contador).
- `npm run check:release`: PASS, exit 0; `RELEASE_CHECK=PASS version=4.4.1 files=149; no matched secret patterns.`
- São execuções dos scripts sobre esse checkout limpo e SHA, não duas linhas de base completas nem prova de equivalência entre as três origens/destino. Nenhuma dependência foi instalada e nenhuma chamada de provedor foi feita.
- Uma revisão independente documental do G00 V4.1 confirmou as relações possíveis entre os candidatos V3.1 e os critérios V4.1, mas concluiu que faltam duas baselines limpas completas, inventário funcional ligado aos SHAs, ledger atômico aprovado, congelamento/hash do ledger e revisão final desse hash. O revisor não promoveu candidatos nem IDs; G00 permanece `NOT_VERIFIED`.

## Segunda rodada reproduzível dos baselines (2026-12-21)

Os comandos abaixo foram repetidos nos mesmos snapshots limpos e SHAs congelados; a rodada repetida comprova reprodutibilidade do conjunto observado, mas não equivale a instalar dependências em dois ambientes independentes:

- DZ23 source `57233db61b4317b9678e217c326d8f7db9fbdb5f`, versão 4.4.1, status Git limpo: `npm test` com `TOGETHER_API_KEY` removida apenas do processo — PASS, 293/293, exit 0, 47.4 s. Repetições de `npm run check` — PASS, 101 arquivos JS e 0 problemas (exit 0); `npm run check:public` — PASS, `tracked=150 listed=149` (exit 0); `npm run check:release` — PASS, versão 4.4.1, 149 arquivos, nenhum padrão de segredo encontrado (exit 0).
- Parallax source `531cbf335d30c52bcfa5a916e218dae119d68a97`, versão 0.4.6, teste na cópia descartável vinculada ao mesmo lockfile (SHA-256 `174DB87E43EC1D4187C43082C38BA81E17E738ABE5A68CD376F1AA1D4E84782B`) e às dependências já instaladas, sem instalação: `npm test -- --maxWorkers=3` — PASS, 25 arquivos, 259 aprovados, 1 ignorado, exit 0, 43.72 s; `npm run build` — PASS, exit 0, incluindo typecheck, renderer Vite e bundles Electron.
- AI Bridge source `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a`, status Git limpo: `python -m pytest -q --basetemp <diretório-temporário-único> -p no:cacheprovider` — PASS, 227 testes, exit 0, 9.34 s. `--basetemp` ficou fora do checkout.
- A repetição não gerou chamadas a provedores. Os resultados são baselines por repositório, não provam paridade, inventário sem omissões ou que o ledger atômico está completo. Nenhuma linha da matriz foi promovida.

## Execução em segundas cópias limpas separadas (2026-12-21)

Foram criadas três worktrees detached adicionais, sem alterar as cópias de origem: `source-parallax-baseline-02`, `source-dz23-baseline-02` e `source-ai-bridge-baseline-02`. Cada HEAD e tree hash coincide com a respectiva origem congelada; depois da verificação, `git status --porcelain=v1` ficou vazio nas três worktrees. Isso fornece a segunda cópia limpa para repetir a linha de base.

Versões do ambiente observadas: Node.js `v26.13.1`, npm `11.20.0`, Python `3.12.10`, pytest `9.2.0` e pytest-asyncio `1.5.0`. DZ23 declara Node `>=22`; o `package.json` do Parallax não tem campo `engines`. O checkout de AI Bridge não contém manifesto `pyproject.toml`/`setup.py` nem requisito Python de versão encontrado; portanto, só se registra o interpretador efetivamente usado, sem inferir versão de produto.

| Segunda cópia | Comandos e resultados | Limites |
|---|---|---|
| Parallax `531cbf335d30c52bcfa5a916e218dae119d68a97` / tree `80e56f7e6a0f3908b5be872d98eceedb1f77e2fa` | `npm test -- --maxWorkers=3`: PASS, 25 arquivos, 259 aprovados, 1 ignorado, exit 0, 48.30 s. `npm run build`: PASS, exit 0; typecheck, renderer e bundles Electron. | `node_modules` é uma junction para a árvore já instalada em `dyad/parallax-inventory`; lockfile SHA-256 confere com o checkout limpo (`174DB87E43EC1D4187C43082C38BA81E17E738ABE5A68CD376F1AA1D4E84782B`). Não houve instalação independente. |
| DZ23 `57233db61b4317b9678e217c326d8f7db9fbdb5f` / tree `e57af3118057abea5895ce2ba11c075d3fc31009` | `npm test` com `TOGETHER_API_KEY` removida só do processo: PASS, 293/293, exit 0, 39.52 s. `npm run check`: PASS, 101 arquivos JS, 0 problemas. `npm run check:public`: PASS, 150 tracked/149 listed. `npm run check:release`: PASS, versão 4.4.1, 149 arquivos, sem padrões correspondentes de segredo. | Nenhuma dependência instalada; scripts locais Node.js. |
| AI Bridge `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a` / tree `7bb64cbe8cd5fc94992ae0b141ad96cf35c10216` | `python -m pytest -q --basetemp <diretório temporário exclusivo> -p no:cacheprovider`: PASS, 227 testes, exit 0, 11.87 s. | O pytest emitiu aviso de configuração futura de escopo de fixture asyncio; nenhum teste falhou. Ambiente Python existente, sem instalação. |

As duas cópias são snapshots do mesmo SHA por origem; isso confirma repetibilidade sobre o código fixado, não a correção das funções, paridade com o destino nem a completude do ledger. Nenhuma chamada a provedor ou alteração remota foi feita.

Revisão independente read-only do registro: não encontrou divergência que invalide os resultados revisados; pediu que “duas linhas de base limpas” não sugira instalações independentes. Terminologia qualificada neste registro como **duas cópias limpas do mesmo SHA com testes repetidos**; Parallax compartilha a mesma árvore de dependências via junction. A revisão não aprovou G00 e não inferiu progresso funcional.
