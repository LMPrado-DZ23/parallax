# CLI patch preview-to-sandbox HEAD binding — local evidence — 2026-12-23

## Change

- `CliPatchPreparations` keeps an in-memory, 10-minute binding of project ID, canonical workspace path, CLI patch mission ID, exact patch SHA-256 and prepared full Git object ID. Records are bounded and expire. After consent and final recheck, a record is reserved/consumed before dispatch so concurrent approval requests cannot issue twice; a failed runtime dispatch requires a fresh preparation. A restart also drops these records.
- Renderer approval metadata is attached only when both workspace and patch bytes exactly match the prepared artifact (`cli-patch-approval-link.ts`). The runtime tool schema accepts the desktop metadata, but the desktop main process consumes it and does not forward it as runtime authority.
- Before showing owner consent, the main process verifies the patch digest and preparation record and re-reads the safe Git snapshot. It rechecks record expiry, workspace identity and snapshot after consent. It passes the prepared `HEAD` as `expected_base_head` to the runtime.
- The desktop busy guard now covers preflight, consent and runtime approval dispatch, preventing a second UI approval request from racing the same in-memory preparation.
- `approvePreparedCliPatch` centralizes the deterministic sequence and is used by the desktop route. Its tests cover refusal, stale HEAD before and during consent, issue ordering, and consumption after a successful runtime approval.
- Runtime `patch_validate_approve` compares `expected_base_head` with its own workspace snapshot before issuing the existing one-use approval. The eventual `patch_validate` execution remains bound to the approval snapshot.
- This adds a preview-to-validation-base binding. It does not add an apply writer, change the original workspace, commit, push, or deploy.

## Verification

- `npm test -- src/main/cli-patch-preparations.test.ts src/main/cli-patch-sandbox-approval.test.ts src/main/cli-patch-sandbox-integration.test.ts src/renderer/src/cli-patch-approval-link.test.ts src/main/cli-patch-proposal.test.ts src/main/cli-patch-workspace.test.ts src/renderer/src/components/AgentRuntimePanel.test.ts --maxWorkers=1` — **PASS**, 7 files, 32 tests, exit 0. `cli-patch-sandbox-integration.test.ts` creates a temporary Git project and real `createAgentRuntimeHost`; it verifies a matching prepared diff and `HEAD` issue a real runtime approval. Owner consent is injected, and it does not run the sandbox command.
- `node --test integrations/agents-runtime/test/sandbox-approval-u09.test.js integrations/agents-runtime/test/native-workspace-lifecycle.test.js` — **PASS**, 6 passed, 0 failed, 5 skipped: three tests need the Windows Job Object addon and two need a configured native workspace addon. The expected-head match/mismatch and optional-field behavior passed.
- `npm run typecheck` — **PASS**, exit 0.
- `npm run lint` — **PASS**, exit 0.
- `npm run build` — **PASS**, exit 0 after the package-root fallback. Vite built 2,643 modules and Electron bundles completed; esbuild still emits one non-fatal `import.meta`/CJS warning at `integrations/agents-runtime/src/native-workspace.js:27`.
- The fallback resolves the source module URL in ESM; a CJS bundle with empty `import.meta.url` resolves the packaged native addon under `process.resourcesPath/app.asar.unpacked`, then falls back to the working directory. `node --test integrations/agents-runtime/test/native-workspace-lifecycle.test.js` — **PASS**, 1 path-resolution test passed and 2 native-addon tests skipped because no addon is configured. An isolated esbuild CJS smoke check — **PASS**, returned the expected packaged path; esbuild still reports the non-fatal warning.
- `git diff --check` — **PASS**, exit 0; Git reports the existing CRLF-to-LF warning for `src/main/index.ts`.
- The first attempt at the new focused suite exposed a faulty identity assertion in the new renderer helper test and a duplicate/missing `createHash` import. Both test/helper defects were corrected; the final repeat above passed.
- No real CLI/provider, network, full application E2E, complete repository suite, packaged installer, remote CI, commit or GitHub write was performed for this block.

## Limits and acceptance

- A fresh desktop process requires preparing the patch again because preparation bindings are in memory.
- The runtime's process-mode sandbox does not isolate the network; existing runtime policy/documentation still applies.
- The workspace reader's filesystem checks are not atomic against a malicious local TOCTOU replacement. This route remains read-only; a future apply broker must use race-resistant operations and revalidate all affected file hashes immediately before a transactional write.
- No direct E2E currently proves prepared mission artifact → renderer link → owner dialog → sandbox job → UI result. CLI-04 and project-level parity remain **NOT_VERIFIED**. No V4.1 matrix row is promoted.
- Independent homologation of this new bridge remains **PENDING**. One follow-up reviewer could not access the current worktree and did not verify any current-flow item; that response is not approval.

## Recheck do Docker real — 2026-12-23

- `npm test -- src/main/cli-patch-sandbox-integration.test.ts --maxWorkers=1` — **PASS**, 1 arquivo, 2 testes, exit 0. O teste usa o `createAgentRuntimeHost` real com Docker local, autoriza o diff preparado para o `HEAD` capturado, executa o comando permitido na cópia isolada e verifica que `value.txt` no workspace original continua `base\n` e que `git status --porcelain` permanece vazio.
- Durante a correção, duas execuções reprovaram por vínculo inconsistente de `timeout_ms` entre consentimento e execução (`sandbox_approval_mismatch`). O teste agora usa 60.000 ms nos dois lados; o runtime manteve a rejeição quando os valores divergiram.
- A suíte completa iniciada antes dessa correção terminou: 82 arquivos, 710 testes aprovados, 1 falho e 1 ignorado (exit 1). A única falha foi a versão antiga deste teste, que ainda enviava timeout divergente. Portanto a suíte completa do estado final **não foi repetida** e continua sem gate verde comprovado.
- O runtime executado comprova somente a validação isolada deste caso local. A matriz V4.1 não foi alterada: as 132 linhas têm estado vazio e são índice, não denominador atômico; nenhum requisito global é promovido por este teste. Progresso funcional e ETA canônicos continuam `NOT_VERIFIED` até G00 aprovar o ledger atômico.

## Concorrência no consentimento — 2026-12-23

- Uma revisão adversarial independente identificou que duas chamadas podiam aguardar simultaneamente a confirmação antes de competir pelo consumo final da preparação. Não foi provada emissão dupla, mas uma segunda janela de consentimento seguida de rejeição era possível.
- `CliPatchPreparations.reserve()` agora reivindica sincronamente a preparação antes da primeira espera; só o portador do token efêmero pode consumi-la. Recusa ou falha antes do consumo libera a reserva; após o consumo, falha de despacho mantém a preparação descartada e exige nova preparação.
- Testes adicionados cobrem duas chamadas concorrentes, uma única janela de consentimento/emissão e nova tentativa depois de recusa. A aprovação independente desta correção ainda está pendente.

## Verificação da reserva concorrente — 2026-12-23

- `npm test -- src/main/cli-patch-preparations.test.ts src/main/cli-patch-sandbox-approval.test.ts src/main/cli-patch-sandbox-integration.test.ts --maxWorkers=1` — **PASS**, 3 arquivos, 10 testes aprovados, 1 ignorado, exit 0. A prova de Docker real anterior permanece registrada separadamente; o teste ignorado neste conjunto não foi contado como prova.
- `npm run typecheck` — **PASS**, exit 0.
- `npm run lint` — **PASS**, exit 0.
- A revisão independente que encontrou a corrida foi recebida antes desta correção; um revisor distinto foi solicitado para revisar o novo código, mas ainda não retornou. Homologação independente desta correção: **PENDENTE**.
- A suíte completa não foi repetida após a correção do timeout e da reserva concorrente. A última suíte completa observada foi 710 PASS, 1 FAIL, 1 SKIP no estado anterior; não é um gate verde do estado atual.

## Cobertura adicional da reserva — 2026-12-23

- A semântica de falha no despacho foi documentada como ambígua e fail-closed: a autorização pode ter sido persistida antes de a chamada rejeitar; a mesma preparação permanece consumida e uma nova preparação é exigida.
- Testes agora cobrem falha na rechecagem antes do consentimento seguida de retry, expiração enquanto o diálogo está aberto, recusa/retry e concorrência simultânea.
- `npm exec vitest -- run src/main/cli-patch-preparations.test.ts src/main/cli-patch-sandbox-approval.test.ts --maxWorkers=1` — **PASS**, 2 arquivos, 11/11 testes, exit 0.
- `npm run lint` — **PASS**, exit 0. `npm run typecheck` está em execução nesta observação; resultado ainda pendente.
- O revisor independente foi solicitado a revisar esta última alteração e a semântica de despacho ambíguo; parecer final continua pendente.

## Auditoria independente após correção — 2026-12-23

- O revisor independente confirmou que a reserva é anterior à primeira espera e não encontrou defeito concreto nos caminhos de concorrência, expiração, recusa ou recheck pré-consentimento.
- Para falha de transporte depois do consumo, o comportamento continua fail-closed: como o runtime pode ter persistido a autorização antes da resposta se perder, a preparação não é reutilizada. O erro agora explica que o resultado é indeterminado, que o artefato foi consumido e que a pessoa deve revalidar o projeto e preparar de novo antes de solicitar outra aprovação.
- A revisão ainda não prova um mecanismo de consulta de token de aprovação na UI nem a integração final de aplicação no workspace. Nenhuma aprovação independente do produto/G11 é reivindicada.
- Recheck final do estado atual: `npm exec vitest -- run src/main/cli-patch-preparations.test.ts src/main/cli-patch-sandbox-approval.test.ts --maxWorkers=1` — **PASS**, 11/11; `npm run lint` — **PASS**. O typecheck desta última edição ainda estava em execução ao registrar este trecho.

## Regressão completa e build após a reserva — 2026-12-23

- `npm test -- --maxWorkers=4` — **PASS**, 82 arquivos, 714 testes aprovados, 2 ignorados, exit 0; duração 230,32 s.
- `npm run build` — **PASS**, exit 0; typecheck interno, 2.643 módulos Vite, bundles Electron e CLI concluídos. Aviso não fatal permanece: esbuild esvazia `import.meta.url` no bundle CJS em `integrations/agents-runtime/src/native-workspace.js:27`; o fallback do pacote foi verificado em smoke local anterior.
- `npm run typecheck` — **PASS**, exit 0; `npm run lint` — **PASS**, exit 0; `git diff --check` — **PASS**, com aviso CRLF já presente em `src/main/index.ts`.
- Estes resultados comprovam o estado local desta árvore, não CI, cliente instalado limpo, função de aplicar patch ao workspace, paridade integral nem G11.

## Atualização de mensagem em português e recheck dos gates — 2026-12-23

- A mensagem de resultado indeterminado foi localizada para português. `App.tsx` captura a rejeição da chamada e apresenta a mensagem no erro visível do runtime; ela instrui a revalidar o projeto e gerar uma preparação nova, sem reutilizar o diff anterior.
- Após a alteração: `npm exec vitest -- run src/main/cli-patch-preparations.test.ts src/main/cli-patch-sandbox-approval.test.ts --maxWorkers=1` — **PASS**, 11/11, exit 0; `npm run typecheck` — **PASS**, exit 0; `npm run lint` — **PASS**, exit 0.
- A suíte completa (714 PASS, 2 SKIP) e o build (PASS) foram executados antes da alteração somente textual da mensagem e da criação do registro G00; não foram repetidos após esses ajustes locais.
- Evidência de origem atualizada em `G00_SOURCE_REVISION_RECHECK_2026-12-23.md`. Nenhuma matriz/requisito foi promovido; percentual funcional e ETA continuam `NOT_VERIFIED`.

## Nota sobre despacho indeterminado — 2026-12-23

- A revisão independente observou que uma nova aprovação não deve ser solicitada imediatamente após perda da resposta do runtime, pois um token pode ter sido persistido. A mensagem ao usuário agora exige aguardar dois minutos, conferir o estado do projeto e gerar nova preparação.
- O intervalo foi confrontado com `integrations/agents-runtime/src/sandbox-approval.js:10,141,151` (`TTL_MS = 2 * 60_000`; emissão informa `expires_in_seconds: 120`) e com `integrations/agents-runtime/test/sandbox-approval-u09.test.js:56` (assert do TTL de 120 segundos). `App.tsx:263-279` captura a rejeição e a coloca em `runtimeError`.
- `npm exec vitest -- run src/main/cli-patch-sandbox-approval.test.ts --maxWorkers=1` — **PASS**, 8/8, exit 0. A confirmação independente da última redação está pendente.
