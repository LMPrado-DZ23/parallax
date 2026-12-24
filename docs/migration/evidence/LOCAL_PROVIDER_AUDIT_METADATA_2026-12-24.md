# Provider audit metadata — 2026-12-24

Compared active AI Bridge `809ba881763c6d36a96c189c12de41f012d3dc9d` `ai_bridge/eventlog.py` with the integrated provider bridge. The integrated allowlist omitted `kind`, `reason`, `token_name` and `scope`. These fields are now retained in the existing rotating event log. Unknown fields, including prompt and authorization, remain excluded. Values in allowed fields must still be supplied without secrets by callers; this change does not establish full log redaction or cross-process rotation parity.

Evidence: `python -m pytest -p no:cacheprovider -q tests/test_eventlog.py tests/test_parallax_service.py -k 'eventlog or logs' --basetemp=..\pytest-eventlog-parallax-20261224` in `integrations/provider-bridge`: 8 passed, 50 deselected, exit 0. Pytest reported an existing asyncio fixture scope deprecation warning. The added test checks the audit fields and exclusion of unknown sensitive fields. No external calls or publication.

This is partial parity evidence. Real proxy audit paths, rotation under concurrent processes, status reporting, and independent review remain to be reconciled. Functional progress remains NOT_VERIFIED pending canonical atomic reconciliation.

Follow-up: `get_logs` now includes a write-access probe without filesystem paths, and the Parallax diagnostics panel renders its failure and the allowed audit fields. The probe creates the log file if absent, matching the source's write probe behavior. Tests: the same focused pytest selection passed 9, 50 deselected, exit 0, including an unwritable directory case. `npm run typecheck`, `npm run lint`, and `git diff --check` passed, exit 0. The UI has not been visually inspected. The service remains local; no real provider call was made.

The local proxy now records rejected bearer authentication with a fixed reason and request path, omitting the supplied and expected tokens. An actual Flask test-client rejection exercises this path. The focused Python selection passed 10, 50 deselected; `npm exec vitest -- run src/renderer/src/components/settings/ProviderBridgePanel.test.ts --maxWorkers=1` passed 3/3; `git diff --check` passed. These are local fixture checks.
