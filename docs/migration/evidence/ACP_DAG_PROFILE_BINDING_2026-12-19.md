# ACP DAG context binding (2026-12-19)

## Finding

`createTrustedDockerAcpMissionExecutor` selects a verified runtime from `job.nodes` and validates that every node in the bounded DAG has a main-process-approved profile mapping. `mission-dag.js` invoked the injected executor with only `{id, project_id, mission_id}`. As a result, the existing trusted composition could not validate its per-task binding when used through the actual mission manager.

## Change

- `mission-dag.js` now passes the manager-owned, normalized and validated `nodes` alongside the job identity to the trusted executor.
- `AcpDagExecutor` declaration now describes this required context.
- The mission-manager ACP test asserts the executor receives the normalized complete DAG and that ACP still completes without falling back to the provider delegate.

## Evidence

- `node --test --test-concurrency=1 integrations/agents-runtime/test/mission-manager-acp-executor.test.js integrations/agents-runtime/test/acp-runtime-composition.test.js` — PASS, 8/8, exit 0.
- `npm run typecheck` — PASS, exit 0.
- `git diff --check` — PASS, exit 0; existing CRLF/LF warnings only.
- Branch/SHA before these uncommitted edits: `codex/v41-parallax-integration` / `8d431417d46bc350cce8addaf9552b6593a90d49`.

## Limits

- This removes one integration contract mismatch. Electron still constructs the local agent runtime host without an ACP executor callback; it does not prove the main-process profile catalog is injected, consent is enforced for MCP dispatch, Docker sandbox works, or an ACP mission completes end to end.
- No container, CLI, provider, or mission was started. No matrix ID is promoted; the V4.1 matrix remains unreconciled at G00 and its rows remain `NOT_VERIFIED`.
- No commit, push, GitHub CI, merge, release, or deployment.
