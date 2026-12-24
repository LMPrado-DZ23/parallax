# G01 partial evidence — active MCP job capacity

Branch: `codex/v41-parallax-integration`  
HEAD before this uncommitted slice: `8d431417d46bc350cce8addaf9552b6593a90d49`  
State: `PARTIAL`; canonical G01 and overall V4.1 matrix remain `NOT_VERIFIED`.

## Finding and correction

`JobStore.prune()` previously removed the oldest entries when the store reached 50 jobs and called `stop()` on each, even if a job was still active. This could abort and make an active ask/discussion job unreachable when new work arrived.

The store now prunes expired finished jobs and, at capacity, can evict a finished job to make room. It also reserves a slot synchronously before either MCP handler awaits provider discovery/model resolution. This closes the race where two callers could both observe one free slot, await, then start two jobs. If all 50 slots are active or reserved, a new `ask_models` or `group_discussion` request is refused before provider discovery or constructing a provider-streaming job. Early returns and thrown errors release their reservation. Active jobs are retained. Direct `add()` also fails closed if a caller attempts insertion while full.

## Verification

- `npm test -- --run src/mcp/jobs.test.ts`: PASS, 6/6. New tests fill 50 active slots and confirm no active job is stopped/evicted, confirm a finished job can be evicted while active jobs remain, and verify synchronous reservation blocks concurrent over-admission and releases correctly.
- `npm test -- --run src/mcp/server.test.ts`: PASS, 14/14.
- `npm run typecheck`: PASS, exit 0.
- `npm run build`: PASS, exit 0; Vite produced the renderer bundle and Electron bundling completed.
- `rtk git diff --check`: PASS, exit 0.
- An initial new unit-test attempt failed because the fake job omitted the `finished` getter used by `JobStore`; the fixture was corrected to match the real contract, then the full focused test file passed.

## Limits

This fixes in-process capacity handling only. It does not add persistence or restart recovery, encryption at rest, project/client isolation, exact 30-minute deletion timing, or shutdown settlement for ask/group jobs. No provider calls were made. No commit or push was made.
