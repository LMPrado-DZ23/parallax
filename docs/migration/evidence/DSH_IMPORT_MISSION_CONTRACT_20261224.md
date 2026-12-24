# DSH import and mission contract inspection

Baseline `8cc94e6f148bff9c317721c68c1e2db1af08c0b5`, uncommitted local changes.

DSH import now offers an explicit opt-in to query provider model catalogs. Offline import remains the default. The desktop confirmation discloses the endpoint queries.

EVIDENCE: agent executed `python -m pytest -p no:cacheprovider --basetemp <unique-temp> tests/test_dsh_import_discovery.py tests/test_parallax_service.py -q` | PASS | 0 | 58 passed, controlled provider responses.

MCP `mission_start_analyze` validates a bounded subset of the source request and reports DAG issues and execution blockers. It never dispatches. This is an inspection tool and does not establish original mission execution parity. Native consent, durable idempotency, lease fencing, resume and structured output translation remain open.

EVIDENCE: `npm test -- --run src/mcp/mission-start-analysis.test.ts src/mcp/server.test.ts` | PASS | 0 | 25 tests.

EVIDENCE: `npm run build` | PASS | 0 | production build before final MCP analysis changes.

EVIDENCE: `npm run typecheck` and `npm run lint` after MCP changes | PASS | 0.

Independent read-only audit identified the original `mission_start` contract gap. Full execution equivalence and external provider connectivity remain NOT_VERIFIED. No matrix promotion, push or paid request.
