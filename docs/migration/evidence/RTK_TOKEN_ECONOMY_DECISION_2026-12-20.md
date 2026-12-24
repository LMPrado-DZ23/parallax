# RTK decision and measurement — 2026-12-20

## Decision

- Use the already-installed local RTK CLI for agent/developer terminal output where its filter is available; use `rtk bypass` or raw output when a compressed result is incomplete or must be audited.
- Do not add RTK as a Parallax runtime dependency. RTK reduces command output read by the coding agent. Parallax's model router separately controls inference and its own budgets.
- Do not enable RTK Proxy, pipelines that invoke models, install scripts, or remote configuration in this task. Those could route traffic or alter tool output and require separate inspection/authorization. The user's explicit no-additional-spend constraint remains in force.
- Do not claim a provider-billing reduction from output compression. RTK's GitHub documentation distinguishes output reduction from billable-token reduction and describes its token figures as estimates.

## Local evidence

- RTK was installed before this block and reports `rtk 1.3.0`; no install or upgrade was performed.
- `Get-Content C:\Users\lmpra\.codex\RTK.md` confirmed command-output instructions are active.
- `rtk gain --help` confirmed a project filter. `rtk gain --project --format json` from the Parallax checkout returned cumulative local telemetry: 44 commands, estimated input 13,924 tokens, output 10,993, saved 2,931, average savings 21.05%, 176,465 ms total command time. These are RTK's own cumulative byte/4 estimates; the command does not isolate this implementation block or prove the amount of provider billing saved.
- RTK's public repository describes the core tool as compressing common development command output and documents `rtk gain` for measurement: https://github.com/rtk-ai/rtk. Product claims on that page are not treated as a Parallax benchmark.

## Recheck after this work block

- `rtk gain --project --format json`: cumulative 45 commands, estimated input 14,798 tokens, output 11,867, saved 2,931, average savings 19.81%.
- Previous reading in this session was 44 commands, input 13,924, output 10,993, saved 2,931 (21.05%). The new cumulative command increased input/output by the same estimated amount and did not increase saved tokens. This does not show savings for the full implementation block; it shows the existing RTK meter is cumulative and that compression gains are not guaranteed on every command.
- Project-wide Vitest passed after the selector and UI language updates: 60 files, 518 passed, 1 skipped, 0 failed, exit 0. RTK remains a local developer/agent context tool and is not shipped as product functionality.

## Acceptance for future tracking

- Continue recording project-scoped `rtk gain --project --format json` at block boundaries.
- Attribute savings only by comparing scoped cumulative counters around a named block, and label them estimated output-token savings. Do not claim inference/API savings without provider-side billing measurements.
- Keep raw command exit codes and failure details available; RTK is a display/context layer, not a test-result authority.
