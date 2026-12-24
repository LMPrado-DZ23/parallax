# Parallax MCP — first DZ23 read-only runtime tools

## Change

Added the original DZ23 tool names `cost_estimate`, `routing_explain`, `mission_status_job`, `handoff_export`, `playbook_get` and `account_status` to the public Parallax MCP server, package manifest and plugin build. Each has a typed input schema and is marked read-only. Calls travel through the existing authenticated loopback desktop bridge and the selected-workspace `AgentRuntimeHost` grant.

The desktop callback applies a fixed six-name allowlist, confirms each name is already listed by the current host grant, serializes calls through the existing busy gate, propagates MCP cancellation through the loopback request, and invokes the existing policy-enforcing host. The loopback route independently rejects other tool names and unexpected top-level argument keys. The host continues to deny policies marked billable. There is no generic arbitrary-runtime dispatch in this change.

`cost_estimate` and `routing_explain` remain local dry-run inspections; neither sends a provider request. `mission_status_job` reads a job status and does not start, resume, retry or dispatch one. `handoff_export` and `playbook_get` are local memory/prompt projections and do not alter mission state or execute returned text. `account_status` may run the runtime's built-in local CLI authentication-status commands; it makes no inference calls. Its projection omits the gateway URL, raw account identifiers and credentials, derives provider selection from validated status entries, and rejects unknown account/gateway properties.

## Files changed by this slice

- `src/mcp/server.ts`
- `src/mcp/runtime-bridge.ts`
- `src/main/dz23-mcp-runtime-bridge.ts`
- `src/main/index.ts`
- `mcpb/manifest.json`
- `src/mcp/packaging.test.ts`
- `src/mcp/server.test.ts`
- `src/mcp/runtime-bridge.test.ts`
- `src/mcp/runtime-bridge.integration.test.ts`
- `src/main/dz23-mcp-runtime-bridge.test.ts`

These paths already contained extensive work in the shared dirty worktree. This evidence records the newly added read-only bridge slice; it does not claim exclusive ownership of all existing modifications in those files.

## Verification

Environment: Windows local worktree, branch `codex/v41-parallax-integration`, repository HEAD `8d431417d46bc350cce8addaf9552b6593a90d49`. The changes remain uncommitted and unpublished.

- Focused MCP/host suite after all six tools, strict account projection and cancellation propagation: `npm test -- --maxWorkers=3 src/mcp/server.test.ts src/mcp/runtime-bridge.test.ts src/mcp/runtime-bridge.integration.test.ts src/main/dz23-mcp-runtime-bridge.test.ts src/mcp/packaging.test.ts src/main/agent-runtime-host.test.ts` — PASS, 6 files / 48 tests, exit 0.
- `npm run typecheck` after the final source change — PASS, exit 0.
- `npm run build:plugin` after the final source change — PASS; generated `plugins/parallax/server/parallax-mcp.cjs`, exit 0.
- `npm run build` after the final source change — PASS; typecheck, Vite production bundle and Electron main/preload bundles completed, exit 0.
- Broad `npm test -- --maxWorkers=4`, run before the account_status addition in this follow-up — FAIL, 64 files / 550 passed / 1 skipped / 3 timed out (exit 1). Timed out tests: `src/main/dz23-mcp.test.ts` project-state isolation, `src/main/dz23-mission-runtime-session.test.ts` cancellation cleanup, and `src/main/provider-bridge-host.integration.test.ts` packaged Windows sidecar startup. The full suite has not been rerun after account_status was added.
- Reproduced each timed-out test in isolation: the project-state test passed (1 passed / 15 skipped); mission cleanup passed (1 passed / 26 skipped); packaged sidecar integration passed (2 passed). This supports a concurrency/slow-start explanation but does not prove it; broad-suite status remains FAIL, not PASS.
- `git diff --check` — exit 0; Git printed line-ending normalization warnings for other files already modified in the worktree.
- No provider API/CLI invocation, paid request, OAuth flow, commit or push was made in this slice.
- No provider API/CLI invocation, paid request, OAuth flow, commit or push was made in this slice.

Tests exercise MCP tool listing and dispatch with controlled runtime callbacks, authenticated loopback validation and rejection of unknown tools/extra keys. MCP cancellation propagation is covered by a dedicated test. Existing host tests continue to establish that billable `delegate` and `mission_start` are not authorized by the read-only grant. The current broad regression suite has three timeouts as listed above. This work does not prove real external MCP-client behavior, a live Electron owner session, successful job lookup against a production-installed user state, full DZ23 MCP parity, or end-to-end independent review.

## Matrix effect and remaining work

This closes only one small local contract slice relevant to G01, U03, U16 and H13. It does not meet those requirements' complete criteria. Twelve original DZ23 names remain absent from public Parallax MCP, including execution, consensus, provider discovery/verification, write-authorized memory operations, full mission control and sandbox validation. Original schemas, errors, progress, cancellation and owner cost-consent flows still need integration and real-client verification. G00 remains unreconciled; no requirement ID is promoted and formal progress remains `0/132`.

## Follow-up slice: `discover_models`

Added the original DZ23 `discover_models` operation to the same fixed MCP runtime-inspection path. Its typed public arguments are `provider`, `refresh` and `cache_only`; the loopback and client bridge reject unexpected keys and malformed provider names. `cache_only: true` avoids a provider request. A normal/refresh catalog operation can contact configured `/models` endpoints, so no such request was made in this block. The desktop host’s existing policy authorizes it as non-billable provider discovery.

The public projection accepts the runtime’s known catalog shape but omits `base_url`, raw `error`, HTTP status and extra model fields; it emits only provider name, success flag, model IDs, bounded owner labels, count, kind and cache timestamp. The integration fixture included a private URL, raw error and secret-shaped model property; the public MCP test asserts all are absent.

Evidence for this slice: `npm run typecheck` PASS; focused MCP/host suite (same command above) PASS, 6 files / 48 tests; `npm run build:plugin` PASS; `npm run build` PASS; `git diff --check` PASS. No external provider request, payment, commit or push was made. HEAD remains `8d431417d46bc350cce8addaf9552b6593a90d49`; the working tree remains dirty and uncommitted.

Eleven original DZ23 MCP tool names remain absent by exact name: `consensus`, `delegate`, `health_check`, `memory_checkpoint`, `mission_claim`, `mission_release`, `mission_start`, `patch_validate`, `project_init`, `swarm_run` and `verify_model`. This name comparison is not a behavioral parity verdict. No canonical matrix rows were promoted; formal progress remains `0/132`.

### Broad suite recheck after `discover_models` integration

On the current dirty worktree at HEAD `8d431417d46bc350cce8addaf9552b6593a90d49`, reran `npm test -- --maxWorkers=3` after the `discover_models` addition: PASS, 64 files, 555 passed, 1 skipped, exit 0 (50.97 seconds). The three prior broad-suite timeouts did not reproduce in this run. This is evidence for the current local state only; it does not itself verify the 132 GOAL requirements or external provider connectivity. The earlier failure remains part of historical evidence but is superseded for current broad-suite status by this successful rerun.

## Current frozen source correction (G00)

This earlier slice was measured against a 28-name DZ23 inventory. The frozen current source at DZ23 SHA `57233db61b4317b9678e217c326d8f7db9fbdb5f` defines 45 tool names; the Parallax public MCP at destination HEAD `8d431417d46bc350cce8addaf9552b6593a90d49` defines 26. Exact-name overlap is 17, leaving 28 DZ23 names absent by exact name. This does not determine behavioral equivalence. Use `G00_MCP_HTTP_FUNCTION_INVENTORY_2026-12-21.md` for the current list and `G00_MISSION_MCP_CONTRACT_COMPARE_2026-12-21.md` for the mission-contract comparison.
