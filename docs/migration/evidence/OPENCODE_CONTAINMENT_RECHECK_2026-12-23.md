# OpenCode containment recheck — 2026-12-23

## Scope

Read-only local CLI/config inspection for OpenCode `1.19.6`. No provider/model call, network request, project-workspace access, Git write by OpenCode, or use of user MCP servers was performed in this recheck.

## Observations

- `opencode --help` and `opencode run --help` expose `--pure`; the latter also supports JSON output and agent selection. The presence of these options does not prove complete process isolation.
- With disposable config/home paths and project-config discovery disabled, `opencode debug paths --pure` resolved home/data/config under the disposable temp directory.
- `opencode debug agent plan --pure` still reported 222 external skill permission patterns, including paths under the user's global `C:\Users\lmpra\.agents\skills` directory. This is evidence about reported permission patterns only; it does not establish that any such file was read.
- With an explicit custom agent whose tools were all false and explicit deny rules, `opencode debug agent parallax --pure` reported all tool availability false, but merged permission output still included 228 allow rules referencing external skills. No model call was made to test whether those permissions are reachable or inert when tools are disabled.
- `opencode mcp list` in the disposable configuration returned exit code 0 and no configured MCP servers. This single inspection is not proof that every global/project MCP source is contained for all launch paths.
- An earlier disposable local-model probe documented in `OPENCODE_OLLAMA_LOCAL_PROBE_2026-12-21.md` received a response but did not exit cleanly; it is not evidence of stable mission completion.

## Decision

OpenCode remains unavailable as a Parallax mission executor. The CLI definition now states the verified limitation: containment of configuration, MCPs, plugins, and credentials is not fully proven. The `--pure` and config-disable flags are useful controls to investigate, not sufficient acceptance evidence.

## Required evidence before enabling

Use a disposable profile and a bounded, no-write local probe to demonstrate the effective config, plugin and MCP discovery paths, credential isolation, tool permissions, cancellation, timeout, and process cleanup. Verify that no user-global skill/config/MCP data can be accessed by the launched agent. Do not use external providers or paid calls for this verification.

## Status

`PARTIAL` for config-path redirection and reported tool denial in a disposable custom agent; `NOT_VERIFIED` for complete containment and stable agent completion. No V4.1 matrix requirement is promoted by this probe. Matrix evidence count remains 0/132; 132 requirements remain unverified.
