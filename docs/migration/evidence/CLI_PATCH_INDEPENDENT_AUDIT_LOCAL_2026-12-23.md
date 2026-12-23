# CLI patch independent audit local verification — 2026-12-23

## Implemented behavior

- Reading the persisted `cli-patch` artifact returns its author CLI identity along with the diff and digest.
- The Parallax missions panel filters that author CLI from the reviewer selector for the selected patch mission.
- The audit action sends the full diff in a separate read-only CLI review mission. The existing consent dialog still gates dispatch; no workspace path or write tools are given to the reviewer.
- Missing author identity is an error. The UI will not claim independence without it.

## Verification

- `node --test test/mission-acp-dispatch.test.js` in `integrations/agents-runtime`: PASS, 18 tests.
- `npm test -- --run src/renderer/src/components/AgentRuntimePanel.test.ts`: PASS, 9 tests.
- `npm run typecheck`: PASS.
- `npm run lint`: PASS.
- `git diff --check`: PASS.

## Limits

- No real CLI execution or paid inference call was made. Provider-level auditor independence remains NOT_VERIFIED.
- A diff larger than the review prompt bound is rejected by the existing consent/runtime input validation; it is not silently truncated.
- Full sandbox validation and application of the diff remain a separate next integration step.
