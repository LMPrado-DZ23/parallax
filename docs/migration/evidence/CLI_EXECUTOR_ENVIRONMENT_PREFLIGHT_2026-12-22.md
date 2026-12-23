# CLI executor environment preflight — 2026-12-22

## Scope

Read-only discovery for the current Windows engineering host. No model generation,
provider request, login, credential copy, package install, image pull, or source
change was performed during these checks.

## Observed evidence

- The connected account-status tool reported Codex CLI installed and logged in,
  with a verified adapter. This is account-status evidence only; no task execution
  was started.
- `codex --version` reported `codex-cli 0.172.0`.
- `codex exec --help` listed `--sandbox read-only`, `workspace-write`, and
  `danger-full-access`, plus `--ignore-user-config`, `--ephemeral`, `--json`, and
  `--cd`. Help output is not proof that the sandbox can start.
- `codex sandbox cmd.exe /c echo ParallaxSandboxProbe` failed, exit code 1:
  `windows sandbox failed: app runtime provisioning service is unavailable; refusing helper fallback`.
- Docker daemon query passed: server 29.10.2, Linux, x86_64. The local
  `dz23/sandbox-node22:local` image ran `node --version` under
  `--pull=never --network=none --read-only` and returned `v22.23.5`, exit code 0.
- A bounded probe inside that image found no `codex`, `claude`, or `gemini`
  executable; only Node was present.
- WSL reports Ubuntu version 2. A WSL check found no Linux `node`; the visible
  `codex` command is the Windows npm shim under `/mnt/c`. Startup emitted a
  systemd user-session warning. No Linux Codex runtime was exercised.

## Decision and limits

Direct host Codex executor execution is **NOT_VERIFIED** and must remain
unavailable in this environment until an actual supported sandbox can be started
and its file/network boundaries are tested. Do not infer safe execution from
installed/authenticated status or CLI help text. The Docker runtime smoke proves
only that a local Node container can run with network disabled and a read-only
root filesystem; it does not prove a CLI is installed in that image or that a
mission completed. Existing ACP adapters and their separate evidence are not
changed by this preflight. No paid CLI/model call was made.
