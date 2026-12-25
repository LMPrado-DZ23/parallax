
# Mission inventory failure visibility — 2026-12-24

The mission listing previously converted storage errors to empty lists or silently skipped unreadable missions. It now propagates storage failures and reports a changed inventory when a listed mission disappears.

Targeted command: node --test --test-name-pattern="mission listing reports storage failures|mission_list and playbook_get" integrations/agents-runtime/test/roadmap-420.test.js
Result: 2/2 passed, exit 0.

The MCP list default timeout was changed from 10s to 30s after three local read-only calls measured 5.4–9.2s for the request. Two targeted MCP tests and TypeScript typecheck passed. These observations do not prove the cause of all prior intermittent failures or full suite stability.
