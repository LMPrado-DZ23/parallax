# ACP profile UI — checkout Parallax (2026-12-19)

## Provenance

- Checkout: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`.
- Branch/SHA before this local, uncommitted change: `codex/v41-parallax-integration` / `8d431417d46bc350cce8addaf9552b6593a90d49`.
- Electron was launched from this checkout with a temporary `PARALLAX_USER_DATA` directory and `DZ23_ALLOW_PAID=false`.
- Live window renderer URL observed through the desktop accessibility tree: `file:///C:/Users/lmpra/Documents/Codex/2026-12-09/pre/work/parallax-unification/dist/renderer/index.html`. The executable path shown by Windows resolves through a shared Electron dependency path; the app path and renderer URL identify the checkout under test. This was not the installed Parallax package.
- Temporary app process was stopped after inspection. No provider, OAuth, API, ACP profile verifier, CLI, or mission was invoked.

## Finding and correction

- `Dz23Missions.tsx` already read the ACP profile catalog and offered executor/reviewer selectors, but the empty state told the user to register profiles in “Configurações → Agentes CLI”. Source search found no renderer implementation for ACP profile import/removal in that settings page.
- The mission section now calls existing `dz23AcpProfiles.importProfile()` / `remove()` bridge operations, refreshes the catalog after changes, displays registered profiles and status/errors, and replaces the incorrect settings instruction. Main-process import still performs its native confirmation and offline verification before enrollment; removal still uses its existing native confirmation and active-mission reference check.
- The new controls render only after a project folder is authorized, matching the existing section condition. Their visible live behavior was not exercised because the folder picker was cancelled; code path remains source-reviewed only.

## Verification

- `npm run typecheck` — PASS, exit 0.
- `npm run lint` — PASS, exit 0.
- `npm test -- --maxWorkers=4` — PASS, 57 files; 477 passed, 1 skipped, exit 0.
- `npm run build` — PASS, exit 0; renderer transformed 2,639 modules and Electron main/preload bundles were generated.
- `git diff --check` — PASS, exit 0; existing CRLF/LF warnings only.
- Renderer build SHA-256: `47BC7DA0D5249CEB76A6D15504AFD132CA2FD3FB615E66AA6D179C15FE824077`.
- No ID promoted in `PARALLAX_DZ23_MATRIZ_V4.1.csv`: the UI subsection criterion has not been reconciled with an atomic matrix ID, and profile enrollment / verifier / mission execution were not exercised end to end.

## Limits / next checks

- No real ACP manifest or Docker verification was run. No CLI was started, and no executor/reviewer mission was dispatched.
- Static UI changes and suite/build success do not prove ACP execution readiness. The current agent-runtime readiness gate still reports executor injection, verified profile, isolation, finite cost bound, and dispatch authorization pending.
- Next: select a disposable project, verify the import button is reachable in the live renderer, use only a controlled local test image/manifest if available, and separately investigate safe trusted `acpExecutor` injection and runtime fail-closed behavior.
- No commit, push, GitHub CI, merge, release, install, or deployment.

## Live UI follow-up with a disposable project (2026-12-20)

- Created a temporary project containing only `README.md` and an isolated temporary Electron user-data profile. Seeded `dz23-projects.json` using the registry's documented version-1 record shape, canonical Windows path and computed directory identity; the app accepted it as available and displayed its exact temporary path.
- Launched Electron from `work/parallax-unification`; accessibility tree confirmed renderer URL `file:///C:/Users/lmpra/Documents/Codex/2026-12-09/pre/work/parallax-unification/dist/renderer/index.html` and selected project `project-fixture`.
- Live ACP section displayed `Importar perfil ACP`, explained that verification does not start an agent or pull an image, and showed the empty-profile prerequisite. The empty mission list was displayed. No profile import was clicked; no manifest, container, CLI, provider or mission was used.
- The temporary app root was stopped after inspection. This is local checkout/UI evidence, not a real profile verifier or executor test. No matrix ID promoted.
