# POSIX sandbox descendant cleanup — CI and local evidence

Date: 2026-12-22
Repository: `LMPrado-DZ23/parallax`
Branch: `codex/v41-parallax-integration`
Commit: `88988acf3674abd36f5144c5ccf6fe723febec09`

## Cause and change

The GitHub Linux runtime gate reproduced a real cleanup defect: a sandbox command
could exit normally while a detached descendant remained alive. The normal `close`
path in `src/sandbox-process.js` reported completion without asking the POSIX
process-tree terminator to clean the command's process group.

The close handler now requests POSIX process-group cleanup before returning normal
completion and records an unconfirmed cleanup as `termination_failed`. Windows keeps
its native Job Object lifecycle. The sandbox-process test also treats a Linux zombie
as terminated because it cannot execute and may remain visible until container init
reaps it.

## Evidence

- EVIDENCE: GitHub Actions run 6, `Parallax CI`, commit `88988acf3674abd36f5144c5ccf6fe723febec09` — all three jobs PASS: Desktop application, Agents runtime, Provider bridge.
- EVIDENCE: Agents runtime job in run 6 — 1,123 tests, 1,114 passed, 0 failed, 9 skipped; the POSIX descendant-cleanup regression test passed. Aggregate coverage: lines 94.86%, branches 86.09%, functions 91.09%. Gate exit code 0.
- EVIDENCE: `npm.cmd run check` in `integrations/agents-runtime` — PASS; 283 JavaScript files syntax checked, 0 lint problems.
- EVIDENCE: Local full `npm.cmd run test:gate` on Windows — FAIL, exit code 1: 2 test failures (`mission deadline aborts a stalled provider` timed out at 30 seconds; `swarm output_schema reports invalid worker...` got an undefined field), 30 native-Job-Object skips, aggregate line coverage 89.96% (configured minimum 90%).
- EVIDENCE: Each of the two locally failing tests run alone with `node --test --test-name-pattern=...` — PASS, 1/1 each. This does not turn the full local gate into PASS; the cause of the isolated-vs-full difference remains NOT_VERIFIED.
- EVIDENCE: WSL availability check found Ubuntu, but `node` is not installed there. No toolchain was installed. Real POSIX cleanup verification is supplied by the passing GitHub Linux job.

## Scope and remaining limits

The correction closes this specific POSIX normal-exit cleanup defect. It does not
prove native Windows Job Object execution, all CLI adapters, mission-level product
parity, installed-app behavior, or V4.1 completion. The V4.1 matrix remains unchanged:
132 rows, all `NOT_VERIFIED`; G00/G11 and the atomic denominator remain open.

No provider was called. The evidence file does not change matrix status or the
release gate.
