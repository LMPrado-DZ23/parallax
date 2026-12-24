# ACP staged write broker dispatch — 2026-12-20

## Change

Connected ACP `fs/write_text_file` client requests to the trusted, explicitly injected staged-write callback. The callback is advertised only when the process was given that broker, validates the active session and request shape, accepts requests only during an active prompt, and caps file content at 256 KiB. ACP writes are serialized per session. A prompt waits for registered writes before reporting completion; session close reports whether pending writes settled, and `AcpProcessAgent.close()` fails closed if they did not.

The existing `executeAcpMissionTask` injects the staged-write callback only for `STAGED_EXECUTION`. `READ_ONLY_REVIEW` receives the read-only callback and no `writeTextFile`; its capability advertisement therefore remains read-only. Writes continue to flow through the existing staged broker, which checks workspace scope and protected paths and keeps changes in memory.

## Regression evidence

- `node --test test/acp-session.test.js test/acp-mission-executor.test.js test/mission-acp-dispatch.test.js` in `integrations/agents-runtime`: **PASS**, 58 passed, 0 failed, 0 skipped; exit code 0.
- The focused cases cover capability advertisement, active-prompt gating, foreign session rejection, the 256 KiB content bound, serialized concurrent writes, out-of-workspace path rejection by the in-memory staged broker, waiting for an in-flight write before prompt completion, unconfirmed close when a broker ignores the bounded wait, and reviewer read-only isolation.
- `node --test test/acp-session.test.js test/acp-process.test.js test/acp-mission-executor.test.js test/mission-acp-dispatch.test.js` before the final close-settlement change: **PASS**, 58 passed, 0 failed, 12 skipped; exit code 0. The process-level ACP test was among the skips because this Windows environment has no native Job Object addon. The session and executor tests did run.
- `node --test` full suite in `integrations/agents-runtime` after the final changes: **PASS**, 1,010 passed, 0 failed, 30 skipped; exit code 0; duration 443,498.6197 ms. The skips are platform/fixture conditional; they do not establish the native Windows Job Object integration in this checkout.
- `npm run check:agents-runtime-bundle` at repository root after the final changes: **PASS**, exit code 0. It rebuilt the runtime and smoke-tested that profile verification fails closed, MCP lists 39 tools, mission start is discoverable, and no mission was dispatched.
- `npm run typecheck` at repository root after the final changes: **PASS**, exit code 0.
- `npm run lint` at repository root after the final changes: **PASS**, exit code 0.
- `git diff --check` at repository root after the final changes: **PASS**, exit code 0; Git emitted line-ending normalization warnings for existing working-copy files, with no whitespace errors.
- The independent read-only review of the current diff found no confirmed defect. It confirmed serialization, prompt settlement, close fail-closed behavior, staged-broker path validation, and reviewer isolation. It did not execute tests or prove OS-level containment.
- The ACP JSONL peer enforces a 1 MiB per-frame limit (`integrations/agents-runtime/src/acp-jsonl-peer.js`); the write callback additionally enforces a 256 KiB UTF-8 payload limit. Some heavily escaped payloads can exceed the frame limit before reaching the broker and are rejected at the protocol layer.

## Remaining limits

- No real third-party ACP CLI was launched. The process-level integration test requires the native Windows Job Object addon, which is unavailable in this local test environment.
- No provider, OAuth, CLI account, or paid model was called. This change does not add universal task execution adapters for non-ACP CLIs, automatic ACP model selection, verified provider identity, or ACP billing limits.
- No matrix item is promoted by this change alone; matrix progress must remain based on its complete requirement criteria.
- No commit, push, publication, or deployment occurred.
