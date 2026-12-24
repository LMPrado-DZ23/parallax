# G00 — MCP and HTTP source inventory (name-level)

This is a code-derived name inventory for three materially different states: frozen DZ23 `main`, the owner's dirty DZ23 worktree that must be preserved, and the runtime copied into the Parallax worktree. It is a search/index aid, not a parity decision. Equal names do not prove matching schemas, permissions, state, lifecycle, errors, cancellation, progress or output.

## DZ23 frozen `main` MCP tool definitions

Source: `work/source-dz23-current/src/tools.js`, frozen DZ23 source HEAD `57233db61b4317b9678e217c326d8f7db9fbdb5f`, tree `e57af3118057abea5895ce2ba11c075d3fc31009`, clean working tree. Method: executed exported `buildTools()` and counted returned `name` fields.

Count: **28 distinct names**.

SHA-256 of this frozen file: `4EFCAB6862B009D8795182AB66E189F0BA75B278493272A2691B5363FD29DF87`.

```text
account_status
consensus
cost_estimate
delegate
discover_models
git_readonly
handoff_export
health_check
list_models
memory_checkpoint
mission_cancel
mission_claim
mission_list
mission_pause
mission_release
mission_resume
mission_start
mission_status
mission_status_job
patch_validate
playbook_get
project_init
provider_inventory
routing_explain
swarm_run
verify_model
workspace_read
workspace_search
```

## DZ23 owner's dirty worktree and integrated runtime

The owner's local source worktree is `C:\Users\lmpra\.codex\worktrees\goal-dz23\dz23-subagents-universal-mcp`, branch `codex/goal-v3.1-g03`, HEAD `2a2c8085b7e41a52154f54d48647158780845191`, with 39 staged/unstaged paths at observation. Its current `src/tools.js` returns **41** names from `buildTools()`; this dirty worktree is preserved separately from clean `main`.

The Parallax-integrated `integrations/agents-runtime/src/tools.js` working file returns **45** names. It contains all 41 names from the dirty DZ23 worktree plus four names: `cli_inventory`, `mission_cancel_local`, `mission_staged_proposals`, and `mission_staged_proposals_discard`. This file is modified in the Parallax worktree and must not be mislabeled as the frozen upstream `main` file.

SHA-256 of dirty DZ23 `src/tools.js`: `D14009F14A052C9C013A55338F2DE4A5D420BD526EAEF873D13D1B505F8677DE`. SHA-256 of the integrated runtime working file: `0CC484B92827835B44D5161C344F0920513DEC7F746F321986792F2F81E4F5C6`.

## Parallax public MCP tool definitions

Source: `src/mcp/server.ts`, dirty Parallax worktree at HEAD `8d431417d46bc350cce8addaf9552b6593a90d49`. Method: multiline-aware `registerTool(...)` extraction over the full source file; a focused MCP server test also checks the exact registered name set.

Count: **32 distinct names**, no duplicate registrations.

SHA-256: `src/mcp/server.ts` `3135CD91E03420DE4FCFD8C0FB107B55AA082FD465B8F8673F28BB8B0A6BA24C`; `src/mcp/server.test.ts` `802173B4BA85EB90F76EF3AC34B5703C69C1F24ED5729BDCA0F11B167BF26945`.

```text
account_status, acp_profiles, ask_models, cli_inventory, configure_keys,
cost_estimate, desktop_target_action, desktop_targets, discover_models,
get_results, git_readonly, group_discussion, handoff_export, list_models,
list_projects, mission_cancel, mission_list, mission_pause, mission_resume,
mission_start_acp, mission_start_provider, mission_status, mission_status_job,
playbook_get, provider_catalog, provider_gateway_status, provider_inventory,
provider_oauth_begin, provider_oauth_cancel, routing_explain, workspace_read,
workspace_search
```

## Exact-name set comparison

| Compared DZ23 state | DZ23 names | Parallax names | Shared names | DZ23 names absent in Parallax |
|---|---:|---:|---:|---:|
| Frozen clean `main` at `57233db` | 28 | 32 | 17 | 11 |
| Owner's dirty worktree at `2a2c808` | 41 | 32 | 17 | 24 |
| Integrated runtime working file | 45 | 32 | 18 | 27 |

For the dirty DZ23 worktree, the 24 missing exact names are `budget_reservations_list`, `budget_system_reconcile`, `budget_system_reconcile_decide`, `budget_system_reservations_list`, `consensus`, `delegate`, `health_check`, `memory_checkpoint`, `memory_erase_confirm`, `memory_erase_preview`, `mission_claim`, `mission_release`, `mission_start`, `mission_task_dlq_redrive`, `mission_task_dlq_redrive_preview`, `mission_task_reconciliation_decide`, `mission_task_reconciliation_open`, `mission_task_reconciliation_preview`, `mission_task_reconciliation_redrive`, `patch_validate`, `patch_validate_approve`, `project_init`, `swarm_run`, and `verify_model`.

For the integrated runtime working file, the 27 missing exact names add `mission_cancel_local`, `mission_staged_proposals`, and `mission_staged_proposals_discard` to the 24-name dirty-source list above. `cli_inventory` is shared with the integrated runtime but absent from the frozen `main` and dirty source worktree inventories.

Parallax has 15 exact-name tools beyond clean DZ23 `main` or the owner's dirty worktree: `acp_profiles`, `ask_models`, `cli_inventory`, `configure_keys`, `desktop_target_action`, `desktop_targets`, `get_results`, `group_discussion`, `list_projects`, `mission_start_acp`, `mission_start_provider`, `provider_catalog`, `provider_gateway_status`, `provider_oauth_begin`, and `provider_oauth_cancel` (14 beyond the integrated runtime, where `cli_inventory` is present).

The old `rg -o "registerTool\\('[a-z0-9_]+"` command missed multiline registrations: it counted 26 and incorrectly marked `list_models` absent. The corrected count is 32; `src/mcp/server.test.ts` expects the exact same 32 names. `npm test -- --maxWorkers=1 src/mcp/server.test.ts` passed 13/13 tests, exit 0, on the current working tree. Name comparison still does not establish semantic equivalence. In particular, `mission_start`, `mission_start_acp`, and `mission_start_provider` are separate names and their contracts must be compared independently.

## Public and internal DZ23 operation boundary

A read-only source scan compared the owner's 24 exact DZ23 tool names absent from Parallax against the Parallax public tool list, host client calls and mission UI. It found **no `PUBLIC_EXACT` registration** for those 24 names; `src/mcp/server.test.ts:118` fixes the public set of 32 names. This is a name-level result only.

| DZ23 tool or family | Current Parallax observation | Evidence and limit |
|---|---|---|
| `budget_reservations_list` | `INTERNAL_CALL_PROVEN` | `src/main/dz23-mcp.ts:443` calls the named tool; `src/main/dz23-mcp.test.ts:197–250` exercises the real stdio runtime path and asserts returned active reservation totals. |
| `verify_model` | `INTERNAL_CALL_PROVEN` | `src/main/dz23-mcp.ts:617` calls the named tool; `src/main/dz23-mcp.test.ts:17–42` verifies the host-to-runtime call and uses a one-call local gateway fixture. It does not contact the public provider. |
| `mission_start` | `POSSIBLE_EQUIVALENT_ONLY` | Public `mission_start_acp` and `mission_start_provider` are separately registered at `src/mcp/server.ts:291,300`. Distinct policy/transport paths; no equivalence claim. |
| `delegate`, `consensus`, `swarm_run` | `POSSIBLE_EQUIVALENT_ONLY` mentions | `src/mcp/server.ts:259–260` references these only as inputs to `cost_estimate`; it is not execution or a tool registration. |
| Mission pause/resume/cancel | Same public names exist, but contracts differ | Public routes in `src/mcp/server.ts:320,334,348`; UI actions in `src/renderer/src/components/Dz23Missions.tsx:494`. This does not prove parity with every DZ23 runtime job/lease behavior. |
| `health_check`, budget system reconcile, memory checkpoint/erase, mission claim/release, mission task reconciliation/DLQ, patch validation, and project init | `NO_MATCH_FOUND` as exact public registration or internal client call in the reviewed scope | These are documented as not found in the inspected Parallax MCP/host bridge scope. Search result is not proof no UI/product equivalent exists elsewhere; each stays `NOT_VERIFIED`. |

The remaining names in the dirty-DZ23-missing list are not public MCP tools; most were not found as internal host calls in the scoped scan. A separate requirement-linked UI/service/test mapping is still needed before calling any one function integrated. The local inventory agent did not edit files or contact providers.

`npm test -- --maxWorkers=1 src/main/dz23-mcp.test.ts` passed **16/16**, exit 0, on the current working tree. The suite exercises budget reservation projection and a budgeted `verify_model` host call through a local one-call gateway fixture; it does not make a public-provider request. This verifies those two internal paths only, not all 24 missing public tool contracts.

## AI Bridge HTTP surface

Source: `work/source-ai-bridge-current/ai_bridge/proxy.py`, frozen AI Bridge HEAD `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a`.

| Line | Route | Initial classification |
|---:|---|---|
| 260 | `GET /health` | health surface |
| 280 | `/oauth/callback` | local OAuth callback; exact methods and state controls require route-body review |
| 297 | `POST /v1/messages` | Anthropic Messages protocol adapter |
| 390 | `GET /v1/models` | provider catalog route |
| 407 | `GET /v1/codex-models` | Codex catalog route |
| 455 | `POST /v1/responses` | OpenAI Responses protocol adapter |
| 520 | `POST /v1/chat/completions` | OpenAI Chat Completions protocol adapter |

These seven declarations are not the whole AI Bridge function inventory. Desktop UI actions, authentication and OAuth flows, keyring/environment storage, discovery/import, system tray, shortcuts, setup/installers, protocol streaming/error behavior, and packaged builds still require mapping to concrete symbols and executable evidence. No route equivalence or live-provider success is inferred from route declarations.

## G00 next comparisons

1. Build a requirement-linked function matrix from the three frozen source trees and the preserved dirty DZ23 worktree, including public MCP, desktop UI, CLI and HTTP contracts.
2. Compare schemas and authorization for the 17 exact-name entries shared by frozen DZ23 `main` and Parallax, plus the 17 shared with the owner's dirty DZ23 tree; treat renamed or overlapping Parallax tools as `NOT_VERIFIED` until behavior is proved.
3. Map the 24 exact names missing from the owner's dirty DZ23 worktree and all functions added in the integrated runtime (27 exact names absent there) to a Parallax owner, state store, UI surface, test and migration/rollback strategy. The frozen clean `main` comparison has 11 exact names absent from Parallax.
4. Preserve the two-copy clean test/build results; note that both Parallax copies reused the same installed `node_modules` through a junction, so independent installation equivalence remains untested.
5. Keep G00 and all requirement rows `NOT_VERIFIED` until the complete inventory and source/destination reconciliation are reviewed.

## Clarification — runtime MCP is a separate surface from Parallax public MCP

A repository-wide scan after the initial public-name comparison found that the 24 absent exact names are not all absent from the integrated product code. `integrations/agents-runtime/src/tools.js` defines the 45-tool runtime catalog, and `integrations/agents-runtime/src/mcp.js` implements `tools/list` and `tools/call`; `src/main/agent-runtime-host.ts` constructs the runtime MCP handler with `createMcpHandler`. The runtime also has a standalone server entry point (`integrations/agents-runtime/src/server.js`) with stdio and HTTP transports. Therefore “no exact registration in `src/mcp/server.ts`” is only a statement about Parallax's public MCP endpoint, not the runtime MCP catalog or every possible runtime surface.

The following distinction is now required in the parity ledger:

- **PARALLAX_PUBLIC_MCP:** exact registration in `src/mcp/server.ts`, currently 32 names.
- **EMBEDDED_DZ23_RUNTIME_MCP:** tool schema/handler in `integrations/agents-runtime/src/tools.js` and `src/mcp.js`, consumed internally by the desktop host where applicable.
- **STANDALONE_RUNTIME_TRANSPORT:** reachable through the runtime's own stdio/HTTP entry point; packaging, product discoverability and end-user availability must be separately proven.
- **PRODUCT_FLOW:** user-facing UI or workflow mapping with permission, state and result evidence.

This reclassification is based on source inspection, not a live client transcript. It does not establish that all 45 runtime tools are reachable through the Parallax public MCP endpoint, that every operation has a UI, or that the standalone runtime entry point is shipped and configured in an installed Parallax package. Consequently no V4.1 matrix row is promoted.

Specific evidence confirms runtime catalog and handler coverage for representative formerly “missing” operations:

- Budget reconciliation/list tools are defined in `integrations/agents-runtime/src/tools.js` and dispatched in `src/mcp.js`; `integrations/agents-runtime/test/mcp.test.js` covers opening/reconciliation decisions, inventory authorization and `budget_reservations_list`.
- `verify_model` is defined/dispatched by the runtime; `integrations/agents-runtime/test/verify.test.js` covers explicit billable confirmation, request projection and denied/local/unknown paths. This uses fixtures and is not evidence of a paid external provider call.
- Mission task reconciliation and DLQ redrive are defined/dispatched in the runtime and covered by `test/mission-task-reconciliation.test.js` and `test/mission-dlq-redrive.test.js`.
- `project_init` appears in `test/jsonrpc.test.js` and observability coverage; this proves tested runtime behavior, not a Parallax UI surface.

A full name-to-schema-to-policy-to-handler-to-test-to-UI/transport crosswalk remains required for the 45 runtime operations and the 32 Parallax public operations. Exact names, schemas, policy entries and tests must be mapped individually; grouped family references are not enough for acceptance.
