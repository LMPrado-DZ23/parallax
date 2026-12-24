# G00 — packaged DZ23 runtime MCP smoke

- Destination worktree: Parallax `codex/v41-parallax-integration`, HEAD `8d431417d46bc350cce8addaf9552b6593a90d49` (dirty state preserved).
- Command: `rtk npm run check:agents-runtime-bundle`
- RTK: `1.3.0`.
- Result: PASS, exit code 0. The script bundled `integrations/agents-runtime` into `dist/dz23-runtime`, launched `dist/dz23-runtime/src/index.js --stdio` through an MCP client, and verified startup plus tool discovery. The smoke reported **39 tools**, confirmed `mission_start` discoverable, checked the profile verifier fails closed, and dispatched no mission.
- Build output included 25 third-party package notices. No provider or CLI task was run; no billable request occurred.

## Availability interpretation

The source declares 45 distinct runtime tools in `buildTools()`. The smoke uses a minimal environment with no workspace roots, sandbox commands, or local mission-control capability. `toolEnabled()` and `createMcpHandler()` therefore omit six tools from discovery: `workspace_read`, `workspace_search`, `git_readonly` (no workspace roots); `patch_validate`, `patch_validate_approve` (sandbox disabled and no allowed roots/commands); and `mission_cancel_local` (no trusted local mission-control binding).

This proves the locally built runtime bundle starts and exposes its default 39-tool MCP catalog. It does not prove the Electron installer carries and launches this bundle, that omitted tools are correctly composed in desktop mode, or that any tool is behaviorally equivalent to a Parallax public MCP or UI workflow. The bundle build produced local ignored artifacts only; no commit or push occurred.
