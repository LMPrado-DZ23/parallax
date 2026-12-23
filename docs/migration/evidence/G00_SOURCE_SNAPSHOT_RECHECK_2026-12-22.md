# G00 source snapshot recheck — 2026-12-22

## Evidence

- Checkout: `LMPrado-DZ23/parallax`, branch `codex/v41-parallax-integration`.
- HEAD at check: `309ed7f5fb778d8047e53c4787553361dd0de538`.
- Command: `npm run check:goal-sources --prefix integrations/agents-runtime`.
- Result: `G00_SOURCE_SNAPSHOTS=PASS checked=3 mismatches=0`, exit code 0.

## Scope and limits

The script verifies SHA-256 snapshots of the two preserved V3.1 source documents
and the V3.2 delegation addendum. It does not validate the contents or hashes of
the V4.1 kit, prove semantic parity with the three repositories, or establish a
product requirement as complete. The canonical V4.1 matrix remains at 132 rows,
all `NOT_VERIFIED`; official progress and ETA remain `NOT_VERIFIED` pending an
approved atomic denominator.
