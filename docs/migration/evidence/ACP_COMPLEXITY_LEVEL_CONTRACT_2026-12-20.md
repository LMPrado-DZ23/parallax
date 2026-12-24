# ACP complexity level contract — 2026-12-20

## Change

Aligned the pure ACP candidate-routing contract with the existing renderer metadata store: supported complexity and route request complexity now use levels `1 | 2 | 3 | 4`, rather than a separate string vocabulary. Invalid levels fail request validation. Candidate authentication now uses an explicit `verified` or `not_required` state; missing and unknown states remain ineligible.

## Verification

- `EVIDENCE: npx vitest run src/main/dz23-acp-profile-routing.test.ts | 12 passed, 0 failed, exit 0 | Parallax root`
- `EVIDENCE: npm run typecheck | PASS, exit 0 | Parallax root`
- `EVIDENCE: npm run lint | PASS, exit 0 | Parallax root`
- `EVIDENCE: npm run build | PASS, exit 0 | Parallax root`
- `EVIDENCE: git diff --check | PASS, exit 0; line-ending warnings only`

## Limits

The selector remains a pure policy function and is not wired into mission start or the ACP runtime. Metadata still contains operator-declared vendor/model and cost. Profile verification proves local profile/image/executable checks, not a real upstream model identity or generic CLI authentication status. Automatic ACP routing must not be represented as operational until trusted authentication-required/not-required evidence and runtime availability are supplied to the selector and owner authorization covers automatic choice.

No provider, API, OAuth or CLI model call was made. No matrix requirement is promoted by this type alignment.

## Fixed-tree hashes

- `src/main/dz23-acp-profile-routing.ts`: `966B2A8EFAA0141538FE7CB1A3697E42643F0834786919A1DAD41BAB824DF335`
- `src/main/dz23-acp-profile-routing.test.ts`: `FE5724CDE3BFEBBE0103A3CF05AF9C89C7F9EF84775F74DC656AB2A48F29C18B`

HEAD remains `8d431417d46bc350cce8addaf9552b6593a90d49`; these are uncommitted working-tree hashes.
