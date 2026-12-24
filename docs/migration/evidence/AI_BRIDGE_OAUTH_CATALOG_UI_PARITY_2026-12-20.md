# AI Bridge OAuth catalog coverage in the integrated Parallax panel

Date: 2026-12-20 UTC  
Repository: `LMPrado-DZ23/parallax` worktree  
Branch: `codex/v41-parallax-integration`  
HEAD: `8d431417d46bc350cce8addaf9552b6593a90d49` (working-tree changes are not committed)

## Gap found and correction

The AI Bridge catalog declares seven OAuth sources: Codex, Claude, Gemini, Hugging Face, Cloudflare Workers AI, GitHub Copilot, and gcloud ADC (`integrations/provider-bridge/ai_bridge/bridge.py`, `CATALOG`). The integrated quick-add buttons only offered Codex, Claude, and Gemini, and the generic add form exposed API-key and cookie authentication only (`src/renderer/src/components/settings/ProviderBridgePanel.tsx`). The legacy UI allows users to configure the other sources using their local CLI sessions.

The Parallax catalog response now resolves each OAuth source's default endpoint and protocol from the existing source adapter without mutating the shared catalog. The integrated add form exposes the full catalog of OAuth sources and seeds the source's defaults. A user can enter a required endpoint/model list where the adapter has no default (notably Cloudflare), save the profile, then explicitly authorize local CLI session access from that profile. No CLI credential is copied during profile creation. Existing quick-add buttons remain for the OAuth profiles with supported browser-login flow. The service validates the source against the adapter registry and persists OAuth profiles in `parallax` credential mode, requiring an explicit later consent before it reads local CLI credentials.

## Evidence

- `python -m pytest -p no:cacheprovider --basetemp=<isolated-work-temp> tests/test_parallax_service.py -q`: **51 passed**, exit 0.
- `python -m pytest -p no:cacheprovider --basetemp=<isolated-work-temp> tests -q`: **301 passed**, exit 0.
- `npm run typecheck`: **PASS**, exit 0.
- `npm test -- --maxWorkers=4`: **64 files passed, 551 passed, 1 skipped**, exit 0.
- `npm run build`: **PASS**, exit 0.
- `npm run build:provider-bridge`: **PASS**, exit 0. PyInstaller reported optional hidden imports `pycparser.lextab` and `pycparser.yacctab` not found; the EXE was produced successfully.
- `npm test -- --maxWorkers=1 src/main/provider-bridge-host.integration.test.ts`: **2 passed**, exit 0 against the rebuilt local sidecar.
- The packaged-sidecar integration test now also checks all seven catalog OAuth source IDs, the Hugging Face endpoint default, and creation/readback/deletion of a Cloudflare OAuth profile through the service without credentials or network calls.
- Regression test `test_catalog_exposes_every_oauth_cli_source_with_effective_endpoint_defaults` checks all seven source IDs, adapter-derived protocols, defaults and no mutation of `CATALOG`.

## Limits and status

These are local source, fixture, typecheck, build and packaged-host checks. No real CLI account/session, OAuth provider, network inference, installed target app, or manual visual interaction was used. The new UI has not received a dedicated renderer interaction test. This closes a concrete catalog/UI coverage gap but does not prove complete AI Bridge parity or promote a V4.1 matrix ID. G00 remains `NOT_VERIFIED`.
