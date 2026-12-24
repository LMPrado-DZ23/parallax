# MCP CLI mission entry points

Base `8cc94e6f148bff9c317721c68c1e2db1af08c0b5`, branch `codex/v41-parallax-integration`. Local changes only.

Registered `cli_mission_review_start` and `cli_mission_patch_start` in the MCP server and bundle manifest. The desktop HTTP bridge admits only bounded fields; the main process binds the selected project and requires native consent before CLI dispatch. A patch is a textual proposal and is not applied automatically.

`npm run typecheck` — PASS, exit 0. `npm test -- --maxWorkers=1 src/mcp/runtime-bridge.integration.test.ts src/mcp/server.test.ts src/mcp/packaging.test.ts src/mcp/runtime-bridge.test.ts src/main/dz23-mcp-runtime-bridge.test.ts` — PASS, 62 tests, exit 0. The HTTP integration uses controlled desktop callbacks; no real CLI or paid provider was invoked. The first integration fixture used an invalid project ID and was corrected. A previous concurrent run also had a timing failure in an unrelated partial-response test.

Real installed CLI execution, native consent interaction and independent auditor identity remain subject to separate verification. No matrix row promoted and no remote CI for these changes.
