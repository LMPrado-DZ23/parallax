# AI Bridge OAuth atomic write hardening — 2026-12-21 18:24 UTC

## Checkout and scope

- Repository: `LMPrado-DZ23/parallax`
- Branch: `codex/v41-parallax-integration`
- HEAD: `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7`
- Scope: atomic writes for explicitly opted-in CLI OAuth refresh write-back.
- Existing dirty worktree changes were preserved. Tests used temporary files; no real credential files were read or changed.
- No provider/API calls, installs, commits, pushes, publication or deployment.

## Change

- Replaced the fixed temporary filename with exclusive `tempfile.mkstemp()` creation in the destination directory.
- Writes and flushes/fsyncs the temporary file before replacement; it starts with the private mode created by `mkstemp()` and receives the existing mode immediately before replacement when an existing target is present.
- Resolves a symlink target before writing so ordinary writes preserve the link and replace its target.
- Captures file identity before/after reading and carries the content/identity snapshot into write-back. Compares it again after preparing the temporary and immediately before `os.replace()` to refuse an observed stale snapshot.
- On a simulated replace failure, the original stays intact and the temporary is removed.
- The independent review identified the read/stat and check/replace races in earlier versions. The code now detects changes observed during read and just before replacement. **The final interval between the last check and `os.replace()` remains a race with an external CLI and is not an atomic compare-and-swap.** No claim of eliminating concurrent external-writer races is made.

## Independent review

A bounded independent review of the current implementation confirmed:

- symlink targets are resolved and the ordinary symlink remains in place;
- file identity is checked before and after snapshot reading;
- expected identity/content is checked after temp preparation and immediately before replace;
- the check-to-replace race remains and must be treated as a residual limitation;
- POSIX mode bits and Windows ACLs are not equivalent; Windows ACL behavior was not tested;
- file content receives `flush()`/`fsync()`, but the parent directory is not fsynced after rename, so rename durability after a system crash is not proven.

The reviewer did not edit files or call providers. Its review was limited to atomic-write helpers and tests; it did not approve all OAuth code, the product, G00, or release readiness.

## Verification

From `integrations/provider-bridge`:

```text
python -m pytest -q --basetemp <unique path under %TEMP%>
```

Result on final code: **320 passed, 2 skipped, 0 failed**, exit code 0, duration 36.15 seconds. The two skips are POSIX-only symlink/mode tests, which are not run on this Windows host. Pytest emitted the existing `pytest-asyncio` default fixture-loop-scope deprecation warning.

```text
ruff check --select TRY004 integrations/provider-bridge/ai_bridge/oauth.py integrations/provider-bridge/tests/test_oauth.py
```

Result: PASS, exit code 0. `git diff --check` on the two code files also exited 0; Git printed CRLF-to-LF normalization warnings.

## Hashes at this checkpoint

```text
integrations/provider-bridge/ai_bridge/oauth.py 8C8944B484218A8CDE005840551A0D168430CCD1D40FD2C751751DD474F76907
integrations/provider-bridge/tests/test_oauth.py 4509842DBEB222358B2D7AB2885A5CE7ABC6BA6AD4625938947024B3E8680BB3
C:/Users/lmpra/Documents/Codex/2026-12-09/pre/outputs/PARALLAX_DZ23_MATRIZ_V4.1.csv 03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704
```

## Progress and limits

- V4.1 matrix remains 132 rows, zero `VERIFIED`, zero atomic backlinks. Raw index ratio is **0/132 (0%)**; this is not an approved product completion percentage.
- Official project percentage remains `NOT_VERIFIED` until G00 approves an atomic denominator, applicability and exact source-to-requirement mapping.
- ETA remains `NOT_VERIFIED` in days until that denominator and remaining effort are measured.
- This block does not verify live OAuth refresh, real CLI interoperability, Windows ACL preservation, external CLI concurrency behavior, or rename durability through a system crash.
