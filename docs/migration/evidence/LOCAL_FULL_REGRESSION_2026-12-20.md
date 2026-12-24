# Full local regression after Parallax identity and ACP changes — 2026-12-20

## Checkout

- Branch: `codex/v41-parallax-integration`
- Base HEAD: `8d431417d46bc350cce8addaf9552b6593a90d49`
- Dirty worktree was already present; all files preserved.
- `node_modules` is a junction to `C:\Users\lmpra\Documents\Codex\dyad\parallax-inventory\node_modules`; no clean install was performed.

## Results

- `node --test integrations/agents-runtime/test/acp-session.test.js` — PASS, 20/20, exit 0.
- `npm run check:agents-runtime-bundle` — PASS, exit 0; bundles runtime and smoke reports 39 MCP tools, `mission_start` discoverable, no mission dispatched.
- `npm run typecheck` — PASS, exit 0.
- `npm run lint` — PASS, exit 0.
- `npm test -- --reporter=dot` — PASS, 59 test files passed; 505 tests passed, 1 skipped of 506; exit 0, duration 87.19 s. Vitest printed renderer test-environment warnings about absent IndexedDB/localStorage APIs and test bridge methods; there were no failed tests.
- `npm run build` — PASS, exit 0; included typecheck, production Vite renderer build (2,639 modules), Electron main/server/preload bundles.

## Limits

These are local checkout checks against the shared dependency junction. They do not prove clean lockfile reproducibility, Windows native Job Object addon availability, real provider inference, real CLI mission execution, packaged installer behavior or rendered UI approval. Canonical V4.1 matrix is unchanged at 0/131 verified; G00 remains open.
