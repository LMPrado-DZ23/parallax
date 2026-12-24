# G00 — AI Bridge file parity recheck — 2026-12-23

## Checkouts observed

- Parallax destination: `codex/v41-parallax-integration`, HEAD `a51d74538f771d88e0c1fca008129599d0eca261`. `integrations/provider-bridge` has no tracked working-tree modifications in this checkout at the time of comparison.
- AI Bridge source: branch `main`, HEAD `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a`, `git status --short --branch` reported `## main...origin/main` with no local changes.
- DZ23 clean source snapshot: branch `main`, HEAD `57233db61b4317b9678e217c326d8f7db9fbdb5f` (clean in the observed checkout).
- Owner's active DZ23 checkout: branch `codex/goal-v3.1-g03`, HEAD `2a2c8085b7e41a52154f54d48647158780845191`; a separate read-only status check counted 25 modified and 14 staged paths. It was not edited.

## Reproduced AI Bridge path comparison

For every path returned by `git -C <AI-Bridge-source> ls-files`, compared SHA-256 of the source file with `integrations/provider-bridge/<same-relative-path>` in the Parallax destination worktree.

- Source tracked paths: 84.
- Exact byte matches: 62.
- Exact byte differences: 22.
- Missing destination paths: 0.
- Command exit status: 0; no provider calls or network access.

Different paths:

```text
ai_bridge/bridge.py
ai_bridge/claude_code.py
ai_bridge/claude_desktop.py
ai_bridge/codex.py
ai_bridge/config.py
ai_bridge/discovery.py
ai_bridge/eventlog.py
ai_bridge/launchers.py
ai_bridge/oauth.py
ai_bridge/oauth_login.py
ai_bridge/proxy.py
ai_bridge/responses_api.py
docs/OAUTH.md
tests/test_bridge.py
tests/test_claude_code.py
tests/test_claude_desktop_detection.py
tests/test_codex_responses.py
tests/test_discovery.py
tests/test_launchers.py
tests/test_oauth.py
tests/test_proxy.py
tests/test_security.py
```

## Local regression-suite comparison

Using Python 3.12, pytest 9.2.0, disabled pytest cache, and separate temporary basetemp directories:

- AI Bridge source: `python -m pytest -q -p no:cacheprovider --basetemp C:\Users\lmpra\AppData\Local\Temp\parallax-ai-bridge-source-test-20261223` — **227 passed**, exit 0, 17.56 s.
- Parallax integrated copy: `python -m pytest -q -p no:cacheprovider --basetemp C:\Users\lmpra\AppData\Local\Temp\parallax-ai-bridge-integrated-test-20261223` — **333 passed, 2 skipped**, exit 0, 90.61 s.
- Both runs reported the same `pytest-asyncio` deprecation warning that `asyncio_default_fixture_loop_scope` is not set.

The integrated copy has more tests, and some source test files are byte-different. A passing suite in each tree is regression evidence for that tree's tests; it is not a one-to-one test equivalence proof and does not resolve the 22 differing paths. No provider/API call was performed as an integration check.

A structural scan of the 12 differing implementation modules compared top-level Python `def`/`class` names. It found no source-only top-level definition names; destination-only helper names appeared in `claude_code.py`, `codex.py`, `config.py`, `launchers.py`, `oauth.py`, `oauth_login.py`, and `proxy.py`. This regex inventory is not an AST/API contract check: it does not compare signatures, nested methods, behavior, call sites, persistence format, or runtime compatibility. The five modules with byte differences but no top-level name difference may still have behavioral changes.

## Independent functional-difference observations — not parity approval

Two separate read-only module reviews returned these limited findings:

- `claude_code.py` and `codex.py` add lock/transaction/rollback behavior. `claude_desktop.py` and `codex.py` add installation/profile state; `launchers.py` adds Windows desktop-app discovery via PowerShell APIs. Runtime rollback, exact consumer compatibility, and non-Windows behavior remain unverified.
- `oauth.py` adds Parallax keyring token storage, explicit `parallax`/CLI credential modes, provider locks and opt-in refresh write-back. It tightens recognized-file checks and atomic replacement for CLI credential files. Compatibility with every installed format, platform keyring migration and refresh behavior remain unverified.
- `eventlog.py` adds an `AI_BRIDGE_HOME` log root while the source uses `~/.ai-bridge/logs`. `responses_api.py` adds streaming conversion from chat chunks to Responses events. Log-root permissions/path validation and full upstream streaming contract behavior remain unverified.
- `bridge.py`/`proxy.py` differences were not fully characterized by the read-only reviewer due output truncation.
- The `config.py`, `discovery.py`, and `oauth_login.py` changes were not completely reviewed in this checkpoint; `oauth_login.py` in particular remains NOT_VERIFIED.

These observations identify both destination additions and compatibility risks. They do not show that a source capability disappeared, and they do not certify the added behavior. The 227 source tests and 333 integrated tests (2 skipped) passed in their respective trees, but the reviews did not map every behavioral difference to an exact test, so feature-level equivalence remains NOT_VERIFIED.

Byte identity is a file-level observation only. The 22 differences do not establish that a function is missing, improved, compatible, or equivalent. The zero missing paths also do not prove function-level parity. Reconcile behavior, contracts, configuration formats, tests, platform behavior, and security controls for these paths before declaring AI Bridge parity or replacing any implementation.

## Matrix and limits

The external canonical V4.1 matrix and its versioned Parallax copy were compared after newline normalization and were identical: 132 requirement rows, 132 unique IDs, 36 columns. Their current statuses remain `NOT_VERIFIED`; the matrix is an index, not the approved atomic denominator. This recheck promotes no requirement and does not close G00.

The registered G00 source records contain earlier destination revisions and require SHA-bound refresh before approval. DeepSeek/Qwen independent review remains pending under the current no-additional-spend boundary. No full functional parity or project-level percentage is claimed.

## Next bounded G00 work

1. Reconcile the 12 differing AI Bridge implementation paths against the current source and destination contracts, then map each public capability to an operation-level test/evidence record.
2. Reconcile the 10 differing documentation/test paths and bind matched tests by test name/path where they differ.
3. Keep owner-dirty DZ23 worktree paths separate and preserve them; compare those 39 paths individually against the integrated destination before asserting source-current parity.
