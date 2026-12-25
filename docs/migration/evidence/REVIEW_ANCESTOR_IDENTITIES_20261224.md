# Independent review ancestry — 2026-12-24

Provider-backed DAG reviewers now exclude all upstream recorded provider/model identities, including transitive dependencies. Missing completed identity evidence causes review admission to fail closed.

Targeted tests in roadmap-420, audit-fixes and audit-410-missions with the independent/reviewer/complexity filter passed 5/5, exit 0. The new unit test covers transitive exclusion and missing identity. This does not establish real provider diversity or cover separate ACP/CLI execution paths. Full regression and independent review remain pending.

CLI plan validation now rejects reuse of the same CLI ID anywhere in the upstream dependency chain. CLI identity alone does not prove distinct underlying models or executables. Real identity diversity remains unverified.
Command: node --test integrations/agents-runtime/test/mission-cli-review-evidence.test.js
Result: 5/5 passed, exit 0. Initial run failed due to a duplicate test import, which was removed before the successful run.

## Transitive review artifacts

CLI review prompts now include raw CLI worker patches from the entire dependency chain, with hashes and untrusted markers. ACP review artifact indexes and read-only staged review inputs likewise include upstream staged changes. Executor conclusions remain excluded.

Targeted command: node --test integrations/agents-runtime/test/mission-cli-review-evidence.test.js integrations/agents-runtime/test/acp-staged-filesystem.test.js
Result: 16 passed, 1 skipped, exit 0. The native workspace addon was not configured for the skipped test. Real external CLI execution and host identity diversity remain unverified.

Integration regression: initial combined run 70/71 passed, exit 1. Existing mission-acp-dispatch test required rejecting duplicate paths even when contents match. Restored that stricter invariant and updated the test to assert the actual pre-dispatch failure state and code. Targeted regression 3/3 passed, exit 0. Full combined suite after correction remains pending.
