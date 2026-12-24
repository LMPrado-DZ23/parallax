# AI Bridge local MCP discovery observation — 2026-12-20

## Scope

This is an observation of the connected local `mcp__ai_bridge` service, not a test of the Parallax checkout or a claim that a CLI completed a task. No job was submitted; no provider/CLI execution or paid call occurred.

## Observed results

- `bridge_health`: `ok=true`, schema `ai_bridge.mcp/v1`, service version `1.0.0`, platform `win32`, `execution_enabled=false`.
- `bridge_list_agents(refresh=true)`: `ok=true`, schema `ai_bridge.agents/v1`; total 30 catalog entries, 17 `discovered`, 12 `unavailable`, 0 `executable`; `execution_enabled=false`.
- Detected examples included Codex CLI `0.172.0`, Claude Code `2.1.347`, Gemini CLI `0.71.1`, Copilot CLI `1.0.128`, OpenCode `1.19.6`, Qwen Code `0.29.1`, Kimi `2.8.1`, and others. Detection/version output does not establish authentication, task execution, reviewer isolation, workspace authorization or provider behavior.
- One installed `cline` wrapper was rejected; several labels resolved to unrelated helper executables or errored on version checks. The raw tool result is not a normalized support claim.

## Conclusion and limits

The connected bridge has real local discovery but explicitly disables job execution. It is a separate environmental service and does not prove that the current Parallax checkout owns or launches these CLIs. This observation supports the need for a real execution enablement, authorization and isolation proof before claiming CLI agents. No V4.1 matrix row was promoted; G00 and the 131-row matrix remain unresolved.
## Read-only capability probes

`bridge_agent_capabilities` was called only to read each installed CLI's `--help`; no prompt was submitted and all responses explicitly reported `execution_enabled=false`.

| ID/version | Observed help digest | Observed flags/modes | Limit |
|---|---|---|---|
| claude `2.1.347` | `c012f8732447cae73cf3237cdd30df4a2bbb3179224886062e82af4d45bbd9e5` | `-p`, `--print`, `--output-format`, `--allowedTools`, `--add-dir`; delegate mode | Flags do not establish safe workspace execution; dangerous permission flags are present in help. |
| codex `0.172.0` | `819682a498c91672c3baf26a2479de704d3e8a811343690addc036b086e777e3` | `exec`, `review`, `doctor`, `mcp`, `--sandbox`, `--model`, `--cd`; review/delegate modes | Flags do not establish app policy, account, or process cleanup. |
| gemini `0.71.1` | `bb8573089b86c54dfb5fb38f701910f446988998df8f49f797a6f5ccc19f1807` | no recognized allowlisted flag/mode in this probe | `--yolo` appears; no supported safe execution mode established. |
| opencode `1.19.6` | `127f6bb18f2b09969ef0669c1215e3cdbff8b6b6891fff39457de49a1ac9c875` | `opencode run`, `--model`; delegate mode | No process/workspace isolation tested. |
| qwen `0.29.1` | `0736e490bf39e63e18608b7a9d835160076aee0c215d3e099d8d27c9730db0f7` | `-p`, `--prompt`, `--model`, `--output-format`; delegate mode | `--yolo` appears; no task execution attempted. |
| kimi `2.8.1` | `7dd53f5884409733b4b39ee5eff98e9bd175f72a88b07a5120b718e2732c4990` | `-p`, `--prompt`, `--model`, `--output-format`; delegate mode | `--yolo` appears; no process/workspace isolation tested. |

These are capabilities recognized by the connected bridge's help parser, not an independent audit of the CLI vendors' semantics. They do not prove that a flag combination is safe, that an account is authenticated, or that a real task/review works. No V4.1 matrix row was promoted.
