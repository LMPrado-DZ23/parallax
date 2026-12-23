# AI Bridge legacy UI parity recheck

Date: 2026-12-23 UTC
Repository: `LMPrado-DZ23/parallax`
Branch: `codex/v41-parallax-integration`
HEAD inspected: `c0b012f29ea43fca26d3ff689e2cbcbf44331431`

## Scope

Read-only comparison of the legacy AI Bridge UI surface with the integrated Parallax `ProviderBridgePanel`. No provider calls, OAuth login, cookie access, installed-client launch, or visual interaction was performed.

## Evidence inspected

- Legacy UI: `integrations/provider-bridge/ai_bridge/ui/index.html`, `ui/app.js`; JS calls `window.pywebview.api` and provides screens for home, provider management, target app, monitor, logs, and settings.
- Integrated UI: `src/renderer/src/components/settings/ProviderBridgePanel.tsx`.
- Main-process contract: `src/main/provider-bridge-host.ts` and `src/main/index.ts`.
- Existing catalog coverage evidence: `AI_BRIDGE_OAUTH_CATALOG_UI_PARITY_2026-12-20.md`.
- Search for a Parallax runtime entry that loads the legacy `ui/index.html`, creates the legacy pywebview window, or invokes `pywebview.create_window`: no match in `integrations/provider-bridge/ai_bridge`.

## Function-level findings

| Legacy capability | Parallax integrated counterpart | Result |
|---|---|---|
| List/add/edit/remove provider profiles, API key/cookie/OAuth modes | `ProviderBridgePanel` provider list and forms; host methods for provider operations | PARTIAL: implementation paths exist; real provider/OAuth interaction and full source contract parity were not exercised here |
| OAuth login, refresh, cancellation, credential-mode consent | Integrated provider controls and OAuth consent handlers | PARTIAL: local contracts exist; no real provider account was used |
| Fetch models, test connection, model selection, free-model filter | Integrated fetch/test/model-selection controls; no visible equivalent of the legacy catalog search was found in the inspected integrated panel | PARTIAL: search/filter parity needs a dedicated mapping and interaction test |
| Import DeepSeek Harness profiles | Integrated discover/select/import flow | PARTIAL: code path exists; this inspection did not execute import against a real user configuration |
| Gateway start/stop, selected model, metrics, logs | Integrated proxy controls and diagnostics actions | PARTIAL: controls and IPC exist; no end-to-end runtime session was exercised |
| Desktop close-to-tray and start-with-Windows preferences | Integrated settings controls and Electron main-process handlers | PARTIAL: source paths exist; OS-level behavior was not manually verified |
| Legacy titlebar controls, resize behavior, dedicated app window | No one-to-one control mapping established; Parallax owns the main Electron window | NOT_VERIFIED for functional parity. The legacy UI files are not evidence that the old standalone window is launched by Parallax |
| Legacy home/target/monitor/log navigation | Some capabilities appear as sections/actions in the integrated panel; exact screen and interaction parity not established | PARTIAL |

## Conclusion and blocking work

The integrated Parallax panel is a substantive single-interface implementation of core AI Bridge provider, OAuth, gateway, and diagnostic operations. This inspection does not establish complete parity with the legacy UI. In particular, standalone window behavior and exact navigation/catalog-search interactions need an explicit requirement-to-control mapping and renderer-level interaction evidence. Preserve the legacy implementation until each user-visible behavior has a verified Parallax equivalent or is explicitly determined not to be a product function by the canonical matrix.

This note does not promote a V4.1 requirement, change the progress denominator, or declare AI Bridge parity. No overall project percentage is inferred.

## Follow-up: log path is intentionally withheld

An independent review confirmed that the integrated service deliberately omits the sidecar filesystem path from `get_logs`: `integrations/provider-bridge/ai_bridge/parallax_service.py` reads recent events, comments “Do not reveal the sidecar's filesystem path to the renderer,” and returns only `ok`, `events`, and `count`. `integrations/provider-bridge/tests/test_parallax_service.py::test_get_logs_returns_sanitized_bounded_events_without_filesystem_path` asserts that `dir` is absent.

The legacy pywebview UI displays the sidecar log directory, but copying that behavior into the renderer would violate the current privacy boundary. Keep the path withheld unless a reviewed design establishes a safe, owner-visible way to locate logs without exposing the sidecar path to renderer code. The existing event data remains available in the integrated panel.
