# OpenCode ACP session restart probe — 2026-12-23

## Scope

Verify whether the installed OpenCode ACP agent can load one session created by a previous ACP process, without sending a prompt or calling a provider. The probe used Parallax's ACP stdio process adapter and a fresh temporary working directory plus temporary app/config/data/cache/profile directories. Both ACP child processes received only a sanitized environment pointing to those temporary directories and required Windows system paths.

## Observed inputs

- Agent: OpenCode `1.19.6`.
- Executable SHA-256: `9A735720499BFAED8FC62DB6F45123AEBFF929F33AF885038068E8068DA51CF5`.
- ACP process command: `opencode.exe acp`.
- Adapter: `integrations/agents-runtime/src/acp-process.js` `startAcpProcess`, using the native Windows Job Object process adapter.
- Client operations: `initialize` → `session/new` → confirmed process-tree close → new process → `initialize` → `session/load` → confirmed process-tree close.
- `cwd` was the temporary directory created for this probe. No project checkout was passed.
- No API/OAuth/CLI credentials were passed to either child process. No prompt, model request, or provider generation was sent.

## Result

- OpenCode initialized using ACP protocol version 1 and advertised `loadSession=true`.
- `session/new` returned an opaque session ID.
- A second OpenCode process using the same temporary data/profile directories loaded that exact session ID for the same temporary `cwd`.
- Both process-tree terminations were confirmed.
- The raw session ID was not written to this artifact; only a short SHA-256 prefix was printed by the probe.
- The temporary root was removed after the probe.

Result: **PASS for real OpenCode `session/new` and `session/load` across two ACP process lifetimes on this Windows host**, without model inference.

## Limits and product gap

This is a protocol/runtime capability proof for the installed OpenCode version. It is not proof of Parallax mission continuity, workspace isolation, account binding, UI/MCP support, or project-scoped handle lifecycle.

The Parallax ACP executor currently runs through a Docker process and removes its container. No persistent OpenCode data volume or app-level native-session binding was exercised. OpenCode also retains session conversation data in its own session store, so using persistence in Parallax requires an explicit privacy, storage, project/profile scoping, revocation/deletion, migration, and recovery design. Persisting only an ACP session ID would not preserve the agent's underlying session data. Do not claim native continuity in the Parallax product based on this probe.

No V4.1 matrix status or atomic denominator is promoted. This result does not close the V3.2 §09 handle binding requirement.

## Reproduction basis

Run the absolute installed `opencode.exe` with only `acp` in `args`, `cwd` set to a newly created empty temporary directory, and sanitized process environment. Call `initialize` and `newSession({cwd})`, close and confirm termination; start a second ACP process with the same temporary app/config/data/cache/profile directories, initialize, then call `loadSession(sessionId, {cwd})`. Confirm the returned ID equals the created ID, confirm process-tree termination for both processes, and remove the temp root in `finally`. The captured local output reported `session_new=true`, `process_restart=true`, `session_load=true`, `confirmed_process_tree_cleanups=2`, `provider_prompt_sent=false`, and `credentials_passed=false`.

OpenCode documents ACP stdio launch and session loading in its [official ACP documentation](https://opencode.ai/docs/cli/acp). The local process output above, not documentation, is evidence for the installed binary's observed behavior.
