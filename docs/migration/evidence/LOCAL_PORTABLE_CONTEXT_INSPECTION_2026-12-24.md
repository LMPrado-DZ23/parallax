# Portable context inspection — local checkpoint 2026-12-24

The active AI Bridge `809ba881763c6d36a96c189c12de41f012d3dc9d` provides `handoff validate` in `ai_bridge/cli.py` and `context_exchange.from_json` / `validate`. Parallax already exported portable context but had no UI path for checking a selected existing JSON file.

Parallax now provides a local file picker and trusted IPC handler, bounded UTF-8 JSON parsing, schema/hash/redaction validation, and a summary without returning the diff. It does not apply patches, transfer sessions, call a provider, or authorize a destination. Export with selected files now fails if the Git base cannot be verified, preventing a silently empty diff. Existing V1 and V2 contracts remain distinct.

Evidence: `npm exec vitest -- run src/main/context-handoff.test.ts --maxWorkers=1` PASS 12/12, exit 0; `npm run typecheck` PASS exit 0; `npm run lint` PASS exit 0; `git diff --check` PASS exit 0. Typecheck and diff check passed again after the file reader was hardened to handle short reads. No rendered UI or installed artifact test was performed. No external model calls, commit or push. Branch `codex/v41-parallax-integration`, HEAD `3640cb79279ed3df5d8c4b283dec8e8bee0d0b19` plus local changes.

This is partial feature evidence, not V4.1 acceptance or a claim of full source parity. The canonical atomic denominator and independent review remain pending.
