# CLI patch independent audit local verification — 2026-12-23

## Implemented behavior

- Reading the persisted `cli-patch` artifact returns its author CLI identity along with the diff and digest.
- The Parallax missions panel filters that author CLI from the reviewer selector for the selected patch mission.
- The audit action sends the full diff in a separate read-only CLI review mission. The existing consent dialog still gates dispatch; no workspace path or write tools are given to the reviewer.
- Missing author identity is an error. The UI will not claim independence without it.

## Verification

- `npm test -- --run src/main/cli-review-consent.test.ts src/main/cli-mission-executor.test.ts src/renderer/src/components/AgentRuntimePanel.test.ts`: PASS, 25 tests.
- `node --test integrations/agents-runtime/test/mission-acp-dispatch.test.js`: PASS, 19 tests.
- `npm run typecheck`: PASS.
- `npm run lint`: PASS.
- `npm run check:agents-runtime-bundle`: PASS; 40 runtime tools discovered and no mission dispatched by the smoke check.
- `npm run build`: PASS (typecheck, Vite production renderer, Electron bundles).
- `git diff --check`: PASS.

## Independent review remediation

- The renderer now checks project, source mission, task ID, author, length, and SHA-256 before showing a patch artifact.
- The main process re-reads the persisted source artifact at audit start, checks its scope and digest, and rejects the source CLI as reviewer before asking for consent. The review mission is bound to source mission ID and digest; it sends the complete bounded diff and fails rather than truncating it.
- CLI output collection stops retaining deltas after the configured cap and requests cancellation. The DAG rejects worker output above its persistence cap; exact-boundary output remains readable, while oversized output is failed instead of truncated into a seemingly complete artifact.
- Focused tests cover source binding, digest mismatch, same-author rejection, exact/over-limit DAG persistence, and cancellation after oversized streamed output.
- Independent re-review found no remaining high/medium issue in the corrected diff. It noted a low evidence gap: local tests do not execute a real CLI to independently confirm the selected reviewer identity; provider-level execution remains NOT_VERIFIED.

## Limits

- No real CLI execution or paid inference call was made. Provider-level auditor independence remains NOT_VERIFIED.
- A diff larger than the review prompt bound (30,000 characters) is rejected; it is not silently truncated.
- Full sandbox validation and application of the diff remain a separate next integration step.
