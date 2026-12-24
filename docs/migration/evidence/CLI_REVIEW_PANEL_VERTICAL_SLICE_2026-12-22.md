# CLI reviewer panel vertical slice — 2026-12-22

## Checkpoint

- Destination: Parallax working tree.
- Branch: `codex/v41-parallax-integration`.
- HEAD: `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7` (no commit or push in this block).
- The worktree contained extensive pre-existing staged, unstaged, and untracked changes. They were preserved; changes in this slice remain uncommitted with that work.
- V4.1 matrix: 132 rows in the current candidate inventory, all `NOT_VERIFIED`; canonical atomic denominator/linkage remains unreconciled. Overall progress and ETA are `NOT_VERIFIED`.

## Delivered

- Added a dedicated Parallax runtime panel form to start a one-node CLI review: choose an installed usable CLI, enter the goal and review text, and see that the selected CLI session may consume quota or incur account charges.
- The main process uses one consent helper for both renderer IPC and local MCP. Before dispatch it validates project/mission/text/CLI fields, confirms the selected project and CLI, presents the per-call native consent disclosure, checks the project is still selected, rediscovers the CLI, and rejects a changed executable path/version or an unusable CLI.
- Runtime dispatch remains explicitly a CLI reviewer operation. The adapter passes bounded text without the project path, project files, or write tools; it does not transfer API/OAuth credentials or fall back to inference. This is not an OS sandbox: the CLI process retains the logged-in user's normal OS permissions.
- A local CLI inventory failure during workspace selection now leaves the already-authorized workspace available and reports a CLI discovery error, instead of presenting it as workspace authorization failure.

## Verification

- `npm run typecheck` — PASS, exit 0 after the final UX change.
- `npx vitest run src/main/cli-review-consent.test.ts src/renderer/src/components/AgentRuntimePanel.test.ts src/main/agent-runtime-host.test.ts src/mcp/runtime-bridge.test.ts -t "consented CLI mission review|local CLI review form|durable CLI review|bounded CLI review"` — PASS, 4 files passed; 7 tests passed, 28 skipped by the name filter; exit 0.
- `npm run build` — PASS, exit 0 after the UX change; TypeScript checks, Vite renderer build (2641 modules), and Electron main/server/preload bundles completed.
- `git diff --check` — PASS, exit 0 after the evidence file and UX change; only existing CRLF-to-LF normalization warnings were emitted.
- No real CLI model turn, provider call, API/OAuth request, network request, commit, push, publication, or deployment was performed.

## Independent review

- A separate read-only reviewer first reported a potential MCP consent bypass using an out-of-date view of the worktree.
- Follow-up review against the current source confirmed the MCP route calls the same consent helper as renderer IPC; it did not find a consent bypass in the inspected paths. It confirmed selected-project equality/rebinding and CLI rediscovery with usable/version/path checks.
- Residual UX limitation: when an MCP request is cancelled while the native confirmation dialog is already open, cancellation is observed after that dialog returns; the dialog itself is not immediately interrupted. The renderer IPC path has no cancellation signal in the inspected handler.
- Review was static and did not execute tests or a CLI. No independent interactive/E2E homologation is claimed.

## Remaining limits

- This slice provides a CLI reviewer start flow, not a workspace-writing CLI executor.
- No installed CLI turn was performed; local usability depends on the existing discovery implementation.
- No full repository suite, installer/package smoke test, CI run, visual browser inspection, or end-to-end GUI automation was performed here.
- Project-wide function parity and release readiness remain unverified; this block cannot be reported as project completion.
