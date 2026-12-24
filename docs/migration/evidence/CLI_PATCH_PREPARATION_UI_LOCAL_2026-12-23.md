# CLI patch preparation UI — local checkpoint — 2026-12-23

## Scope

- Destination worktree branch: `codex/v41-parallax-integration`.
- Inspected HEAD before this uncommitted slice: `a51d74538f771d88e0c1fca008129599d0eca261`.
- `src/main/index.ts` handles the desktop-only `cli_patch_prepare` request. It reloads the authenticated runtime artifact, verifies project/mission/task, exact SHA-256 and character count, reads only safe paths under the selected canonical workspace, applies the strict parser to exact base contents, then returns file path/operation/base hash/proposed hash/character count.
- Before reading the bases, `readCliPatchBaseSnapshot` verifies a readable Git `HEAD` and rejects any affected tracked or untracked path with local changes. The UI receives and displays the captured base `HEAD`.
- The desktop main process stores an expiring, one-use preparation binding for project, canonical workspace, mission, exact patch SHA-256 and captured `HEAD`. When the owner submits that exact diff and workspace for `patch_validate_approve` from the renderer, `App.tsx` attaches the mission/digest metadata. Main verifies the exact patch and cached preparation, rechecks the snapshot before and after the owner dialog, and sends only `expected_base_head` to the runtime. The runtime compares it with its own approved workspace snapshot before issuing its existing one-use approval; execution remains bound to that snapshot.
- `src/renderer/src/App.tsx` invokes preparation after the user requests the CLI diff. `AgentRuntimePanel.tsx` displays the affected paths, operation and hashes, with a clear statement that no workspace file was altered.
- No patch contents are retained in a new app-level cache. The parsed proposal exists only for the duration of the main-process request; the renderer receives metadata plus the original diff artifact already returned by the runtime.

## Verification

- `npm test -- src/main/cli-patch-preparations.test.ts src/main/cli-patch-sandbox-approval.test.ts src/main/cli-patch-sandbox-integration.test.ts src/renderer/src/cli-patch-approval-link.test.ts src/main/cli-patch-proposal.test.ts src/main/cli-patch-workspace.test.ts src/renderer/src/components/AgentRuntimePanel.test.ts --maxWorkers=1` — **PASS**, 7 files, 32 tests, exit 0. A real local runtime host issued an approval for an exact prepared diff in a temporary Git repo; consent was injected, and sandbox execution was not run.
- `node --test integrations/agents-runtime/test/sandbox-approval-u09.test.js integrations/agents-runtime/test/native-workspace-lifecycle.test.js` — **PASS**, 6 passed, 0 failed, 5 skipped for unavailable local addons.
- `npm run typecheck` — **PASS**, exit 0 after the desktop IPC, UI and Git base snapshot wiring.
- `npm run lint` — **PASS**, exit 0 after control-character path validation was changed to avoid a lint warning.
- These are focused/local checks; the complete suite and production build were not run for this slice.

## Not established

- The preview-to-sandbox approval binding is now implemented for the exact renderer flow. If the `HEAD` changes before the owner approves, or during the owner dialog, the desktop route rejects and requires a fresh preparation. The runtime independently checks `expected_base_head` against its approval snapshot. The coordinator sequence has focused tests, but no Electron E2E has been run.
- No end-to-end test currently drives a prepared desktop CLI mission artifact through both IPC routes, owner consent, sandbox job completion and displayed job result. The link, preparation store, runtime HEAD gate and UI preview have focused tests, not a complete E2E test.
- The sandbox approval authorizes validation in a temporary copy; there is no separate approval or transactional writer for applying a validated patch to the original workspace. This route does not write, commit, push or deploy.
- CLI-04, project-wide parity and release readiness remain **NOT_VERIFIED**. No V4.1 matrix row is promoted.

## Independent review

An earlier independent reviewer identified the missing preview-to-approval binding; this block implements that binding. A follow-up reviewer could not access files in its session and left every current-flow item **NOT_VERIFIED**. Independent review of the new bridge remains pending. The bridge has not been independently homologated.
