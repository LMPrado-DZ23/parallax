# CLI task execution capability recheck — 2026-12-21

## Scope and checkout

- Repository: `LMPrado-DZ23/parallax`
- Branch: `codex/v41-parallax-integration`
- HEAD observed: `8d431417d46bc350cce8addaf9552b6593a90d49`
- Worktree was already dirty (284 paths reported); this check preserved all existing changes.
- No provider calls, network calls, installs, commits, or pushes were made.

## Result

`agent_task_adapter: false` in the generic CLI discovery catalog is currently accurate: `discoverCliExecutables()` explicitly reports false for every discovered command (`integrations/agents-runtime/src/cli-providers.js:66`). The CLI discovery tests assert that distinction for the listed commands (`integrations/agents-runtime/test/cli-discovery.test.js`). This catalog does not advertise task execution.

There is a distinct Electron ACP mission path. `performDz23AcpMission()` in `src/main/index.ts` resolves and verifies executor/reviewer profiles, obtains native consent, binds the selected IDs to the project and mission, and constructs a `Dz23MissionRuntimeSession` with `acpMission`. That session serializes the profile catalog and task-to-profile mapping into the isolated runtime environment (`src/main/dz23-runtime.ts`), whose `server.js` constructs the ACP executor (`integrations/agents-runtime/src/acp-runtime-composition.js`). This means the earlier claim that the Electron mission flow does not inject an ACP executor was too broad. A separate `createAgentRuntimeHost()` instance in `src/main/agent-runtime-host.ts` still has no ACP executor injection; that instance must not be confused with the dedicated Electron ACP mission session.

The ACP composition is Docker-profile based and does not automatically bind arbitrary detected host CLI paths to ACP profiles. The executor accepts only explicitly authorized `READ_ONLY_REVIEW` and `STAGED_EXECUTION` tasks, requires trusted runtime resolution and verification, and fails closed without an OS-isolated process launcher (`integrations/agents-runtime/src/acp-mission-executor.js`, `integrations/agents-runtime/src/acp-runtime-composition.js`). Mission dispatch tests prove injection using test executors. The launcher argument builder itself states it is not proof of lifecycle (`integrations/agents-runtime/src/docker-acp-launcher.js:92`); the process adapter has a separate Docker launcher path, so the builder comment alone does not establish that the integrated path is absent or present.

Further inspection confirms the real process lifecycle is implemented in `integrations/agents-runtime/src/docker-acp-process.js`: it pins/verifies a local Docker context, creates the bounded container argv, starts through `startAcpProcess`, and confirms container and egress-resource cleanup before claiming completion. Its tests prove these contracts through injected process/context/removal functions; they do not prove a real vendor CLI/container image.

Therefore automatic CLI discovery is not proof of agent task support, while the separate ACP mission flow is a real implementation surface with unit-tested composition. The remaining parity gap is that no generic mapping connects arbitrary detected CLI identities to registered, authenticated, isolated ACP profiles. Do not change discovery to advertise task support until a concrete per-CLI/ACP adapter is registered and its exact launch, authentication, isolation, workspace, cancellation, and result contract are locally verified.

## Verification

Command, from `integrations/agents-runtime`:

```text
node --test test/cli-discovery.test.js test/acp-mission-executor.test.js test/acp-runtime-composition.test.js test/mission-acp-dispatch.test.js test/mission-manager-acp-executor.test.js
```

Result: **55 passed, 0 failed, 0 skipped**, exit code 0, duration about 3.68 seconds. These are local tests with fixtures and injected ACP executors; they do not prove a real installed vendor CLI was launched or authenticated.

Additional Electron ACP composition checks:

```text
node_modules/.bin/vitest.cmd run src/main/dz23-acp-profile-catalog.test.ts src/main/dz23-acp-profile-verifier-process.test.ts src/main/dz23-acp-mission-request.test.ts src/main/dz23-acp-mission-bindings.test.ts src/main/dz23-acp-profile-routing.test.ts src/main/dz23-acp-adaptive-route.test.ts src/main/dz23-mission-runtime-session.test.ts src/main/dz23-runtime.test.ts src/main/dz23-mcp-runtime-bridge.test.ts
```

Result: **9 files passed, 106 tests passed**, exit code 0, duration about 8.29 seconds. These verify local profile, routing, request, session environment, and MCP bridge contracts with tests. They do not prove a real vendor CLI task was executed.

Docker/process lifecycle check, from `integrations/agents-runtime`:

```text
node --test test/docker-acp-process.test.js test/acp-process.test.js test/docker-acp-launcher.test.js
```

Result: **41 tests, 29 passed, 12 skipped, 0 failed**, exit code 0, duration about 0.31 seconds. The skips are Windows ACP process tests because the native Windows Job Object addon is unavailable in this local environment. Docker adapter lifecycle tests passed using injected fixtures; they do not launch an installed vendor CLI.

Docker environment check: `docker version --format '{{.Client.Version}}'` returned Docker client `29.10.2`; `docker info --format '{{.ServerVersion}} {{.OperatingSystem}}'` returned `29.10.2 Docker Desktop`. A local image-name filter for `acp`, `agent`, `openhands`, `opencode`, `claude`, `gemini`, and `codex` returned no matches. This does not prove that all possible agent images are absent; it does mean no matching local candidate was available for a real ACP CLI launch in this check.

`git diff --check`: exit code 0. Git emitted only existing working-copy CRLF normalization warnings.

## Remaining work

- Implement and verify concrete adapters for supported CLI agent protocols/commands.
- Bind only adapters whose exact executable, auth mode, process containment, workspace permissions, cancellation, and result semantics have been verified.
- Keep unsupported utilities and CLIs at discovery-only status.
- Add local integration tests against a real installed CLI when present, without billing APIs; otherwise retain `NOT_TESTED` for that provider.
- Reconcile these findings against V4.1 matrix IDs before changing any formal requirement status.

## Status

This recheck improves evidence about the adapter gap but does not complete a V4.1 requirement or change the official project percentage. Formal progress remains `NOT_VERIFIED` pending matrix/ledger reconciliation.

## CLI identity binding hardening — 2026-12-22

- Closed an identity gap in ACP CLI profile metadata: when `cliAdapter` is present, its `binaryPath` must equal the profile's actual `executable`, and its SHA-256 must equal `executableSha256`. The executable copied from the pinned image and then launched by Docker is now the one whose CLI identity is declared; a separate metadata-only second binary is no longer treated as a task adapter.
- Enforced this at the Electron profile catalog, runtime profile registry, Docker process adapter, and Docker profile verifier. Invalid path/hash bindings fail before container creation; the verifier hashes the launched executable once and uses that exact digest for CLI identity binding.
- EVIDENCE: `node --test test/acp-profile-registry.test.js test/docker-acp-profile-verifier.test.js test/docker-acp-process.test.js test/acp-process.test.js test/acp-mission-executor.test.js test/mission-acp-dispatch.test.js` | PASS, 96 total, 84 passed, 12 skipped, 0 failed, exit 0. The skips are Windows Job Object/native process cases unavailable in this environment; tests use local fixtures and injected launchers, not a vendor CLI.
- EVIDENCE: `node_modules/.bin/vitest.cmd run src/main/dz23-acp-profile-catalog.test.ts` | PASS, 1 file, 10 tests, exit 0.
- EVIDENCE: `npm run typecheck` | PASS, exit 0.
- EVIDENCE: `npm run check` in `integrations/agents-runtime` | PASS, 275 JavaScript files syntax-checked, 0 lint problems, exit 0.
- EVIDENCE: `git diff --check` | PASS, exit 0; Git printed pre-existing CRLF normalization warnings.
- This prevents a profile from labeling one executable as a CLI while launching another. It does not prove an installed CLI's authentication, ACP behavior, model selection, or end-to-end task execution. No provider was called. No independent reviewer was available in this session.
- No full suite, build, commit, push, or CI run has verified this slice. Reconcile atomic V4.1 IDs before changing formal progress; keep product status `NOT_RELEASE_READY`.

## Codex app-server local smoke attempt — 2026-12-22

- The installed CLI reports `codex-cli 0.172.0`; no model turn or provider call was started.
- Added `scripts/smoke-codex-app-server.mjs` and package script `smoke:codex-app-server`. It runs with isolated temporary `CODEX_HOME`, runtime state, workspace, and a local Parallax MCP server; intended sequence is app-server initialize, ephemeral read-only thread, MCP tool inventory, and one read-only `list_models` call. It does not start a model turn.
- EVIDENCE: `npm run smoke:codex-app-server` | FAIL, exit 1: `Codex app-server initialize timed out`. No response was received within the configured 30-second request deadline. This does not prove an incompatibility in Codex itself or in Parallax; cause remains NOT_VERIFIED. No provider was called.
- EVIDENCE: `npm run check` in `integrations/agents-runtime` after the script change | PASS, 276 JavaScript files syntax-checked, 0 lint problems, exit 0.
- Temporary state was preserved at `C:\Users\lmpra\AppData\Local\Temp\parallax-codex-app-server-Jm9uCp` after the failed run. No repository cleanup or unrelated process termination was attempted.
- App-server remains NOT_VERIFIED for this checkout. A local process/protocol diagnostic is still required before claiming a successful Codex integration.

## Codex app-server follow-up — direct installed entry point — 2026-12-22

- Follow-up to the failed attempts above: the smoke script now launches the installed Codex JavaScript entry point directly through the current Node executable, and passes the minimal Windows profile environment alongside isolated `CODEX_HOME`. The exact cause of the earlier timeout is NOT_VERIFIED because launch method and environment changed together.
- EVIDENCE: `npm run smoke:codex-app-server` | PASS, exit 0. The app-server initialized, created an ephemeral read-only thread, discovered the configured local Parallax MCP server, and completed a read-only `list_models` MCP call. The tool returned 0 models in the isolated runtime state. No `turn/start` was sent and `providerCallMade` was false.
- This proves a local Codex app-server can invoke one local Parallax MCP tool under this installed CLI/configuration. It does not prove model-backed execution, provider authentication, CLI mission execution, write authorization, cancellation, independent review, or the full V4.1 destination requirements.
- `git diff --check` | PASS, exit 0; existing CRLF normalization warnings only.
- `npm run check` after the direct-entry-point adjustment is RUNNING at this evidence update; record its final result separately after the process exits.
- Earlier failed attempts left temporary directories at `C:\Users\lmpra\AppData\Local\Temp\parallax-codex-app-server-Jm9uCp` and `...-jDxrMG` (the first attempt used another directory `...-9lOmiB`). The successful direct-entry run cleaned up its own temporary directory. No unrelated processes were stopped.
- EVIDENCE: runtime `npm run check` after this adjustment | PASS, 276 JavaScript files syntax-checked, 0 lint problems, exit 0.

## Local integration and build recheck — 2026-12-22

- EVIDENCE: focused Electron CLI/ACP tests (`src/main/cli-agents.test.ts`, `dz23-acp-profile-catalog.test.ts`, `agent-runtime-host.test.ts`, `agent-runtime-ipc.test.ts`) | PASS, 4 files / 101 passed / 1 skipped, exit 0. These validate local contracts and fixtures; they do not prove a vendor CLI completed a real mission.
- EVIDENCE: focused agents-runtime ACP/CLI tests (`cli-discovery`, mission executor/composition/dispatch/manager, profile registry, Docker ACP process/profile verifier) | PASS, 103 passed, 0 failed, 0 skipped, exit 0. Docker and ACP subprocess behavior in this suite is fixture/injected-launcher coverage, not an external provider call.
- EVIDENCE: `npm run typecheck` at Parallax root | PASS, exit 0.
- EVIDENCE: provider bridge Electron host/OAuth tests | PASS, 3 files / 17 tests, exit 0.
- EVIDENCE: Python provider bridge tests (`test_discovery.py`, `test_oauth.py`, `test_parallax_service.py`) with isolated pytest `--basetemp` | PASS, 109 passed, 2 skipped, exit 0. A prior run without isolated basetemp completed assertions but pytest exited 1 during shared temp symlink cleanup with `PermissionError: WinError 5`; isolated rerun passed. The two skips are recorded without attributing a reason not present in output.
- EVIDENCE: `npm run build` at Parallax root | PASS, exit 0. TypeScript checks passed, Vite transformed 2,641 modules and built renderer; `build-electron.mjs` emitted main/server/preload bundles. This is a local build, not an installer or clean-machine installation test.
- Worktree remained broadly dirty; no pre-existing file was reverted. No commit, push, CI, provider generation, or external publication occurred.
- Formal V4.1 progress remains NOT_VERIFIED: the matrix still has 132 index rows, all NOT_VERIFIED; the 823 candidate atom IDs are not a normative, semantically reconciled atomic denominator. No requirement is promoted by these focused tests/build.
- Concrete unresolved gap: automatic CLI discovery and the isolated conversation-turn feature are not wired as task executors/reviewers in the durable mission DAG. The local Codex app-server smoke proves only local MCP discovery/read-only `list_models` invocation, not model-backed mission execution.
