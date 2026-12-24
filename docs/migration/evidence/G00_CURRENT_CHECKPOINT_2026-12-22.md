# G00 current checkpoint — Parallax unification

Date: 2026-12-22
Repository worktree: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`
Branch: `codex/v41-parallax-integration`
HEAD: `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7`
Tree state: heavily modified (staged, unstaged and untracked changes). Findings apply to the present worktree, not to a clean commit. No changes were discarded.

## Canonical matrix and progress rule

The external V4.1 matrix at `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\outputs\PARALLAX_DZ23_MATRIZ_V4.1.csv` currently parses as 132 requirement rows, 132 unique IDs, 36 columns. All 132 values in `Estado V4` are `NOT_VERIFIED`. SHA-256: `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704`.

The GOAL/Plan define this matrix as an index, not the product denominator. The atomic obligation ledger remains unreconciled and unapproved in G00. Therefore official functional progress and completion ETA remain **NOT_VERIFIED**. The 132 rows must not be reported as an atomic denominator or converted to `0/132` product progress.

The CSV field `Verificado em` contains requirement/gate references in rows whose status is `NOT_VERIFIED`; these are not dates or verification evidence. The matrix has no mapped evidence chain sufficient to promote a row. Do not treat this field as proof.

## Document-control corrections made

Updated only the user-provided working documents under `pre/outputs`; no requirement criterion was removed or weakened:

- GOAL: clarifies that 132 IDs are an index and atomic progress requires an approved reconciliation. UTF-8 character count is 32,606, below the documented 32,768 limit. SHA-256: `B67CBF2FA5946CE493C07C7C2CE203D6491823EC597E689CA9286BBD33B50C22`.
- Plan: G00 now names all three source repositories. The historical V4.0 count of 127 is distinguished from the current V4.1 132-ID index; neither is called the atomic product denominator. SHA-256: `75EF56FDBD28AB067076EE9E3A2E19FAAD18FA7A2728E1EF884CD8E809BF3E74`.
- Validation and changelog: append the 132-ID/current-status reconciliation and preserve older 127/131 references as historical snapshots. SHA-256 respectively: `8C8B0D26CB38EE6EF62DFD87851DAE4C0472B8AFBECC48BD57F7CAD5F66B4EA2`, `B629C7B06B2ED9FC945D36F822ABE1EA7907A78307EEC23692CEF91C28A46B31`.

These edits correct document control only; they do not close G00, change matrix statuses, certify source parity, or approve release. The original matrix bytes were not modified.

## Executed local evidence

- Root Vitest suite previously completed: **72/72 files, 634 passed, 1 skipped**, exit 0, 108.56 s. This is project test evidence but not atomic matrix promotion.
- Root production build previously completed: `npm run build` — PASS, exit 0 (typecheck, Vite renderer, Electron main/preload).
- Fresh root `npm run typecheck` — PASS, exit 0 after the current worktree and V4.1 document reconciliation.
- `integrations/agents-runtime`: `node scripts/verify-g00-source-snapshots.mjs` — PASS, `checked=3 mismatches=0`, exit 0. This verifies three embedded V3.1/V3.2 source-document hashes only; it does not prove source-code or product parity.
- AI Bridge Python suite: `python -m pytest -q -p no:cacheprovider --basetemp <unique user temp directory>` — **320 passed, 2 skipped**, exit 0, 39.79 s. No provider inference call.
- Agents-runtime focused MCP contract suite: `npm run test:contract` — **52 passed**, 0 skipped, exit 0, 21.13 s. Includes auth/scope, JSON-RPC/schema, shutdown and no-network/no-billable startup/read-only assertions.
- Agents-runtime adaptive routing/escalation suite: 8 selected test files — **42 passed**, 0 skipped, exit 0, 142.07 s. Includes exact complexity boundaries, eligible least-cost selection, executor/reviewer separation, no dispatch on unknown cost or failed verification, and bounded escalation. Fixtures only; no provider call.
- Isolated runtime bundle build and smoke — PASS, exit 0. Built from a minimal temporary copy of the current worktree and linked the existing runtime dependency tree. Bundle produced a 2.0 MB MCP entry, 118.8 kB profile verifier and 25 third-party license notices. Smoke verified a fail-closed verifier receipt, MCP stdio startup and 39 listed tools including `mission_start`; it deliberately dispatched no mission. The existing worktree `dist/dz23-runtime` was preserved.
- Full agents-runtime `npm test` — **NOT_RUN to completion**. The process emitted no fresh result for over a minute during persistence/recovery tests and was interrupted. Many tests had reported PASS, but no full-suite totals can be claimed. Docker daemon/container integration and native Windows Job Object execution remain unverified in this session.
- One initially attempted Vitest invocation targeted Node `node:test` files from the root Vitest config and returned “No test files found”; it is not a product test failure. The correct focused Node test command later passed all 42 selected tests.

## Independent read-only audits

Four independent local agents reviewed disjoint areas; none called providers, edited files, committed or pushed:

1. **Parallax host/UI/MCP:** integration routes are visible in code, but not all three source projects' parity is established; destination clients, live renderer flow, packaging and installed operation remain unverified.
2. **Agents-runtime:** implementation exists for CLI discovery, ACP processes, missions, workspaces and routing. Component tests do not prove authenticated real CLI execution or OS isolation. Full suite incomplete; matrix mapping remains draft/unverified.
3. **AI Bridge:** Python service, key/OAuth profiles, loopback gateway and host integration are visible. Tests are local/fixture based; live provider/OAuth and installed process integration were not proved. CLI session OAuth is not the same as CLI agent execution.
4. **Matrix/document control:** confirmed 132 unique IDs, all `NOT_VERIFIED`; G00 and G11 remain open. Identified stale 127/131 counts, G00 “two checkouts” wording, invalid non-date contents in `Verificado em`, and missing row-by-row evidence links. The Plan has now been corrected to name three repositories; the ledger and matrix evidence still need reconciliation.

## Current public source refs and DZ23 tree comparison

Read-only `git ls-remote` on 2026-12-22 returned:

- Parallax `main`/HEAD: `531cbf335d30c52bcfa5a916e218dae119d68a97` (matches the baseline recorded by G00 source freeze).
- DZ23 Subagents `main`/HEAD: `57233db61b4317b9678e217c326d8f7db9fbdb5f` (tree `e57af3118057abea5895ce2ba11c075d3fc31009`). A separate shallow source clone in Temp is clean at that SHA.
- AI Bridge `main`/HEAD: `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a` (matches the baseline recorded by G00 source freeze).

The Parallax worktree is `0` commits behind and `66` commits ahead of `origin/main`; its current HEAD is `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7`, with 354 staged/unstaged/untracked status records. No source checkout or current worktree was overwritten.

Compared all 150 tracked files in the clean latest DZ23 clone against `integrations/agents-runtime`: **62 byte-identical, 88 different, 0 missing**. This proves path presence and content differences only. It does not prove behavioral parity. Three independent audits are reviewing the differences by runtime code, distribution/docs, and tests. G00 remains open until differences are explained and source functions map to integrated implementations and acceptance tests.

Scope-specific results clarify the counts above: the upstream has 52 JavaScript source files under `src` (34 differ, 18 identical, 0 missing); its `test` tree has 41 files, all present in the integrated tree (35 differ, 6 identical), while the integrated test tree has 111 files including 70 additions. A separate reviewer inspected changed assertions and found no plainly removed/ weakened upstream assertion, while flagging contracts that need justification. The old provider-error test expected four total dispatches (three retries on p1 then p2); the integrated test caps one task at three dispatches. This appears aligned with the V3.1 GOAL's bounded three-attempt/one-escalation rule, but G00 still needs to verify failover inside that cap and map the cap to an approved matrix atom.

## Pending gates and next actions

- Freeze current source repository SHAs/trees and reconcile working-tree changes without overwriting concurrent work.
- Complete and independently review the atomic obligation ledger, resolve candidate overlaps/residuals, attach stable IDs and approve the actual denominator. Do not treat candidate rows (including the 151-candidate V3.2/CLI draft) as the denominator.
- Correct or explicitly disposition invalid `Verificado em` metadata in a versioned matrix working copy; preserve the original source hash and do not promote any `NOT_VERIFIED` row without its required evidence.
- Finish function → integrated implementation → test mappings for all three projects; verify actual MCP clients, destination clients, CLI execution/review, API/OAuth inference, permission boundaries, cancellation, rollback, installed packaging and accessibility as applicable.
- Run the full agents-runtime suite to a final report; verify the Windows native addon and Docker gates in an environment where they are available. Do not count skips as passes.
- Obtain real DeepSeek/Qwen review only if accessible under the authorized cost policy; otherwise keep both pending. No approval was simulated.
- Continue the remaining V4.1 gates through independent G11 homologation. No release, push, publication or deployment was performed.

## Current result

Implementation is extensive and local tests now prove several paths, including bundled MCP startup and adaptive routing policy. Overall unification, full function parity, destination availability, installed behavior and the GOAL denominator are still **NOT_VERIFIED**. This checkpoint is not a completion or release-ready claim.

## Sandbox extraction and integrated validation update — 2026-12-22

- Refactored the agents-runtime sandbox into `src/sandbox.js` (307 lines) and `src/sandbox-docker.js` (254 lines). Docker argument builders, endpoint classification, execution, output tailing and cleanup live in the new module; `sandbox.js` retains its public Docker helper re-exports. Cancellation-aware staging and validation changes remain in the owning module. No source-line threshold was changed.
- EVIDENCE: `npm run check` in `integrations/agents-runtime` | PASS, `Syntax checked: 275 JavaScript files. Lint: 0 problems.`, exit code 0.
- EVIDENCE: `node --test test/dashboard-sandbox-420.test.js` in `integrations/agents-runtime` | PASS, 17 passed, 0 failed, 6 skipped, exit code 0, 260.40 s. Skips include Docker daemon/container-dependent cases; those remain NOT_VERIFIED.
- EVIDENCE: `npm run build` in the Parallax root worktree | PASS, exit code 0. TypeScript checks for app/node/MCP, Vite production renderer and Electron main/preload bundles completed. Renderer bundle 1,351.39 kB (393.34 kB gzip); Electron main 1.6 MB, CLI server 45.4 kB, preload 5.3 kB.
- EVIDENCE: `git diff --check` | exit code 0; only existing CRLF-to-LF warnings were emitted. No commit or push was performed.
- This validates local syntax, the focused sandbox test suite, and the integrated production build. It does not prove Docker daemon execution, native Windows process isolation, actual CLI mission execution, or full source-function parity. Official project progress and ETA remain NOT_VERIFIED until G00 approves the atomic denominator.

## Dyad source reconciliation — 2026-12-22

Inspected both sources read-only: public `dyad-sh/dyad` main pinned at `bbd4588e22a823699c20116d990f2b05bbf66392` (package 1.27.0-beta.1, Electron 45.3.2), and local `C:\Users\lmpra\Documents\Codex\dyad\app` (package 1.26.0-beta.1, Electron 40.0.0, no `.git` directory). The local files differ in line counts and SHA-256 from public main, so the local checkout ref is NOT_VERIFIED. Both LICENSE files state Apache-2.0 outside `src/pro/`. Evidence and per-file local hashes are in `DYAD_CODE_REUSE_REVIEW_2026-12-22.md`. This does not prove preview compatibility on Parallax Electron 44.5.1; no source was copied and no Dyad test was run.

Independent review update: the Dyad reuse note received a read-only review. The reviewer confirmed the cautious disposition and flagged the need to distinguish the unpinned local snapshot from the immutable public commit and to narrow the CDP allowlist claim. Both points were corrected in `DYAD_CODE_REUSE_REVIEW_2026-12-22.md`. No Dyad tests ran. A separate read-only review of the sandbox split reported no reproducible extraction/API/cancellation/cleanup finding; it did not execute tests. The focused sandbox tests and runtime static checks above were run independently by the integrator.

## Independent G00 denominator review — 2026-12-22

A separate read-only reviewer confirmed that no canonical denominator can be calculated from the current drafts without risking omission or double counting. Evidence:

- V4.1 matrix: 132 unique requirement IDs, all `NOT_VERIFIED`; these are coverage-index rows, and their atomic-link field is not approved.
- V3.2-to-V4.1 candidate index: 144 candidates, but links are mechanically extracted and do not prove semantic equivalence or criterion/test coverage.
- Unified candidate ledger: 151 candidate rows (144 V3.2 plus 7 CLI addendum), explicitly `DRAFT / NOT_VERIFIED / NOT_CANONICAL`. The original CLI addendum attachment has now been located and SHA-256 verified as `988F5CEF100E1BE5F871C2821D27729D04F023AFAB58333F5FF16DE3D31BAF9D`; see the ledger amendment below. This verifies those attachment bytes, not the full atomic mapping or identity with any other historical copy.
- Existing atomization batches contain proposed overlaps/aliases and residuals, not approved merge decisions. Candidate counts must not be added together as a denominator.

Exact owner decisions still needed before denominator freeze: disposition of `ADD-V32-09-01` (opaque native-session reference, conditional scope), required profiles/platforms/host-runtime pairs, semantic disposition of proposed aliases/containment, and approval of the reconciled ledger after independent review. The CLI attachment-byte hash is no longer a blocker, but its candidate mapping remains unapproved. These do not block independently verifiable implementation slices. Official progress and ETA remain `NOT_VERIFIED`.

The independent reviewer performed document/static inspection only; no tests, builds, provider calls or edits. Full finding and cited rows/lines are captured in the agent report received 2026-12-22; current source ledger remains unchanged.

## Runtime panel authorization and focused build recheck — 2026-12-22

- The workspace-selection disclosure now names the actual grant scope: workspace/Git read, project agent-memory updates, and mission consultation/control. It states that direct project-file writes and automatic OAuth/API/CLI credential sharing are not granted, and that mission control is confirmed by the owner.
- The generic Agent Runtime panel tool channel now has an explicit allowlist. Tools with sensitive operations, including staged-proposal discard, cannot be invoked through the generic JSON form; claim/release are bound to the selected workspace and require native owner confirmation. The dedicated mission pause/cancel IPC likewise requires owner confirmation before runtime invocation.
- EVIDENCE: `npx vitest run src/main/agent-runtime-panel-tools.test.ts src/main/agent-runtime-ipc.test.ts src/renderer/src/components/AgentRuntimePanel.test.ts --maxWorkers=1` | PASS, 3 files / 12 tests passed, exit code 0, 28.96 s.
- EVIDENCE: `npm run typecheck` | PASS, exit code 0 (app, node and MCP TypeScript projects).
- EVIDENCE: `npm run build` | PASS, exit code 0. Typecheck, Vite renderer (2,641 modules; renderer JS 1,351.72 kB / 393.47 kB gzip) and Electron main/server/preload bundles completed; Electron main 1.6 MB.
- These checks validate the focused panel policy, owner-consent wiring, renderer disclosure and local production compilation. They do not establish full-suite status, visual/accessibility homologation, OS-level isolation, or complete source-function parity. The existing full root suite remains FAIL as recorded above.
- Independent UI audit was static-only. It also flagged duplicate mission surfaces, hover-only sidebar controls, settings-tab ARIA semantics and responsive behavior for further inspection. No visual/browser run was performed in this block. Its permission findings are addressed in the current changes; the remaining UI observations stay open pending reproduction and applicable tests.
- The AI Bridge-focused audit agent's terminal expired before it inspected files; no findings or tests were produced. AI Bridge behavioral parity remains NOT_VERIFIED. No paid/provider calls were made.
- No commit, push, provider call, publication or deployment was performed. Branch remains `codex/v41-parallax-integration`, HEAD `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7`; the existing worktree changes were preserved. Official progress and ETA remain NOT_VERIFIED until G00 approves an atomic denominator.

## Sidebar keyboard access and settings navigation semantics — 2026-12-22

- Reproduced the static keyboard-access gap: session row actions were `hidden` until `group-hover`, so keyboard focus on the session row did not expose the controls. Changed the affordance to also appear on `group-focus-within`; participant indicators now hide on focus-within just as they do on pointer hover to keep the row layout stable.
- Settings section navigation now has an accessible navigation label, the selected section is exposed with `aria-current="page"`, and the displayed section content is an explicitly named region.
- EVIDENCE: `npm run typecheck` after these changes | PASS, exit code 0.
- EVIDENCE: `npx vitest run src/renderer/src/components/AgentRuntimePanel.test.ts --maxWorkers=1` | PASS, 1 file / 6 tests, exit code 0. (This existing test file checks the Agent Runtime panel, not the sidebar/settings semantics.)
- EVIDENCE: `npm run build` after these changes | PASS, exit code 0; Vite renderer (2,641 modules) and Electron main/server/preload bundles completed.
- EVIDENCE: `git diff --check` | PASS, exit code 0; only pre-existing CRLF normalization warnings.
- This is code-level accessibility remediation, not WCAG conformance or visual/keyboard homologation. There are no focused component tests for `Sidebar`/`SettingsDialog` in the current tree. A real interactive run and responsive viewport checks remain NOT_RUN.

## AI Bridge full local suite at current checkout — 2026-12-22

- Re-ran the complete integrated AI Bridge Python suite from `integrations/provider-bridge` at the current worktree HEAD using RTK and a fresh unique pytest base directory.
- EVIDENCE: `rtk python -m pytest -q --basetemp <fresh unique TEMP directory> -p no:cacheprovider` | PASS, 320 passed, 2 skipped, exit code 0, 37.31 s. Pytest emitted an existing `pytest-asyncio` deprecation warning about unset `asyncio_default_fixture_loop_scope`.
- This is current local automated/fixture evidence for the AI Bridge suite. It does not prove real OAuth login/refresh, paid inference, cross-process behavior in an installed application, or full Electron installer operation. The two skipped tests remain unverified for their applicable environment.
- Agent delegation attempt for a fresh independent G00 ledger audit returned `agent thread limit reached`; no new independent reviewer was created. Existing independent reviews remain historical evidence and do not approve the current ledger.
- No provider call, commit, push, publication, deployment or destructive action was performed. Functional progress and ETA remain `NOT_VERIFIED`; G00's atomic ledger and required independent approval are still open.

## Agents-runtime current full-suite run — 2026-12-22 (in progress)

- `npm test -- --test-concurrency=4` was started in `integrations/agents-runtime`. The root Node test runner remained alive at the last check; no terminal exit code or final suite totals are available, so its status is `NOT_RUN / IN_PROGRESS`, not PASS.
- Completed subtests printed by the live runner include ACP JSONL/session protocol, staged filesystem, schema validation, route/model policy, filesystem/SQLite idempotency, mission DAG retry/recovery and lease tests. These are observations from a nonterminal full run; they do not establish final suite success.
- Process-tree inspection confirmed the test runner and workers remained alive and that execution had advanced through mission/provider test files. A targeted `missionResume` diagnostic with a gated fake provider returned one running resumed job and one `job_not_paused` rejection, then reached a terminal status; it did not reproduce a duplicate-resume effect.
- EVIDENCE: `node --test --test-name-pattern="a paused job cancel racing lease release cannot reactivate the released fence" --test-timeout=90000 test/audit-410-missions.test.js` | PASS, 1 test, exit code 0, 25.07 s.
- A separate focused test for `concurrent resume calls consume a paused job only once` reached its 90 s diagnostic timeout at 92.85 s under concurrent host load; its process was then stopped after remaining alive without producing terminal cleanup. The instrumented targeted behavior check above completed successfully. Treat the focused timing failure as an environment-sensitivity signal, not a confirmed product failure; retain the whole-file/full-suite result as pending until it terminates.
- EVIDENCE: `npm run check` in `integrations/agents-runtime` | PASS, 275 JavaScript files checked, 0 lint issues, exit code 0.
- Do not restart the in-progress full suite. Resume by polling its existing execution handle if still present; if the session handle is gone, inspect live process state and any emitted result before considering a rerun.

## CLI lifecycle correction and root-suite recheck — 2026-12-22

- Independent review found that the finished-turn grace timer also ran on parser/security `error`, potentially relabeling an abort as a user cancellation. Corrected the timer to apply only to `done`. Error aborts now mark a distinct in-memory `aborted` state, kill the process, settle the response immediately, and defer workspace cleanup; they are not recorded as user cancellations.
- Independent follow-up review of the corrected lifecycle found no concrete remaining issue by static inspection. It did not execute tests.
- EVIDENCE: `npx vitest run src/main/cli-agents.test.ts --maxWorkers=1 -t "responde mas não encerra|inicialização interrompe|cancelar encerra"` | PASS, 3 passed, 80 skipped, exit 0.
- EVIDENCE: `npx vitest run src/main/cli-agents.test.ts --maxWorkers=1 -t "CLI que não lê o arquivo passa"` | FAIL under the default 20 s test timeout (one selected test reached 20.314 s).
- EVIDENCE (diagnostic, not a release gate): same selected self-check with `--testTimeout=60000` | PASS, one test passed in 36.97 s. The test timeout was not changed in source. This confirms a slow path under the current host, but does not prove whether the delay is solely host load or includes avoidable subprocess latency.
- EVIDENCE: `npx vitest run src/mcp/server.test.ts --maxWorkers=1 -t "sends MCP progress notifications|runs a group discussion"` | PASS, 2 passed, 18 skipped, exit 0. Both failures seen in the full run were not reproduced in isolation.
- EVIDENCE: `npm run typecheck` at the Parallax root | PASS, exit 0, after the lifecycle correction.
- EVIDENCE: `npm run check` in `integrations/agents-runtime` | PASS, syntax checked 275 JavaScript files, lint 0 problems, exit 0.
- EVIDENCE: `npm test -- --maxWorkers=2` at the Parallax root | FAIL, exit 1, 929.14 s: 64/72 test files passed; 612 passed, 21 failed, 2 skipped. Vitest reported 72 workers spawned over the run (~4.43 s startup per file). Failures span CLI self-check, MCP/stdio, sidecar integration, project inspection and mission runtime; most are timeouts, with an `EBUSY` cleanup and MCP progress notification assertion. This remains a failed full gate. It must not be recast as PASS based on isolated successes.
- The 2-worker full run also exceeded the execution environment’s practical wall time substantially. Several files that failed there passed when isolated, including the MCP progress/group-discussion cases. The built Windows sidecar test and runtime bridge timeouts still need independent diagnosis; they are not waived.
- No timeout thresholds or acceptance criteria were changed. No commit, push, provider call, publication or deployment was performed. Functional progress and ETA remain `NOT_VERIFIED` pending G00 denominator approval; this test block is not a release-ready claim.
- EVIDENCE: `npm run build` at the Parallax root | PASS, exit 0 after lifecycle correction. Typecheck, Vite renderer (2,641 modules) and Electron main/server/preload bundles completed; renderer bundle 1,351.39 kB (393.34 kB gzip), Electron main 1.6 MB.
- EVIDENCE: `npx vitest run src/main/provider-bridge-host.integration.test.ts --maxWorkers=1 -t "starts the built Windows sidecar"` | PASS, 1 passed, 1 skipped, exit 0, 45.69 s. The Windows sidecar test that timed out in the full run passed when isolated; this is evidence of host/load sensitivity, not proof that every timeout has the same cause.
- The read-only runtime diagnostic test had combined two independent MCP process startups (inspection/tool listing and mission listing). A controlled direct probe measured 21.66 s for both together, with the mission-list tool itself completing in 153 ms. Split the test into two behavior-specific tests while preserving the existing 20 s per-test limits and assertions.
- EVIDENCE: `npx vitest run src/main/dz23-mcp.test.ts --maxWorkers=1 -t "starts the imported standalone Node runtime|lists missions from a fresh read-only runtime connection"` | PASS, 2 passed, 15 skipped by the test-name filter, exit 0, 19.61 s total.
- EVIDENCE: a direct local stdio probe with minimal `PATH`/`DZ23_STATE_DIR` environment | PASS, MCP handshake and five-tool listing completed in 3.44 s; a second probe measured the underlying Node/SQLite checks, MCP inspection and project-mission list together at 21.66 s. No provider, API key or paid call was used. This establishes a measured slow path for this host, not a release gate.
- EVIDENCE: `npm run typecheck` after splitting the MCP runtime tests | PASS, exit 0. `git diff --check` after the test and checkpoint updates | PASS, exit 0, with existing CRLF warnings only.

## New block — authorization review fix and Dyad reuse assessment — 2026-12-22

- Independent review (distinct reviewer, read-only) found a medium confirmation-context defect: mission_claim confirmation named project and mission but omitted the caller-supplied identity. Corrected the confirmation callback to receive that exact identity and included it in the native confirmation detail; the actual tool args remain project-scoped as before. The same review found an aria-describedby reference to an error span that did not exist without a validation error; the reference is now conditional.
- EVIDENCE: `npx vitest run src/main/agent-runtime-panel-tools.test.ts` | PASS, 1 file / 4 tests, exit 0, 1.78 s.
- EVIDENCE: `npm run typecheck -- --pretty false` at the Parallax root | PASS, exit 0.
- UI browser/accessibility-tree validation of the updated confirmation and textarea remains NOT_RUN. Review findings were static; no claim of browser reproduction or visual homologation.
- Added `docs/migration/evidence/DYAD_CODE_REUSE_REVIEW_2026-12-22.md`. Read-only source comparison supports studying the embedded preview lifecycle and CDP broker, selectively borrowing operation-contract ideas, and avoiding wholesale file copy. No Dyad source or dependency was added.
- Dyad license metadata is inconsistent on the inspected main branch: package.json says MIT; LICENSE says Apache-2.0 outside src/pro and allows a separate license under src/pro. Treat copy/redistribution permission as NOT_VERIFIED until owner clarification. The reviewed source branch is mutable and no immutable Dyad SHA was captured.
- Independent CLI seam review found 49 catalog identities, 7 textual-response adapters, and 0 task adapters in `integrations/agents-runtime/src/cli-providers.js:66`; discovered CLIs therefore do not yet dispatch missions through a catalog-bound task adapter. This is an unresolved product gap, not a verified capability.
- The full agents-runtime test run `npm test -- --test-concurrency=4` remains RUNNING: worker PID 48928 is executing `test/audit-410-missions.test.js` since 00:35 UTC, with no terminal result yet. Do not count it as PASS. Other test activity must not be mistaken for its completion.
- G00 remains open. Official functional percent and completion ETA remain NOT_VERIFIED because the canonical requirement denominator, profile/host matrix and alias dispositions are not frozen. Latest complete root suite evidence remains FAIL (612 passed / 21 failed / 2 skipped); isolated passes do not clear those failures.
- No commit, push, publication, deployment, provider call or paid request was made.

## Follow-up block — panel confirmation review and mission test latency — 2026-12-22

- The independent panel review found two gaps in the first fix: release identity was omitted from the confirmation, and malformed claim identities could reach the confirmation before runtime rejection. Addressed both: claim identity must be nonblank text of at most 128 characters; optional release identity is validated; both identities are shown in JSON-escaped form. The opaque lease token remains excluded from the confirmation callback.
- Added regression cases for release identity/token separation and malformed claim inputs.
- EVIDENCE: `npx vitest run src/main/agent-runtime-panel-tools.test.ts` | PASS, 1 file / 6 tests, exit 0, 1.50 s.
- EVIDENCE: `npm run typecheck -- --pretty false` at the Parallax root | PASS, exit 0.
- Second independent review of the follow-up patch is pending.
- Diagnosed the full agents-runtime runner's first 59-minute failure: test `concurrent resume calls consume a paused job only once` polled through `s.tool('mission_status_job', ...)` up to 12,000 times, with each tool invocation incurring runtime/IPC latency. Changed only the test observation method to call the already-imported `missionStatus(s.memory, ...)` directly for this concurrency invariant and capped its polls at 6,000; assertions about exactly one successful concurrent resume and one queued transition are unchanged.
- EVIDENCE: `node --test --test-name-pattern="concurrent resume calls consume a paused job only once" test/audit-410-missions.test.js` in `integrations/agents-runtime` | PASS, 1 test, exit 0, 30.336 s.
- EVIDENCE: `npm run check` in `integrations/agents-runtime` | RUNNING at checkpoint time; await terminal status before recording result.
- EVIDENCE: full `npm test -- --test-concurrency=4` remains RUNNING. Its pre-edit worker reported the above concurrency case as FAIL after 3,557,015 ms; later tests are now progressing. This run loaded the test file before its correction and cannot validate the corrected test. A fresh full-suite run is needed after the current run settles.
- The independent ACP seam review confirms current discovery does not bind catalog identities to Docker ACP profiles. Docker ACP executes the profile's pinned executable inside an immutable container, not necessarily the discovered host binary. A correct adapter binding must attest identity/version/hash for the in-container executable and preserve brokered workspace, network, cancellation and cleanup controls. Do not mark any CLI task-capable based solely on host discovery. No profile binding or provider execution was attempted.
- A read-only local AI Bridge refresh reported 30 identities, 17 discovered, 12 unavailable, 0 executable, and `execution_enabled: false`. This is current local bridge inventory evidence only; it does not prove task execution in Parallax and no model/provider request was made.
- No commit, push, publication, deployment, or paid request was made.

## CLI profile identity slice — 2026-12-22

- Added an optional `cliAdapter` declaration to the trusted ACP Docker profile: `{catalogId, version, attestation: "operator/packager-declared"}`. Supported catalog categories currently include official CLIs, multi-provider agents, and local runtimes; explicit `github-cli` (utility) and unknown IDs remain rejected. The adapter label is a packager declaration, not vendor authenticity proof.
- Registry freeze/copy, process adapter, and Docker profile verifier now preserve/reject this metadata while retaining the existing immutable image, Docker client hash, executable hash, isolation and cleanup checks. A profile’s CLI declaration becomes available only after `registry.resolve()` passes its verifier. This slice does not yet wire discovery inventory or task routing, and no preconfigured CLI profile was verified.
- A subagent reported `node --test test/acp-profile-registry.test.js test/docker-acp-process.test.js test/docker-acp-profile-verifier.test.js` PASS (42 tests) before my local addition of local-runtime eligibility. I have not reproduced that result after my edit; the result is treated as agent-reported, not integrator-verified.
- The second full `integrations/agents-runtime` run is still RUNNING and overlapped with the profile/test edits. It also reported `concurrent resume calls consume a paused job only once` FAIL after 328,540 ms from an already loaded older copy with 6,000 polls at 10 ms. The source now uses direct `missionStatus` observation and 1,200 polls at 50 ms for that case and the related mission-loop settlement case. Re-run those exact cases after the active full runner ends, then run the three profile suites against the final diff.
- Full-suite evidence from this overlapping run cannot be treated as validation for changed profile files or test polling code. Earlier isolated repros: `structured-output-escalation` selected test PASS (1, 17.75 s); `system-provider-attempts` selected reconciliation test PASS (1, 11.18 s); external paused-cancel race PASS (1, 2.55 s). These do not replace full suite.
- `npm run check` after the latest profile/test edits is RUNNING at checkpoint time. Branch/HEAD remain `codex/v41-parallax-integration` / `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7`; all changes remain local and uncommitted.

## Adversarial review of CLI profile metadata — 2026-12-22

- A second independent reviewer found no circular imports and confirmed secret-key/value validation and immutable profile cloning by inspection.
- The reviewer correctly distinguished declaration from proof: `cliAdapter` is an operator/packager label inside a profile, while the current Docker verifier hashes the Docker client and ACP executable only. It does not hash/identify the underlying CLI named by the metadata or verify that CLI's version. This field grants no `cli_inventory` capability and is not used by task routing. The future binding must either remain visibly unverified or add a separately pinned in-container CLI path/hash/version check before any capability is surfaced.
- Reviewer noted category-wide local-runtime acceptance. The owner explicitly listed Ollama, llama.cpp (`llama-cli`/`llama-server`) and LM Studio for local execution. They are accepted only as possible profile declarations; no task execution capability is enabled by that acceptance. This scope choice is not evidence that those runtimes are agents.
- Fixed the registry clone's own JSON `__proto__` handling by using a null-prototype data object and added a regression asserting the unknown own key is rejected. Replaced more repeated status-tool polls in `audit-410-missions.test.js` with direct mission-state observations where the test is checking lifecycle invariants, retaining explicit MCP status calls for the assertions that cover that contract. The active full suite started before these latest edits, so it cannot validate them.
- `git diff --check` | PASS, exit 0 (CRLF normalization warnings only). RTK 1.3.0 is installed and `rtk git status --short --branch` executed successfully.
- `npm run check` before the last `__proto__` and polling edits | PASS, 275 JavaScript files syntax-checked, lint 0. Re-run after the active test runner completes.

## CLI profile and mission-test follow-up — 2026-12-22

- Corrected the ACP registry defensive clone to preserve ordinary JSON object prototypes while defining keys with `Object.defineProperty`; forbidden keys including an own JSON `__proto__` remain rejected. This resolves compatibility with existing profile consumers without allowing prototype mutation.
- EVIDENCE: `node --test --test-concurrency=1 test/acp-profile-registry.test.js test/docker-acp-process.test.js test/docker-acp-profile-verifier.test.js` in `integrations/agents-runtime` | PASS, 44/44, exit code 0, 5.74 s.
- EVIDENCE: `node --test --test-concurrency=1 test/audit-410-missions.test.js` | FAIL, 40/42, exit code 1, 437.95 s. `concurrent resume calls consume a paused job only once`, two cancellation races, admission, deadline, restart and related cases passed. Two failures remain: authorized lease handoff cancellation timed out waiting for `paused` (~39 s); startup queue recovery reached `deadline_exceeded` while the test expected `awaiting_acceptance` (~34 s). These may involve host/test deadline pressure but remain failures pending isolated reproduction.
- A name-filtered rerun of those two cases was started and remains in progress at checkpoint time; no result claimed yet. Do not launch another full suite until it finishes and the failures are understood.
- Independent reviewer for test changes inspected the direct in-memory lifecycle polling and found no coverage loss in the reviewed diff; this was static-only, not approval of the observed failing tests.
- Full `integrations/agents-runtime` suite: FAIL (captured output includes timeout/deadline failures); latest profile suites PASS. Root `npm run check` and `git diff --check` still need to be rerun after the newest registry/test changes.
- Parallax UI integration audit remains source-only: IPC/UI paths exist, but runtime E2E and complete function parity are not proven. CLI metadata is still not tied to the actual CLI binary and does not enable inventory/task routing.
- No commit, push, publication, deployment, paid provider call, destructive Git action or worktree cleanup was performed. Branch/HEAD unchanged: `codex/v41-parallax-integration` / `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7`. Preserve the dirty worktree and all existing staged/unstaged/untracked work.
- Official functional progress and ETA remain `NOT_VERIFIED` until the G00 atomic requirement ledger/denominator is reconciled and approved; this is not a zero-progress claim.

## Runtime test/check follow-up — 2026-12-22

- EVIDENCE: `node --test --test-concurrency=1 test/audit-410-missions.test.js` | PASS, 42 tests, 0 failures, exit 0, 173.22 s. This run includes corrected waits for pause transitions and the cross-process admission worker (60 s worker timeout; 240 s test timeout).
- EVIDENCE: `npm run check` in `integrations/agents-runtime` | PASS, `Syntax checked: 275 JavaScript files. Lint: 0 problems.`, exit code 0. The previous long run was traced to child `node --check` latency; the updated checker gives each child 15 s and reports the relative filename on failure. Several direct `node --check` calls for the observed files passed.
- The focused ACP trio remains PASS 44/44 from its prior current-tree run. No provider/model call, commit, push, publication or deployment was made.
- G00 parity/denominator remains unresolved; no official functional percentage or ETA is claimed. Runtime identity metadata still does not verify or route the actual CLI binary. Continue the full Parallax parity inventory and end-to-end integration work.
- Branch/HEAD: `codex/v41-parallax-integration` / `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7`; existing worktree changes are preserved.

## CLI binary identity binding slice — 2026-12-22

- Extended trusted ACP `cliAdapter` metadata to require an absolute in-container `binaryPath` and a 64-hex `binarySha256`, in addition to catalog ID/version/declaration. Traversal paths, malformed hashes and unsupported fields are rejected.
- Docker profile verification now copies both the ACP executable and the declared CLI binary from the digest-pinned, network-disabled container and verifies each SHA-256 before returning success. Existing cleanup/uncertain-effects handling applies to failure during the second copy/hash as well.
- This proves the declared CLI file content matches the packager-supplied hash in the selected image. It does NOT independently prove vendor identity or the declared version, discover the binary on the host, expose it through `cli_inventory`, or route a mission to the CLI; task capability remains unimplemented.
- EVIDENCE: `node --test --test-concurrency=1 test/acp-profile-registry.test.js test/docker-acp-process.test.js test/docker-acp-profile-verifier.test.js` | PASS, 45/45, exit 0, 7.33 s. Includes a negative CLI hash mismatch and confirmed container/temp cleanup.
- Follow-up needed: task routing must consume only the successfully verified profile binding; discovery must report this profile-local verified identity distinctly from host CLI discovery. Add production profile packaging and test task/reviewer execution end-to-end before claiming CLI integration.
- No paid calls, commit, push, publication or deployment.

## Runtime test follow-up after CLI profile slice — 2026-12-22

- The serial full runtime run after the previous checkpoint finished: `npm test -- --test-concurrency=1` | FAIL, 1,046 passed, 5 failed, 3 cancelled, 35 skipped (1,089 total), exit 1, duration 4,911,440 ms. Failures included concurrency/lifecycle waits, queue observation, and one filesystem recovery lock whose owner host identity was unknown. This is not a green full suite.
- Corrected test-only observation bounds/cleanup for swarm overlap, paused mission resume/cancel, mission admission, queue saturation and the structured-output escalation deadline. Provider gates now release through test cleanup when a wait fails. Runtime code and behavioral assertions were not changed by these fixes.
- EVIDENCE: filtered regression command over the eight previously failing or affected cases plus structured escalation | PASS, 9/9, 0 skipped, exit 0, 181,536.6 ms. Covers bounded worker slots, mission resume/cancel/admission, queue_full behavior, after-journal recovery, swarm overlap and configured structured escalation.
- The after-journal test failed once in the full run with `owner_host_identity_unknown`, then passed in the filtered recheck. `hostIdentity()` in the current Windows process returned a nonempty hash; whether the crash-fixture child can intermittently fail the registry identity query remains NOT_VERIFIED. The product lock policy remains fail-closed and was not weakened.
- The full runtime suite has not been rerun after the test fixture changes. Do not call runtime full-suite PASS. Docker/native Job Object dependent tests remain skipped or NOT_VERIFIED in this environment.
- Independent static Dyad review: current Parallax already has mission lifecycle/IPC contracts. It has no dedicated project preview or isolated CDP broker. Preview/CDP would add product scope; only Dyad's explicit outcome, authorization and lifecycle concepts are currently useful as a review checklist. No code was copied.
- `git diff --check` | PASS, exit 0; Git printed existing CRLF normalization warnings in unrelated dirty files.
- Branch/HEAD remain `codex/v41-parallax-integration` / `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7`. No commit or push. G00 atomic ledger remains unreconciled; official progress and ETA remain NOT_VERIFIED.

## CLI identity binding hardening — current block

- Updated `integrations/agents-runtime/src/acp-profile-registry.js`, `docker-acp-process.js`, `docker-acp-profile-verifier.js`, and `src/main/dz23-acp-profile-catalog.ts`: a declared CLI now must be the same path and bytes as the executable the pinned container launches. Removed redundant verification of a second binary that was not dispatched.
- Added regression coverage in `integrations/agents-runtime/test/acp-profile-registry.test.js`, `docker-acp-process.test.js`, `docker-acp-profile-verifier.test.js`, and `src/main/dz23-acp-profile-catalog.test.ts` for path/hash mismatch and verified executable binding.
- EVIDENCE: six focused runtime files | PASS, 96 total, 84 pass, 12 skipped, 0 fail, exit 0. Native Windows Job Object tests are among the skips.
- EVIDENCE: focused Electron profile catalog test | PASS, 10/10, exit 0.
- EVIDENCE: `npm run typecheck` | PASS, exit 0.
- EVIDENCE: runtime `npm run check` | PASS, 275 JavaScript files syntax-checked, 0 lint problems, exit 0.
- EVIDENCE: `git diff --check` | PASS, exit 0, existing line-ending warnings only.
- No real CLI launch, authentication, provider call, independent review, full suite, build, commit, push, or CI was performed. Branch/SHA remain `codex/v41-parallax-integration` / `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7`.
- Project progress and ETA remain NOT_VERIFIED: the canonical requirement denominator is not reconciled.

## Codex app-server smoke attempt — 2026-12-22

- Installed local Codex CLI probe: `codex-cli 0.172.0`; no model turn or paid provider request was made.
- Added an isolated app-server/MCP smoke script. EVIDENCE: `npm run smoke:codex-app-server` | FAIL, exit 1: initialize timed out after 30 seconds; root cause NOT_VERIFIED. Do not count Codex app-server as locally verified.
- EVIDENCE: `npm run check` in `integrations/agents-runtime` | PASS, 276 JavaScript files syntax-checked, 0 lint problems, exit 0.
- A temporary isolated directory remains at `C:\Users\lmpra\AppData\Local\Temp\parallax-codex-app-server-Jm9uCp`; cleanup did not succeed in the runner and was not retried through another mechanism.
- Branch/SHA remain `codex/v41-parallax-integration` / `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7`; the worktree was already broadly dirty and all unrelated changes were preserved. No commit, push, CI, build, full suite, or independent review was performed in this block.
- Formal percentage and ETA remain NOT_VERIFIED because the canonical matrix denominator and atomic requirement evidence are unreconciled.

## Codex app-server follow-up — 2026-12-22

- EVIDENCE: installed local Codex app-server through direct JavaScript entry point | PASS, exit 0: initialize, ephemeral read-only thread, local Parallax MCP discovery, and read-only `list_models` call. The isolated runtime returned 0 models. No model turn or provider call was started.
- Exact cause of earlier timeout remains NOT_VERIFIED because launch method and Windows environment changed together. This local smoke proves only the app-server/MCP bridge path; it does not prove model-backed execution, auth, CLI execution/review, writing, cancellation, or V4.1 completion.
- EVIDENCE: `git diff --check` | PASS, exit 0 (existing line-ending warnings only).
- Runtime `npm run check` after this adjustment is still running at this checkpoint. Update with its terminal result.
- Earlier failed probe directories remain in Windows temp; the successful direct-entry probe cleaned up its own temp directory. No unrelated processes were stopped.
- EVIDENCE: runtime `npm run check` completed | PASS, 276 JavaScript files syntax-checked, 0 lint problems, exit 0.

## Local test/build checkpoint — 2026-12-22

- Focused Electron CLI/ACP tests: PASS, 101 passed, 1 skipped, 4 files; agents-runtime ACP/CLI tests: PASS, 103 passed; root typecheck: PASS.
- Provider bridge Electron host/OAuth: PASS, 17 tests. Python provider bridge discovery/OAuth/service suite: PASS, 109 passed, 2 skipped when run with isolated `--basetemp`. First run's only exit failure was pytest shared-temp symlink cleanup `WinError 5`; isolated rerun exited 0.
- `npm run build`: PASS (typecheck + Vite renderer + Electron bundles). No install artifact/clean host validation.
- No actual vendor CLI mission, OAuth login, provider inference, full suite, or independent review was completed. CLI inventory-to-durable-mission executor/reviewer gap remains open.
- Matrix status remains 132 index rows NOT_VERIFIED; 823 legacy atom candidates remain unreconciled to V4.1. Official progress and ETA remain NOT_VERIFIED.
- Branch/SHA remain `codex/v41-parallax-integration` / `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7`; no push/commit. The worktree remains broadly dirty and was preserved.
