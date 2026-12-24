# G01 partial evidence — MCP job scope recheck

Branch: `codex/v41-parallax-integration`  
HEAD: `8d431417d46bc350cce8addaf9552b6593a90d49` (local changes are uncommitted)  
State: `PARTIAL`; canonical G01/G02 and overall V4.1 matrix remain `NOT_VERIFIED`.

## Observed transport boundary

- The packaged MCP entrypoint constructs one Parallax server and connects it to one `StdioServerTransport`: `src/mcp/main.ts:16-27`.
- The installed MCP SDK `Protocol.connect()` rejects connecting a second transport to the same protocol instance and directs callers to use a separate protocol instance per connection: `node_modules/@modelcontextprotocol/sdk/dist/esm/shared/protocol.js:215-218`.
- `JobStore` is created inside `createParallaxServer()` and held by that server instance. `get_results` resolves an ID only from that instance's store: `src/mcp/server.ts` (job handlers and store construction).

This evidence does not support adding per-client identity to the packaged STDIO job store: one server process is bound to one MCP transport. It does not establish security for an independently hosted multi-transport service; none was found in the packaged `src/mcp/main.ts` entrypoint.

## Runtime project boundary

- The desktop runtime bridge binds a random 32-byte token to a loopback HTTP server and rejects missing/mismatched bearer credentials before dispatch (`src/main/dz23-mcp-runtime-bridge.ts:454-459`).
- The standalone runtime MCP authorization path checks project membership for project-scoped tools (`integrations/agents-runtime/src/mcp.js:125-130, 424`). `mission_status_job` separately checks the active job's project or requires an allowed project/mission pair before loading persisted state (`integrations/agents-runtime/src/mcp.js:238-249`).
- These are code-path observations. Existing focused tests exercise local fixtures; a complete multi-project authorization homologation across every transport and operation remains outstanding.

## Decision and limits

No client-identity code change was made from the earlier generic concern that a second MCP client might read the same `JobStore`; the packaged server's single-transport architecture contradicts that scenario. UUID entropy remains defense in depth, never an authorization check.

No matrix row is marked verified. This inspection does not prove all MCP contracts, all role/project authorization paths, or real CLI/provider integration.
