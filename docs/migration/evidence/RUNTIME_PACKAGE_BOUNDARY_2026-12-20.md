# Runtime package boundary and Docker fixture retest — 2026-12-20

## Checkout

- Repository: Parallax working checkout `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`
- Branch: `codex/v41-parallax-integration`
- HEAD: `8d431417d46bc350cce8addaf9552b6593a90d49` (no commit created)
- Worktree was already broadly modified. Existing edits were preserved.

## Defect and correction

The standalone DZ23 runtime package contained relative imports into the Parallax repository root. Tests that copied/packed the runtime therefore failed when those root files were not present. The catalog was moved into `integrations/agents-runtime/src/cli-discovery-catalog.js`, with `src/shared/cli-discovery-catalog.mjs` re-exporting that one canonical catalog. The runtime declaration is now self-contained. `src/acp-session.js` uses the package-owned `src/constants.js` for its version instead of importing Parallax's root `package.json`.

The complete suite then exposed that the Docker ACP integration fixture copied `acp-session.js` but omitted its new package-local `constants.js` dependency. The fixture's explicit staged module list now includes `constants.js`.

## Verification

- `node --test --test-name-pattern="patch_validate runs an ACP fixture inside Docker with isolated workspace and confirmed cleanup" test/dashboard-sandbox-420.test.js` in `integrations/agents-runtime`: PASS, 1/1, exit 0. The fixture confirmed network `none`, exit 0, confirmed container cleanup, and no modification to the original workspace.
- `npm test -- --test-concurrency=4` in `integrations/agents-runtime`: PASS, 975 passed, 0 failed, 29 skipped, 1004 total, exit 0; duration 626934 ms. The skips are existing platform or native-addon conditions (including Windows Job Object availability), not passes.
- `npm run check:agents-runtime-bundle` at Parallax root: PASS; built runtime bundle and smoke test found 39 MCP tools and `mission_start`, and dispatched no mission.
- `npm run lint` at Parallax root: PASS, exit 0.
- `npm run build` at Parallax root: PASS; TypeScript checks, Vite renderer build, and Electron main/preload build completed, exit 0.
- `git diff --check`: PASS, exit 0. Git emitted existing CRLF-to-LF warnings for unrelated modified files.

## Limits

- The suite uses the existing shared `node_modules` junction documented in `RUNTIME_SHUTDOWN_AND_RECOVERY_RETEST_2026-12-20.md`; lockfile-to-installed-dependency equivalence remains NOT_VERIFIED.
- Windows native Job Object behavior remains unverified in this environment where the addon is unavailable.
- This evidence does not promote any V4.1 matrix row. The canonical matrix remains 0/131 verified until G00 reconciliation and atomic requirement-to-evidence review.
- No commit, push, provider call, paid operation, installation, or deployment was performed.
