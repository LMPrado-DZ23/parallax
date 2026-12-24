# CLI PATH discovery performance — 2026-12-23

## Finding

`cli_inventory` called `cliDiscoverySummary()`, which previously iterated the 44-entry CLI catalog and performed synchronous `statSync` checks for every alias, PATH directory, and executable extension. On this Windows checkout, a direct call took 15,811 ms for 44 entries (17 marked installed). The agent-host CLI inventory test then exceeded Vitest's 20 s default timeout; the same test passed only with a larger diagnostic timeout.

## Change

Moved PATH lookup into `src/cli-path-discovery.js`. It reads each PATH directory once, then matches known aliases against that directory's entries while preserving PATH order, Windows case-insensitive matching, PATHEXT plus `.PS1`, executable checks on POSIX, symlink-following `stat` behavior, and duplicate-path deduplication. Catalog-specific non-PATH install locations remain checked separately.

## Evidence

- Before: `node --input-type=module -e "import {cliDiscoverySummary} from './integrations/agents-runtime/src/cli-providers.js'; const t=performance.now(); const result=cliDiscoverySummary(); console.log(JSON.stringify({duration_ms:Math.round(performance.now()-t),items:result.length,installed:result.filter(x=>x.installed).length}));"` — 15,811 ms, 44 items, 17 installed, exit 0.
- After extraction and optimization: same command — 542 ms, 44 items, 17 installed, exit 0. A prior immediate run measured 345 ms. Results preserve item and installed counts; repeated timing varies.
- `node --check src/cli-path-discovery.js` — PASS, exit 0.
- `node --test test/cli-discovery.test.js` — PASS, 4/4; covers catalog, non-PATH installs, PATH discovery without execution, aliases, and PATH order.
- `npm exec vitest -- run src/main/agent-runtime-host.test.ts --maxWorkers=1 -t "reports desktop CLI mission adapter presence without claiming authentication or a completed mission"` — PASS under the default 20 s test timeout after optimization, 1 test / 10 skipped, exit 0.
- `npm run check` in `integrations/agents-runtime` — PASS; 285 JavaScript files syntax checked, 0 lint problems, exit 0.

## Limits

The speed measurements are local Windows observations, not a cross-platform benchmark. No CLI was executed by discovery. This focused evidence does not replace the full Parallax or runtime test suites. No commit or push was made.

## Checkout

- Branch: `codex/v41-parallax-integration`
- HEAD: `3640cb79279ed3df5d8c4b283dec8e8bee0d0b19`
- Dirty worktree was preserved.
