# AI Bridge desktop target activation — local integration evidence (2026-12-20)

## Scope

Restored the AI Bridge `Bridge.activate_target(target_id, mode)` workflow through the Parallax desktop UI and private sidecar control channel. Existing connect/disconnect controls remain available. The new action is owner-confirmed in Electron before dispatch.

## Changes

- `integrations/provider-bridge/ai_bridge/parallax_service.py`: allowlisted `desktop_target_activate`, validates target and mode, checks installed status, delegates to the existing `Bridge.activate_target` implementation (including its provider model-list preflight, process launch/restart, and rollback behavior).
- `src/main/provider-bridge-host.ts`: typed sidecar method wrapper.
- `src/main/index.ts`: validates target/mode and asks native confirmation. The confirmation explicitly discloses provider model-list network access in bridge mode and possible client restart.
- `src/preload/index.ts`, `src/shared/bridge.ts`: narrow typed IPC surface.
- `src/renderer/src/components/settings/ProviderBridgePanel.tsx`: adds “Ativar gateway e abrir” and “Modo original e abrir”; existing controls remain. Actions are disabled when the desktop target is not detected as installed.
- Python service test exercises both modes using a monkeypatched activation handler; invalid target/type and uninstalled target are rejected. No live provider, installed client, or launch/restart was exercised.

## Verification

- `python -m pytest integrations/provider-bridge/tests/test_parallax_service.py -q --basetemp=<unique temp path>` — PASS, 39 passed, exit 0.
- `npm test` — PASS, 59 files, 505 passed, 1 skipped, 0 failed, exit 0.
- `npm run typecheck` — PASS, exit 0.
- `npm run lint` — PASS, exit 0.
- `npm run build` — PASS, Vite renderer and Electron main/preload bundles produced, exit 0.
- `git diff --check` — PASS, exit 0, with existing line-ending normalization warnings.

## Not verified / limits

- No actual provider preflight was run (it performs a network model-list request).
- No Claude Code, Claude Desktop, or Codex process was opened/restarted.
- Existing unit tests for `Bridge.activate_target` cover internal preflight/restart/rollback logic; this change does not independently prove the real desktop-client integration on this host.
- Windows packaged sidecar activation and installer smoke remain unverified.
- Canonical V4.1 matrix remains 131/131 `NOT_VERIFIED`; this block has not promoted an atomic requirement.
- No commit, push, GitHub CI, publication, deploy, or paid call.

## Provenance

Working checkout: `work/parallax-unification`; branch `codex/v41-parallax-integration`; HEAD `8d431417d46bc350cce8addaf9552b6593a90d49` (worktree changes are local and uncommitted).
