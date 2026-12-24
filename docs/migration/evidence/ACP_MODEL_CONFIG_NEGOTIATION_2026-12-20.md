# ACP model config negotiation — 2026-12-20

## Change

Implemented support for ACP v1 model-category session config options in the Parallax ACP client:

- `session/new` model options are read from the agent response, bounded and validated, including grouped select values.
- `session/options` is available before session creation only if the agent advertises `sessionCapabilities.options`; it sends only the authorized `cwd`, does not create a session, and returns bounded model choices.
- `AcpSession.modelOptions` and the `AcpProcessAgent.modelOptions` forwarding getter expose only the current model selector state reported by the ACP agent.
- `setModel(value, {configId})` only sends values advertised by the current session. If exactly one model option exists, its ID can be omitted.
- A successful model change requires the ACP response to return the complete options list and confirm the requested current value. A missing or malformed state receipt makes the session uncertain, preventing a prompt from proceeding on an unknown model state.
- `config_option_update` refreshes reported model state. Malformed state clears the cached choices and marks the session uncertain.

This makes model options exposed by ACP agents selectable through the supported protocol surface. It does not yet connect automatic complexity routing to the mission start/binding path.

## Verification

- `node --test test/acp-session.test.js test/acp-mission-executor.test.js test/mission-acp-dispatch.test.js` in `integrations/agents-runtime` after the final changes: **PASS**, 66 passed, 0 failed, 0 skipped; exit code 0.
- `node --test --test-concurrency=4` in `integrations/agents-runtime` after the final code and test changes: **PASS**, 1,018 passed, 0 failed, 30 skipped; exit code 0; duration 455,961.299 ms.
- Contention diagnostic: an earlier default-concurrency full run reported 1 failure in the pre-existing `roadmap-420.test.js` resume test after its 30-second wait expired; the same test passed isolated (1/1, 4.56 s), and the full run at concurrency 4 passed it (about 3.8 s). The default-concurrency run's 1,017 other tests passed and 30 were skipped. Preserve the failed run in the evidence history; do not use it as the passing gate.
- `npm run typecheck` at repository root: **PASS**, exit code 0.
- `npm run lint` at repository root: **PASS**, exit code 0.
- `npm run check:agents-runtime-bundle` at repository root: **PASS**, exit code 0. The bundle smoke test reported 39 MCP tools, `mission_start` discoverable, profile verifier failing closed, and no mission dispatched.
- `git diff --check` on changed runtime/evidence paths: **PASS**, exit code 0.
- Independent adversarial read-only review of `acp-session.js`, `acp-process.js` and `acp-session.test.js`: no confirmed defect. The reviewer did not execute tests or use a live ACP agent.
- Independent read-only review of `getSessionOptions`: no confirmed defect in capability gating, success/error/timeout/close states, read-only pre-session behavior, or treatment of agent-returned options. The reviewer did not execute tests or use a live ACP agent.

## Protocol basis

The ACP v1 session config options specification says model options use a `select` config option with category `model`; the value must come from the advertised option list, and `session/set_config_option` returns the complete current config state. See [ACP v1 Session Config Options](https://agentclientprotocol.com/protocol/v1/session-config-options).

## Evidence limits and next work

- No third-party ACP CLI was launched and no API/OAuth/provider/model call was made.
- The selected value is confirmed only as the ACP agent's reported session configuration. It is not cryptographic proof of the upstream model, provider, account, or bill.
- The mission executor does not yet choose a model from these options based on complexity or failure history. Routing metadata, model-choice policy, consent display, immutable recovery binding, and real CLI compatibility still require integration and tests.
- No V4.1 matrix requirement is promoted by this change alone.
- No commit, push, publication, or deployment occurred.
