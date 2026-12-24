# G00 DZ23 MCP operation crosswalk — 2026-12-22

## Frozen comparison context

- DZ23 source snapshot: `source-dz23-current`, commit
  `57233db61b4317b9678e217c326d8f7db9fbdb5f`, tree
  `e57af3118057abea5895ce2ba11c075d3fc31009`; `git status --porcelain` empty.
- Parallax destination: branch `codex/v41-parallax-integration`, HEAD
  `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7`; working tree is dirty and preserved.
- Canonical V4.1 matrix: 132 rows, all `NOT_VERIFIED` at this check.

## Static operation-name comparison

Extraction method: collect tool-definition `name` literals from source and
integrated `integrations/agents-runtime/src/tools.js`; extract the expected MCP
catalog from `src/mcp/server.test.ts`. The server test verifies the live
in-process Parallax MCP catalog against that expected set. This compares names,
not schemas or behavior.

- DZ23 source definitions: **28** unique names.
- Integrated DZ23 runtime definitions: **45** unique names. Every extracted
  source name is present in the integrated runtime; this is structural retention
  only.
- Parallax public MCP catalog: **55** names in the server test expectation.
- Six source names have no exact public MCP catalog name:
  `consensus`, `delegate`, `health_check`, `mission_start`, `swarm_run`,
  `verify_model`.

## Exact-name gaps and related Parallax surfaces

| DZ23 source operation | Related Parallax surface located | Decision at this checkpoint |
|---|---|---|
| `consensus` | `group_discussion` | `NOT_VERIFIED`: discussion output does not establish the source tool's multi-model consensus contract, memory writes, structured output or idempotency behavior. |
| `delegate` | `mission_start_provider`, `mission_start_acp` | `NOT_VERIFIED`: typed persistent mission starts do not establish immediate delegate result semantics, source privacy/context handling, schema validation or result shape. |
| `health_check` | `provider_gateway_status`, `discover_models` | `NOT_VERIFIED`: local gateway metrics/model discovery do not prove the billable provider health-check operation. |
| `mission_start` | `mission_start_provider`, `mission_start_acp` | `NOT_VERIFIED`: Parallax intentionally splits provider inference and ACP execution; schema/state/recovery compatibility with the generic source operation remains unproven. |
| `swarm_run` | `mission_start_provider`, `mission_start_acp` | `NOT_VERIFIED`: a DAG mission is not evidence of the source swarm scheduling, diversity, output aggregation and billing contract. |
| `verify_model` | `discover_models`, `list_models` | `NOT_VERIFIED`: discovery/listing does not make a billable inference request and cannot prove model response verification. |

No alias is accepted as equivalent from name or description alone. These six
operations need schema and failure-semantics crosswalks, then a decision to expose
compatible public MCP tools or document a tested equivalent contract without
weakening the GOAL. Billable operations must retain explicit owner approval and
budget enforcement; no provider was called during this comparison.

The frozen source classifies all six names as billable in `src/tools.js` / the
matching integrated runtime `src/tool-policy.js`: `health_check` and
`verify_model` require `health:execute`; `delegate`, `consensus`, and `swarm_run`
require `delegate:execute` plus `memory:write`; `mission_start` additionally
requires `mission:control`. The Parallax host's `callable()` predicate in
`src/main/agent-runtime-host.ts` excludes every tool whose policy is billable.
That exclusion explains why direct generic invocation is unavailable under the
current host grant model. It is a deliberate safety boundary, but it does not
prove the user-visible function has a compatible Parallax route. Any route must
preserve owner consent, budget admission, and source-visible outcomes.

## `mission_start` schema mismatch confirmed

- DZ23 source `src/tools.js:277–289` accepts a goal and optionally starts either
  a task DAG or an iterative swarm loop; the DAG may have 1–30 nodes, and the
  operation returns a job receipt immediately. The source contract also carries
  mission IDs, acceptance criteria, roles, routing strategy, iteration limit,
  resume behavior, and lease token.
- Parallax's `Dz23ProviderMissionStartRequest` is declared in
  `src/main/dz23-mission-consent.ts:19` and `src/shared/bridge.ts:335`. Its
  validator at `src/main/dz23-mission-consent.ts:115–146` requires 2–30 nodes,
  explicit target selection or adaptive routing, budget limits, at least one
  executor and one distinct reviewer, and reviewer dependencies on executor
  work.
- MCP exposes this typed path as `mission_start_provider` in `src/mcp/server.ts`
  and a separate ACP path as `mission_start_acp`. No generic public
  `mission_start` tool currently maps all source fields or behavior.
- Therefore the two typed routes add governance but do **not** prove preservation
  of the source's generic mission contract. Compatibility still needs an
  explicit owner-approved policy for one-node/no-reviewer execution and for the
  iterative swarm mode, plus schema, persistence, resume, output and failure
  tests. Do not silently synthesize a reviewer or collapse the loop into a DAG.

## Evidence and limitations

- Source definitions: `source-dz23-current/src/tools.js` at the frozen SHA above.
- Source handlers: `source-dz23-current/src/mcp.js`.
- Integrated definitions/handlers: `integrations/agents-runtime/src/tools.js` and
  `integrations/agents-runtime/src/mcp.js`.
- Public catalog and exercised MCP contracts: `src/mcp/server.test.ts` and
  `src/mcp/server.ts`.
- `npm exec -- vitest run src/mcp/server.test.ts` passed earlier in this block's
  five-file regression command (the full command is recorded in
  `PROJECT_INIT_MCP_PARITY_2026-12-22.md`). This proves that test suite's catalog
  contract, not equivalence for the six gaps.
- Source and destination definitions were compared statically. No provider or
  paid tool call was made. No source tree was edited. No matrix status is
  promoted by this crosswalk.

**Result:** source definitions are present in the integrated runtime by name;
public MCP operation parity is **PARTIAL / NOT_VERIFIED** for six exact names.
G00/G01 remain open and the formal matrix remains 0/132 verified.

## Follow-up: local `verify_model` surface added

After the static checkpoint above, the local dirty Parallax worktree gained a
public MCP `verify_model` tool and a main-process route through native consent,
one-model API-key/OAuth gateway pinning and the DZ23 system budget gate. This is
an uncommitted working-tree change on the recorded branch; it is not present in
the recorded HEAD SHA. The public catalog test now expects 56 names and includes
`verify_model`.

- `src/mcp/server.ts` exposes an explicit provider:model request, positive
  declared rates, credential source, bounded output and mandatory billable
  acknowledgement.
- `src/main/dz23-mcp-runtime-bridge.ts` validates the route and projects a
  bounded receipt that omits unrecognized fields.
- `src/main/index.ts` requires native consent before constructing the one-model
  gateway; the selected source is API key or a ready connected OAuth profile.
- Local fixtures exercise MCP registration, consent refusal, API-key/OAuth
  route pinning, bridge sanitization, and the selected output-cap disclosure.
  The MCPB manifest was also brought into exact tool-name agreement. The final
  local state passed `npm run typecheck`, the six-file targeted Vitest command
  (80 tests), `npm test` (72 files; 631 passed, 1 skipped), `oxlint`,
  `npm run build`, `npm run pack:mcpb`, and `git diff --check`.

This only removes the exact-name absence for `verify_model`. **Parity remains
NOT_VERIFIED**: no provider inference was performed; the provider-only target
form in the frozen DZ23 source is not exposed (Parallax requires provider:model);
real authentication/inference, production Electron interaction, and independent
review remain unverified. The other five exact names without a public MCP tool
remain `consensus`, `delegate`, `health_check`, `mission_start`, and `swarm_run`.
No matrix row is promoted by this follow-up.
