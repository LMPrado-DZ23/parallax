# Scoped proxy authentication — local checkpoint

Destination: Parallax, branch codex/v41-parallax-integration, base HEAD 3640cb79279ed3df5d8c4b283dec8e8bee0d0b19. Changes remain uncommitted.

## Evidence

- Imported the source Bridge token store and filesystem restriction helpers, adapting its config path to Parallax's existing config contract.
- The proxy accepts the private host bearer and scoped client credentials, with revocation, expiration, rate limits and optional nonce replay checks. The three desktop configuration adapters now provision client tokens with inference and model-read scopes.
- `python -m pytest -q tests/test_scoped_proxy_auth.py tests/test_parallax_service.py tests/test_eventlog.py tests/test_bridge.py --disable-warnings --maxfail=3 -p no:cacheprovider --basetemp <unique-temp>` from integrations/provider-bridge: 80 passed, exit 0.
- `python -m pytest -q tests/test_claude_code.py tests/test_claude_desktop_detection.py tests/test_codex_responses.py tests/test_scoped_proxy_auth.py tests/test_proxy.py --disable-warnings --maxfail=4 -p no:cacheprovider --basetemp <unique-temp>`: 68 passed, exit 0.
- First run failed during pytest temp cleanup on Windows and had one outdated assertion. Tests now use a dedicated temp directory and isolate ACL application in test fixtures.
- Full provider-bridge suite: `python -m pytest -q tests --disable-warnings --maxfail=5 -p no:cacheprovider --basetemp <unique-temp>`: 341 passed, 2 skipped, exit 0.
- Scoped contract and event log suite: 14 passed, exit 0. Added browser-origin rejection and bounded request body.
- The desktop panel exposes credential creation and revocation, with native confirmation in the trusted window. Status omits the store path and secret. Typecheck, lint and git diff --check passed, exit 0.

## Limits

No actual external desktop application was launched. Real OS ACL enforcement, client interoperability and rollback under failure require further verification. Local tests use an ACL stub to avoid modifying the host temp permissions. No provider requests or GitHub pushes were made. No matrix family was promoted solely on these tests.
