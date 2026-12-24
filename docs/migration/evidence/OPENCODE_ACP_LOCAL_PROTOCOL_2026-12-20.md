# OpenCode ACP local protocol probe — 2026-12-20

## Target and command discovery

- CLI shim discovered at `C:\Users\lmpra\AppData\Roaming\npm\opencode.ps1`, forwarding to the installed `opencode-ai` executable. `opencode --version` returned `1.19.6` (exit 0).
- `opencode acp --help` returned the ACP server command and its options (exit 0). No task was started by either help/version command.
- Official docs describe `opencode acp` as a child-process ACP JSON-RPC transport over stdin/stdout: <https://opencode.ai/docs/cli/acp/>.

## Real local protocol exchange

The installed executable was launched directly with `acp --pure --cwd <temporary-workspace> --log-level ERROR`, a fresh temporary HOME/config/data tree, a minimal environment without inherited provider secrets, and piped stdio. The probe sent only these protocol messages:

1. `initialize`, requesting ACP protocol 1 and identifying the client as Parallax `0.4.6` → response negotiated protocol version 1 and included agent capabilities.
2. `session/new` for the temporary workspace with `mcpServers: []` → success with a session ID.
3. `session/close` for that session → success.

Then stdin was closed; the process exited code 0. Captured stderr was empty. The temporary HOME and workspace were removed after confirmed process exit. No `session/prompt` was sent; no model was invoked and no provider request or paid call occurred.

## Interpretation

- **PASS:** installed OpenCode 1.19.6 completed the ACP v1 initialize/session creation/session close protocol against this local client probe.
- **NOT_VERIFIED:** the Parallax mission launcher executing this local OpenCode binary under Parallax-enforced isolation; authorization and workspace file access through a real mission; write staging; cancellation during a prompt; independent executor/reviewer mission; provider authentication or inference; Windows process containment of this specific CLI.
- The probe launched OpenCode directly for protocol interoperability and was not sandboxed by Parallax. Do not count it as product task execution or as proof that `agent_task_adapter` is available.
- Canonical V4.1 matrix remains 131 `NOT_VERIFIED`, 0/131 verified. No ID is promoted from this protocol-only probe.
- Checkout: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`, branch `codex/v41-parallax-integration`, base HEAD `8d431417d46bc350cce8addaf9552b6593a90d49`. No source code, user config, credentials, or install files were changed; no commit/push/CI/deployment occurred.
