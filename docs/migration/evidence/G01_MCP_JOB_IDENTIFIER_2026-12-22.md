# G01 partial evidence — MCP job identifier entropy

Branch: `codex/v41-parallax-integration`  
HEAD before this uncommitted slice: `8d431417d46bc350cce8addaf9552b6593a90d49`  
State: `PARTIAL`; canonical G01 and overall V4.1 matrix remain `NOT_VERIFIED`.

## Change

Parallax MCP conversation/discussion jobs previously used four random bytes (32 bits) as a public `job_id`. They now use Node's `randomUUID()` (UUID v4, 122 random bits). The ID remains an opaque string and fits the existing 128-character MCP input limit. The server result test now extracts the UUID form.

Server shutdown now aborts jobs and waits for them to settle against one shared five-second deadline before closing the key page and MCP server. If a provider does not settle within that bound, shutdown continues and emits a warning. The current API does not expose that timeout as a separate shutdown result.

This reduces accidental collision and guessing risk. It is **not authorization**: an ID must not be treated as a principal or project permission. Per-client/project isolation and durable recovery remain separate open requirements.

## Verification

- `npm test -- --run src/mcp/jobs.test.ts src/mcp/server.test.ts`: PASS, 23/23.
- `npm run build`: PASS, exit 0. This includes the full TypeScript typecheck and production renderer/Electron builds.
- `node --test --test-concurrency=4 --test-reporter=spec integrations/agents-runtime/test/mission-fencing.test.js integrations/agents-runtime/test/mission-task-reconciliation.test.js integrations/agents-runtime/test/mission-dlq-redrive.test.js integrations/agents-runtime/test/mission-manager-acp-executor.test.js`: PASS, 71/71. This is local runtime fixture evidence for mission recovery/fencing/reconciliation/shutdown, not proof of real external CLI/provider operation.
- Independent read-only review found a stale legacy-ID regex in the cancel-job test; it was updated to UUID format and the 23/23 focused suite rerun. The review also questioned a per-job timeout multiplier; inspection shows `Promise.all` waits concurrently, and a shared absolute deadline is now explicit regardless.
- `git diff --check`: no whitespace errors; Git emitted existing CRLF-to-LF advisories for unrelated modified files.
- No provider calls, commit, or push.

## Scope limit

No V4.1 matrix row is marked verified by this change. It does not implement client/project authorization, persistence, or restart recovery. Shutdown settlement is bounded and does not prove that an abort-insensitive provider operation has stopped after the timeout.
