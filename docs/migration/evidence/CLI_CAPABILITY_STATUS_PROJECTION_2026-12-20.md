# CLI capability status projection — 2026-12-20

## Change

Applied the transferable xKCode/ZCode catalog pattern identified in `XKCODE_REFERENCE_AUDIT_2026-12-20.md`: report CLI detection, authentication, task-adapter support, verification, and the next check as separate states.

The local MCP CLI inventory now exposes:

- `authentication_state: not_checked` — discovery does not open credential files or run login/status commands.
- `task_adapter_state: unavailable` and `agent_task_adapter: false` — discovery and text-response adapters are not project-task executors.
- `verification_state: not_run` — no real task was started as part of inventory.
- `next_check` — tells the caller to install/refresh, recognize a text-only adapter, or complete task-adapter and policy verification.
- `status` — distinguishes an undetected CLI, text-response-only support, and a detected CLI without task execution.

This adds explicit status fields to the runtime tool schema and Parallax main-process allowlist. Values are enum checked, and combinations inconsistent with `installed`, `text_response_adapter`, or current task-adapter support are rejected. The inventory still does not launch a CLI or inspect credentials. This is an xKCode-inspired design improvement; no xKCode binary or source was copied.

## Verification

- `node --test integrations/agents-runtime/test/cli-discovery.test.js integrations/agents-runtime/test/schema.test.js`: **PASS**, 15/15, exit 0.
- Focused Parallax MCP/runtime bridge, inventory, packaging and end-to-end loopback tests: **PASS**, 43/43 across 5 files, exit 0.
- `npm run check:agents-runtime-bundle`: **PASS**, exit 0; rebuilt the local embedded runtime and its smoke check listed 39 tools without dispatching a mission.
- `npm run lint`: **PASS**, exit 0.
- `npm run typecheck`: **PASS**, exit 0.
- `npm test -- --maxWorkers=1`: **PASS**, 59 test files; 498 passed, 1 skipped, 0 failed; exit 0; duration 247.24s.
- `npm run build`: **PASS**, exit 0; Vite transformed 2,639 modules and Electron main/preload/server bundles completed.
- `git diff --check`: **PASS**, exit 0; Git reported existing LF/CRLF normalization warnings on unrelated mixed-line-ending files.
- Live local UI inspection: **PARTIAL**, source build opened `file:///C:/Users/lmpra/Documents/Codex/2026-12-09/pre/work/parallax-unification/dist/renderer/index.html`; the Settings → Providers → “IAs pelo terminal (CLI)” screen visibly displayed both new explanations. No installed app was opened and no CLI/provider action was invoked.

## Limits

No CLI login/status command, project task, MCP external host, or provider request was made. Therefore authentication, real task execution, cancellation, permissions, and independent audit remain unverified. A review subagent could not be started because the current session reached its agent-thread limit; no independent review is claimed. The full product remains NOT_RELEASE_READY.

Verification used source checkout `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`, branch `codex/v41-parallax-integration`, HEAD `8d431417d46bc350cce8addaf9552b6593a90d49`. Existing unrelated/earlier worktree changes were preserved. The shared `node_modules` junction provenance is unchanged from prior checkpoint: clean install and installed application verification remain NOT_VERIFIED.

The V4.1 matrix remains **0/131 verified, 131 pending**. This slice is not mapped atomically to matrix IDs and promotes no requirement. No commit, push, CI, deployment, provider cost, or installed-app mutation occurred.
