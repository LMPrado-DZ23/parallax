# G00 contract evidence map — focused runtime suites — 2026-12-22

Scope: four focused test files in the integrated Parallax worktree. This is an evidence map, not a semantic approval of V3.2-to-V4.1 equivalence and not a matrix status change.

| Contract area | Current Parallax evidence | What this evidence proves | Residual / not proved | Candidate relation |
|---|---|---|---|---|
| Agent runtime request/result envelope | `integrations/agents-runtime/test/agent-runtime-contract.test.js` | Runtime validates bounded request IDs/capabilities/deadlines; accepts explicit unknown usage/cost; rejects malformed artifact/result fields and secret-bearing input/output. | Does not prove every production execution adapter emits this envelope, event ordering across hosts, real CLI binding, or all result types from source projects. | V32-03-CONTRACT-RUNTIME / V32-03-RESULT-EVIDENCE → related, not equivalent |
| Inference provider port | `integrations/agents-runtime/test/provider-adapter.test.js`; `integrations/agents-runtime/test/inference-routing-mcp-schema.test.js` | Router rejects incomplete provider implementations; MCP exposes bounded routing contracts; core imports avoid provider composition; injected ports can run without built-in provider modules. | No real provider request in this run; no comprehensive authentication/protocol/quota error transcripts; no proof across all API/OAuth routes. | V32-03-CONTRACT-MODEL / V32-03-ERROR-TAXONOMY → related, not equivalent |
| ACP profile/runtime boundary | `integrations/agents-runtime/test/acp-profile-registry.test.js` | Profiles are validated, immutable after resolution, require independent verifier acceptance, reject malformed/secret-bearing metadata, and accept only operator-declared CLI metadata after profile resolution. | `cliAdapter` declaration is not tied to the actual CLI binary hash/version and does not grant discovery or task-routing capability. | V32-03-CONTRACT-RUNTIME / V32-04-CAPABILITY-VERIFICATION → partial evidence only |
| Host adaptation and MCP compatibility | No focused test in the executed 33-test set proves a versioned HostAdapter add/remove contract or full cross-host negotiation/event compatibility. | N/A | Requires host/version/event schema inventory and positive/negative conformance tests for each claimed host cell. | V32-03-CONTRACT-HOST → not verified |
| Job/session persistence and orchestration | The separate full `audit-410-missions.test.js` run passed 42/42, including atomic leases, resume/cancel, cross-process admission and queued recovery. | These mission-specific state invariants passed in the local test harness. | Does not prove every source JobStore/SessionStore semantic, host restart/platform matrix, or full parity with the three source repositories. | V32-03-CONTRACT-JOB-SESSION / V32-03-CONTRACT-ORCHESTRATOR → partial local evidence only |
| Workspace and credential broker boundaries | No focused proof in the executed 33-test set of all workspace/credential broker cells or source-project parity. | N/A | Requires identity-scoped read/write tests and explicit provider/CLI credential non-sharing tests across supported hosts/runtimes. | V32-03-CONTRACT-BROKERS → not verified |

Executed command (cwd `integrations/agents-runtime`):

```text
node --test --test-concurrency=1 test/agent-runtime-contract.test.js test/provider-adapter.test.js test/inference-routing-mcp-schema.test.js test/acp-profile-registry.test.js
```

Observed result: 33 tests passed, 0 failed, exit code 0, 81.396 s. This is local fixture/unit evidence only. No paid provider call or live CLI task run was performed.

Decision: retain every cited candidate relation as `RELATED_NOT_EQUIVALENCE`; leave all canonical matrix states unchanged. Next evidence needed: exact source function inventories; per-contract host/profile cells; real non-billable or owner-authorized route/CLI execution where applicable; negative permission tests; independent semantic review.
