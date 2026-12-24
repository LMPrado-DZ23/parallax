# G00 — mission MCP contract comparison (current frozen source)

Scope: compare the DZ23 runtime MCP mission names that also appear in public Parallax MCP. Source revisions and local test baselines are recorded in `G00_REPOSITORY_BASELINE_2026-12-21.md`; the public tool name inventory is in `G00_MCP_HTTP_FUNCTION_INVENTORY_2026-12-21.md`.

Status terms in this note are local code-review findings, not matrix promotions. No live desktop session, independent auditor, or MCP client outside repository tests was used.

## Findings

| Tool | Frozen DZ23 contract/behavior | Current Parallax public contract/behavior | Decision |
|---|---|---|---|
| `mission_list` | `project_id` is optional; `limit` defaults to 50 and `cursor` is numeric. Runtime handler lists DZ23 runtime memory missions (`tools.js:309`; `mcp.js:221`). | `project_id` is required and must be a registered Parallax ID; result comes from Parallax mission state (`src/mcp/server.ts:183–188`; `src/main/index.ts:1823–1827`). | **PARTIAL / incompatible contract.** The Parallax list is project-authorized, but it does not preserve the old optional-project behavior or prove the same runtime memory catalogue and resource cursor contract. |
| `mission_status` | Requires `project_id` + `mission_id`; accepts `events_limit` (1–200, default 40) and `include_outputs` (default false), then returns mission state, recent journal events and journal integrity (`tools.js:199–206`; `mcp.js:159–164`). | Requires only project and mission IDs; returns bounded Parallax status, usage and proposal metadata, omitting staged content (`src/mcp/server.ts:190–195`; `src/main/index.ts:1828–1832`). | **PARTIAL / not equivalent.** Parallax intentionally protects file contents, but omits original runtime journal controls and state projection. Need a separate compatible view or versioned contract that retains redaction and project authorization. |
| `mission_status_job` | Requires `job_id`; optional `project_id` and `mission_id` support persisted status after restart (`tools.js:290–292`). Original runtime authorizes in-process jobs by project and persisted jobs by an allowed project/mission pair (`mcp.js` status runner around lines 228–248). | Public schema accepts the same three keys (`src/mcp/server.ts:197–203`) and routes to the fixed runtime host inspection path (`src/main/index.ts:1836–1847`). | **PARTIAL, strongest overlap.** Schema shape and underlying operation are close. Still needs exact schema/output/error/cancellation comparison and MCP transcript tests for active, completed and recovered jobs before marking equivalent. |
| `mission_pause` | Requires `job_id`; runtime runner calls `missionPause(job_id)` (`tools.js:294–295`; `mcp.js:215`). Policy requires `mission:control` and `memory:write` (`tools.js:41`). The source public schema has no `lease_token` input. | Requires Parallax `project_id` + `mission_id`; desktop asks owner confirmation and controls only an exact job found in the active Parallax session (`src/mcp/server.ts:273–277`; `src/main/index.ts:1851–1859`; `src/main/dz23-mission-runtime-session.ts:192–207`). | **NOT EQUIVALENT.** Same-named MCP call selects different identity and has different reach. App session pause is an additional controlled path, not a substitute for source job-ID runtime control. The destination adds owner consent and project scoping. |
| `mission_resume` | Requires `job_id`; runtime runner calls `missionResume` (`tools.js:296–297`; `mcp.js:216`). Policy requires `mission:control`, `memory:write` and `delegate:execute`, and marks it billable (`tools.js:42`). The source public schema has no `lease_token` or explicit `confirm_billable` field. | Keeps project/mission mode and accepts job mode with optional lease for standalone runtime jobs. An exact job mapped to an active Parallax provider/ACP session routes to that session in the currently selected registered project; app-owned leases stay private. Other runtime jobs use a one-shot consent host method that adds `delegate:execute` only for `mission_resume`, returning the new lease in that approved response (`src/mcp/server.ts`; `src/main/index.ts`; `src/main/agent-runtime-host.ts`; `src/main/dz23-mcp-runtime-bridge.ts`). | **PARTIAL compatibility implemented locally.** Default host discovery and `executeTool` still deny billable resume. App-session mapping has pure unit tests; standalone host route and response projection have host/bridge tests. No real paused job/native dialog was exercised. |
| `mission_cancel` | Requires `job_id`; runtime runner calls `missionCancel(job_id)` (`tools.js:298–299`; `mcp.js:217`). Policy requires `mission:control` and `memory:write` (`tools.js:43`). The frozen source public schema has no `lease_token` input. | Now accepts either the existing Parallax `project_id` + `mission_id` mode or a runtime `job_id` with optional `lease_token`; job mode traverses the fixed loopback allowlist and selected-workspace AgentRuntimeHost, with native owner confirmation. Its result projection emits only `job_id` and `status`; lease tokens and unexpected response fields are rejected (`src/mcp/server.ts:283–297`; `src/mcp/runtime-bridge.ts`; `src/main/dz23-mcp-runtime-bridge.ts`; `src/main/index.ts`). | **PARTIAL compatibility implemented locally.** Both argument paths have test coverage and the existing project-mission flow remains. Still not full parity: no live installed-app/native-dialog test, no real external MCP client transcript, no independent reviewer, and no cross-project runtime job test through the desktop callback. |

## Architectural implications

- `mission_pause` and `mission_cancel` in the Parallax app session do call DZ23 runtime lifecycle operations internally for their exact session-owned job. That proves an integration path for app-owned jobs, not full public MCP parity for arbitrary project-authorized runtime jobs.
- `mission_resume` project/mission mode continues to support the existing exactly identified persisted ACP path. Runtime job mode now has an owner-consented one-shot route. An app-owned provider/ACP session returns a new job ID while keeping its lease internal; a standalone runtime job returns the new lease only to the MCP caller. The prior token is not returned. Real Electron/provider-backed and standalone-runtime paused-job round trips remain unverified.
- The current public schemas do not preserve all source tool inputs. Replacing the current project/mission schemas with source job-only schemas would regress Parallax's own project-bound user flow. A compatible, versioned superset/adapter must preserve both callers and keep consent, lease, project and mission checks at the trusted desktop host.
- Never expose or log internal lease tokens in generic status output. Where a client needs a token for a subsequent mutating action, return it only through the exact authorized lifecycle response and verify redaction on all other surfaces.

## Evidence and limits

- Source schema/runner: frozen clean DZ23 checkout, `src/tools.js`, `src/mcp.js` at SHA `57233db61b4317b9678e217c326d8f7db9fbdb5f`.
- Destination schema/handlers: Parallax worktree at HEAD `8d431417d46bc350cce8addaf9552b6593a90d49`; the worktree is dirty and must remain preserved.
- Related source tests passed in the clean DZ23 baseline: 293/293 after removing an ambient provider variable from the child test process only.
- Related destination broad suite passed in the current dirty worktree: 555 passed, 1 skipped, 64 files. The owner-consented job-resume path is covered through MCP server and authenticated loopback projection tests; the host test proves ordinary `executeTool` still denies resume while the narrow consent method reaches runtime authorization. These tests do not drive a real paused provider job through Electron/native confirmation.
- These facts establish schema and code-path differences. They do not prove behavior against an installed package, all MCP clients, real concurrent sessions, crash recovery in an installed app, or independent review.

## Requirements affected

G01 (contract preservation), G02 (project/object/action authorization), G04 (mission behavior and state), U03 (MCP/interface mission parity), U16 (full MCP product surface), H13 (client homology) and G11 (independent final homologation). All remain `NOT_VERIFIED`; no matrix rows were changed.

## Next implementation boundary

Design a version-compatible job-ID API that coexists with the current project/mission API. Resolve job ownership using trusted runtime state, require the selected registered project scope, preserve native confirmation for owner-impacting actions, propagate cancellation, reject cross-project and stale lease tokens, and keep the existing app lifecycle. Implement first in one job operation with negative tests and independent review, then extend to the other operations after schema and persisted-state mapping are demonstrated.

## Follow-up implementation: runtime job cancellation

The Parallax MCP `mission_cancel` input now supports both the existing project/mission request and a source-compatible `job_id` request. Job mode accepts an optional runtime `lease_token`, requires an active selected project/window, displays native owner confirmation in Electron main, and then invokes the existing non-billable runtime `mission_cancel` through the fixed host tool allowlist. Declined confirmation returns `owner_declined`; no runtime cancellation runs. The loopback bridge projects only `{job_id,status}` and fails closed if the runtime returns additional fields, including a lease token.

Evidence on destination HEAD `8d431417d46bc350cce8addaf9552b6593a90d49` (dirty worktree preserved): `npm run typecheck` PASS; focused tests across 5 files / 41 tests PASS; broad `npm test -- --maxWorkers=3` PASS, 64 files / 555 passed / 1 skipped; `npm run build:plugin` PASS; `npm run build` PASS; `git diff --check` PASS. The bridge test covers the accepted projection and rejection of a response containing a credential-shaped lease field; server tests cover both input modes and invalid mixed input. These are repository tests, not a live Electron consent or external MCP client test. No provider calls, paid operations, commit or push occurred.

The runtime-job cancel path is implemented and locally verified, but G01/G02/U03/U16/H13/G11 remain `NOT_VERIFIED`; no matrix status or formal project percentage changes from this slice.

## Follow-up verification — source-compatible job pause (2026-12-21)

The worktree now exposes both the existing project/mission pause call and a DZ23-compatible `job_id` pause path. The job path goes through the fixed loopback MCP allowlist, selected-workspace runtime host and native owner confirmation; runtime output is projected to `{job_id,status,pause_requested}` and rejects unexpected fields. It does not return lease tokens. Existing project/mission semantics remain available. This is source-compatible behavior in local code, not proof of all-source parity.

Evidence on dirty Parallax worktree, branch `codex/v41-parallax-integration`, HEAD `8d431417d46bc350cce8addaf9552b6593a90d49`:

- `npm run typecheck` — PASS, exit 0 (renderer, node and MCP TypeScript projects).
- `npm test -- --maxWorkers=3 src/mcp/server.test.ts src/mcp/runtime-bridge.test.ts src/mcp/runtime-bridge.integration.test.ts src/main/dz23-mcp-runtime-bridge.test.ts src/main/agent-runtime-host.test.ts` — PASS, 5 files, 41 tests, exit 0.
- `npm test -- --maxWorkers=3` — PASS, 64 files; 555 passed, 1 skipped (556 total), exit 0.
- `npm run build:plugin` — PASS, exit 0; emitted the Parallax MCP server bundle and third-party license list.
- `npm run build` — PASS, exit 0; includes typecheck, Vite production renderer build and Electron bundle.

Limitations: tests use repository test doubles/fixtures for runtime and consent boundaries; no installed-app native-dialog test, external MCP client transcript, real desktop session, independent audit, or full matrix requirement audit was run. G00/G01/G02/G04/U03/U16/H13/G11 remain `NOT_VERIFIED`; this local slice does not promote any V4.1 matrix row. No commit or push was made.

## Follow-up verification — owner-consented job resume (2026-12-21)

Implementation adds a `mission_resume` job-ID mode alongside the existing project/mission mode. Active jobs owned by Parallax provider/ACP sessions resolve by exact `job_id` against the currently selected registered project; the session keeps its lease internal and existing resume logic performs status checks and native confirmation. A Parallax-owned job rejects an external lease token. Other standalone runtime jobs can use the host's one-shot consent path; the host still omits the billable tool from discovery and rejects it through ordinary `executeTool`. After native confirmation that path can invoke only `mission_resume` and adds `delegate:execute` only to that single invocation. The consent dialog warns that the resumed mission may issue several billable provider calls and that no finite maximum was verified. Declining returns owner-declined status without dispatch.

For standalone runtime jobs, the resume result is strictly projected to job/project/mission/status, optional max iterations and the newly issued lease token. Incoming lease tokens and unexpected result fields are not echoed. For app-owned provider/ACP sessions, main-process routing resolves exact `job_id` ownership only in the currently selected registered project; the session retains the lease and returns its new job ID/status without exporting the capability. Ambiguous or cross-project mappings fail closed.

Evidence on dirty Parallax worktree, branch `codex/v41-parallax-integration`, HEAD `8d431417d46bc350cce8addaf9552b6593a90d49`:

- `npm run typecheck` — PASS, exit 0.
- `npm test -- --maxWorkers=3 src/main/agent-runtime-host.test.ts src/main/dz23-mcp-runtime-bridge.test.ts src/mcp/runtime-bridge.test.ts src/mcp/server.test.ts` — PASS, 4 files, 40 tests, exit 0.
- `npm test -- --maxWorkers=3` — PASS, 64 files; 555 passed, 1 skipped (556 total), exit 0.
- `npm run build:plugin` — PASS, exit 0.
- `npm run build` — PASS, exit 0; includes all TypeScript typechecks, renderer production build and Electron bundles.

Limitations: no real paused job was resumed; the host test reaches `job_not_found` after exercising the narrow consent entry point, while MCP and HTTP bridge tests use synthetic receipts. The pure ownership router has tests, but Electron wiring was only typechecked and is not exercised by a native-dialog test. Provider cost and lease use with a real external client remain NOT_VERIFIED. No matrix rows were changed; no commit or push was made.

Independent review attempt: `mcp__dz23_subagents__consensus` was called with strict diversity requesting Gemini and DeepSeek and a bounded workspace search. DeepSeek reported that its context contained only old evidence-document text, not implementation/test source; Gemini returned HTTP 402. The orchestrator then failed over to Z.ai, whose returned content was only `#`. This is **not a code review** and no approval is claimed. The provider usage records reported `estimated_cost_usd: null` / unknown for both successful responses; total spend cannot be verified against the previously authorized US$0.10 ceiling from the available result. No additional provider review calls will be made until routing/cost enforcement and code-context delivery are fixed.

## Follow-up verification — active-session job-ID routing (2026-12-21)

A static check showed that the embedded AgentRuntimeHost does not expose `mission_start`; therefore its runtime registry cannot be assumed to contain jobs returned by Parallax `mission_start_acp`. Job-ID pause/resume/cancel now first resolve an exact active provider/ACP session entry and require its project ID to match the project registered for the currently selected workspace. Ambiguous matches and mismatched projects resolve to no owner. Parallax-owned jobs keep their lease inside `Dz23MissionRuntimeSession`; an incoming external `lease_token` is rejected for these jobs. Existing standalone runtime job operations remain a separate host route.

Verification on dirty worktree `codex/v41-parallax-integration` at HEAD `8d431417d46bc350cce8addaf9552b6593a90d49`:

- `npm run typecheck` — PASS, exit 0.
- `npm test -- --maxWorkers=3 src/main/dz23-mission-job-routing.test.ts src/main/agent-runtime-host.test.ts src/main/dz23-mcp-runtime-bridge.test.ts src/mcp/runtime-bridge.test.ts src/mcp/server.test.ts` — PASS, 5 files / 42 tests, exit 0.
- `npm test -- --maxWorkers=3` — PASS, 65 files; 557 passed, 1 skipped, exit 0.
- `npm run build:plugin` — PASS, exit 0.
- `npm run build` — PASS, exit 0.
- `git diff --check` — PASS; remaining messages are Git CRLF normalization warnings in already modified files.

This is still static/fixture verification. No real app-owned job was paused/resumed/cancelled through a native dialog, no installed package test ran and no real external MCP client transcript was captured. Matrix rows G00/G01/G02/G04/U03/U16/H13/G11 remain `NOT_VERIFIED`; no row promotion is claimed.

## Revalidation after owner-job control changes (2026-12-21)

Re-ran the complete local validation on branch `codex/v41-parallax-integration`, HEAD `8d431417d46bc350cce8addaf9552b6593a90d49`:

- `npm test -- --maxWorkers=3` — PASS, 66 files; 563 passed, 1 skipped (564 total), exit 0.
- `npm run build:plugin` — PASS, exit 0; emitted `plugins/parallax/server/parallax-mcp.cjs` (1056 KB) and the third-party license list.
- `npm run build` — PASS, exit 0; included all TypeScript typechecks, Vite production renderer build and Electron bundles.
- Focused owner-job control regression: `npm test -- --maxWorkers=2 src/main/dz23-owned-mission-job-control.test.ts src/main/dz23-mission-job-routing.test.ts src/main/agent-runtime-host.test.ts src/main/dz23-mcp-runtime-bridge.test.ts src/mcp/runtime-bridge.test.ts src/mcp/server.test.ts` — PASS, 6 files / 48 tests, exit 0.

These are local automated checks, not complete GOAL V4.1 homologation. The focused tests and full suite use test fixtures for some runtime/session boundaries. No real external CLI/provider execution, native consent-dialog E2E, full cross-repository function-parity audit or independent code review is evidenced here. Matrix statuses remain unchanged and no requirement is promoted based only on this run. No commit or push was made.
