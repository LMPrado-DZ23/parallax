# G00 crosswalk integrity recheck — 2026-12-22

## Scope

This checkpoint verifies integrity and traceability of the current V3.2-to-V4.1 semantic candidate crosswalk. It does **not** approve semantic equivalences, functional implementation, the atomic denominator, or release readiness.

## Evidence

- `integrations/agents-runtime/scripts/verify-g00-v32-v41-crosswalk.mjs` → PASS, exit 0. The verifier binds the integrated V3.2 source and crosswalk CSV to frozen SHA-256 values; checks the 144 candidate rows, unique IDs, relation counts, documentary fields, explicit unverified/unlinked states, and that every locator resolves to a source draft line containing its candidate ID.
- `node --test integrations/agents-runtime/test/g00-v32-v41-crosswalk.test.js` → PASS, 2/2, exit 0. Includes a frozen-snapshot mutation rejection.
- `git diff --check -- integrations/agents-runtime/scripts/verify-g00-v32-v41-crosswalk.mjs integrations/agents-runtime/test/g00-v32-v41-crosswalk.test.js` → PASS, exit 0.
- Crosswalk SHA-256: `D468A97A716A73FE675312C4ACB3F803612741166170DF1094EDD41EF7AEB1B8`; matches the hash recorded in the guide.
- Counts reproduced: 144 unique rows; 26 `TEXTUALLY_COVERED`, 117 `PARTIAL`, 1 `ABSENT`; 144 `NOT_VERIFIED`; 144 `NOT_LINKED_G00`.
- Independent read-only review of this exact CSV SHA found all 144 locator lines valid, no blank overlap fields, and the same counts/statuses. Reviewer limitation: it did not independently adjudicate the semantic truth of every overlap narrative.

## Result and limits

The crosswalk artifact has reproducible structural and locator integrity. Its entries remain candidate relationships, not approved requirement equivalences. The V4.1 matrix remains at 0/132 requirements functionally verified; this G00 artifact check does not increase that count. The official atomic denominator, applicability decisions, and acceptance links remain unresolved.

## Next action

Continue G00 atomization and resolve candidate overlaps against the full acceptance criteria. Link each approved atomic obligation to a V4.1 requirement or document a proposed new requirement without changing the approved scope. Recompute progress only after the canonical denominator and acceptance links are established.
