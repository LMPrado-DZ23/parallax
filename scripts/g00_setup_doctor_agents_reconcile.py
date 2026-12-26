"""Build a provisional G00 slice from a pinned local DZ23 Git object. No network."""
import argparse
import csv
import hashlib
import json
import os
import subprocess
from pathlib import Path

REV = "57233db61b4317b9678e217c326d8f7db9fbdb5f"
MATRIX = "docs/migration/specs/v4.1/PARALLAX_DZ23_MATRIZ_V4.1.csv"
DRAFT = "docs/migration/evidence/G00_ATOMIC_DECOMPOSITION_V32_SECTION05_DRAFT_2026-12-23.md"
S05 = "docs/migration/g00/S05_CHANNELS_PROPOSED.json"

# Anchors identify source evidence, not proof of Parallax implementation.
SCOPE = [
    ("07", "Setup entry point", ["G09"], ["dispatch"], "No setup branch in the source CLI dispatch; host configuration and rollback remain unproved."),
    ("08", "Doctor diagnostics", ["G06", "G09"], ["doctor", "dispatch"], "Local doctor checks are not a Parallax contract or a host test."),
    ("09", "Agents inventory", ["G01", "INT-04"], ["account", "account_tool"], "Account status is not a native agent inventory; no agents CLI branch shown."),
    ("23", "Setup version detection", ["INT-04", "G09"], ["account"], "Installed status alone does not establish executable version or support."),
    ("24", "Setup installation detection", ["INT-04", "G09"], ["account"], "Source detects CLI presence; missing executable and host installation need separate tests."),
    ("25", "Setup authentication detection", ["G09", "G06"], ["account"], "Source returns login state; canary redaction and host behavior remain untested."),
]
ANCHORS = {
    "dispatch": ("src/cli.js", "switch (command)"),
    "doctor": ("src/cli.js", "async function doctor(opts, io)"),
    "probe": ("src/cli.js", "add('state_dir_writable', 'pass'"),
    "account": ("src/cli-providers.js", "export async function cliAccountStatus("),
    "account_tool": ("src/mcp.js", "account_status: args => accountStatus(router, args)"),
}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def input_sha(data):
    """Hash UTF-8 input text with LF line endings on every checkout."""
    return sha(data.replace(b"\r\n", b"\n"))


def git_object(source, kind, object_name):
    # A partial clone must never fetch missing objects during verification.
    env = {**os.environ, "GIT_NO_LAZY_FETCH": "1", "GIT_ALLOW_PROTOCOL": "", "GIT_TERMINAL_PROMPT": "0"}
    try:
        result = subprocess.run(["git", "--no-optional-locks", "-C", str(source), "cat-file", kind, object_name],
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env)
    except OSError as exc:
        raise ValueError("Git executable unavailable") from exc
    if result.returncode:
        raise ValueError(f"Local Git {kind} unavailable: {object_name}; check source checkout and objects")
    return result.stdout


def source_files(source):
    if source is None:
        raise ValueError("G00_DZ23_SOURCE must point to a local DZ23 Git checkout")
    git_object(source, "commit", REV)
    return {name: git_object(source, "blob", f"{REV}:{name}")
            for name in dict.fromkeys(name for name, _ in ANCHORS.values())}


def build(root, source):
    with (root / MATRIX).open(encoding="utf-8-sig", newline="") as stream:
        matrix = list(csv.DictReader(stream, delimiter=";"))
    ids = [r["ID"] for r in matrix]
    if len(ids) != len(set(ids)):
        raise ValueError("duplicate matrix ID")
    draft = (root / DRAFT).read_text(encoding="utf-8-sig").splitlines()
    existing = json.loads((root / S05).read_text(encoding="utf-8"))
    used = {r["provisional_id"] for r in existing["rows"]}
    files = source_files(source)
    evidence = {}
    for key, (name, marker) in ANCHORS.items():
        lines = files[name].decode("utf-8-sig").splitlines()
        hits = [i for i, line in enumerate(lines, 1) if marker in line]
        if len(hits) != 1:
            raise ValueError(f"missing or ambiguous source anchor: {key}")
        evidence[key] = {"path": name, "line": hits[0], "anchor": marker, "sha256": sha(files[name])}
    cli = files["src/cli.js"].decode("utf-8-sig")
    import re
    dispatch = cli.split("switch (command)", 1)[1].split("} catch (error)", 1)[0]
    commands = re.findall(r"case '([^']+)':", dispatch)
    if "doctor" not in commands or {"setup", "agents"} & set(commands):
        raise ValueError("CLI dispatch assumptions changed")
    rows = []
    for suffix, outcome, parents, anchors, residual in SCOPE:
        alias = "DRAFT-S05-" + suffix
        pid = "G00-PROP-S05-" + suffix
        hits = [line for line in draft if line.startswith(f"| {alias} |")]
        if len(hits) != 1 or not set(parents) <= set(ids) or pid in used:
            raise ValueError(f"invalid reference: {alias}")
        cells = [c.strip() for c in hits[0].strip("|").split("|")]
        if len(cells) != 11:
            raise ValueError(f"invalid draft shape: {alias}")
        rows.append({"provisional_id": pid, "alias": alias, "outcome": outcome,
                     "related_v41_parents": parents, "relation": "RELATED_NOT_EQUIVALENT",
                     "draft_positive": cells[5], "draft_negative": cells[6],
                     "required_evidence": cells[7], "source_anchors": anchors,
                     "residual": residual, "acceptance": "NOT_VERIFIED",
                     "review": "PENDING_REVIEW", "canonical_id": None})
    return {"schema": "parallax.g00.proposed-setup-doctor-agents/v1", "source_commit": REV,
            "inputs_sha256": {name: input_sha((root / name).read_bytes()) for name in (MATRIX, DRAFT, S05)},
            "source_evidence": evidence, "observed_cli_dispatch_cases": commands,
            "matrix_rows": len(matrix), "subset_rows": len(rows),
            "approved_links": 0, "verified_rows": 0, "canonical_denominator": None, "rows": rows}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=Path.cwd())
    parser.add_argument("--source", type=Path, required=True, help="local DZ23 Git checkout")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    args.output.write_text(json.dumps(build(args.root, args.source), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
