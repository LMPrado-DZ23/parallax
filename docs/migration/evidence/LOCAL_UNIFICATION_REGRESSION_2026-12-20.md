# Local unification regression verification — 2026-12-20

## Scope and provenance

- Checkout: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`.
- Branch: `codex/v41-parallax-integration`.
- HEAD: `8d431417d46bc350cce8addaf9552b6593a90d49`.
- The working tree already contained extensive modified and untracked work. No reset, cleanup, staging, commit, push, publish, deployment, install, or paid provider call was performed.
- All commands below ran against the source checkout. `node_modules` is still a junction to `C:\Users\lmpra\Documents\Codex\dyad\parallax-inventory\node_modules`; clean-install provenance remains unverified.

## Results

- `npm test` — PASS, 59 files; 499 passed, 1 skipped, 0 failed; exit 0.
- `npm run typecheck` — PASS; exit 0.
- `npm run lint` — PASS; exit 0.
- `npm run build` — PASS; Vite transformed 2,639 modules and Electron main/server/preload bundles completed; exit 0.
- `npm run check:agents-runtime-bundle` — PASS; bundled MCP runtime started, listed 39 tools including `mission_start`, and the bundled profile verifier failed closed on invalid input. No mission was dispatched; exit 0.
- `python -m pytest -q integrations/provider-bridge/tests` — the test cases completed, but pytest teardown failed while resolving a permission-denied `pytest-current` path under the shared Windows temp root (exit 1). Re-run with a unique `--basetemp` outside the checkout: PASS, 278 passed in 23.59s; exit 0.
- `git diff --check` — PASS, exit 0; Git emitted CRLF/LF normalization warnings for existing modified files.

## Matrix and limits

- Canonical matrix: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\outputs\PARALLAX_DZ23_MATRIZ_V4.1.csv`; semicolon-delimited, 131 rows, all 131 `NOT_VERIFIED`; SHA-256 `0f93dc27e22ac1d323a7ef7d7809bc556ace2895eb5414f20c0e0c3f136b9b0a`.
- These broad local checks do not prove every atomic V4.1 requirement. No requirement or gate is promoted by this run; official progress remains 0/131.
- Not exercised: installed-app parity, clean dependency install, real CLI mission, live provider/OAuth request, end-to-end workspace isolation, packaged release, remote CI, or independent review. DeepSeek and Qwen review status remains pending.
