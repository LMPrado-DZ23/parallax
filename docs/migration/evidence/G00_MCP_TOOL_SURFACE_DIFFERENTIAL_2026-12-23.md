# G00 MCP tool surface differential — 2026-12-23

## Checkouts

- DZ23 source: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\dz23-source-v41`, branch `main`, SHA `57233db61b4317b9678e217c326d8f7db9fbdb5f`; worktree status was clean.
- Parallax destination: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`, branch `codex/v41-parallax-integration`, SHA `6802828a13f25331faa1c4ac323ed14aa2c52c87` during the comparison.

## Executed comparison

Loaded `toolDefinitions()` directly from source `src/mcp.js` and destination
`integrations/agents-runtime/src/mcp.js` in one Node process. Compared tool
names, then compared canonicalized `inputSchema`, `outputSchema`, and
`annotations` for common tools. No provider was contacted.

Observed result:

- Source: 28 MCP tools.
- Destination: 48 MCP tools.
- Source-only tool names: none.
- Destination-only names: 20 (including budget inspection/reconciliation,
  CLI inventory and mission dispatch, memory erasure, local mission control,
  task reconciliation, and sandbox approval).
- Among the 28 common names, 18 had exactly equal input schemas, output
  schemas, and annotations; 10 had one or more differences.
- The changed common tools were `delegate`, `consensus`, `swarm_run`,
  `mission_start`, `mission_pause`, `mission_resume`, `mission_cancel`,
  `routing_explain`, `account_status`, and `patch_validate`.
- Added input properties on the first four listed task/routing surfaces are
  optional in the observed schemas; mission pause/resume/cancel add optional
  `lease_token`.
- `patch_validate` adds `approval_token` as a required input. This is a
  material contract change that tightens authorization and needs an explicit
  compatibility decision/migration evidence; making it optional would weaken
  the destination's current approval control.
- `routing_explain` changes both input and output schemas. `account_status`
  changes the output schema. Field inspection found optional input fields
  (`prompt`, `goal`, `complexity_signals`) and an optional output
  `complexity_route` on `routing_explain`; `account_status` adds optional
  output `discovered`. Their required-property sets are unchanged.

Commands executed:

```text
node --test test/mcp.test.js
```

Source result: PASS, 1/1 test.

```text
node --test integrations/agents-runtime/test/mcp.test.js
```

Destination result: PASS, 5/5 tests.

The destination's approval behavior was also exercised with:

```text
node --test integrations/agents-runtime/test/sandbox-approval-u09.test.js
```

Local result: 3 passed, 0 failed, 3 skipped because the Windows Job Object
addon was not built in this local environment. The tests include rejection of
missing/expired/changed-argument/wrong-identity/wrong-scope approvals and
binding to the repository HEAD. The same pushed commit's GitHub Actions run
[`51328366539`](https://github.com/LMPrado-DZ23/parallax/actions/runs/51328366539)
completed with all four jobs successful, including the Windows Job Object
native build/check/test gate. This is evidence for destination approval and CI
coverage, not proof of full source/destination behavior parity.

These suites differ in size and coverage; passing both does not prove behavioral
parity. The initial reviewer supplied paths under `integrations/agents-runtime`
for the source, but those paths do not exist in the inspected source checkout.
The comparison above was rerun against the actual source layout (`src/` and
`test/`); the incorrect path citation is not used as evidence.

## Status and next work

This result proves the source MCP tool names are present in the destination and
records concrete contract deltas. It does not prove authorization, error
behavior, side effects, or full schema compatibility for each tool. G00 and
all canonical matrix states remain unchanged; the V4.1 atomic mapping is still
not completed.

Next: add differential tests for changed schemas and authorization boundaries,
then explicitly classify the 20 destination additions. Preserve the required
`patch_validate` approval gate and add a legacy-client migration path using the
existing `patch_validate_approve` flow; test that old calls fail with a clear,
actionable error and that an approved new call preserves validation behavior.

## Follow-up: actionable legacy-call rejection

The destination's `createMcpHandler` argument parser now detects a missing
`approval_token` on `patch_validate` and explains the exact next step: obtain a
one-use approval for the same workspace, patch, command and timeout from a
separate authorized approver via `patch_validate_approve`, then retry with the
returned token. The call remains rejected before sandbox dispatch.

Regression test: `integrations/agents-runtime/test/sandbox-approval-u09.test.js`
asserts both the missing field and the migration guidance. Executed:

```text
node --test --test-name-pattern="missing, expired, changed-argument" integrations/agents-runtime/test/sandbox-approval-u09.test.js
```

Result: PASS, 1/1 focused test. The wider check and the prior push's CI were
pending when this section was first drafted; their completed results follow.

Follow-up verification completed before commit:

```text
npm run check --prefix integrations/agents-runtime
```

Result: PASS, syntax checked 283 JavaScript files and lint reported 0
problems. `integrations/agents-runtime/src/mcp.js` is 499 lines, within its
500-line rule. The earlier pushed documentation commit `aec4277` then completed
CI run `51329971074` with all four jobs successful. The runtime/error-guidance
change is in commit `8e775e7`, whose CI run `51332370657` was in progress at
the time of this update.

To guard the source MCP contract in later changes, the destination test suite
now contains a frozen manifest of all 28 source tools, including their input
schemas, output schemas and annotations. It was captured from
`toolDefinitions()` at source SHA `57233db61b4317b9678e217c326d8f7db9fbdb5f`
and stored in `integrations/agents-runtime/test/fixtures/dz23-v41-mcp-tool-contracts.json`.
The test checks that source tools and properties remain, source input-required
fields remain required, old validation constraints are not tightened, source
enum values remain supported, and annotations are unchanged. It records the
one intentional input requirement addition, `patch_validate.approval_token`,
and checks that newly required output properties are declared.

Focused command:

```text
node --test --test-name-pattern="preserves the frozen DZ23 V4.1 MCP schemas" integrations/agents-runtime/test/mcp.test.js
```

Result: PASS, 1/1. This regression guard checks backwards preservation of the
source schema surface; it does not prove semantic parity of handlers or
authorization. The ten observed schema deltas and 20 destination additions
remain in the audit scope described above. This contract test and fixture were
added after commit `8e775e7` and will receive CI in the next commit.

Then reran the complete destination MCP test file after adding the baseline:

```text
node --test integrations/agents-runtime/test/mcp.test.js
```

Result: PASS, 6/6 tests, 0 skipped. This includes the frozen source-contract
assertion plus the existing MCP initialization, authorization, and
budget-reconciliation cases.

No files in the DZ23 source checkout or canonical matrix cells were changed.
The destination runtime/test edits are described above. No paid provider calls
were made.

## Active source worktree recheck

Directly loaded `toolDefinitions()` from the active owner checkout
`C:/Users/lmpra/.codex/worktrees/goal-dz23/dz23-subagents-universal-mcp/src/mcp.js`
at HEAD `2a2c8085b7e41a52154f54d48647158780845191` and the integrated runtime.
The source exposed 41 names and the destination 48. No source names were absent.
The seven destination-only names were `mission_staged_proposals`,
`mission_staged_proposals_discard`, `mission_cancel_local`,
`cli_mission_review_start`, `cli_mission_patch_start`, `cli_mission_patch_read`
and `cli_inventory`.

Deep strict comparison of input/output schemas and annotations identified
differences in `delegate`, `mission_start`, `routing_explain`,
`account_status`, `patch_validate_approve` and `patch_validate`.
The active source differs from the clean-source frozen fixture. This comparison
does not validate handler behavior. Review the active-source schema changes
and required approval fields before claiming compatibility.

The active schemas are frozen in
`integrations/agents-runtime/test/fixtures/dz23-active-mcp-tool-contracts.json`
with the source MCP file SHA-256. A regression test now checks the active
surface as well as the clean-source fixture. The comparison identified a
missing legacy status enum value in `account_status`, which was added to
the destination output schema. Input optionality is checked for backwards
acceptance, while output required fields must remain guaranteed.

`node --test integrations/agents-runtime/test/mcp.test.js` passed 7/7,
exit 0. The schema check permits the explicit approval-token security
requirement for legacy patch validation. It does not establish handler
equivalence or prove real CLI execution.

The active CLI discovery catalog was also compared by ID, aliases, label and
category. All 43 source entries are retained among 44 destination entries.
The additional destination entry is `aichat`.
`node --test integrations/agents-runtime/test/active-cli-catalog.test.js`
passed 1/1. The source snapshot and source file hash are recorded in
`test/fixtures/dz23-active-cli-catalog.json`. Discovery entries do not prove
authentication, sandboxing or task execution.
