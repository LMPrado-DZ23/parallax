# Parallax product identity in ACP and mission warnings — 2026-12-20

## Scope

Removed the old DZ23 product label from two user-visible mission warnings and from the ACP client handshake. Internal compatibility identifiers and existing runtime contracts were preserved.

## Changes

- `integrations/agents-runtime/src/acp-session.js`: default ACP `clientInfo.name` is now `Parallax`; its version is read from the root product `package.json`, so the handshake tracks the product version instead of the imported runtime's upstream version.
- `integrations/agents-runtime/test/acp-session.test.js`: the initialize contract asserts the product name and package version.
- `src/renderer/src/components/Dz23Missions.tsx`: staged proposal and memory deletion copy identifies the Parallax memory owner.
- `src/main/index.ts`: native deletion confirmation names the Parallax product and describes the memory/history scope without the source-project label.

## Verification

- `node --test integrations/agents-runtime/test/acp-session.test.js` — PASS, 20/20, exit 0.
- `npm run check:agents-runtime-bundle` — PASS, exit 0; runtime bundle built and smoke reported 39 tools, `mission_start` discoverable, no mission dispatched.
- `npm run typecheck` — PASS, exit 0.
- `npm run lint` — PASS, exit 0.
- `git diff --check` on tracked changed files — PASS; Git printed the existing CRLF normalization warning for `src/main/index.ts`.
- Dependency provenance: checkout `node_modules` is a junction to `C:\Users\lmpra\Documents\Codex\dyad\parallax-inventory\node_modules`. These checks are not a clean lockfile install or reproducible clean-environment verification.

## Limits and status

- The changed mission panel is in the existing untracked `src/renderer/src/components/Dz23Missions.tsx`; it was preserved and not staged. It was typechecked but not inspected in a rendered desktop build in this block.
- No external CLI, provider, or ACP agent was invoked.
- No V4.1 matrix row is promoted: G00 remains open; canonical progress remains 0/131 and all IDs remain `NOT_VERIFIED`.
- Branch `codex/v41-parallax-integration`, base HEAD `8d431417d46bc350cce8addaf9552b6593a90d49`; working tree already contained broad prior changes. No commit, push, remote CI, publication, or deployment occurred.
