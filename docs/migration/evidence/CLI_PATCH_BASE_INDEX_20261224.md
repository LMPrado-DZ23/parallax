# CLI patch base — local verification

Base HEAD `8cc94e6f148bff9c317721c68c1e2db1af08c0b5`, branch `codex/v41-parallax-integration`. Changes remain uncommitted.

- The prepared patch base requires a clean tracked regular file or a nonexistent create target. Actual UTF-8 bytes are checked against the Git index blob, including files hidden by `assume-unchanged`. CRLF-to-LF conversion is accepted when it matches the indexed blob. The UTF-8 BOM is preserved.
- `npm test -- src/main/cli-patch-workspace.test.ts` — PASS, 9 tests, exit 0.
- `npm test -- src/main/cli-patch-workspace.test.ts src/main/cli-patch-sandbox-integration.test.ts` — PASS, 10 tests, exit 0, before the BOM regression was added.
- `npm run typecheck`, `npm run lint`, `git diff --check` — PASS, exit 0.
- Snapshot verification now avoids `git status`, which can execute repository clean filters. It compares the staged index with HEAD and checks actual file bytes separately. A regression test configures a required failing clean filter and confirms preparation still succeeds.
- After this change, `npm test -- src/main/cli-patch-workspace.test.ts` passed 10 tests and `npm run typecheck` passed. An initial Windows attempt using the OS null-device path for global Git configuration failed; the environment now points Git at a unique nonexistent configuration path.

This is local evidence for the patch-base path. It does not prove all project permissions, installed-app behavior, independent review, or G11. No matrix state was promoted. No remote CI covers these local changes.
