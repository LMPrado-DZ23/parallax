# G00 V3.1 candidate → V4.1 crosswalk (draft)

## Status

`DRAFT / NOT_VERIFIED`. This is a semantic reconciliation aid for the G00 candidate family, not an approved atomic ledger. Do not use it to promote `G00` or calculate project progress. Matrix row `G00` remains `NOT_VERIFIED` with `Vínculo atômico=PENDENTE_G00`.

Independent review status: `PENDING`. One initial reviewer attempt could not access the files from its isolated checkout; that was an access limitation of the review environment, not evidence that the files are absent from the primary checkout. A scoped retry with absolute paths succeeded, but did not evaluate the full G00 mapping and made no G00 approval.

Scoped independent recheck: `PASS` for three corrections only (JSON `decisions[]` fields and 21/21 literal pairs; candidate 17 aggregate links; candidate 19 empty relation list). The reviewer reported no remaining concrete issue in those points and explicitly did not approve G00 or the full mapping. Overall independent G00 review remains `PENDING`.

Source binding captured 2026-12-21 (SHA-256):

- `outputs/PARALLAX_DZ23_GOAL_MASTER_V4.1.txt`: `DD6B42EF99E7FF666C845E51038D0D2874B827D1595941950653D11DCC7299F7`
- `outputs/PARALLAX_DZ23_PLANO_MASTER_V4.1.txt`: `166D124255DE0E9BA58D414AE1F7BAA68B154CD40B7ABDD225E993517DB07149`
- `outputs/PARALLAX_DZ23_MATRIZ_V4.1.csv`: `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704`
- `outputs/DZ23_AUDITORIA_ATOMIZACAO_G00_G02_U01_U06.json`: `E1C4DAD556A8ABCF94CAA295F78F09B240A3ACF3C7149D8DDCE837C53D23D5AD`

Local source-fidelity check: PowerShell compared all 21 source `decisions[].proposed_text` and `recommended_classification` values with the corresponding table rows; result `21/21 exact`, `0` mismatches. This check validates transcription only, not semantic correctness, G00 completion or denominator approval.

## Authoritative source clauses

- V4.1 GOAL, G00: freeze origins, baseline and requirements; run two clean baselines with correct versions; identify prior regressions; preserve failing tests; record objective targets before optimization; inventory the three source trees, capabilities, configuration and migratable data; produce a complete parity matrix; close only after proven review (`PARALLAX_DZ23_GOAL_MASTER_V4.1.txt`, lines 212–217).
- V4.1 GOAL, G00 source inventory: freeze SHAs/trees of all three source repositories; inventory code, screens, APIs, protocols, configuration, scripts and tests; README is not runtime proof (`PARALLAX_DZ23_GOAL_MASTER_V4.1.txt`, lines 47–55).
- V4.1 Plan, G00: identify the checkouts, revisions, local changes, scripts, artifacts and binaries actually used; reproduce baselines in clean copies; reconcile sources and freeze the matrix with an auditor; divergent history or contaminated configuration must appear (`PARALLAX_DZ23_PLANO_MASTER_V4.1.txt`, lines 565–571; the CSV G00 row expands this to the three named repositories).
- Denominator rule: the 127-row matrix is only a coverage index. The denominator is the reconciled set of atomic obligations; preserve duplicates/aliases without deleting clauses and require independent review before freezing (`PARALLAX_DZ23_GOAL_MASTER_V4.1.txt`, lines 147–151 and 498–500).

## Candidate-by-candidate trace

Source file: `outputs/DZ23_AUDITORIA_ATOMIZACAO_G00_G02_U01_U06.json`, top-level collection `decisions[]`. The 21 candidate entries cite V3.1 Plan §3 G00; they remain proposals. V4.1 adds three-repository inventory, two baselines, objective targets, capabilities/config/data, and mandatory evidence/review links. The mapping column below is parent/facet relevance only; it does not prove an atomic one-to-one mapping.

| Candidate ID | Proposed text | Original disposition | V4.1 mapping / reconciliation | Missing acceptance evidence | Status |
|---|---|---|---|---|---|
| V31:P:G00:01 | comparar SHA | SUBCHECK | GOAL G00 source revisions/trees and hash inventory (parent relevance only) | Which exact objects/hashes, clean capture command, expected source manifest | NOT_VERIFIED |
| V31:P:G00:02 | ZIP | SUBCHECK | GOAL G00 artifacts and source inventory (parent relevance only) | ZIP identity/content/relationship to checkout; expected comparison | NOT_VERIFIED |
| V31:P:G00:03 | branch | SUBCHECK | GOAL G00 revisions and local changes (parent relevance only) | Branch/commit/tracking state evidence and reconciliation rule | NOT_VERIFIED |
| V31:P:G00:04 | tag | CONSTRAINT | V3.1 comparison facet; V4.1 requires preserving source state | Which tag comparison is required; preserve the no-tag-mutation constraint | NOT_VERIFIED |
| V31:P:G00:05 | npm | SUBCHECK | GOAL G00 correct versions and baseline environment (parent relevance only) | Package manager/version/lockfile expected and recorded | NOT_VERIFIED |
| V31:P:G00:06 | README e changelog | SUBCHECK | GOAL G00 source inventory/docs context; docs are not runtime proof | Exact version/revision agreement checks; docs are not runtime proof | NOT_VERIFIED |
| V31:P:G00:07 | identificar fonte de verdade | DISTINCT_REQUIREMENT | GOAL G00 source identity and freeze of three repositories (parent relevance only) | Source decision record binding each repository, selected SHA/tree and the artifacts actually used; GOAL does not specify a cryptographic signature | NOT_VERIFIED |
| V31:P:G00:08 | reproduzir em checkout limpo com lockfile | DISTINCT_REQUIREMENT | GOAL G00 two clean baselines and correct versions (parent relevance only) | Two clean baseline records, environments, versions, outputs and failure comparison; independence between runs is not stated as a separate criterion | NOT_VERIFIED |
| V31:P:G00:09 | executar npm run check | SUBCHECK | GOAL G00 baseline commands if present in the source manifest (parent relevance only) | Presence check per source, exact command, exit code and artifact | NOT_VERIFIED |
| V31:P:G00:10 | npm test | SUBCHECK | GOAL G00 baseline commands and regression preservation (parent relevance only) | Exact suite/collection, exit code, counts, preserved failures and environment | NOT_VERIFIED |
| V31:P:G00:11 | npm run check:release | SUBCHECK | GOAL G00 baseline commands if present (parent relevance only) | Script presence and clean-run evidence | NOT_VERIFIED |
| V31:P:G00:12 | npm run check:public se existentes | SUBCHECK | GOAL G00 baseline commands if present (parent relevance only) | Script presence and clean-run evidence | NOT_VERIFIED |
| V31:P:G00:13 | inventariar scripts reais e equivalentes | SUBCHECK | GOAL G00 scripts/artifacts/binaries plus source inventory (parent relevance only) | Complete source-to-target inventory, command coverage and hashes | NOT_VERIFIED |
| V31:P:G00:14 | Registrar falhas | SUBCHECK | GOAL G00 logs, prior regressions and negative contamination test (parent relevance only) | Sanitized logs tied to source SHA, environment and reproducible failure | NOT_VERIFIED |
| V31:P:G00:15 | não apagar testes | CONSTRAINT | GOAL says preserve failed tests; G00 baseline must retain them | Before/after test-tree manifest and proof no test removal was used to pass | NOT_VERIFIED |
| V31:P:G00:16 | Corrigir contaminação ambiental com regressão | CONDITIONAL | G00 negative case requires contamination to appear; GOAL requires prior regressions identified | Reproduced contamination, cause, corrective regression test; applicability remains conditional | NOT_VERIFIED |
| V31:P:G00:17 | fonte de verdade, baseline reproduzível | AGGREGATE_GATE | `decisions[].relation_links.related_candidate_ids` is exactly `["V31:P:G00:07","V31:P:G00:08"]`; source classifies this as aggregation, not a duplicate decision | No separate denominator item; preserve as gate over components 07/08 and establish their final atomic mapping | NOT_VERIFIED |
| V31:P:G00:18 | matriz de requisitos | DISTINCT_REQUIREMENT | GOAL G00 parity matrix, ID preservation and source-to-criterion traceability (parent relevance only) | Complete clause→canonical atom→test→evidence→status mapping, duplicate/alias review | NOT_VERIFIED |
| V31:P:G00:19 | limites iniciais, riscos e revisão independente | AGGREGATE_GATE | Source `decisions[].relation_links.related_candidate_ids` is exactly `[]`; V4.1 GOAL G00 closure and Plan §17.6 limits are relevant, but aggregate components are not individually mapped yet | Split/trace initial limits, risk register and independent review to exact normative clauses and atoms; identify reviewer and reviewed SHA | NOT_VERIFIED |
| V31:P:G00:20 | Se baseline falhar, corrigir causa ou isolar bloqueio | CONSTRAINT | GOAL requires prior regressions identified and dependents not promoted on failure (parent relevance only) | Failure-to-cause record, correction or scoped blocker and retest | NOT_VERIFIED |
| V31:P:G00:21 | não promover dependentes afetados | CONSTRAINT | GOAL G00 gate and dependency-safe promotion (parent relevance only) | Dependency graph, blocked requirement list and gate rejection evidence | NOT_VERIFIED |

## Reconciliation findings

1. The V3.1 candidate group preserves useful facets, but its single source citation is a composite G00 clause. Candidates 01–06, 09–16 and 20–21 behave as baseline facets, test obligations, constraints or conditional controls; they must remain in coverage even if they are not separate denominator atoms.
2. Candidates 07, 08 and 18 name distinct artifacts/results that plausibly merit separate atoms. This remains provisional until the V4.1 clauses, stable IDs, positive/negative criteria and evidence model are reconciled.
3. Candidate 17's literal `relation_links.related_candidate_ids` is `V31:P:G00:07,V31:P:G00:08`; its class is `AGGREGATE_GATE`. This is an explicit aggregate relation, not a source declaration that 07/08 are duplicates; do not count 17 again as a separate atom.
4. Candidate 19's literal `relation_links.related_candidate_ids` is empty (`[]`). It groups initial limits, risks and independent review, but has no source-declared component links. V4.1 introduces objective targets and additional profile/cost limits. The aggregate alone is too coarse to prove all these obligations; trace each component to exact normative clauses and avoid silently turning a gate into a feature count.
5. Plan §10, G00 prose at lines 565–568, literally says “Identificar os dois checkouts”. GOAL lines 49–50 require freezing the three source repositories; the V4.1 G00 CSV criterion also names all three. This is a terminology/scope wording divergence to resolve in G00, not evidence of the number of actual local copies and not authorization to omit a repository.
6. No implementation state in the source JSON is verified. Existing local baseline/test records can be reused only when their exact source SHA, clean environment and command match this obligation. Current tests on the integrated checkout do not substitute for the two clean baselines.

## V4.1 obligation-to-evidence reconciliation (2026-12-21)

The V3.1 candidate IDs below are semantic leads only. No candidate has been adopted as a canonical V4.1 atom. `SUBCLAUSE PASS` means direct evidence exists for that narrow fact; it does not promote the matrix G00 row or project progress.

| V4.1 obligation | Possible V3.1 candidates (not approved links) | Current evidence | Subclause result | Remaining gap |
|---|---|---|---|---|
| Freeze repository identities and source SHAs/trees (GOAL lines 49–50, 212–217) | 01, 03, 07 | `G00_REPOSITORY_BASELINE_2026-12-21.md`; clean Parallax, DZ23 and AI Bridge checkouts each match the recorded SHA and tree; `git status --porcelain=v1` is empty in all three source checkouts. | PASS for the observed checkout identity/hash subclaim | Tie every artifact, binary and test result actually used to this manifest; resolve the Plan wording “two checkouts” versus three named repositories without inferring a local copy count. |
| Identify revisions, local changes, scripts, artifacts and binaries; compare in clean copies (Plan lines 565–571) | 02, 03, 13 | Baseline report records clean/dirty states, package scripts and repeated results; Parallax and DZ23 package versions were observed. | PARTIAL | Complete per-source script/artifact/binary inventory and sanitized diffs; establish equivalence of runtime/version/config in both copies. AI Bridge has no `package.json`/`pyproject.toml` at its root; its Python packaging and executable artifacts still need their own manifest inventory. |
| Run two clean baselines with correct versions; identify prior regressions and retain failing tests (GOAL lines 212–217) | 05, 08–16, 20 | Two separate clean checkouts at identical frozen SHAs were used. Both Parallax copies passed 25 files, 259 tests with 1 skip and `npm run build`; both DZ23 copies passed 293 tests plus `check`, `check:public`, `check:release`; both AI Bridge copies passed 227 pytest tests. Outputs and exact commands are recorded in the baseline evidence file. | PARTIAL / strong repeatability evidence | The same installed Parallax `node_modules` tree was junctioned into both clean source copies; exact package installation was not reproduced independently. Baselines do not yet cover every source artifact/runtime or prove prior-regression inventory and retention. |
| Record objective targets before optimization (GOAL lines 212–217; Plan §17.6–§17.7) | 19 only as a coarse aggregate | No source-bound, pre-optimization target record with units, sample, measurement method and owner was located in the inspected evidence. | NOT_VERIFIED | Recover or create the required pre-optimization target record; trace limits, risks and independent review separately to normative clauses and atoms. |
| Inventory the three source trees, capabilities, configuration, migratable data, code, screens, APIs, protocols, scripts and tests (GOAL lines 47–55, 212–217) | 06, 13, 18 | `G00_FUNCTION_PARITY_CROSSWALK_2026-12-21.md`, `G00_MCP_HTTP_FUNCTION_INVENTORY_2026-12-21.md` and `V41_FEATURE_INVENTORY_DRAFT.md` contain inventory work. | PARTIAL | Bind all entries and gaps to each frozen SHA and every required category; prove completeness and functional parity with tests rather than README/static summaries. |
| Produce a complete parity matrix, reconcile aliases/dependencies/evidence, freeze it with an auditor and close only after review (GOAL lines 212–217; Plan lines 1372–1383) | 07, 17, 18, 19, 21 | This crosswalk is still `DRAFT / NOT_VERIFIED`; the V4.1 matrix has 132 unique rows and 132 `NOT_VERIFIED`. Independent G00 review confirmed the documented gaps and did not approve the ledger. | NOT_VERIFIED | Finish atomic ledger and clause→atom→test→evidence mapping; resolve duplicates/aliases and dependencies; hash/freeze the approved ledger; obtain independent review of that exact hash. |

The single matrix gate therefore remains `NOT_VERIFIED` even though some bounded baseline subclauses now have direct PASS evidence. Do not translate the subclause results into a row promotion or a project percentage.

## Evidence still required before approval

- Full V4.1 clause inventory and source-hash binding for all three repositories.
- Exact atom rows for G00 and any new obligation IDs, with origin, owner, risk, dependencies, positive and negative tests, evidence, applicability, rollback and alias/duplicate decisions.
- Two clean baseline records with correct versions and retained failures.
- Complete source-feature inventory and matrix reconciliation.
- Independent read-only review bound to the frozen candidate ledger hash; resolve all high/critical findings and record the final approval.
- A source-backed denominator computation across the complete required profile. Until then, G00 and project progress remain `NOT_VERIFIED`.
