# ACP identity and escalation

The ACP selector previously applied `forbiddenIdentities` only in auditor mode. The adaptive mission already supplies the primary identity when selecting an escalation candidate. The selector now excludes matching model/vendor or executable digest for executor selection as well.

`npm test -- --maxWorkers=1 src/main/dz23-acp-profile-routing.test.ts src/main/dz23-acp-adaptive-route.test.ts` — PASS, 23 tests, exit 0. `npm run typecheck` and `git diff --check` — PASS, exit 0.

This checks declared identities. It does not prove that a remote model actually loaded by an ACP client matches its declaration. No remote dispatch, push or matrix promotion occurred.
