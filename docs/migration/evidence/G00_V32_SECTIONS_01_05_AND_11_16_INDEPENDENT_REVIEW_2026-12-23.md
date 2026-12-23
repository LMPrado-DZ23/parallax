# G00 independent reviews — V3.2 §§01–05 and §§11–16

Date: 2026-12-23
Destination branch at review: `codex/v41-parallax-integration`
Destination SHA at review: `6aa7de11306f879da4cb793ab61dd2745da88860`
Disposition: `PARTIAL / NOT_VERIFIED`; no matrix state, atomic backlink, denominator, or release gate is promoted.

## Source identity

- Normative source: `docs/migration/sources/v3/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt`
- SHA-256: `AA9AD159E37E7386975ACDD4913264D5F21128EB8CC64D4F50162A7A67874C2F`
- V3.2 §§01–05: physical lines 5–18.
- V3.2 §§11–16 and the five-section CLI addendum were inspected against the same source bytes. Their source locations are in the versioned document; this review did not create line-level candidate adjudications.
- V4.1 matrix: `docs/migration/specs/v4.1/PARALLAX_DZ23_MATRIZ_V4.1.csv`; 132 unique parent/index IDs. The 132 rows are not the approved atomic denominator.

## Independent review of §§01–05

Reviewer: Ptolemy (separate read-only agent; no provider calls). Result: `PARTIAL`.

The reviewer identified these source obligations:

- §01: preserve the existing goal and work; preserve G00–G11/U01–U24; constrain precedence to actual conflicts; record conflicts; require authorization for irreversible choices; inspect the `codex-plugin-cc` reference, repository versions, SHAs, licenses and APIs before reuse; support comparative claims only with a benchmark.
- §02: authorized harness delegation; explicit/automatic selection; integrate, test and deliver; provider-neutral core; preserve MCP; distinguish model inference, agent execution and private transcript continuity; do not claim unsupported capabilities.
- §03: separate the named architecture contracts; preserve or version public APIs; validate schemas at runtime; propagate identity/scope/base/policy/deadline/idempotency/capability/budget/provenance; return structured state, evidence, usage/cost-known-or-unknown, artifacts, diff, tests, limits and typed failures without secrets.
- §04: maintain independent host/runtime/provider capability evidence; preserve providers; use the specified capability evidence states; verify versions and official interfaces; do not invent flags or imply vendor partnership; prohibit covert login, cookie extraction and quota bypass.
- §05: preserve MCP/CLI operations and host-conditional UX; reversible setup and installation lifecycle; explicit/natural delegation; review read-only by default; bounded review/debate/rescue/transfer/status flows; keep an optional review gate off by default and never block termination indefinitely.

The reviewer did not validate exact candidate rows and matrix parent links. No specific link or claim of equivalence is approved by this review. Its next required check is an obligation-by-obligation comparison with candidate rows and exact matrix criteria. The existence of `G00_V32_03_05_CANDIDATE_ATOM_LEDGER_2026-12-22.md` and clause drafts does not establish complete atomization or coverage.

## Independent review of §§11–16

Reviewer: Mill (separate read-only agent; no provider calls). Result: `PARTIAL / NOT_VERIFIED`.

- §11 security/privacy has related G02/G08/U09/U10/U21 candidates, but these are partial/dependency links until each source obligation is tied to specific criteria and negative evidence.
- §12 observability has a clause draft, but the reviewer did not verify complete candidate rows or reconcile events, correlation, retention, redaction and durable evidence.
- §13 migration has proposed A01–A03 and other links; exact hashes, backlinks and real execution evidence remain open.
- §14 homologation and §15 quality have drafts, but aggregate gates do not prove the individual obligations and acceptance evidence.
- §16 compatibility has partial links only; host/version/protocol capability evidence must be per cell. No support claim may be inferred from an alias, brand or fixture.
- The CLI addendum has proposed CLI-01…CLI-05 and CLI-ADD-06/07 relationships. The review found no proof of real per-destination execution, process cancellation/recovery, end-to-end evidence tuple or integrator acceptance.

Limits recorded by the reviewer: §§11–12 were not checked line-by-line; some draft crosswalk labels such as `TEXTUALLY_COVERED` are documentary descriptions rather than exact coverage or functional verification; several many-to-many links lack exact criterion attribution; some provenance hashes and source row relationships remain unverified. No requirement was removed or promoted.

## Reconciled outcome

These two reviews provide useful clause-level inventories and identify where evidence is insufficient. They do **not** approve the candidate ledger or establish complete semantic coverage. Existing proposed links remain candidates; exact/partial/dependency/subcheck/duplicate/absent relations require line-by-line adjudication against frozen sources and V4.1 acceptance text. The atomic matrix backlinks remain unapproved, and G00 remains open.

No source files, product code, matrix rows, statuses, candidate IDs, or acceptance criteria were changed as a result of these reviews. No provider call, paid inference, credential access, or external integration test was performed.

## Verification and next action

- The reviewers were distinct agents and did not edit the checkout.
- Ptolemy did not verify exact matrix links; Mill did not verify §§11–12 line-by-line. Those scope limits are preserved here.
- Next G00 action: complete exact candidate-row-to-source-clause-to-matrix-criterion mapping for §§01–05 and §§11–16, including relation class, applicability, acceptance/test/evidence, then obtain independent review of the completed ledger before any denominator decision.
- Product implementation remains active on separate tracks; this review does not substitute for implementation or real-host/runtime homologation.
