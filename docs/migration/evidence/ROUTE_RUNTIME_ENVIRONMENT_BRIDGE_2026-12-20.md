# Adaptive routing environment bridge — 2026-12-20

## Scope

- Checkout: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`.
- Branch: `codex/v41-parallax-integration`.
- Change: pass a fixed allowlist of non-secret routing declarations from the Parallax main process environment into the desktop agent-runtime host and standalone mission runtime.

## Implemented

- `src/main/agent-runtime-environment.ts` creates the read-only desktop host environment and forwards only `DZ23_ROUTING_POLICY`, `DZ23_ADAPTIVE_ROUTING`, `DZ23_INFERENCE_CAPABILITIES`, `DZ23_ESCALATION_TARGET`, `DZ23_ESCALATION_TASK_TYPES`, and `DZ23_ESCALATION_CAPABILITIES`. It rejects oversized values, omits API keys and arbitrary environment data, and hardcodes `DZ23_ALLOW_PAID=false` for the read-only tool host.
- `src/main/agent-runtime-host.ts` now uses that narrow environment builder.
- `src/main/dz23-runtime.ts` forwards the same bounded non-secret routing declarations into project mission runtimes. API/OAuth credentials remain behind the loopback provider gateway; the explicit per-mission target list, exact prices, call ceiling, and daily ceiling are still validated separately. These routing variables cannot turn paid access on.
- `integrations/agents-runtime/.env.example` and `integrations/agents-runtime/docs/OPERATIONS.md` explain the Parallax Desktop environment bridge and exact target/cost constraints.

## Verification

- `npm test -- src/main/dz23-runtime.test.ts src/main/agent-runtime-environment.test.ts src/main/agent-runtime-host.test.ts`: **PASS**, 3 test files / 23 tests, exit 0. Includes config-parser assertions proving capability levels and escalation target survive the mission-runtime environment projection, and negative checks for credentials, paid override, and oversized configuration.
- `npm run typecheck`: **PASS**, exit 0.
- `npm run lint`: **PASS**, exit 0.
- Final whole-checkout verification after the runtime bridge and parser assertions: `npm test` — **PASS**, 62 files / 528 passed / 1 skipped / 0 failed, exit 0; `npm run typecheck` — **PASS**, exit 0; `npm run lint` — **PASS**, exit 0.
- Production bundle: Vite + esbuild built renderer, main, preload, and server to the previously absent sibling path `work/parallax-build-check-20261220-block3`, exit 0. Existing `dist/` outputs were not used as the build destination.
- No provider API/OAuth/CLI was called. No external spend occurred.

## Limits

- The supported way to supply these declarations is currently the parent process environment. There is not yet a Parallax settings UI for editing or validating the map.
- This proves safe configuration propagation and parser visibility, not a live selected model, successful provider dispatch, comparative model quality, cost settlement, or independent auditor identity.
- Automatic selection still operates only within the gateway targets and budget explicitly authorized for the mission. The user’s consent is not inferred from the capability declaration.
- `ROUTE-01` remains `NOT_VERIFIED`; no matrix ID is promoted by this integration slice.
