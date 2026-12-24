# Local CLI capability discovery — 2026-12-20

## Source and method

- Local AI Bridge MCP `bridge_list_agents(refresh=true)` and `bridge_agent_capabilities` for Codex, Claude, Gemini, Qwen, and OpenCode.
- Observed at 2026-12-20 09:22 UTC from the current Parallax integration session. The bridge read CLI version/help output; no task prompt or provider request was sent.
- This is runtime discovery output, not source-controlled proof that flags are safe or compatible with Parallax's execution policy.

## Observed state

- Inventory: 30 catalog entries; 17 discovered; 12 unavailable; 0 executable. `execution_enabled` was `false` at both inventory and per-agent capability endpoints.
- Codex: discovered, `codex-cli 0.172.0`; help digest `819682a498c91672c3baf26a2479de704d3e8a811343690addc036b086e777e3`; observed `exec`, `review`, `doctor`, `mcp`, `--sandbox`, `--model`, and `--cd`; the help also contains `--dangerously-bypass-approvals-and-sandbox`.
- Claude Code: discovered, `2.1.347`; help digest `c012f8732447cae73cf3237cdd30df4a2bbb3179224886062e82af4d45bbd9e5`; observed `-p`, `--print`, `--output-format`, `--allowedTools`, and `--add-dir`; help contains both `--allow-dangerously-skip-permissions` and `--dangerously-skip-permissions`.
- Gemini CLI: discovered, but version lookup timed out and returned `null`; help digest `bb8573089b86c54dfb5fb38f701910f446988998df8f49f797a6f5ccc19f1807`; no supported flags recognized by the bridge; help contains `--yolo`.
- Qwen Code: discovered, `0.29.1`; help digest `0736e490bf39e63e18608b7a9d835160076aee0c215d3e099d8d27c9730db0f7`; observed `-p`, `--prompt`, `--model`, and `--output-format`; help contains `--yolo`.
- OpenCode: discovered, `1.19.6`; help digest `127f6bb18f2b09969ef0669c1215e3cdbff8b6b6891fff39457de49a1ac9c875`; observed `opencode run` and `--model`.

## Engineering consequence

The AI Bridge integration cannot currently dispatch any discovered CLI task because its execution gate is off. Presence of flags such as `exec`, `--allowedTools`, or `opencode run` is not proof of workspace isolation, permission enforcement, reliable cancellation, or independent-review behavior. The current Parallax CLI debate adapter is explicitly configured for read-only temporary-directory turns; it is not a workspace-writing task executor. The ACP runtime remains a separate execution path requiring a verified profile and native consent.

Next implementation work must define a first-class per-CLI task adapter contract, run it only under an independently verified workspace/process boundary, and keep executor and reviewer permissions separate. No adapter is marked executable by this discovery.

## Limits

This evidence does not verify an authenticated CLI response, a code-writing mission, provider identity or billing, workspace sandbox behavior, real reviewer independence, parity across all 30 entries, or V4.1 acceptance. It does not promote a matrix row. No CLI task ran, no external provider was called, and no cost, commit, push, CI, publication, or deploy occurred.
