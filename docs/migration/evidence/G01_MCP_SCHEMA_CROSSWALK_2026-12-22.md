# G01 — MCP schema crosswalk (runtime source to integrated runtime)

Date: 2026-12-22  
Worktree branch: `codex/v41-parallax-integration`  
Worktree HEAD: `8d431417d46bc350cce8addaf9552b6593a90d49`  
State: `PARTIAL`; this comparison does not pass G01.

## Method and result

Loaded `buildTools()` from the clean DZ23 snapshot at `../source-dz23-current/src/tools.js` and the integrated runtime at `integrations/agents-runtime/src/tools.js`, then compared tool names, top-level input/output properties and required input keys. This is a static schema comparison, not an MCP client interoperability test or proof of semantic parity.

- DZ23 source tools: 28.
- Integrated runtime tools: 45.
- Source tool names missing from the integrated runtime: 0.
- Integrated-only tool names: 17 (additions; not evidence of user-facing reachability).
- Tools with source input/output top-level differences: 10.

The 18 unchanged shared tools have matching top-level names/properties in this comparison. The comparison does not assert recursive equivalence for every nested schema constraint or description.

## Differences requiring disposition

| Tool | Observed difference | Initial classification | Evidence needed / disposition |
|---|---|---|---|
| `delegate` | Adds optional `complexity_signals`; changes `context` and `output_schema` schema descriptions/constraints. | Additive fields; nested changes need semantic review. | Prove old valid requests still execute and validate response compatibility. |
| `consensus` | Changes `context` and `output_schema` schema descriptions/constraints. | Possible behavior/validation change. | Review exact nested validation and run old valid/invalid fixtures. |
| `swarm_run` | Changes `context` and `output_schema` schema descriptions/constraints. | Possible behavior/validation change. | Review exact nested validation and run old valid/invalid fixtures. |
| `mission_start` | Adds optional `idempotency_key`; extends `plan` node fields. | Additive at top level. | Verify old plan payloads and persistence/resume semantics. |
| `mission_pause` | Adds optional `lease_token`. | Additive input. | Verify existing calls and lease-owner authorization behavior. |
| `mission_resume` | Adds optional `lease_token`. | Additive input. | Verify existing calls and lease-owner authorization behavior. |
| `mission_cancel` | Adds optional `lease_token`. | Additive input. | Verify existing calls and lease-owner authorization behavior. |
| `routing_explain` | Adds optional `prompt`, `goal`, and `complexity_signals`; adds output `complexity_route`. | Additive fields. | Verify old callers and actual route explanation behavior without provider dispatch. |
| `account_status` | Adds output `discovered`; adds fields in account records. The old `verified_adapter` output is now emitted as a boolean alias of `verified_text_response_adapter`. | Additive after alias correction. | Focused alias and schema tests pass; real MCP client interoperability remains unverified. |
| `patch_validate` | Adds required `approval_token`; `timeout_ms` is optional again with a configured 300,000 ms default, applied identically during approval and execution. | Approval-token requirement changes the old call flow; timeout omission is source-compatible again. | Do not permit self-approval or execution without a token. Runtime U09 tests cover timeout omission/default binding; the Parallax UI/IPC journey for distinct-actor approval and execution remains NOT_VERIFIED. |

## Executed checks

- `node --test test/account-status-compat.test.js test/schema.test.js` (cwd `integrations/agents-runtime`): PASS, 14/14, exit 0.
- `node --test test/mcp.test.js` (cwd `integrations/agents-runtime`): PASS, 5/5, exit 0.
- `rtk git diff --check` (worktree root): PASS, exit 0.
- The initial live-account test attempt failed because CLI discovery can use provider-specific/default paths despite clearing `PATH`; it was replaced with a pure mapping test. No provider calls were made.

## G01 status

**NOT_VERIFIED.** The V4.1 G01 criterion requires preserving MCP, CLI and client operations and validating negotiation, versioned schemas, errors, progress and cancellation. This evidence covers only a partial schema crosswalk and focused local tests. It does not cover all nested schema semantics, MCP clients, CLI contracts, public Parallax transport, error/progress/cancellation behavior, packaging or full product parity. The canonical matrix remains unchanged (`G01=NOT_VERIFIED`; overall verified count remains 0/132).
