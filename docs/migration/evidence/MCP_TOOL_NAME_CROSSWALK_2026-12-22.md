# MCP tool name crosswalk (code inspection)

## Method

Compared names returned by the DZ23 runtime's actual `buildTools(toolLimits({}))`
with literal public registrations in `src/mcp/server.ts` using Node.js scripts.
Command for the source set:

```powershell
node --input-type=module -e "import('./integrations/agents-runtime/src/tools.js').then(m=>console.log(JSON.stringify(m.buildTools(m.toolLimits({})).map(x=>x.name),null,2)))"
```

Command for the Parallax public facade:

```powershell
node -e "const fs=require('fs');const s=fs.readFileSync('src/mcp/server.ts','utf8');console.log(JSON.stringify([...s.matchAll(/registerTool\(\s*'([^']+)'/g)].map(m=>m[1]),null,2))"
```

The result is a name inventory only. Name presence does not prove matching
schemas, policy, side effects, authorization, cancellation, or end-to-end
behavior.

## Results

- DZ23 runtime: 45 names.
- Parallax public facade: 51 names.
- Exact-name intersections: 37.
- DZ23 names without an exact-name public Parallax registration (8):
  `health_check`, `verify_model`, `delegate`, `consensus`, `swarm_run`,
  `mission_start`, `patch_validate_approve`, `patch_validate`.

## Interpretation

- `health_check`, `verify_model`, `delegate`, `consensus`, and `swarm_run` can
  contact providers and are billable in the source runtime. They were not called.
  The active V4.1 authorization sets incremental paid use to R$ 0,00.
- `mission_start` is related to Parallax's `mission_start_provider` and
  `mission_start_acp`, but the split contracts are not proven semantically
  equivalent to the original tool.
- `patch_validate` and `patch_validate_approve` use an exact-patch, exact-command,
  distinct-actor approval and run a command in a disposable sandbox. The Parallax
  public facade does not expose these names. No equivalent is claimed.
- Other Parallax-only names extend client/provider integration and do not close
  any missing source capability by themselves.
- `project_init` is now an exact-name public MCP tool and carries source optional
  metadata, with workspace authorization constrained by the selected project.
  Its full app-runtime homologation remains outstanding.

## Limits

This inventory does not reconcile source operations hidden behind other names or
prove parity. It is input to the G01 contract-by-contract audit. Matrix IDs and
states were not changed; the canonical V4.1 matrix still reports all 132 rows as
`NOT_VERIFIED`.

## Live recheck — 2026-12-23

The public facade and frozen source were rechecked at Parallax HEAD
`7feb1ef9b8be74c1cc2f011ce8365054da0cd6bc` and source DZ23 SHA
`57233db61b4317b9678e217c326d8f7db9fbdb5f`. This uses the source checkout's
`src/tools.js` base `buildTools()` set (28 tools), and literal `registerTool`
names in `src/mcp/server.ts` (56 registrations). It is a name-only comparison,
not schema or behavior proof.

Observed: 23 exact-name intersections; five source names have no exact public
registration: `health_check`, `delegate`, `consensus`, `swarm_run`, and
`mission_start`. Four can dispatch billable generations; `mission_start` can
also consume provider credits and requires mission authorization. The runtime
integration contains handlers for these operations, but the main-process
allowlist does not dispatch them. Exact contract parity therefore remains open.

Previously missing `verify_model`, `patch_validate_approve`, and
`patch_validate` names now have public registrations. This narrows the exact
name gap from eight to five; it does not promote any V4.1 matrix row. The
independent mapping report confirms that aliases to `mission_start_provider`
or `mission_start_acp` would not preserve the source contract. Billable
dispatch must continue through owner consent, budget admission, scoped grants,
idempotency, and failure/cancellation checks.
