"""Propose G00 S05-44..52 from pinned local Git objects; no network."""
import argparse
import csv
import json
from pathlib import Path

from g00_setup_lifecycle_reconcile import REV, MATRIX, DRAFT, sha, input_sha, git_object

PREVIOUS = "docs/migration/g00/S05_DELEGATION_SELECTION_PROPOSED.json"
INPUTS = (MATRIX, DRAFT, PREVIOUS)
ANCHORS = {
    "consensus": ("src/mcp.js", "consensus: (args, ctx) => idempotent('consensus'"),
    "review_dispatch": ("src/orchestration.js", "export async function runConsensus("),
    "synthesis": ("src/consensus.js", "export function heuristicSynthesis("),
    "checkpoint": ("src/mcp.js", "memory_checkpoint: async ({project_id, mission_id, merge, lease_token, ...fields})"),
    "resume": ("src/mcp.js", "mission_resume: ({job_id}) => missionResume"),
    "budget": ("src/budget.js", "export class BudgetLedger"),
    "cost_policy": ("src/budget.js", "policy: provided.policy || (costLimits ? 'deny_unknown_cost' : 'allow_unknown_cost')"),
    "usage": ("src/budget.js", "await this.memory.recordUsage(details.project_id, details.mission_id, record)"),
    "review_tool": ("src/tools.js", "{name: 'consensus', title: 'Consensus review'"),
    "checkpoint_tool": ("src/tools.js", "{name: 'memory_checkpoint', title: 'Memory checkpoint'"),
}
SCOPE = (
    ("44", "Read-only review by default", ("consensus", "review_dispatch", "review_tool"), "Advisory review exists; read-only enforcement across direct and plugin write paths is unproved."),
    ("45", "Focused adversarial review", ("review_dispatch", "synthesis"), "Reviewer dispatch and lexical synthesis exist; focus and base SHA binding and unchanged workspace are unproved."),
    ("46", "Propose rescue patch", ("review_dispatch", "checkpoint"), "Review and checkpoint entry points do not establish a minimal approved patch, validation or rollback."),
    ("47", "Transfer checkpoint", ("checkpoint", "checkpoint_tool", "resume"), "Checkpoint storage and resume exist; destination identity, hash and portable versus native session state remain unproved."),
    ("48", "Optional review gate", ("consensus", "review_tool"), "Explicit consensus exists; policy-controlled gate enablement and dispatch trace remain unproved."),
    ("49", "Review gate disabled by default", ("review_tool", "consensus"), "Review tool registration does not establish gate defaults on fresh install or upgrade."),
    ("50", "Bound review cycles", ("review_dispatch", "consensus"), "Reviewer dispatch does not establish a gate cycle counter or rejection after the configured limit."),
    ("51", "Bound review gate budget", ("budget", "cost_policy", "usage"), "General budget accounting exists; gate-specific admission and unknown-cost handling remain unproved."),
    ("52", "Terminate review gate", ("review_dispatch", "resume"), "Review dispatch and mission resume do not establish bounded gate termination or recorded terminal decisions."),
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
    if len(ids) != len(set(ids)) or "G09" not in ids:
        raise ValueError("Invalid matrix IDs")
    previous = json.loads((root / PREVIOUS).read_text(encoding="utf-8"))
    used = {row["provisional_id"] for row in previous["rows"]}
    draft = (root / DRAFT).read_text(encoding="utf-8-sig").splitlines()
    rows = []
    for suffix, outcome, anchors, residual in SCOPE:
        alias = "DRAFT-S05-" + suffix
        pid = "G00-PROP-S05-" + suffix
        hits = [line for line in draft if line.startswith(f"| {alias} |")]
        if len(hits) != 1 or pid in used:
            raise ValueError(f"Invalid reference: {alias}")
        cells = [cell.strip() for cell in hits[0].strip("|").split("|")]
        if len(cells) != 11:
            raise ValueError(f"Invalid draft shape: {alias}")
        rows.append(dict(provisional_id=pid, alias=alias, outcome=outcome,
                         related_v41_parents=["G09"], relation="RELATED_NOT_EQUIVALENT",
                         draft_positive=cells[5], draft_negative=cells[6],
                         required_evidence=cells[7], source_anchors=list(anchors),
                         residual=residual, acceptance="NOT_VERIFIED",
                         review="PENDING_REVIEW", canonical_id=None))
    return dict(schema="parallax.g00.proposed-review-transfer-gate/v1", source_commit=REV,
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
