# ACP session/load protocol support and route-ledger failure recovery — 2026-12-23

## Scope

This block adds the ACP v1 `session/load` client operation with capability gating and correct handling of replayed `session/update` notifications. It also fixes a route-attempt ledger persistence failure that could copy an uncommitted `result_received` event into a later uncertain-task checkpoint.

This is not proof of durable native session storage, session identity binding to a user/account/project, restart recovery, or a real CLI implementation of `loadSession`. It does not promote any V4.1 matrix row or establish project completion.

## ACP protocol behavior

- `AcpSession.loadSession(sessionId, {cwd, timeoutMs})` accepts a bounded opaque ID and an absolute working directory.
- It sends `session/load` only when the negotiated ACP v1 `agentCapabilities.loadSession` is exactly `true`; missing or false capability fails closed without a wire request.
- It binds the provisional session ID before dispatch so history replay notifications arriving before the `session/load` response are associated with the requested session.
- A protocol error clears the provisional ID and returns to `initialized`; an ambiguous transport outcome remains `uncertain`.
- `AcpProcessAgent` exposes the same operation. It sends no MCP servers, credentials, or extra workspace roots.

The ACP v1 specification requires clients to check `loadSession` before calling `session/load` and describes replay through `session/update`: <https://github.com/agentclientprotocol/agent-client-protocol/blob/main/docs/protocol/v1/session-setup.mdx> (sections “Checking support” and “Loading a session”, accessed 2026-12-23). This protocol support alone does not prove any installed agent has the capability or retains sessions across process/container restarts.

## Route ledger correction

`createRouteAttemptRecorder` now snapshots the previous event prefix and binding before appending. If its checkpoint rejects, it restores that last known prefix before raising `provider_effect_unknown`. The mission manager can then persist an uncertain task without including the event whose own checkpoint failed.

The regression injects a failure only when `result_received` would be written. It verifies the mission is stored as `uncertain`, with `attempt_status=outcome_unknown`, and with only the durable `prepared` route event retained.

An independent read-only reviewer identified this P2 in the preceding route-ledger slice. After the correction, the same reviewer confirmed the P2 resolved in `mission-dag-support.js` and the new test; the reviewer did not run tests.

## Evidence

- `node --test test/acp-session.test.js test/mission-manager-acp-executor.test.js` from `integrations/agents-runtime`: **PASS**, 52/52, 0 failed, exit code 0.
- `npm run check` from `integrations/agents-runtime`: **PASS**, syntax checked 283 JavaScript files, lint 0 problems, exit code 0.
- `git diff --check` for the worktree: **PASS**, exit code 0; only the existing checkpoint CRLF normalization warning was emitted.
- Previous commit `66ab5d7` CI run `51253433424`: all four jobs **success**. This run predates the current `session/load` and persistence-failure changes; CI for the current changes is pending the authorized work-branch push.

## Remaining verification

- `session/load` was exercised with protocol fixtures only. No live ACP agent was called; no paid provider request was made.
- No ACP runtime in this block is shown to advertise `loadSession=true` or to persist sessions across process restart.
- No secure persistent store or principal/account/project binding for the opaque session ID was added. Native-session continuity and V3.2 §09 therefore remain `NOT_VERIFIED`.
- The route ledger still records bounded attempt state and a route fingerprint; it is not a cryptographically tamper-proof audit log.
- Matrix states remain unchanged; no official project percentage or day estimate is derived from this block.
