"""Propose G00 §06 execution profiles from pinned offline Git objects."""
import argparse
import csv
import json
from pathlib import Path

from g00_setup_lifecycle_reconcile import REV, MATRIX, sha, input_sha, git_object

SOURCE_TEXT = "docs/migration/sources/v3/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt"
DRAFT = "docs/migration/evidence/G00_V32_06_08_SEMANTIC_RECONCILIATION_DRAFT_2026-12-22.md"
PREVIOUS = "docs/migration/g00/S05_REVIEW_TRANSFER_GATE_PROPOSED.json"
INPUTS = (MATRIX, SOURCE_TEXT, DRAFT, PREVIOUS)
ANCHORS = {
    "read": ("src/workspace.js", "export async function readWorkspace("),
    "resolve": ("src/workspace.js", "export async function resolveWorkspace("),
    "patch": ("src/sandbox.js", "export async function patchValidate("),
    "paths": ("src/sandbox.js", "export function patchedFiles("),
    "environment": ("src/sandbox.js", "function minimalEnv("),
    "process": ("src/sandbox.js", "function run(cfg,"),
}
SCOPE = (
    ("ANALYSIS", "ANALYSIS_ONLY", ("U03", "U07", "U09", "U21"), ("read", "resolve"),
     "Workspace reads exist; blanket denial of shell, writes and egress for this profile is unproved."),
    ("APPLICABILITY", "Profile applicability", ("G08", "G09", "U02", "U13"), ("resolve", "process"),
     "Workspace and process entry points do not establish profile capability across OS and runtime combinations."),
    ("REVIEW", "READ_ONLY_REVIEW", ("G07", "G08", "U21", "H04"), ("read", "resolve"),
     "Read boundaries exist; immutable base and denial through every delegated write path remain unproved."),
    ("PATCH", "PATCH_PROPOSAL", ("G08", "U11", "U21", "H05"), ("patch", "paths"),
     "Patch validation exists; persisted manifest, base binding and rollback per platform remain unproved."),
    ("ISOLATED-EXEC", "ISOLATED_EXECUTION", ("G08", "U09", "U10", "U21", "H11"),
     ("patch", "environment", "process"),
     "Process and container paths exist; independently verified isolation and resource limits per profile remain unproved."),
    ("INTEGRATION", "APPROVED_INTEGRATION", ("G08", "G11", "U04", "U09", "U11"),
     ("patch", "paths"),
     "Validation in a temporary copy does not prove approval bound to identity, exact diff, base and expiry."),
)


def build(root, source):
    git_object(source, "commit", REV)
    files = {path: git_object(source, "blob", f"{REV}:{path}")
             for path in dict.fromkeys(path for path, _ in ANCHORS.values())}
    evidence = {}
    for key, (path, marker) in ANCHORS.items():
        hits = [i for i, line in enumerate(files[path].decode("utf-8-sig").splitlines(), 1)
                if marker in line]
        if len(hits) != 1:
            raise ValueError(f"Missing or ambiguous anchor: {key}")
        evidence[key] = dict(path=path, line=hits[0], anchor=marker, sha256=sha(files[path]))
    with (root / MATRIX).open(encoding="utf-8-sig", newline="") as stream:
        ids = [row["ID"] for row in csv.DictReader(stream, delimiter=";")]
    if len(ids) != len(set(ids)) or any(parent not in ids for _, _, parents, _, _ in SCOPE for parent in parents):
        raise ValueError("Invalid matrix IDs")
    text = (root / SOURCE_TEXT).read_text(encoding="utf-8-sig")
    if "06. EXECUÇÃO REAL E WORKSPACE" not in text or "07. ORQUESTRAÇÃO" not in text:
        raise ValueError("Missing source section")
    draft = (root / DRAFT).read_text(encoding="utf-8-sig").splitlines()
    previous = json.loads((root / PREVIOUS).read_text(encoding="utf-8"))
    used = {row["provisional_id"] for row in previous["rows"]}
    rows = []
    for suffix, outcome, parents, anchors, residual in SCOPE:
        alias = "V32-06-" + ("PROFILE-" + suffix if suffix != "APPLICABILITY" else "PROFILE-APPLICABILITY")
        hits = [line for line in draft if line.startswith(f"| {alias} |")]
        pid = "G00-PROP-S06-" + suffix
        if len(hits) != 1 or pid in used:
            raise ValueError(f"Invalid reference: {alias}")
        rows.append(dict(provisional_id=pid, alias=alias, outcome=outcome,
                         related_v41_parents=list(parents), relation="RELATED_NOT_EQUIVALENT",
                         source_anchors=list(anchors), residual=residual,
                         acceptance="NOT_VERIFIED", review="PENDING_REVIEW", canonical_id=None))
    return dict(schema="parallax.g00.proposed-execution-profiles/v1", source_commit=REV,
                inputs_sha256={p: input_sha((root / p).read_bytes()) for p in INPUTS},
                source_evidence=evidence, matrix_rows=len(ids), subset_rows=len(rows),
                approved_links=0, verified_rows=0, canonical_denominator=None, rows=rows)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=Path.cwd())
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    result = build(args.root, args.source)
    with args.output.open("x", encoding="utf-8", newline="\n") as stream:
        stream.write(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
