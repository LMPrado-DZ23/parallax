# Runtime mission shutdown settlement — local evidence (2026-12-20)

## Scope

On graceful DZ23 runtime shutdown, active local mission jobs now receive an abort request and the process waits up to the configured shutdown grace period for executor cleanup and mission persistence. If cleanup is not confirmed, the runtime logs `mission_shutdown_unconfirmed`, exits non-zero and leaves shared mission storage open rather than reporting a clean close.

## Changed files

- `integrations/agents-runtime/src/mission-manager.js`: added `missionShutdown`, which aborts active in-process jobs with a typed cancellation reason, awaits their settlement within a bounded grace period, and returns pending job IDs on timeout.
- `integrations/agents-runtime/src/server.js`: invokes mission settlement after stopping queue dispatch and draining/aborting the transport. Unconfirmed cleanup exits non-zero without closing memory.
- `integrations/agents-runtime/test/mission-manager-acp-executor.test.js`: added settled and timeout cases using a synthetic ACP executor and explicit cleanup gate.

## Verification

- `node --test integrations/agents-runtime/test/mission-manager-acp-executor.test.js` — PASS, 6/6, exit 0.
- `npm run check:agents-runtime-bundle` — PASS; runtime bundle built, MCP listed 39 tools, no mission dispatched, exit 0.
- `npm test` — PASS, 59 files, 505 passed, 1 skipped, 0 failed, exit 0.
- `npm run typecheck` — PASS, exit 0.
- `npm run lint` — PASS, exit 0.
- `npm run build` — PASS, renderer and Electron main/preload bundles produced, exit 0.
- `git diff --check` — PASS, exit 0, with existing line-ending normalization warnings.

## Limits

- Tests exercise the mission manager's abort/settlement behavior, not an OS-delivered SIGINT/SIGTERM against a live Electron or packaged runtime process.
- An executor that ignores abort beyond the grace period remains an unresolved external side effect; runtime now reports the unconfirmed condition and exits non-zero. Durable mission recovery and receipt reconciliation still determine the eventual job outcome.
- No live CLI/provider/ACP work, external service, spending, commit, push, CI or deployment was used.
- Canonical V4.1 matrix remains 131/131 `NOT_VERIFIED`; this block does not promote a requirement.

## Provenance

Working checkout: `work/parallax-unification`; branch `codex/v41-parallax-integration`; HEAD `8d431417d46bc350cce8addaf9552b6593a90d49` (local worktree, uncommitted).
