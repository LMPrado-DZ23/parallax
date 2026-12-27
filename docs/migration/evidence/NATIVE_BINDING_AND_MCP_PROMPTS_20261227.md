# Native binding and public MCP prompts

Branch `codex/v41-parallax-integration`. Checkpoint `9861c4c`.

- `3a9e6a9`: authenticated desktop-to-runtime bootstrap over private stdio. The capability is generated per session, passed to the child environment and removed from the child's environment after composition. It authenticates the parent capability, not a provider account. HTTP ACP composition is prohibited by the server.
- `0709018`: real local stdio startup after maintenance and repeated binding regression test. The fixture does not launch Docker or a provider.
- `8c2393b`: provider model discovery deduplicates exact IDs. Fifteen targeted Python tests passed with local fixtures.
- `9861c4c`: public MCP prompt listing and retrieval for audit, fix and review. Two prompt tests and six mission analysis tests passed using an in-memory MCP client.

`npm run typecheck` passed after `8c2393b`. The full runtime gate at `0709018` was interrupted after its child test processes remained active for hours. Its log is `dist/runtime-gate-0709018.log` locally and is not a passing gate. Root-cause investigations are ongoing. No real Docker-backed ACP execution, provider identity, full migration parity, G11, or release readiness was verified.

The canonical matrix has 132 rows, all `NOT_VERIFIED`, and no populated atomic links. Global functional percentage and ETA remain `NOT_VERIFIED`. DeepSeek and Qwen reviews remain pending. No push, deployment, publication or paid provider calls were performed.
