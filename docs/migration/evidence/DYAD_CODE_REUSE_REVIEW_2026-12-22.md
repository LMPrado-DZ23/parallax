# Dyad code reuse review — 2026-12-22

## Scope and evidence boundary

Read-only comparison of the Parallax working tree at bc4ccfa4c3ba49d730d0a947ae359dc4604406a7 and Dyad files on the mutable main branch. No Dyad code or dependency was copied. The browser sources below are current-source observations, not a frozen Dyad commit; pin a SHA and recheck before any future port.

## Findings

| Candidate | Observed Dyad design | Parallax fit | Decision |
|---|---|---|---|
| src/main/preview_web_contents_view.ts | Owns Electron WebContentsView entries per host window, per-preview session, URL protocol checks, lifecycle reservations, visibility, automation coordination, and cleanup. | Electron 44.5.1 is present in Parallax. The current searched src/main and renderer tree has no matching WebContentsView/BrowserView preview host, so this would add a distinct preview capability. | **Study, do not copy wholesale.** First define preview ownership, URL allowlist, session partition, navigation/download policy, permission policy, teardown, and automation interaction. Recheck Electron API compatibility and add real Electron lifecycle tests. |
| src/main/preview_cdp_broker.ts | 700-line run-scoped CDP broker: loopback-only listener, bearer token, one represented page, command allowlists, target/session mapping, bounded message size, and explicit shutdown. | Could support Playwright against an embedded preview without exposing all Electron WebContents; the security model is relevant. It is tightly coupled to Dyad's preview lifecycle and protocol assumptions. | **Reference only.** Do not connect generic agents directly to CDP. A Parallax broker would need an explicit automation principal, one-run capability, lifecycle ownership, network restrictions, and tests for target escape, token failure, replay, cleanup, and concurrent previews. |
| src/app_run/operations.ts and remote_manager.ts | Uses an operation registry, typed success/failure/cancellation outcomes, bounded unresolved operations, disposal reasons, request scopes, and observed revisions. The manager delegates execution to main and keeps renderer state/subscriptions. | These concepts map to mission/task lifecycle and renderer/main separation, but Parallax has its own mission/job, cancellation, recovery, and audit contracts. | **Reuse concepts selectively; do not transplant.** Compare existing Parallax mission states and tests first. Any convergence must prove cancellation terminality, uncertain effects, restart recovery, and compatibility. |
| src/app_run/remote_intent_contract.ts | Zod schemas and a shared remote intent contract enforce per-intent completion/retry/input rules, subscription/dispatch authorization, key-to-intent binding, and payload budgets. | Useful design reference for typed IPC boundaries. Existing Parallax bridge contracts and policy checks must remain authoritative. | **Reference for contract tests.** Port only an independently needed invariant with a Parallax-native schema and negative tests. |

## Distribution and license check

Dyad package.json on main reports version 1.27.0-beta.1 and license MIT, while the repository LICENSE says non-src/pro content is Apache-2.0 and src/pro may have a separate license. This is a metadata/license conflict. **Do not copy or redistribute source until the repository owner clarifies the authoritative license and notices.** The target files are under src/main and src/app_run, but the conflict still needs resolution. Also inventory notices and transitive dependencies before any port.

## Recommended next step

Use a separate Parallax-native preview design spike only after the existing G00 integration baseline is reconciled. The smallest useful proof is an opt-in local preview of one explicitly selected project URL, in a dedicated Electron session, with navigation restrictions, permission denial by default, reliable close/cleanup, and one Playwright smoke test through a broker limited to that preview. Keep preview automation distinct from agent workspace execution. Do not add CDP access to mission agents.

For mission contracts, first compare Parallax's current state machine and tests against Dyad's operation-registry semantics; do not adopt a second mission manager. Require a report naming the exact Parallax invariant that Dyad's pattern would add and the regression tests that prove it.

## Source references

- [preview_web_contents_view.ts](https://github.com/dyad-sh/dyad/blob/main/src/main/preview_web_contents_view.ts), especially declarations and lifecycle at lines 17–49, 82–124, and later cleanup/visibility handlers.
- [preview_cdp_broker.ts](https://github.com/dyad-sh/dyad/blob/main/src/main/preview_cdp_broker.ts), especially the 4 MiB bound, loopback host, token check, single-target restrictions, and close lifecycle (lines 16–20, 74–88, 121–127, 177–200, 208–300, 363–401).
- [operations.ts](https://github.com/dyad-sh/dyad/blob/main/src/app_run/operations.ts), typed outcomes and bounded operation registry (lines 8–25, 26–56, 74–96).
- [remote_manager.ts](https://github.com/dyad-sh/dyad/blob/main/src/app_run/remote_manager.ts), per-window adapter and request scope (lines 57–89, 110–155).
- [remote_intent_contract.ts](https://github.com/dyad-sh/dyad/blob/main/src/app_run/remote_intent_contract.ts), authorization, intent-key binding, and envelope budgets (lines 20–52, 71–79).
- [package.json](https://github.com/dyad-sh/dyad/blob/main/package.json) license metadata and [LICENSE](https://github.com/dyad-sh/dyad/blob/main/LICENSE) repository terms.

## Status

STATIC review only. No Dyad integration, dependency addition, Electron preview, browser automation, or license determination was performed. Compatibility and functional value remain NOT_VERIFIED until an approved design and local test spike exist.
