# AI Bridge cookie profile parity in the integrated Parallax panel

Date: 2026-12-20 UTC  
Repository: `LMPrado-DZ23/parallax` worktree  
Branch: `codex/v41-parallax-integration`  
HEAD: `8d431417d46bc350cce8addaf9552b6593a90d49` (working-tree changes are not committed)

## Behavior carried into Parallax

The standalone AI Bridge exposes cookie authentication in its provider form, says the cookie is stored in the OS keyring rather than config, links to Cookie Editor, and permits model discovery and connection testing for cookie-authenticated endpoints (`integrations/provider-bridge/ai_bridge/ui/index.html:333-382`, `app.js:605-625,880-882,1090-1105`).

The integrated panel now exposes API-key and cookie profile creation, the Cookie Editor link, credential-preserving edit behavior, model discovery and connection testing (`src/renderer/src/components/settings/ProviderBridgePanel.tsx:77-82,259-300,659-674`). The main IPC validates the operation arguments and credential size (`src/main/index.ts:1090-1150`). The local provider service accepts cookie profiles, stores the cookie through the keyring interface, strips it from serialized provider configuration, and routes cookie discovery/test through the provider bridge (`integrations/provider-bridge/ai_bridge/parallax_service.py:340-395,425-480`). The discovery/test path uses the model-list operation and does not request inference.

## Evidence

- Full Provider Bridge Python suite after the cookie profile and discovery/test changes: **300 passed** (local fixtures; no live provider request).
- Full Parallax Vitest suite: `npm test -- --maxWorkers=4` — **64 files passed; 551 passed, 1 skipped; exit 0**.
- TypeScript: `npm run typecheck` — **exit 0**.
- Local build: `npm run build` — **exit 0**.
- Packaged local sidecar integration: `npm test -- --maxWorkers=1 src/main/provider-bridge-host.integration.test.ts` — **2 passed; exit 0**.
- `git diff --check` — **exit 0**; Git emitted working-copy CRLF/LF conversion warnings.

## Limits and status

This proves local handler, fixture, package-host and build behavior only. No real cookie, provider account, OAuth session, installed app, or visual desktop flow was exercised. The cookie content is not included in this evidence. The feature is a **locally verified partial parity slice**, not proof that all AI Bridge functionality is preserved. G00 is still `NOT_VERIFIED`; no V4.1 matrix row is promoted by this evidence alone.
