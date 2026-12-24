# ACP profile routing policy primitive — 2026-12-20

## Scope and status

- Checkout: Parallax `work/parallax-unification`, branch `codex/v41-parallax-integration`, current base commit `8d431417d46bc350cce8addaf9552b6593a90d49`; files remain uncommitted in a broadly modified worktree.
- This is a pure TypeScript selection policy and test seam only. It is not connected to `performDz23AcpMission`, the consent UI, mission binding persistence, runtime profile resolution, cancellation, or staged proposal application.
- The current ACP UI and mission prompt now describe a separate read-only reviewer profile and disclose that the real model/provider identity is not verified; they no longer label profile-ID distinction as proven model independence.
- No ACP/CLI, provider, OAuth or API was invoked. No model, price, capability, authentication, or independent-review claim about a real profile was verified.

## Implemented policy

- `src/main/dz23-acp-profile-routing.ts` bounds candidates at 128 and selects the least declared USD/dispatch cost with stable code-unit ID tie-breaking.
- It excludes candidates without declared task capability, complexity support, ACP protocol, verified authentication, authorization, availability, identity, allowlisted cost source, nonempty cost evidence ID, or cost within ceiling.
- Auditor mode requires executor vendor/model identity metadata and rejects candidate identities matching declared vendor/model or executable digest. Missing or malformed identity metadata is rejected.
- Accepted cost source labels: `provider_price_table`, `operator_declared`, `local_execution`, `subscription`. The selector requires a nonempty evidence ID and checks evidence source, amount, and expiry against the candidate. It does not establish that the evidence itself is genuine.
- Auditor selections report `independenceStatus: declared_distinct_only`; this explicitly does not claim that the underlying model/provider identity was independently verified.
- The module treats all identity, permission, availability, complexity and cost fields as caller-supplied policy inputs. They become runtime facts only when the integration layer derives them from verified sources and rechecks permission before dispatch.

## Verification

- `npm test -- src/main/dz23-acp-profile-routing.test.ts`: **PASS**, 11 tests, 0 failures, exit code 0; duration 571 ms.
- `npm run typecheck`: **PASS**, exit code 0, after the latest policy/test changes.
- Independent review found a high issue: auditor mode could omit executor identity. Fixed by requiring a nonempty bounded identity list with vendor and model; tests cover omitted, empty, and digest-only identity data. The reviewer’s remaining review of the amended code is pending.
- Earlier review also exposed missing evidence binding, unbounded cost-source labels, locale-dependent tie-breaking, and weak runtime input handling. The policy now requires a source from an enum and an evidence reference whose source/amount/expiry must match, uses stable code-unit comparison, bounds/list-validates requests, rejects null/non-object candidates, and rejects duplicate profile IDs.
- Independent review found that candidate metadata can still misstate real identities/costs if supplied dishonestly; policy output names this `declared_distinct_only`. This is a boundary-of-trust limitation, not a proven independent auditor integration.
- A subsequent independent review found identity strings with surrounding whitespace could compare as distinct. Comparison now trims and case-normalizes vendor, model and executable digest; a regression test reproduces and blocks the padded-identity case. The focused suite and typecheck pass after this correction. The whitespace fix itself has not yet received another independent review.

## Open gates

- `ROUTE-01` remains `NOT_VERIFIED`; matrix progress remains `0/132`.
- Real profile metadata has no proven trusted per-task complexity/cost basis in the current ACP catalog. Do not fabricate default values or treat a subscription as free without an explicit policy.
- Distinct profile IDs do not prove distinct underlying models/vendors. This primitive compares declarations; the catalog/adaptor still needs verified identity provenance. If provenance is unavailable, independent-auditor routing must remain blocked.
- This primitive does not yet implement profile selection, complexity extraction, cost source retrieval, consent disclosure of chosen profiles, executor-to-auditor context isolation, max one escalation, or runtime dispatch-time permission checks.

## Follow-up — local routing metadata and UI slice (2026-12-20)

- Added `src/main/dz23-acp-routing-metadata.ts` with bounded JSON persistence, schema validation, expiry handling, per-file in-process write serialization, atomic temp-file rename, and explicit authorization callback. Expired declarations remain readable/removable/replacable; new expired declarations are rejected.
- Added main-process IPC consent for metadata save/removal, exposed through the preload bridge. The consent text discloses that provider/model/cost are operator-provided and cannot be independently verified.
- Added `src/renderer/src/components/Dz23AcpRoutingSettings.tsx` and wired it to the mission screen. It captures declared provider/model, task capabilities, supported complexity, cost source/amount, evidence reference, expiry, and optional executable digest. UI copy explicitly says the current mission selector does not yet use those declarations.
- Tests: `npm test -- src/main/dz23-acp-routing-metadata.test.ts src/main/dz23-acp-profile-routing.test.ts src/main/dz23-acp-profile-catalog.test.ts` — **PASS**, 3 files / 25 tests, exit 0. `npm run typecheck` — **PASS**, exit 0. `git diff --check` — **PASS**, exit 0 (Git emitted only existing CRLF/LF normalization warnings).
- Independent audit: the newly delegated read-only reviewer returned an unrelated election-systems refusal; this is not a review and is not counted as approval. Independent review remains pending.
- Remaining limits: no automatic ACP selection is wired; no host CLI was proven to execute a bounded project task in this slice; real provider/model identity, authentication, availability, and cost are not verified from the metadata form; write serialization is process-local, not a cross-process lock. No provider/API/OAuth/CLI call was made.
- Matrix status remains unchanged: `ROUTE-01` and all 132 IDs remain `NOT_VERIFIED` pending end-to-end requirements evidence.
- Security follow-up: renderer ACP routing metadata is now validated with `validateAcpRoutingMetadataInput` before consent text is constructed, then revalidated inside the serialized store write to account for expiry while queued. The consent message now accurately says these declarations are stored for future routing and automatic selection is not connected yet. Regression cases cover control characters, non-finite price, unknown keys, and expired declarations.
- Follow-up verification: `npm test -- src/main/dz23-acp-routing-metadata.test.ts src/main/dz23-acp-profile-routing.test.ts src/main/dz23-acp-mission-request.test.ts` — **PASS**, 3 files / 26 tests, exit 0. `npm run typecheck` — **PASS**, exit 0. `git diff --check -- src/main/index.ts src/main/dz23-acp-routing-metadata.ts src/main/dz23-acp-routing-metadata.test.ts` — **PASS**, exit 0 (CRLF/LF warning for `src/main/index.ts`).
- Final slice verification after lint-warning cleanup: `npm test` — **PASS**, 61 files / 525 passed / 1 skipped / 0 failed, exit 0, 89.71 s. `npm run lint` — **PASS**, exit 0, no warnings. `npm run typecheck` — **PASS**, exit 0. `npm test -- src/main/dz23-acp-routing-metadata.test.ts` on the final input-validation implementation — **PASS**, 7 tests, exit 0.
- Production build verification: Vite renderer and esbuild main/preload/server built to the previously absent sibling directory `work/parallax-build-check-20261220-block2` (renderer 2,640 modules; main 1.5 MB, preload 5.3 kB, server 45.4 kB); command exited 0. Existing `dist/` outputs were not used as the build destination. This is compile/bundle evidence only, not an Electron launch or live-provider test.
