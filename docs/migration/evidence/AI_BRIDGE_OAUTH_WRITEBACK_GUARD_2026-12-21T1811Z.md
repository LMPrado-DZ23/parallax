# AI Bridge OAuth CLI write-back guard — 2026-12-21 18:11 UTC

## Checkout and scope

- Repository: `LMPrado-DZ23/parallax`
- Branch: `codex/v41-parallax-integration`
- HEAD: `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7`
- Scope: opted-in refresh write-back for Codex, Claude, Gemini and Wrangler credential documents.
- Existing worktree changes were preserved. No real credential file was read or modified by this verification; tests use temporary fixtures.
- No provider/API calls, installs, commits, pushes, publication or deployment.

## Finding and change

Independent review found that a failed/malformed Codex credential-file read could fall back to `{}` before write-back, replacing the existing file. The same permissive pattern existed in the other sources that currently allow CLI refresh write-back.

The patch adds `_load_existing_cli_document()` and source-specific structure checks. Write-back now refuses a missing, unreadable, malformed, non-object or unrelated credential document before replacing it. Codex requires its supported ChatGPT auth mode and token structure; Claude accepts the supported nested or root token format, but an explicitly present invalid `claudeAiOauth` value is rejected; Gemini and Wrangler require their expected existing token fields. Tests confirm rejected inputs stay byte-for-byte unchanged. Supported valid documents retain unrelated fields.

The first independent patch review found the `claudeAiOauth: null` ambiguity. The implementation was corrected to accept the root Claude format only when the nested key is absent, and a negative regression test was added. A follow-up independent review confirmed the finding fixed and found no remaining concrete defect within the reviewed guards and tests. The review was limited to this patch; it does not approve the rest of OAuth, the full product or the matrix.

## Verification

From `integrations/provider-bridge`:

```text
python -m pytest tests/test_discovery.py tests/test_oauth.py tests/test_parallax_service.py -q --basetemp <unique path under %TEMP%>
```

Result after the final Claude-format regression: **106 passed, 0 failed**, exit code 0, duration 10.32 seconds. Pytest emitted a deprecation warning for the unset `pytest-asyncio` default fixture loop scope.

The independent follow-up reviewer separately reported `pytest -q tests/test_oauth.py --basetemp=<unique path>`: **46 passed**, exit code 0.

After the final patch, the full local provider-bridge suite was also run from `integrations/provider-bridge`:

```text
python -m pytest -q --basetemp <unique path under %TEMP%>
```

Result at 18:12 UTC: **317 passed, 0 failed**, exit code 0, duration 25.22 seconds. It emitted the same `pytest-asyncio` fixture-loop-scope deprecation warning.

```text
ruff check --select TRY004 integrations/provider-bridge/ai_bridge/oauth.py integrations/provider-bridge/tests/test_oauth.py
```

Result: PASS, exit code 0. `git diff --check` on the two code files also exited 0; Git emitted CRLF-to-LF normalization warnings. A broader `ruff check` of the two whole files returned 24 lint findings, mostly outside the changed guard/test additions; this scoped block did not claim whole-file lint success.

## Hashes at this checkpoint

```text
integrations/provider-bridge/ai_bridge/oauth.py 5447037C41149FBCFC5AABFDC6FFE3A3D63A93FBD2549450470BB34BEB8BDF41
integrations/provider-bridge/tests/test_oauth.py 3506CA805B043767CCF18F1C24553CBC76321F8DDF7241103F9B6C2570E57190
```

## Status and limits

- Local fixture tests and the bounded code review support this patch only. No live token refresh, real CLI interoperability or Windows ACL behavior was tested.
- The patch does not change OAuth/API/CLI routing or grant new authentication permissions.
- V4.1 matrix status remains unchanged: 132 rows, 0 `VERIFIED`, zero atomic backlinks. Raw ratio: **0/132 (0%)**; official project percentage remains `NOT_VERIFIED` pending G00.
- Completion ETA remains `NOT_VERIFIED` in days until the atomic denominator and remaining implementation effort are measured.
