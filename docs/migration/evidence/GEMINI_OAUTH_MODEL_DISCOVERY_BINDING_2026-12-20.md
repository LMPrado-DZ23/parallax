# Gemini OAuth model discovery binding — 2026-12-20

## Problem addressed

The reported error named a duplicated provider ID such as `gemini-246ad7e8` as if it were an OAuth connector. OAuth connectors are registered by the preset ID `gemini`; duplicated provider configuration has a separate runtime ID. In the local source, `authForProvider` selects the preset ID for OAuth and the duplicate ID for API-key lookup. This slice adds a regression test at the model-discovery adapter boundary to protect that distinction.

## Evidence

- `src/renderer/src/lib/providers/openai.test.ts` now invokes the real `openaiAdapter.listModels` with a local transport fixture for provider ID `gemini-246ad7e8`, preset ID `gemini`, and OAuth enabled. The test confirms the request target is the Gemini OpenAI-compatible `/models` path, the local fixture returns parsed model metadata, and auth reaches the transport as `{source:'oauth', providerId:'gemini'}`.
- `src/main/provider-oauth-preset.integration.test.ts` uses a fake OAuth connector and `prepareUpstream` to verify that the main process asks the connector for `gemini` and attaches the synthetic bearer header. The test performs no network request.
- `npx vitest run src/renderer/src/lib/providers/openai.test.ts src/main/provider-oauth-preset.integration.test.ts`: **PASS**, 5/5, exit 0.
- `npm run typecheck`: **PASS**, exit 0.
- `npm run lint`: **PASS**, exit 0.

## Limits

No Google request, account credential, OAuth flow, model inference or paid endpoint was used. This validates the local request-binding path with fixtures; it does not prove the user's installed app has this source revision, that Google Cloud ADC is valid, that the Gemini API is enabled for the account/project, or that the provider endpoint currently returns models. The earlier source UI smoke identified the renderer path under `work/parallax-unification/dist`, but the installed application was not changed.

Checkout: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`, branch `codex/v41-parallax-integration`, HEAD `8d431417d46bc350cce8addaf9552b6593a90d49`. The test-only change is uncommitted. The canonical V4.1 matrix remains 0/131 verified and no requirement is promoted.
