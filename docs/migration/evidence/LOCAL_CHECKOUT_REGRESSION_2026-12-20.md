# Local checkout regression verification — 2026-12-20

## Scope and provenance

- Repository checkout: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`.
- Branch: `codex/v41-parallax-integration`.
- HEAD before verification: `8d431417d46bc350cce8addaf9552b6593a90d49`.
- Working tree contained extensive pre-existing local changes; this verification did not reset, stage, commit, push, publish, or install them.
- Tests/build ran from the checkout, not from the installed Parallax application.

## Commands and results

- `git diff --check` — PASS, exit 0. Git printed existing CRLF/LF normalization warnings.
- `node --test --test-concurrency=1 integrations/agents-runtime/test/mission-manager-acp-executor.test.js integrations/agents-runtime/test/acp-runtime-composition.test.js` — PASS, 8/8, exit 0.
- `npm test -- --maxWorkers=4` — PASS, 57 test files; 477 passed, 1 skipped, 0 failed; exit 0. Vitest reported 57 workers and 99.90 seconds elapsed.
- `npm run typecheck` — PASS, exit 0.
- `npm run lint` — PASS, exit 0.
- `npm run build` — PASS, exit 0. Vite transformed 2,639 modules; Electron main/server/preload bundles completed.

## Limits

- These commands verify the current local source checkout only. They do not verify the installed app, a packaged installer, remote CI, or GitHub branch state.
- No real ACP profile, provider/OAuth/API call, CLI mission, Docker agent image, or end-to-end independent review was exercised in this block.
- The canonical V4.1 matrix still contains 131 unique requirement IDs, all `NOT_VERIFIED` (0/131 verified). No matrix status is promoted by these broad but non-atomic checks.
- DeepSeek and Qwen independent reviews remain pending. No commit, push, publication, deployment, or external spend occurred.
