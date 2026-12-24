# MCP source contract gap — 2026-12-21

## Scope and immutable state

- Destination checkout: Parallax worktree `codex/v41-parallax-integration`, HEAD `8d431417d46bc350cce8addaf9552b6593a90d49`.
- This is a read-only inspection of the existing implementation. It does not promote matrix rows or claim functional parity.
- Source contract: `../source-dz23-current/src/tools.js`, evaluated with its exported `buildTools()`.
- Integrated runtime contract: `integrations/agents-runtime/src/tools.js`, evaluated with its exported `buildTools()`.
- Public Parallax MCP packaging surface: tool names in `mcpb/manifest.json`; implementations are in `src/mcp/server.ts`.

## Reproduction

From the destination repository root:

```powershell
node --input-type=module -e "import{pathToFileURL}from'node:url';import path from'node:path';import fs from'node:fs';const o=await import(pathToFileURL(path.resolve('../source-dz23-current/src/tools.js')));const n=await import(pathToFileURL(path.resolve('integrations/agents-runtime/src/tools.js')));const a=o.buildTools().map(x=>x.name).sort(),b=n.buildTools().map(x=>x.name).sort(),c=JSON.parse(fs.readFileSync('mcpb/manifest.json','utf8')).tools.map(x=>x.name).sort();console.log(JSON.stringify({sourceOnly:a.filter(x=>!c.includes(x)),mcpOnly:c.filter(x=>!a.includes(x)),intersection:a.filter(x=>c.includes(x)),counts:{source:a.length,runtime:b.length,mcp:c.length}},null,2))"
```

Observed result: source 28 tools; integrated runtime 45; public Parallax MCP manifest 24. All 28 source names exist in the integrated runtime (`sourceMissingInRuntime=[]`). The public manifest has 10 exact-name intersections with the original contract, 18 original tool names absent, and 14 public tool names not present under the original names. Exact names do not prove schema or behavior parity, and renamed tools are not counted as equivalent without contract evidence.

Original runtime tool names absent from the public MCP manifest:

`account_status`, `consensus`, `cost_estimate`, `delegate`, `discover_models`, `handoff_export`, `health_check`, `memory_checkpoint`, `mission_claim`, `mission_release`, `mission_start`, `mission_status_job`, `patch_validate`, `playbook_get`, `project_init`, `routing_explain`, `swarm_run`, `verify_model`.

Notably, `ask_models`/`group_discussion` are Parallax conversation tools and are not proof of parity with DZ23 `delegate`/`consensus`/`swarm_run`; `mission_start_acp` is not proof of equivalent behavior or schema to DZ23 `mission_start`.

## Code-path confirmation

- `mcpb/manifest.json` and `plugins/parallax/mcp.json` start only `server/parallax-mcp.cjs`.
- `src/mcp/server.ts` registers the public Parallax tools. Its desktop runtime bridge covers project inventory, workspace inspection, ACP missions, selected lifecycle operations, provider inventory/configuration and OAuth. It has no generic call path to the complete DZ23 MCP runtime tool contract.
- `src/main/dz23-mcp-runtime-bridge.ts` exposes fixed local operations rather than arbitrary DZ23 runtime tool dispatch.
- `src/main/agent-runtime-host.ts` explicitly excludes policies marked `billable`; `src/main/index.ts` also supplies a fixed internal tool allowlist. That security policy is a real boundary and must not be bypassed to close the public contract gap.
- The integration bundles the DZ23 runtime (`electron-builder.yml`), and its tool definitions are present, but bundling is not the same as exposing the preserved operations to external MCP clients.

## Matrix impact and decision

This finding directly affects G01 (MCP/client contract preservation), U03 (mission capabilities exposed over MCP), U16 (product capabilities available through versioned MCP contracts) and H13 (real-client MCP homology). A06 is also relevant to installation/interface parity. The canonical matrix still records these rows as `NOT_VERIFIED` and dependent on G00. No matrix status was edited here.

The current public MCP contract does not prove full DZ23 MCP parity. The missing operations must be integrated with their original schemas, errors, progress/cancellation and durable state semantics, while preserving project authorization and explicit cost consent. Keep this gap release-blocking until implementation and client-level evidence close it. Do not expose a generic arbitrary-tool bypass around the desktop host policy.

## Verification limits

This comparison proves names and inspected code paths only. It does not execute the missing operations, prove schemas or behavioral equivalence, exercise real MCP clients, make provider calls, or prove user-consent and cost handling for the full runtime. Those items remain `NOT_VERIFIED`.

## Follow-up implementation in the same worktree

The Parallax public MCP surface was subsequently extended, without changing HEAD, with six original DZ23 names: `cost_estimate`, `routing_explain`, `mission_status_job`, `handoff_export`, `playbook_get` and `account_status`. Current absence by exact original tool name is therefore 11: `consensus`, `delegate`, `health_check`, `memory_checkpoint`, `mission_claim`, `mission_release`, `mission_start`, `patch_validate`, `project_init`, `swarm_run` and `verify_model`. `discover_models` was added in a later local slice; see `MCP_READONLY_RUNTIME_TOOLS_2026-12-21.md`. This is still only a names-level remainder; no renamed function is assumed equivalent.

The five new tools are routed through a fixed allowlist to the selected-workspace desktop host, and no billable tool was added. See `MCP_READONLY_RUNTIME_TOOLS_2026-12-21.md` for code-path and test evidence. The matrix requirements remain `NOT_VERIFIED`.

## Current source inventory correction (G00)

The 11-name remainder above applied to an earlier 28-name DZ23 comparison. The current frozen source at SHA `57233db61b4317b9678e217c326d8f7db9fbdb5f` defines 45 MCP tool names. Compared with 26 public Parallax tool names at destination HEAD `8d431417d46bc350cce8addaf9552b6593a90d49`, 17 names overlap and 28 DZ23 names remain absent by exact name. Equal names do not prove parity. See `G00_MCP_HTTP_FUNCTION_INVENTORY_2026-12-21.md` for the current lists.
