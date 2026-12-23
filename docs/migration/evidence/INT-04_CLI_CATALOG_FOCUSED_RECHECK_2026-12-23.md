# INT-04 CLI catalog focused recheck — 2026-12-23

## Scope and baseline

Repository: `LMPrado-DZ23/parallax`  
Branch: `codex/v41-parallax-integration`  
Baseline: `800f51db46c401519839b8a7898f334306b5b01a`

This block records focused evidence for the shared CLI catalog. It does not
claim the full INT-04 acceptance criteria or migration requirement are complete.

## Inspected implementation

- `integrations/agents-runtime/src/cli-discovery-catalog.js:1-49` is the
  catalog source. It lists stable runtime IDs, desktop IDs, aliases, labels,
  and categories. The comments state discovery does not grant execution
  authority and that legacy seat IDs must remain stable.
- `integrations/agents-runtime/test/cli-discovery.test.js:8-31` checks the
  requested CLI names and aliases, unique desktop IDs, and keeps task execution
  support separate from discovery and text response support.
- `integrations/agents-runtime/test/cli-discovery.test.js:33-63` checks
  discovery of known locations outside PATH using inert fixtures and asserts
  the fixture programs were not launched.
- `integrations/agents-runtime/test/cli-discovery.test.js:65-120` checks PATH
  discovery without executing fixtures and keeps authentication, task
  verification, and version state explicitly unverified until checked.
- `src/main/cli-agents.test.ts` contains the focused assertion that desktop
  definitions use aliases from the shared registry while preserving local
  seat IDs.
- Runtime discovery currently reports `agent_task_adapter: false` for every
  catalog entry (`integrations/agents-runtime/src/cli-providers.js:66`). This
  is deliberate separation; discovery does not prove an executable mission
  adapter.

## Executed verification

```text
node --test integrations/agents-runtime/test/cli-discovery.test.js
```

Result: PASS, 3/3 tests.

```text
npm test -- src/main/cli-agents.test.ts -t "aliases do registro compartilhado"
```

Result: PASS, 1 passed, 86 skipped by the focused name filter; Vitest duration
2.94 seconds. The full CLI-agent test file was not rerun as part of this block.

After the catalog-only commit, a regression test was added at
`src/main/cli-agents.test.ts` for a launch resolver switching to a second
`cli.js` path while the CLI ID and reported version stay the same. The
replacement reports no required read-only flags; the test asserts the fresh
inspection rejects it and its task marker is never created. Related package
identity and same-path executable replacement cases were rerun together:

```text
npm test -- src/main/cli-agents.test.ts -t "executável resolvido em outro caminho|executável trocado depois da checagem|atualização do pacote"
```

Result: PASS, 3 passed, 85 skipped by the focused name filter; Vitest duration
20.64 seconds. This verifies the recheck behavior for these fixtures; it does
not establish that all real-world launch formats or every CLI are supported.

## Limits / remaining verification

- The tests above establish catalog alias coverage and selected discovery
  behavior with fixtures; they do not prove all listed CLIs are installed,
  authenticated, compatible, or able to execute missions.
- Same-name binaries at different filesystem paths and profile identity
  isolation were not verified by these focused commands.
- The catalog uses stable IDs and aliases, but complete mapping to every
  canonical V4.1 atomic requirement has not been reconciled.
- `INT-04` remains `NOT_VERIFIED` in the canonical matrix. Its atomic ID link
  remains empty; therefore no official progress percentage is derived from
  this evidence.
- No product runtime behavior changed; one desktop regression test was added.
  No paid provider call was made.
- Independent file-level review is pending.

## Decision

Record structural and focused-test evidence for shared CLI catalog aliases.
Keep the requirement open until identity-by-path, profile separation, version
verification, and canonical atom mapping are evidenced.
