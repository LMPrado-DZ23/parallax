# G00 — AI Bridge integrated test recheck

- Destination worktree: Parallax `codex/v41-parallax-integration`, HEAD `8d431417d46bc350cce8addaf9552b6593a90d49` (dirty state preserved).
- Tool: RTK `1.3.0`.
- Full command: `rtk python -m pytest -q --basetemp <unique TEMP directory> -p no:cacheprovider`
- Result: PASS, **301 passed**, exit code 0, 18.61s test duration.
- Focused OAuth/discovery/Parallax service selection: **90 passed**, exit code 0, 4.28s using a separate unique basetemp.

## Environment issue and recovery

The first focused invocation used pytest's default Windows temp root and reported 90 passing tests but exited 1 during pytest temporary-directory cleanup with `PermissionError [WinError 5]` resolving `pytest-current`. It is not recorded as PASS. Re-running the same selection with an isolated unique `--basetemp` produced exit 0; the full suite also passed with an isolated base directory.

## Limits

These are automated repository tests and fixtures. They do not perform live OAuth sign-in, refresh a real account, contact an inference provider, prove cross-process installed-app behavior, or validate the final Electron installer. No paid provider calls were made. No matrix rows are promoted by this suite alone.

## Packaged Windows sidecar integration recheck

- PyInstaller `6.22.3` built `ParallaxProviderBridge.exe` in an isolated TEMP `dist/work/spec` tree using the exact service entry point and packaging options, with no dependency installation. Build exited 0. The existing `integrations/provider-bridge/dist/ParallaxProviderBridge.exe` and `build` tree were preserved; its SHA differs from the fresh build, so it was tested separately.
- `PARALLAX_PROVIDER_BRIDGE_TEST_EXE=<fresh TEMP exe> rtk npm test -- --maxWorkers=1 src/main/provider-bridge-host.integration.test.ts` — PASS, 2 tests, exit 0. This starts the packaged service through the real Node host and uses only local fixtures; no real OAuth or external provider call.
- Re-ran the same integration suite with the environment override unset, so it targeted the pre-existing `integrations/provider-bridge/dist/ParallaxProviderBridge.exe` referenced by `electron-builder.yml` — PASS, 2 tests, exit 0.
- Packaging config maps `dist/ParallaxProviderBridge.exe` to installer resource `ai-bridge/ParallaxProviderBridge.exe`; Electron host resolves that same resource path when `app.isPackaged`. These source/config and sidecar tests verify the sidecar path contract, but no complete Electron installer was built or exercised. Installer-level and live OAuth/inference behavior remain NOT_VERIFIED.
