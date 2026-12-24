## CLI profile catalog parity slice — 2026-12-22

### Scope

Aligned the Parallax desktop ACP profile catalog with the already-present runtime `cliAdapter` contract. This makes a locally declared CLI binding persist and pass through catalog re-verification. It does not connect a discovered CLI to mission task execution.

### Changes

- `src/main/dz23-acp-profile-catalog.ts`: accepts the optional five-field CLI adapter declaration; validates its catalog ID against the shared discovery catalog, version, absolute POSIX path, SHA-256, and `operator/packager-declared` attestation. Existing ACP profiles without this optional field remain accepted.
- Native owner consent shows the CLI ID/version, binary path, digest, and the limited meaning of the attestation. The public profile DTO remains free of the local binary path and digest.
- `src/main/dz23-acp-profile-catalog.test.ts`: enrollment/persistence/resolve and malformed declaration cases.

### Evidence

- `npx vitest run src/main/dz23-acp-profile-catalog.test.ts --maxWorkers=1 --pool=threads` — PASS, 10/10, exit 0.
- `node --test test/acp-profile-registry.test.js` from `integrations/agents-runtime` — PASS, 12/12, exit 0.
- `npm run typecheck` — PASS, exit 0 (`tsconfig.json`, `tsconfig.node.json`, and `tsconfig.mcp.json`).
- `git diff --check` — PASS, exit 0; Git emitted existing working-tree CRLF normalization warnings for unrelated modified files.

### Limitations and next work

- Static inventory found `cli_inventory` and desktop `CliAgents` discovery/turn APIs separate from ACP mission dispatch. No verified adapter routes these CLI declarations into mission execution. Do not mark a CLI as an executor because it is discovered or because its binary digest matches a local declaration.
- Actual CLI subprocess workspace scoping, executor/reviewer role dispatch, output-to-task contract, cancellation propagation, timeout, and recovery remain NOT_VERIFIED for the mission path.
- This slice does not verify vendor authenticity or an installed host CLI. The attestation is explicitly operator/packager-declared.
- No commit, push, release, or publication was performed.

### Checkout

- Repository: `LMPrado-DZ23/parallax`
- Branch: `codex/v41-parallax-integration`
- HEAD at verification: `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7`
- Existing staged, unstaged, and untracked work was preserved.

### Cross-project verification recheck

- Parallax `npm run build` — PASS, exit 0 (typecheck, Vite production build, Electron build).
- Parallax `npm test -- --maxWorkers=1 --pool=threads` — PASS, 73 files, 644 passed, 1 skipped, exit 0.
- Provider Bridge `python -m pytest tests -q --basetemp "$env:TEMP\\pt-v41-provider-20261222"` — PASS, 320 passed, 2 skipped, exit 0. A default long-path pytest temp location failed during Windows file copying/cleanup; the short temp path completed the same suite.
- Agents runtime `npm test -- --test-concurrency=1` — FAIL, 1,057 passed, 2 failed, 30 skipped, exit 1. Both failures were `deadline_exceeded` in `test/structured-output-escalation.test.js` under the full serial suite. Immediate isolated rerun `node --test test/structured-output-escalation.test.js` — PASS, 9/9, exit 0. Treat the two full-suite timeouts as unresolved suite-order/load sensitivity until a repeat full run or root-cause analysis proves otherwise; do not report the runtime suite as fully passing.
- Some runtime cases remain skipped because the Windows Job Object/native workspace addon is unavailable or unconfigured in this process; skipped cases are not PASS evidence.
- The profile `cliAdapter` catalog slice remains metadata/consent only. Existing mission dispatch still invokes the ACP profile executable; a CLI-to-mission execution adapter is not demonstrated by these tests.
- No commit or push was performed. HEAD remains `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7` on `codex/v41-parallax-integration`.

### Runtime wait/deadline regression follow-up

- An additional full serial Agents-runtime run completed with **1,046 passed, 5 failed, 3 cancelled, 35 skipped** (1,089 tests; exit 1). It took 4,911,440 ms. Failures included several synchronization waits, a full-queue counter assertion, and a filesystem recovery lock timeout. This is a failing full-suite result, not PASS evidence.
- Inspection showed mission tests could leave provider-call promises blocked when a pre-dispatch wait failed, and several concurrency tests had fixed 6–30 second observation windows. These fixtures measure concurrency/lifecycle invariants, so their waits now have longer explicit bounds and blocked provider gates are released in test cleanup. No product runtime code or acceptance assertion was changed in this follow-up.
- The structured-output escalation test cases now state a 60-second delegation deadline explicitly; the helper default is 20 seconds. The configured dispatch count and output/error expectations remain unchanged.
- Filtered regression command covering the previously failing swarm, mission admission/resume/cancel, queue saturation, after-journal recovery, and structured escalation cases — PASS, 9/9, exit 0, 181,536.6 ms:
  `node --test --test-concurrency=1 --test-name-pattern="swarm can run more workers than providers|resume keeps the original goal|cancelling a paused mission persists|mission admission enforces global|a full delegation queue fails|filesystem task reconciliation recovers after-journal|swarm dispatches different roles|swarm overlap proof tolerates|two invalid structured responses trigger one configured escalation" test/advanced.test.js test/audit-410-missions.test.js test/audit-round2.test.js test/mission-task-reconciliation.test.js test/router.test.js test/structured-output-escalation.test.js`
- `node --input-type=module -e "import {hostIdentity} from './src/host-identity.js'; console.log(JSON.stringify({platform:process.platform,hostIdentity:await hostIdentity()}))` — PASS, returned a nonempty hashed host identity in this process. This does not prove that the child fixture always obtains the same identity. The full-suite lock failure was `owner_host_identity_unknown` and the filtered after-journal rerun passed; intermittent child host-identity availability remains NOT_VERIFIED. Fail-closed lock removal was preserved.
- Independent static Dyad audit found current mission lifecycle and IPC contracts in Parallax, but no dedicated project preview or per-run CDP broker. Preview/CDP remain a separate capability and are not part of this integration slice. No Dyad code was copied.
- The full Agents-runtime suite has **not** been rerun after the fixture changes. Runtime full-suite status remains FAIL/NOT_RELEASE_READY until that run passes or remaining failures are resolved. Native-dependent skips remain NOT_VERIFIED.
- No commit or push was performed; HEAD remains `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7`.
