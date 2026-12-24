# ACP session and mission test recheck — 2026-12-21 17:57 UTC

## Checkout

- Repository: `LMPrado-DZ23/parallax`
- Branch: `codex/v41-parallax-integration`
- HEAD: `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7`
- Worktree was dirty before this check (319 porcelain records). Existing changes were preserved.
- No provider/API calls, installs, commits, pushes, publication, or deployment were performed.

## Verification

From `integrations/agents-runtime`:

```text
node --test test/acp-session.test.js test/acp-jsonl-peer.test.js test/acp-mission-executor.test.js test/acp-runtime-composition.test.js test/docker-acp-process.test.js test/mission-acp-dispatch.test.js test/mission-manager-acp-executor.test.js
```

Result: 119 passed, 0 failed, 0 skipped; exit code 0; duration 21.32 seconds.

The run exercises ACP session negotiation and cancellation, denial of unavailable capabilities, read-only/staged workspace brokers, profile verification, Docker lifecycle through injected fixtures, mission dispatch, independent reviewer constraints, and cleanup/error handling.

## Scope and limits

- The ACP client advertises only configured `fs.readTextFile` and/or `fs.writeTextFile` capabilities. `AcpJsonlPeer` rejects unavailable client capability requests. The current mission prompt prohibits command execution, and the executor rejects advertised writable or terminal agent capabilities.
- Docker lifecycle tests use injected process/context/removal functions. This run does not prove a real vendor CLI was launched, authenticated, or used to execute a workspace task.
- This run does not verify the installed Windows CLI ACP path, vendor authentication, real OS sandbox behavior for a host CLI, or independent audit against a real CLI.
- The corresponding V4.1 requirements remain pending matrix reconciliation; no matrix status was changed.

## Hashes

```text
integrations/agents-runtime/src/acp-session.js E79E27CD1F0B23261153078CD4A4C038DED8683EF35C81952D25C71DD1F03E11
integrations/agents-runtime/src/acp-jsonl-peer.js 1159FE0B0EEECBF28E0CB3D6AB532DDCB2427C1093FB67F4A514AE74E62F7980
integrations/agents-runtime/src/acp-mission-executor.js 6CA88E57EF7B38CC860212E9DFFD1D73C93394F96D125C6C74A912C166586CB3
integrations/agents-runtime/src/docker-acp-process.js CD4968A34DA5BC357B43B7C068EA317AC752BE39EA03DF832B6025E761551D0C
integrations/agents-runtime/test/acp-session.test.js 389F19D7990B554EB7A1D6C35ECD66C7702693033AF857E743033873351D6A1F
integrations/agents-runtime/test/acp-mission-executor.test.js 4C3D3BFA943FC88DDB95617C4911AC0A73AA345306717F1C96A7A27D1C915C2D
C:/Users/lmpra/Documents/Codex/2026-12-09/pre/outputs/PARALLAX_DZ23_MATRIZ_V4.1.csv 03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704
```

## Progress and next work

- V4.1 matrix: 132 rows, 132 unique IDs, 0 `VERIFIED`, 0 atomic requirement links; this is a raw index diagnostic, not an approved project completion percentage.
- Official project progress remains `NOT_VERIFIED` because G00 has not approved atomic denominator, applicability, and source-to-matrix links.
- ETA remains `NOT_VERIFIED` in days until G00 defines the denominator and remaining work is sized from verified evidence.
- Next: reconcile this ACP evidence against exact CLI/MCP/runtime rows without marking fixture evidence as real CLI execution; implement and test a concrete isolated CLI path only after its workspace, execution, authentication, cancellation, cleanup, and audit contracts are proven.
