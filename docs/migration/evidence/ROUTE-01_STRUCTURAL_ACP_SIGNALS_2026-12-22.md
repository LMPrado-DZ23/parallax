# ROUTE-01 — Structural signals for adaptive ACP routing

Date: 2026-12-22  
Repository: `LMPrado-DZ23/parallax`  
Branch: `codex/v41-parallax-integration`  
HEAD before this local worktree-only change: `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7`  
Worktree: already dirty before this slice; no pre-existing changes were reset or replaced.

## Change

- ACP adaptive routing now counts `steps`, `constraints` and `dependencies` only from the server-created validated mission plan and acceptance-criteria array.
- `toolCalls`, `filesTouched`, `ambiguity` and `priorFailures` are omitted because the current admitted ACP envelope has no authoritative fields for them. The shared classifier records those dimensions as unknown and keeps complexity at least level 2.
- High-risk flags still come from the existing local mission risk policy over the validated goal and acceptance text. This is a conservative text-based policy signal, not proof of the task's complete risk or the underlying model identity.
- The route is still evaluated before consent and recomputed after consent before the persisted profile binding is used.
- Tests check multiple free-text variations, independently vary node count while holding dependency count stable, and separately vary criteria and dependencies.

## Evidence

- `node --preserve-symlinks node_modules/vitest/vitest.mjs run src/main/dz23-acp-adaptive-route.test.ts src/main/dz23-acp-profile-routing.test.ts src/main/dz23-acp-mission-request.test.ts src/main/dz23-acp-mission-bindings.test.ts src/main/dz23-runtime.test.ts` → PASS, 5 files / 57 tests, exit code 0.
- `node --test test/mission-complexity-signals.test.js test/routing-complexity.test.js` in `integrations/agents-runtime` → PASS, 15 tests, 0 failures, exit code 0.
- `npm run typecheck` → PASS, exit code 0 (renderer/main/MCP TypeScript projects).
- `npm run lint` → PASS, exit code 0 (`oxlint src scripts`).
- `git diff --check` → PASS, exit code 0. Git printed existing CRLF conversion warnings for dirty files; no whitespace error was reported.
- Independent read-only reviewer `Jason the 4th` inspected the changed routing test after a follow-up. Its medium finding about isolating the node-count signal was corrected with a three-node plan that keeps dependency count at one; reviewer confirmed that finding closed. Reviewer did not run the suites and explicitly did not close ROUTE-01 globally.

## Remaining gaps

- ROUTE-01 remains `NOT_VERIFIED`. Four of seven dimensions are absent from the current ACP envelope and are therefore reported unknown; no schema was added to fabricate these values.
- High-risk detection is the existing local lexical policy and has no complete false-negative/false-positive characterization.
- Profile model identity and reviewer independence remain operator-declared; actual loaded model identity is not verified.
- Cost is profile-declared per dispatch, not billing telemetry. This slice made no provider calls.
- No real ACP mission, installed package, remote CI, provider API/OAuth route, or cross-adapter escalation-after-quality-failure was verified.
- The reviewer did not inspect the full runtime/binding path and did not independently rerun tests.

## State and boundary

The canonical V4.1 matrix remains unchanged; no requirement is promoted and G00/G11 remain open. No dependency was installed, no provider was called, and no commit, push, CI run, publication or deployment occurred. The working branch contains extensive pre-existing staged/unstaged/untracked work; this evidence file is additive.
