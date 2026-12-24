# CLI patch to workspace integration — checkpoint — 2026-12-23

## Scope and revision

- Repository: Parallax destination worktree `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`.
- Branch: `codex/v41-parallax-integration`.
- HEAD inspected: `a51d74538f771d88e0c1fca008129599d0eca261`.
- This checkpoint is local. No provider, network, commit, push, or deployment was used.
- Existing dirty and untracked work was preserved.

## Verified current path

1. `src/main/cli-mission-executor.ts:86` returns an unapplied textual diff proposal. The adapter does not give the CLI a project path, write operation, or validation command. `src/main/cli-mission-executor.test.ts:57-74` asserts that limitation.
2. `integrations/agents-runtime/src/tools.js:324-325` defines `cli_mission_patch_read` as a read-only artifact operation returning proposal content and SHA-256. It does not apply or validate the patch.
3. `src/main/index.ts:2269-2277` routes `cli_mission_patch_read` to the runtime and returns the artifact to the renderer. `src/renderer/src/App.tsx:335-355` checks project, mission, task, character count, and SHA-256 before storing it for review.
4. `integrations/agents-runtime/src/tools.js:483-495` defines `patch_validate_approve` and `patch_validate`. Their documented contract binds a one-use approval to workspace, exact patch, command, and timeout, requires separate approver and executor identities, and validates in a disposable copy. It explicitly states that the original worktree is not modified.
5. `src/main/index.ts:2160-2205` asks the owner to approve validation of the exact patch and allowlisted command; `src/main/index.ts:2206-2245` starts the sandbox validation job. `integrations/agents-runtime/src/acp-mission-executor.js:162-171,226-228,249-251` uses structured ACP filesystem staging for `STAGED_EXECUTION` and later discards that task's staging.
6. The inspected desktop path has no demonstrated conversion from a CLI unified diff into ACP per-file staged changes, and no demonstrated post-validation broker that applies the approved patch to the selected original project. The owner approval above covers sandbox validation, not final project integration.

## Evidence commands and results

- `rg -n "patch_validate|cli_mission_patch_read|staged_changes|..." src/main integrations/agents-runtime/src integrations/agents-runtime/test` — found the worker, read-only proposal route, approval/sandbox tools, and ACP staging paths listed above.
- Targeted source reads of `src/main/cli-review-consent.ts`, `src/main/index.ts`, `src/renderer/src/App.tsx`, `integrations/agents-runtime/src/tools.js`, and `integrations/agents-runtime/src/acp-mission-executor.js` — confirmed that proposal consent/read, separate sandbox validation, and ACP staging are distinct flows.
- `src/main/index.ts:2160-2245` — confirms there is already an explicit owner dialog for validation. This is not evidence of a post-validation integration approval or application path.
- Read-only independent review of those hooks — agreed that there is no proved strict unified-diff-to-staged-change converter or original-workspace integration hook. This review is corroboration; it is not an implementation or test result.
- `package.json` lists `diff` as a dependency. Its presence alone does not prove a safe parser, path policy, base binding, or integration path.

## Requirement status and limits

- CLI proposal generation: **PARTIAL**. A CLI can return text representing a diff.
- Independent CLI review: **PARTIAL**. A different CLI can review a proposal through a separate review mission.
- Isolated patch validation: **PARTIAL**. The sandbox tools support separate approval and validation in a disposable copy when the required grants/configuration are present.
- Apply a validated CLI proposal to the selected project with exact-patch/base binding, owner confirmation, atomicity, and rollback: **NOT_VERIFIED**; no such end-to-end hook was found in this inspection.
- Real CLI-to-workspace execution and project-level CLI-04 acceptance: **NOT_VERIFIED**. No CLI was invoked in this checkpoint.
- This finding does not establish the entire G00 denominator or project percentage and does not promote any V4.1 matrix row.

## Required implementation and acceptance evidence

A complete slice must preserve the CLI's lack of direct project write access and prove all of the following:

1. Freeze proposal bytes and bind them to source mission, authoring CLI, selected project, and base revision.
2. Parse only supported unified diff forms; reject traversal, absolute paths, duplicate paths, binary changes, malformed/truncated hunks, and paths outside explicit workspace policy.
3. Revalidate file bases and workspace revision before integration; fail closed if either changed.
4. Require independent review and explicit owner confirmation of the exact patch and affected files.
5. Run the authorized command in the configured isolated validation path and bind its outcome to the exact patch/base.
6. Integrate through a trusted Parallax broker with recoverable all-or-nothing behavior; do not grant the CLI direct access to the selected original project.
7. Record sanitized evidence and provide a tested rollback path.
8. Add unit, integration, security, race, failure, cancellation, rollback, and end-to-end tests. Verify that validation failure, stale base, cancellation, and write failure leave the original project unchanged.

Until those tests and runtime observations pass, the CLI executor path must remain described as proposal plus review/validation primitives, not completed workspace execution.
