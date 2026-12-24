# ACP staged evidence and auditor context — 2026-12-20

## Change

The mission DAG now persists validated staged file proposals returned by an ACP executor, restores those artifacts from durable mission task state, and supplies them to dependent ACP reviewers through a read-only artifact channel. Reviewer prompts omit dependency task responses and rationales for every reviewer node. ACP review prompts contain only an artifact index with file paths and hashes; the ACP read-only filesystem broker exposes baseline and staged contents through bounded virtual paths. The reviewer has no write capability, and its returned staged changes are rejected.

The existing staged proposal validator enforces the artifact count/size/path/content hash rules before persistence and before dispatch. The source workspace remains unchanged by this channel; proposal content is in-memory/durable mission state and review access is brokered.

## Verification

- `EVIDENCE: node --test integrations/agents-runtime/test/acp-mission-executor.test.js integrations/agents-runtime/test/mission-acp-dispatch.test.js integrations/agents-runtime/test/acp-runtime-composition.test.js integrations/agents-runtime/test/acp-staged-proposal.test.js | 32 passed, 0 failed, 0 skipped, exit 0 | Parallax working tree at HEAD 8d431417d46bc350cce8addaf9552b6593a90d49`
- `EVIDENCE: npm run typecheck | PASS, exit 0 | Parallax root | same working tree`
- `EVIDENCE: npm run lint | PASS, exit 0 | Parallax root | same working tree`
- `EVIDENCE: rtk test node --test | exit 0, fail 0, skipped 29 | integrations/agents-runtime | RTK condensed output did not expose the pass/total fields, so no total is claimed`
- `EVIDENCE: git diff --check | PASS, exit 0; only line-ending normalization warnings | same working tree`
- `STATIC: no external provider, CLI, API, or OAuth invocation occurred for these checks.`

## Limits and remaining risk

- This proves local contract and filesystem-broker behavior under tests, not a real ACP vendor/model session, OS sandbox quality, Windows Job Object containment, or production recovery.
- A distinct configured ACP runtime/profile identifier does not prove a distinct underlying vendor account or model identity. The project must not label this as independently sourced model identity until the runtime can attest and verify that identity.
- Ordinary inference reviewers now receive no dependency output/rationale, but provider diversity is not guaranteed by that context boundary. Adaptive routing, ACP/CLI assignment, cost-aware model selection, and reviewer identity require separate end-to-end evidence.
- No V4.1 matrix row is promoted by this focused change. The canonical matrix remains 0/132 verified until each row's full acceptance criteria and required evidence are met.
- A first independent reviewer raised duplicate-path and cleanup concerns. Duplicate paths across dependencies are already rejected by the aggregate `validateAcpStagedChanges` call before dispatch; a regression test now proves the reviewer is not launched. A throwing stage `discard()` sets an explicit cleanup error that is thrown after process cleanup; a regression test now proves it cannot return success.
- Independent re-review confirmed the context fix, aggregate duplicate-path rejection, and synchronous cleanup handling. It identified that `discard()` could reject asynchronously; cleanup now awaits both staged filesystem discard and read-only reader close. The focused regression test covers synchronous throws and asynchronous rejections.
- A second independent reviewer found that inference reviewers still received mutable mission-memory sections other than `recent_outputs`. This was corrected: independent reviewers now exclude every mutable mission-memory section, retaining only project identity and the original mission goal. The exact exclusions are asserted by test.

## Fixed-tree hashes

- `integrations/agents-runtime/src/mission-dag.js`: `5819434D9A575ADF3BF31A755C24D89D4895E8CEDF46EC35D60DE00BB852E689`
- `integrations/agents-runtime/src/acp-mission-executor.js`: `DA826CDA86C6CD5F167A2D9C25748DD3B80B8D91F112EDE29D936886BC758463`
- `integrations/agents-runtime/test/mission-acp-dispatch.test.js`: `F8738B59AA103BA23C3E16B6B0AB224118D10D6C1C6442F92D0E7CA79B67D157`
- `integrations/agents-runtime/test/acp-mission-executor.test.js`: `FA50F5D4C72B0899EE6E04394B0218218B1C53B5A597219FA3937E26AB78C682`

Git HEAD remains the parent commit above; these hashes identify working-tree files and do not imply a commit or remote CI result.
