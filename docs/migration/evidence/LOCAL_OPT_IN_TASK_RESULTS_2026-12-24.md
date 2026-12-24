# Local opt-in task results

Base HEAD 3640cb79279ed3df5d8c4b283dec8e8bee0d0b19, branch codex/v41-parallax-integration. Changes uncommitted.

- Integrated the Bridge results store, context redaction, scoped HTTP read routes and private desktop control operations.
- The desktop defaults to storage disabled. Saving a runtime result requires native confirmation and enabled storage. Reading, exporting and deleting are exposed in the gateway panel.
- Python targeted test command: `python -m pytest -q tests/test_task_results.py tests/test_scoped_proxy_auth.py --disable-warnings -p no:cacheprovider --basetemp <unique-temp>`: 26 passed, exit 0.
- `npm run typecheck`, `npm run lint`, `git diff --check`: exit 0 after correcting a renderer reference.
- Full gateway suite after the results integration: `python -m pytest -q tests --disable-warnings --maxfail=5 -p no:cacheprovider --basetemp <unique-temp>`: 362 passed, 2 skipped, exit 0. Two additional desktop lifecycle contract tests passed in the focused suite, 26 passed.
- `npm run build` passed. A warning about import.meta in the CommonJS bundle was resolved by using explicit packaged/development native-addon lookup paths. The repeated build passed without that warning. Native addon execution was skipped in the focused lifecycle test because the addon was not configured.

Limitations: no live desktop visual test or packaged build proof. Existing tests isolate ACL application. Real OS permission and recovery tests remain open. No matrix family promoted, remote push or CI run.
