"""Propose G00 S05-33..43 from pinned local Git objects; no network."""
import argparse
import csv
import json
from pathlib import Path

from g00_setup_lifecycle_reconcile import REV, MATRIX, DRAFT, sha, input_sha, git_object

PREVIOUS = "docs/migration/g00/S05_SETUP_LIFECYCLE_PROPOSED.json"
INPUTS = (MATRIX, DRAFT, PREVIOUS)
ANCHORS = {
    "delegate": ("src/mcp.js", "delegate: (args, ctx) => idempotent('delegate'"),
    "dispatch": ("src/mcp.js", "const answer = await billable(value => scoped.delegate(value), input, ctx)"),
    "prepare": ("src/mcp.js", "const prepare = async ({context, workspace, privacy = 'auto', lease_token, ...rest})"),
    "deadline": ("src/mcp.js", "async function withCallSignal(signal, deadlineMs, run)"),
    "authorize": ("src/mcp.js", "function authorize(ctx, policy)"),
    "schema": ("src/tools.js", "{name: 'delegate', title: 'Delegate advisory task'"),
    "role": ("src/tools.js", "enum: ROLES, default: 'worker', description: 'Specialist role instruction.'"),
    "target": ("src/tools.js", "default: 'auto', 'x-pattern-reason': 'must be auto or provider:model'"),
    "policy": ("src/tools.js", "delegate: {scopes: ['delegate:execute', 'memory:write']"),
    "resume": ("src/mcp.js", "mission_resume: ({job_id}) => missionResume"),
}
SCOPE = (
    ("33", "Natural language interpretation", ("delegate", "dispatch"), "Advisory dispatch exists; natural-language parsing and confirmation are unproved."),
    ("34", "Explicit runtime selection", ("target", "schema"), "Target schema is evidence of validation syntax; runtime compatibility remains unproved."),
    ("35", "Explicit role selection", ("role", "schema"), "Role enum exists; effective role delivery requires a dispatch trace."),
    ("36", "Task definition", ("schema", "dispatch"), "Delegation schema and dispatch exist; content preservation and policy rejection remain unproved."),
    ("37", "Scope definition", ("prepare", "authorize", "policy"), "Workspace preparation and tool scopes exist; out-of-scope writes remain unproved."),
    ("38", "Wait selection", ("deadline", "dispatch"), "Call cancellation exists; user-selected wait and uncertain effects remain unproved."),
    ("39", "Background selection", ("resume", "delegate"), "Mission resume is a separate operation; host restart and recoverable job need proof."),
    ("40", "Fresh selection", ("delegate", "prepare"), "A delegate entry point does not establish a fresh context or checkpoint isolation."),
    ("41", "Resume selection", ("resume", "policy"), "Mission resume exists; native identity and uncertain effects remain unproved."),
    ("42", "Deadline selection", ("deadline", "dispatch"), "Configured call deadline exists; per-operation persistence and uncertain effects remain unproved."),
    ("43", "Policy selection", ("authorize", "policy"), "Tool authorization exists; user policy binding and invalid-policy rejection remain unproved."),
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
    return dict(schema="parallax.g00.proposed-delegation-selection/v1", source_commit=REV,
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
