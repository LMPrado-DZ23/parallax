# MCP CLI patch audit

Local working tree on `codex/v41-parallax-integration`, base `8cc94e6f148bff9c317721c68c1e2db1af08c0b5`.

Added MCP operations `cli_mission_patch_read` and `cli_mission_patch_audit_start` to the server and bundle manifest. Both bridges validate bounded input. The desktop routes audit requests through the existing consent flow, which checks the source mission, full content digest and distinct CLI ID before dispatch. The read operation is restricted to the selected project and `cli-patch` task.

`npm test -- src/mcp/runtime-bridge.integration.test.ts` — PASS, 1 test, exit 0, before the final additional HTTP input guard. This test uses real MCP/loopback transport with controlled desktop callbacks.

`npm test -- --maxWorkers=1 src/main/cli-review-consent.test.ts src/mcp/packaging.test.ts src/mcp/server.test.ts src/mcp/runtime-bridge.test.ts src/main/dz23-mcp-runtime-bridge.test.ts` — PASS, 71 tests, exit 0. `npm run typecheck` and `npm run lint` — PASS, exit 0.

The first integration attempts exposed missing HTTP allowlist entries; these were corrected. Actual CLI execution, distinct underlying model identities and installed desktop consent were not exercised. No paid calls or push. No canonical matrix row promoted.

The desktop audit now also resolves the author and reviewer executable paths and compares file identity where available. Different CLI IDs pointing at the same executable are rejected before consent. `npm test -- src/main/cli-review-consent.test.ts` passed 11 tests, including the alias refusal. Typecheck and lint passed afterward. Different wrapper files can still invoke the same underlying model; model independence remains unverified.
