# xKCode local reference audit — 2026-12-20

## Scope and provenance

- Question: identify specific xKCode design or source components that could improve the unified Parallax without treating the installed application as the Parallax build or copying opaque binaries.
- Inspected installation root: `C:\Users\lmpra\AppData\Local\Programs\xKCode`.
- Read-only inspection of directory contents, `resources/app.asar` metadata/index through the already-installed `@electron/asar` package, plugin package metadata/docs, and license notices. Did not launch xKCode, call a provider, connect a CLI, modify the install, or extract application files.
- Local package metadata: `name=xkcode-desktop`, `productName=xKCode`, `version=2.5.7`, `main=out/main/index.js`.
- `xKCode.exe` Authenticode status: Valid; signer `CN=Nguyen Nhat Long, O=Nguyen Nhat Long, L=Bắc Giang, C=VN`; SHA-256 `645DC7D6EE47FDAEECB371502FC6B514C2DD2234066821DE6972B8A087D0B4BE`.
- `resources/app.asar` SHA-256 `8060FC34C96716B847CB3DED924D1EE5DDE32DD5AA4D8D152DD03E944731B298`.
- `resources/NOTICE.md` says xKCode includes software derived from ZCode under Apache-2.0 and lists third-party notice handling. The local package version does not identify a source commit.

## Directly observed components

- `resources/app.asar` lists 9,604 archive entries and contains an Electron main bundle, MCP client/server packages, and plugin sandbox bundles.
- `resources/glm/packages/` contains separate built-in package directories including `browser-use-plugin`, `zcode-cua-plugin`, `node-repl-host`, `xkcode-guide-plugin`, document/PDF/presentation/spreadsheet plugins and emulator plugins. This shows packaged modular organization, not that every plugin capability is active or secure in this installation.
- The installed app package lists `@modelcontextprotocol/client`, `@modelcontextprotocol/core`, `@modelcontextprotocol/ext-apps`, `@modelcontextprotocol/server` at `2.0.0`, `node-pty` `^1.0.0`, and `ssh2` `^1.16.0`. Third-party notices list ACP SDK packages `0.21.1` and `2.4.0`, MCP SDK `1.29.0`, node-pty `1.1.0`, and ssh2 `1.17.0`. Package presence alone does not prove where or how each capability is used.
- The installed distribution has `resources/tools/runtime-host/xkcode-runtime-host.exe` and `xkcode-installer-process-helper.exe`; their protocols and implementation were not examined or executed. They are not candidates for direct reuse without source, interface, trust, and license review.
- `resources/glm/packages/browser-use-plugin/README.md` describes one shared `node_repl` MCP host used by Browser Use and Computer Use. `node-repl-host/README.md` describes why common host logic is separated from domain plugins. These are useful architecture patterns for avoiding duplicate execution engines.
- `browser-use-plugin/package.json` separates a plugin manifest/skills/client from a shared host dependency. `xkcode-guide-plugin/README.md` describes specific self-diagnosis skills for MCP, skills, commands, hooks, and plugins.

## Transferable improvements for Parallax

1. **Capability-declared CLI adapter catalog.** Use one versioned descriptor per agent/CLI with command aliases, discovery status, authentication type, supported task protocol (ACP, other protocol, or text-only), read/write scope, cancellation method, OS support, and evidence state. Report `detected`, `authenticated`, `task-capable`, and `verified` separately. Never mark a CLI as an executor from executable discovery alone. This directly supports the current requirement to discover many CLIs while keeping unimplemented adapters explicitly unavailable.
2. **One shared execution host with narrow adapters.** Keep one Parallax-owned runtime and register CLI/ACP/MCP adapters behind typed contracts. Put process, consent, workspace, audit, and cleanup controls in Parallax; plugin packages contribute protocol-specific adapters and declarative metadata. Do not create a separate product UI or duplicate a second orchestrator.
3. **Permission-aware extension manifests.** A manifest can state needed capabilities and sensitive configuration fields; Parallax can show and authorize project access, network, secrets, and writes before enabling the adapter. Project-supplied MCP configuration must be visible but require trust approval before starting a process or making a network connection. The ZCode MCP design document explicitly describes this fail-closed project-config trust boundary.
4. **Actionable diagnostics.** Add status explanations with the exact next check for missing binary, unsupported protocol, unverified authentication, rejected workspace scope, timeout, or unconfirmed process cleanup. Keep detection status separate from execution success.
5. **Windows process lifecycle as a source-research lead.** Investigate the open-source ZCode runtime/CLI process-supervision design for requirements and tests that can improve Parallax's own Windows Job Object/addon and installer checks. Do not call or transplant the installed helper executables.

## Reuse and licensing boundary

- The public upstream [ZCode repository](https://github.com/zai-org/ZCode) presents itself as a desktop/web/terminal agent harness containing agent CLI/runtime source and links an Apache-2.0 license. Its README currently describes a newer source release than the locally installed xKCode `2.5.7`; exact source-to-binary correspondence is therefore **NOT_VERIFIED**.
- The official ZCode plugin development guide documents manifests with `commands`, `skills`, `agents`, `hooks`, and `mcpServers`, plus sensitive user configuration fields. The MCP design doc separates contracts, adapters, core registration and bootstrap wiring, and says project-configured MCP processes should remain untrusted and not auto-connect. These are source-level design references, not proof that xKCode's local build is identical to current upstream.
- Before copying any source, pin the exact upstream commit corresponding to the relevant component, inspect its tests and third-party dependencies, preserve required notices, and compare the component's contract against Parallax. The user asked for evaluation; no source or binary was copied.

## Evidence limits

- This is static inventory and documentation review only. xKCode itself was not launched. No live CLI, ACP task, MCP client, workspace permission, cancellation path, process-tree cleanup, authentication, or packaging flow was exercised.
- Local Parallax package metadata has `@modelcontextprotocol/sdk` `^1.31.0`; the xKCode installed package declares MCP 2.0.0 packages. Do not upgrade Parallax's MCP SDK merely to match; first compare API compatibility, transports, client behavior, and packaging.
- This reference review does not advance any V4.1 atomic requirement. No matrix ID is promoted.

## Rechecagem das referências públicas ZCode (2026-12-20)

- O guia público de plugins mantém manifesto `.zcode-plugin/plugin.json` e declara componentes como commands, skills, subagents, hooks, MCP servers e superfícies de UI. `userConfig` permite metadados de configuração sensível. Isto é um padrão útil para metadados/registro de adaptadores; não comprova que o pacote xKCode instalado use a mesma versão ou implementação: <https://github.com/zai-org/zcode-plugins/blob/main/docs/PLUGIN_DEVELOPMENT.md>.
- O desenho público de MCP separa configuração, cliente e ciclo de vida e descreve confiança de configurações do projeto. Serve como referência para revisar fronteiras de conexão; não é evidência de isolamento do Parallax: <https://github.com/zai-org/ZCode/blob/main/apps/zcode-cli/docs/design/v2/mcp.md>.
- O README público do Agent CLI informa modos interativo e não interativo e manda validar/buildar o workspace de origem. A fonte pública atual não identifica o commit correspondente ao instalador local xKCode 2.5.7; a correspondência binário→fonte segue `NOT_VERIFIED`: <https://github.com/zai-org/ZCode/blob/main/apps/zcode-cli/README.md>.
- Rechecagem via pesquisa web oficial em 2026-12-20. Não baixei, copiei ou executei código do ZCode/xKCode. Nenhuma linha da matriz V4.1 foi promovida.

## Crosswalk with current Parallax checkout (read-only, 2026-12-20)

- The installed xKCode package directories corroborate the shared-host / domain-adapter pattern, but Parallax already has a centralized `integrations/agents-runtime` and a shared `integrations/agents-runtime/src/cli-discovery-catalog.js` exported to the renderer through `src/shared/cli-discovery-catalog.mjs`. Discovery labels do not claim task execution; the local CLI path audit still shows text-only capability for generic host CLIs and must not be promoted to task-executor support without a real bounded-task test.
- The current Parallax CLI projection also separates installed/login state, text-response adapter, and task-adapter state in `integrations/agents-runtime/src/cli-providers.js:363-382`; it returns `text_response_only`/`discovery_only` and an explicit unavailable task adapter for entries without a proven executor. Thus xKCode does not justify replacing that code; the remaining work is attaching richer per-adapter permission, cancellation, platform and evidence metadata and verifying actual task adapters.
- xKCode's bundled-skills README requires all referenced assets and describes content-addressed extraction for SEA builds. Parallax already has an integrity mechanism for the agents runtime: `integrations/agents-runtime/PUBLIC_FILES.json`, release/public manifest tooling, and tests in `integrations/agents-runtime/test/tooling.test.js` and `release.test.js`. A second parallel asset manifest is not justified for this runtime. This manifest proves listed-file integrity/coverage according to its own scope, not feature completeness or behavioral equivalence.
- The remaining useful design lead is a common, versioned capability/permission declaration for every executable adapter: protocol, task capability, auth requirement/status, workspace/read/write scope, network need, cancellation/timeout behavior, supported OS, and evidence state. The current discovery catalog has identity/category/aliases; it does not establish those runtime facts. This is a proposed additive contract, not a function observed in xKCode's local source.
- The project-configured MCP trust boundary and consent/runtime policies already exist in Parallax code. Any future adapter manifest must be advisory metadata until the main process independently enforces declared permissions; a package manifest itself cannot grant project access.
- No xKCode binary, opaque helper, archive payload, or installed compiled plugin was copied. The inspected local installation is a packaged application, not a source checkout; installed version-to-upstream-commit correspondence remains `NOT_VERIFIED`. No V4.1 matrix ID is promoted by this crosswalk.
