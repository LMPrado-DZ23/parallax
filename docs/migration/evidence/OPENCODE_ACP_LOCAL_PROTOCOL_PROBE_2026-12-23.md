# OpenCode ACP local protocol probe — 2026-12-23

## Scope

Probe the installed OpenCode CLI's ACP v1 initialization using Parallax's `startAcpProcess` primitive, on Windows, with a disposable working directory and a sanitized child environment whose user/config/data/cache directories point only to that temporary directory. The probe did not create an ACP session, send a prompt, grant workspace tools, or invoke a provider.

## Observed inputs

- CLI: OpenCode `1.19.6` (`opencode-ai` package metadata version `1.19.6`).
- Executable SHA-256: `9A735720499BFAED8FC62DB6F45123AEBFF929F33AF885038068E8068DA51CF5`.
- Protocol command/arguments: `opencode.exe acp`.
- Client call: ACP `initialize`, protocol version `1`, client capabilities `{}`.
- Implementation primitive: `integrations/agents-runtime/src/acp-process.js` (`startAcpProcess`), which requires and used the native Windows Job Object process adapter.
- Provider/auth inputs: none passed; no API/OAuth/CLI credentials were read into the probe environment.

## Result

Observed response: agent `OpenCode`, version `1.19.6`, protocol version `1`, `loadSession=true`. `startAcpProcess.close()` reported confirmed process-tree termination. The disposable directory was then removed.

Local result: **PASS for ACP initialize handshake and confirmed process cleanup only**. No provider prompt or generation was sent.

## Limits

- This process probe does not establish an OS workspace sandbox. The `startAcpProcess` source explicitly says the primitive does not sandbox the process or grant workspace capabilities.
- No `session/new`, `session/load`, or `session/prompt` was requested. The advertised `loadSession` capability is not proof that persisted-session loading works in this runtime or across restarts.
- No real project workspace, CLI profile, broker-mediated file access, read-only reviewer, staged write, network access, authentication, or provider was exercised.
- Therefore, this probe does not promote a V4.1 requirement or matrix state and does not prove OpenCode task execution is integrated in Parallax.

## Reproduction basis

The probe started the absolute installed `opencode.exe` path with argument `acp` through `startAcpProcess`, set `cwd` to a newly created empty temporary directory, supplied a child environment with temporary `APPDATA`, `LOCALAPPDATA`, `USERPROFILE`, `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, `XDG_CACHE_HOME`, and `OPENCODE_CONFIG_DIR`, then called only `initialize` and `close`. Output was limited to agent/protocol versions, the advertised `loadSession` boolean, cleanup confirmation, and explicit false values for prompt and credentials. Temporary data was removed in a `finally` block.

OpenCode's official ACP documentation describes `opencode acp` as a stdio ACP v1 process and documents the `loadSession` capability, but this local probe is the evidence for the observed installed version: [OpenCode ACP documentation](https://opencode.ai/docs/cli/acp).
