# OAuth CLI refresh write-back parity slice

Date: 2026-12-21  
Repository: Parallax  
Branch: `codex/v41-parallax-integration`  
Base HEAD observed: `8d431417d46bc350cce8addaf9552b6593a90d49`  
Status: local implementation; not committed, pushed, published, or release-ready.

## Scope

Preserve AI Bridge's ability to persist a rotated OAuth token to supported CLI credential stores while keeping this behavior separately consented and disabled by default in Parallax. Supported write-back sources are Codex, Claude, Gemini, and Cloudflare Wrangler. Other sources are rejected for write-back.

This is one compatibility slice, not proof of complete AI Bridge parity or of all 132 V4.1 requirements. The canonical V4.1 matrix remains unreconciled at G00; its formal progress therefore remains 0/132 verified.

## Implementation

- Added per-provider OAuth serialization covering token refresh, write-back consent changes, credential-mode changes, provider edits, and provider removal.
- Refresh reloads the currently persisted provider configuration under the per-provider lock. OAuth identity changes clear the derived Parallax keyring token and invalidate cached authorization so a token from a previous source/client configuration cannot be reused.
- If persisting a changed OAuth identity fails after removing the previous derived session, the old session is restored and checked; inability to confirm restoration raises an explicit error.
- Write-back remains opt-in per provider profile and requires separately consented CLI session reading plus an allowlisted source. Default behavior stores refreshed tokens in the Parallax keyring only.
- A write-back failure leaves the Parallax token available and exposes only a non-secret failure state.
- UI and documentation say revocation waits for an active refresh to finish and prevents later writes; revocation does not remove or restore credentials already written into a CLI file.

## Files changed for this slice

- `integrations/provider-bridge/ai_bridge/oauth.py`
- `integrations/provider-bridge/ai_bridge/config.py`
- `integrations/provider-bridge/tests/test_oauth.py`
- `integrations/provider-bridge/tests/test_parallax_service.py`
- `integrations/provider-bridge/docs/OAUTH.md`
- `src/main/provider-bridge-host.ts`
- `src/shared/bridge.ts`
- `src/renderer/src/components/settings/ProviderBridgePanel.tsx`

The worktree contains other pre-existing and in-progress changes; this list describes the OAuth slice, not the full worktree diff.

## Evidence

- `rtk pytest -q tests/test_oauth.py tests/test_parallax_service.py tests/test_bridge_oauth.py --basetemp C:\Users\lmpra\AppData\Local\Temp\pytest-oauth-final-focused-20261221 -p no:cacheprovider`: PASS, 100 tests after rollback preservation and deterministic lock assertions.
- Full Provider Bridge suite, after all current Python changes: PASS, 296 tests in 24.08s using a unique system-temp base directory.
- A full run with `--basetemp` inside the workspace first produced one unrelated Codex rollback fixture failure because Windows returned `WinError 3` while pytest used its `current` temp-directory link. Re-running that exact test with a unique system-temp `--basetemp` passed (1/1). This is evidence of a Windows pytest temp-path interaction; the full suite still needs rerunning after the final adjustments using system temp.
- `npm run typecheck`: PASS after the UI explanatory copy and current Python-only cache/test adjustments.
- `git diff --check`: PASS; Git emitted existing CRLF-to-LF working-copy warnings.
- No OAuth provider was contacted in these checks; OAuth tests use local mocks/fixtures.

## Independent review

The first independent review found (1) stale cache/token risk when a provider's OAuth identity changed and (2) a timing-based race test that did not deterministically observe lock acquisition. The follow-up review found possible credential loss if config persistence failed after session removal. All were addressed in the current local diff. A subsequent read-only reviewer approved these adjustments with no new findings. This review is static; execution evidence is provided separately above.

## Additional independent-review qualification

A later scoped read-only review of the consent/revocation boundary found that the unit test exercises the consent helper, while the production Electron IPC registration and `event.sender` wiring are not exercised by an integration test with the actual handler. The reviewer confirmed the code passes sender identity into the helper and noted fixture coverage for cancellation and keyring restoration, but did not run tests or the Electron flow. This is a verification gap, not a reproduced product defect. Keep CLI session consent/revocation and real native-dialog integration `NOT_VERIFIED` until the production handler path is exercised or factored behind a testable registration boundary and tested. This qualifies the earlier “approved ... no new findings” statement; it does not erase the prior code findings/corrections.

## Follow-up correction — production IPC adapter covered (2026-12-21)

- Added `runProviderBridgeOAuthModeIpc` as a dependency-injected adapter that binds the actual handler event sender to the current live `BrowserWindow.webContents`, then calls the previously tested consent helper. `src/main/index.ts` now uses this adapter to construct the trusted window and native dialog callback.
- Added tests for accepted native consent, cancelled consent, a mismatched sender, and a destroyed trusted window. `npm test -- --maxWorkers=2 src/main/provider-bridge-oauth-consent.test.ts`: PASS, 7 tests, exit 0.
- `npm run typecheck`: PASS, exit 0. Full Parallax suite: 66 files, 566 passed / 1 skipped / 0 failed, exit 0. `npm run build`: PASS, exit 0.
- This removes the previously identified untested sender/window binding composition from the pure test seam. The real Electron native dialog and packaged app were still not launched, and no independent reviewer has re-reviewed this follow-up. Keep end-to-end OAuth consent, real CLI store behavior and release parity `NOT_VERIFIED`.

## Remaining verification and limitations

- The focused and full Python suites, TypeScript typecheck, and diff check pass for this slice.
- UI was typechecked but not visually homologated in the Electron app during this slice.
- Real CLI credential stores and provider refresh were intentionally not exercised; current tests prove local logic against fixtures, not live provider integration.
- No commit, push, CI run, publication, or deployment was performed.
