# Parallax local UI: agents and missions

## Scope

Read-only visual smoke inspection of the built Parallax integration checkout. No workspace was selected, no task was submitted, and no provider request was initiated.

## Evidence

- Application window title: `Parallax`.
- Electron accessibility tree reported the loaded renderer URL as `file:///C:/Users/lmpra/Documents/Codex/2026-12-09/pre/work/parallax-unification/dist/renderer/index.html`, confirming this was the local integration checkout.
- The **Agentes** view displayed a workspace/missions status panel, `Nenhum workspace selecionado`, `0` available tools, and disabled refresh/readiness controls until a workspace is selected. It also stated: `Execução ACP indisponível até conectar um executor isolado.`
- The same view showed runtime status `Conectado`; this only indicates that the runtime status endpoint responded. The UI simultaneously reported ACP execution unavailable, so this is not evidence that agent execution is ready.
- The **Missões** view stated that no folder was authorized and prompted the user to add one before listing project missions.
- Provider presets were not tested. The sidebar label `5 provedores habilitados` was not treated as proof of authentication or a successful provider connection.

## Result

`PARTIAL` — the relevant navigation and empty/unavailable states render in the local application. Real provider inference, authorized workspace selection, ACP readiness, mission execution, cancellation, and independent review were not tested in this inspection.

## Limits

This is a single local UI observation, not an accessibility audit, cross-platform verification, or end-to-end integration proof. No requirement in the V4.1 matrix is promoted by this evidence alone.
