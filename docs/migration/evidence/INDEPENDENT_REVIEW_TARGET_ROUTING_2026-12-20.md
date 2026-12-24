# Independent reviewer target routing — 2026-12-20

## Change

Inference-backed DAG reviewers now request independent context and pass the completed dependency targets as internal `provider:model` exclusions. The inference delegate removes exact matches before complexity/cost routing and failover, so a reviewer cannot be routed to the same exact target as a dependency. If no different eligible target remains, delegation fails before provider dispatch. If the exclusion decision cannot be persisted, delegation also fails closed. The audit event stores counts only, not provider/model identities or prompts.

ACP reviewers remain on their separately configured read-only executor contract and use staged evidence through the brokered virtual paths documented in `ACP_STAGED_AUDITOR_CONTEXT_2026-12-20.md`.

## Verification

- `EVIDENCE: node --test test/inference-routing-delegate.test.js test/mission-acp-dispatch.test.js test/acp-mission-executor.test.js test/acp-staged-proposal.test.js | 40 passed, 0 failed, 0 skipped, exit 0 | integrations/agents-runtime`
- `EVIDENCE: rtk test node --test | exit 0, fail 0, skipped 29 | integrations/agents-runtime | RTK condensed output did not expose pass/total fields, so no total is claimed`
- `EVIDENCE: npm run typecheck | PASS, exit 0 | Parallax root`
- `EVIDENCE: npm run lint | PASS, exit 0 | Parallax root`
- `EVIDENCE: git diff --check | PASS, exit 0; line-ending normalization warnings only | Parallax root`
- `EVIDENCE: npm run build | PASS, exit 0 | Parallax root; before the final async cleanup await-only adjustment`
- `EVIDENCE: npm test | 62 files passed; 528 tests passed, 1 skipped | Parallax root; before the final async cleanup await-only adjustment`
- `EVIDENCE: npm run check:agents-runtime-bundle | PASS, exit 0; MCP exposed 39 tools and smoke confirmed no mission dispatch | after the final async cleanup await-only adjustment`
- `EVIDENCE: rtk test node --test | exit 0, fail 0, skipped 29 | integrations/agents-runtime | last full runtime run was immediately before the final async cleanup await-only adjustment`
- `EVIDENCE: node --test test/inference-routing-delegate.test.js test/mission-acp-dispatch.test.js test/acp-mission-executor.test.js test/acp-staged-proposal.test.js | 40 passed, 0 failed, 0 skipped, exit 0 | integrations/agents-runtime | after the final async cleanup await-only adjustment`
- `EVIDENCE: node --test test/inference-routing-delegate.test.js test/mission-acp-dispatch.test.js test/acp-mission-executor.test.js test/acp-staged-proposal.test.js | 41 passed, 0 failed, 0 skipped, exit 0 | integrations/agents-runtime | after adding reader.close async-failure test and preserving multiple cleanup failure codes`
- Coverage includes exact target exclusion, reviewer context exclusion, no eligible alternate, redacted audit fields, audit journal failure, and DAG propagation of the reviewer policy.

## Limits

- The guarantee is exact configured `provider:model` inequality. It does not establish different vendor ownership, account, model family, training lineage, or gateway upstream. Gateways can alias the same model under different keys.
- Provider verification and capability metadata remain operator/runtime evidence and must be verified separately. A reviewer can fail closed when all alternative targets are unverified or over budget.
- No external provider call was made. No V4.1 matrix item is promoted by this local test evidence.

## Fixed-tree hashes

- `integrations/agents-runtime/src/delegate.js`: `F1F50FDF46DCF568BE2D6E62DB039BB1BCEB3DE884602212368A10352BB451C4`
- `integrations/agents-runtime/src/mission-dag.js`: `5819434D9A575ADF3BF31A755C24D89D4895E8CEDF46EC35D60DE00BB852E689`
- `integrations/agents-runtime/test/inference-routing-delegate.test.js`: `260A14C7E86B17CEAF668A5756CEE6E0752095F77C0791042A57A43841E31CC5`
- `integrations/agents-runtime/test/mission-acp-dispatch.test.js`: `F8738B59AA103BA23C3E16B6B0AB224118D10D6C1C6442F92D0E7CA79B67D157`

Git HEAD remains `8d431417d46bc350cce8addaf9552b6593a90d49`; hashes identify uncommitted working-tree content.
