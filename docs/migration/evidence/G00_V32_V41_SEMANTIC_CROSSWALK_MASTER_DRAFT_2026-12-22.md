# G00 semantic candidate crosswalk master — draft — 2026-12-22

This is a mechanical consolidation of the four clause-level semantic drafts for the integrated 16-section V3.2 document. It preserves candidate dispositions and residuals; it does not make an atomic V4.1 link or functional verification.

- Source integrated document SHA-256: `AA9AD159E37E7386975ACDD4913264D5F21128EB8CC64D4F50162A7A67874C2F`.
- Matrix snapshot SHA-256: `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704`.
- Candidate rows: 144 unique IDs (28 + 38 + 22 + 56).
- Documentary relations: 26 `TEXTUALLY_COVERED`, 117 `PARTIAL`, 1 `ABSENT`.
- Functional evidence state: all 144 remain `NOT_VERIFIED`; canonical links remain `NOT_LINKED_G00`.
- The 13 cross-clause references repeated in the §12–16 source draft are excluded here because they are already candidates under §§07–10.
- The separate user-attached five-section CLI addendum is a different artifact/hash and is reconciled in `G00_V31_CLI_ADDENDUM_RECONCILIATION_2026-12-22.md`; it does not add rows to this 16-section crosswalk.
- Master CSV SHA-256: `D468A97A716A73FE675312C4ACB3F803612741166170DF1094EDD41EF7AEB1B8`.

Each `source_locator` now points to the exact candidate row in its source draft. For §§03–11, `documentary_overlap` copies the source row’s overlap narrative; §§12–16 explicitly state that their source tables record only relation and residual, without a separate overlap narrative column. The candidate relation cells contain proposed V4.1 row references, not approved equivalences. `NOT_LINKED_G00` is deliberately distinct from `NOT_VERIFIED`: the former means the canonical atomic backlink has not been decided; the latter means no functional proof is accepted. Do not use 144 or 132 as a progress denominator until G00 establishes the atomic union, applicability and acceptance criteria.
