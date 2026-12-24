# API/OAuth mission DAG editor — local evidence

## Scope

The provider mission form previously serialized exactly two fixed nodes (one worker and one reviewer), although the main-process contract accepts an acyclic plan of 2–30 nodes. The form now allows adding/removing nodes, choosing supported roles and task types, selecting explicit dependencies and assigning one of the two separately authorized targets in manual mode. Adaptive mode leaves target choice to the existing constrained runtime router and rejects task types outside the provider route's verified `code`/`review` capability contract. Each reviewer must depend on work from a different target in manual mode; the main process remains authoritative for the full DAG and authorization validation. The UI also enforces a minimum call budget of one dispatch per delegated node. Serialization and renderer-side graph validation live in `src/renderer/src/lib/provider-mission-plan.ts` and are unit-tested independently from the UI.

This change does not grant project-file access to API/OAuth missions and does not merge API/OAuth with CLI/ACP credentials or execution. It is a local change; no provider was contacted by the checks below.

## Verification

- `npm run typecheck` — PASS after the final renderer validation adjustment; exit 0.
- `npx oxlint src/renderer/src/components/Dz23Missions.tsx src/renderer/src/lib/provider-mission-plan.ts src/renderer/src/lib/provider-mission-plan.test.ts` — PASS; exit 0.
- `npx vitest run src/renderer/src/lib/provider-mission-plan.test.ts src/main/dz23-mission-consent.test.ts --maxWorkers=1` — PASS, 18/18 after adaptive task-class and target-mapping checks were added.
- `npx vitest run src/main/provider-bridge-host.integration.test.ts --maxWorkers=1 --testTimeout=60000` — PASS, 2/2; local Python sidecar integration took 20.06 s.
- `npm run build` — PASS after the helper integration and final renderer edits; exit 0.
- `npm test -- --maxWorkers=3` — PASS, 67 files; 573 passed, 1 skipped; exit 0.
- `git diff --check` — exit 0; reports line-ending normalization warnings in pre-existing dirty files.
- Electron dev UI — PASS for opening the worktree renderer at `http://localhost:5173/` and navigating to the `Missões` panel. The panel showed the expected project-empty state. The environment then reported manual input in the window and blocked the folder-picker action, so no project was added and the node editor itself was not visually exercised.

## Remaining proof

- Adding/removing nodes and submitting a multi-node plan through the real consent dialog remain unverified in the UI.
- No paid or remote provider route was used; actual API/OAuth dispatch and model diversity remain unverified here.
- A separate subagent review was requested for this change, but the collaboration service returned `agent thread limit reached`; no independent approval is claimed.
- This evidence does not mark any V4.1 matrix row verified. G00 and dependent acceptance gates remain open until the required full feature crosswalk, real-client checks, independent reviews and release evidence are reconciled.

## Worktree identity

- Branch: `codex/v41-parallax-integration`
- HEAD at verification: `8d431417d46bc350cce8addaf9552b6593a90d49`
- Changes are local and uncommitted. The worktree already contained unrelated staged and unstaged work; no files were reset, committed or pushed.
