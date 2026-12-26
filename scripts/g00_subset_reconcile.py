"""Build a documentary G00 subset. No canonical IDs or approvals are assigned."""
import argparse
import csv
import hashlib
import json
import re
from pathlib import Path

SOURCE = "docs/migration/sources/v3/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt"
DRAFT = "docs/migration/evidence/G00_ATOMIC_DECOMPOSITION_V32_SECTION05_DRAFT_2026-12-23.md"
MATRIX = "docs/migration/specs/v4.1/PARALLAX_DZ23_MATRIZ_V4.1.csv"

# Each entry is a proposed outcome, with related parents and outstanding scope.
SCOPE = [
    ("01", "MCP canonical operations", ["G01", "G09"], "Per-operation MCP contract and client evidence remain open."),
    ("02", "DZ23 CLI operations", ["G01", "G09", "INT-04"], "CLI invocation, version and errors require separate proof."),
    ("03", "Host plugin exposure", ["G09", "PX-05"], "Host support and installed plugin lifecycle require proof."),
    ("04", "Host skill discovery", ["G09"], "Discovery and invocation by supported host remain unproved."),
    ("05", "Native agent discovery", ["G09"], "Observed identity and invocation remain unproved."),
    ("06", "Host command UX", ["G09"], "Host-specific command mapping remains unproved; syntax may vary."),
]


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def build(root):
    with (root / MATRIX).open(encoding="utf-8-sig", newline="") as f:
        matrix = list(csv.DictReader(f, delimiter=";"))
    ids = [row["ID"] for row in matrix]
    if len(set(ids)) != len(ids):
        raise ValueError("duplicate matrix IDs")
    draft = (root / DRAFT).read_text(encoding="utf-8-sig")
    source = (root / SOURCE).read_text(encoding="utf-8-sig").splitlines()
    if len(source) < 18 or not source[17].startswith("Ofereça operações MCP"):
        raise ValueError("source location changed")
    rows = []
    for suffix, outcome, parents, residual in SCOPE:
        alias = "DRAFT-S05-" + suffix
        matches = [line for line in draft.splitlines() if line.startswith("| " + alias + " |")]
        if len(matches) != 1 or not set(parents) <= set(ids):
            raise ValueError("missing or ambiguous reference: " + alias)
        cells = [cell.strip() for cell in matches[0].strip("|").split("|")]
        if len(cells) != 11:
            raise ValueError("unexpected draft row shape: " + alias)
        rows.append({
            "provisional_id": "G00-PROP-S05-" + suffix,
            "aliases": [alias],
            "outcome": outcome,
            "related_v41_parents": parents,
            "parent_relation_basis": {p: {"G01": "MCP/CLI compatibility contract", "G09": "Installation and interoperability by host", "INT-04": "CLI catalog and version resolution", "PX-05": "Installed operational package"}[p] for p in parents},
            "relation": "RELATED_NOT_EQUIVALENT",
            "source": SOURCE + ":18",
            "related_v32_candidates": re.findall(r"V32-[A-Z0-9-]+", cells[8]),
            "draft_positive": cells[5],
            "draft_negative": cells[6],
            "required_evidence": cells[7],
            "applicability": cells[4],
            "residual": residual,
            "acceptance": "NOT_VERIFIED",
            "review": "PENDING_REVIEW",
            "canonical_id": None,
        })
    return {
        "schema": "parallax.g00.proposed-subset/v1",
        "inputs_sha256": {name: digest(root / name) for name in (SOURCE, DRAFT, MATRIX)},
        "matrix_rows": len(matrix),
        "subset_rows": len(rows),
        "approved_links": 0,
        "verified_rows": 0,
        "canonical_denominator": None,
        "rows": rows,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=Path.cwd())
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    args.output.write_text(json.dumps(build(args.root), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
