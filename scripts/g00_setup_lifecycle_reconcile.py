"""Provisional G00 S05-26..32 reconciliation. Reads pinned local Git objects only."""
import argparse
import csv
import hashlib
import json
import os
from pathlib import Path
import subprocess

REV = "57233db61b4317b9678e217c326d8f7db9fbdb5f"
MATRIX = "docs/migration/specs/v4.1/PARALLAX_DZ23_MATRIZ_V4.1.csv"
DRAFT = "docs/migration/evidence/G00_ATOMIC_DECOMPOSITION_V32_SECTION05_DRAFT_2026-12-23.md"
PREVIOUS = "docs/migration/g00/S05_SETUP_DOCTOR_AGENTS_PROPOSED.json"
CHANNELS = "docs/migration/g00/S05_CHANNELS_PROPOSED.json"
INPUTS = (MATRIX, DRAFT, PREVIOUS, CHANNELS)
ANCHORS = {
    "snippets": ("scripts/install-harness.mjs", "Generated reviewable snippets only."),
    "write": ("scripts/install-harness.mjs", "fs.writeFileSync(p,s,{mode:0o600})"),
    "env": ("scripts/install-windows.ps1", "if (-not (Test-Path (Join-Path $Root '.env')))"),
    "linux_env": ("scripts/install-local.sh", 'if [ ! -f "$ROOT/.env" ]'),
    "upgrade": ("docs/INSTALL_ANY_HARNESS.md", "Ao atualizar ou trocar de"),
    "tests": ("test/installation.test.js", "harness snippets are regenerated for the actual installation path"),
    "backup": ("docs/OPERATIONS.md", "Backup completo"),
    "host_docs": ("docs/INSTALL_ANY_HARNESS.md", "## Outros clientes MCP (stdio)"),
}
SCOPE = (
    ("26", "Reversible configuration", ("snippets", "backup"), "Snippet generation leaves hosts untouched; restoration is unproved."),
    ("27", "Preserve existing configuration", ("env", "linux_env", "upgrade"), "Existing .env is preserved by setup; host merges remain manual."),
    ("28", "Installer idempotence", ("write", "tests"), "The source test checks snippet generation once; repeated host installation is unproved."),
    ("29", "Host upgrade", ("upgrade", "backup"), "Upgrade instructions require manual replacement; migration and recovery are unproved."),
    ("30", "Scoped uninstall", ("snippets", "upgrade"), "Host removal is documented for Claude Code upgrades; scoped uninstall is unproved."),
    ("31", "Rollback", ("backup", "snippets"), "Backup guidance does not prove restoration or failure recovery."),
    ("32", "Host documentation", ("host_docs", "upgrade"), "Host guidance exists; version-specific host verification remains pending."),
)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def input_sha(data):
    return sha(data.replace(b"\r\n", b"\n"))


def git_object(source, kind, name):
    if source is None:
        raise ValueError("G00_DZ23_SOURCE must identify a local checkout")
    env = {**os.environ, "GIT_NO_LAZY_FETCH": "1", "GIT_NO_REPLACE_OBJECTS": "1",
           "GIT_ALLOW_PROTOCOL": "", "GIT_TERMINAL_PROMPT": "0"}
    try:
        result = subprocess.run(["git", "--no-optional-locks", "-C", str(source), "cat-file", kind, name],
                                capture_output=True, env=env)
    except OSError as exc:
        raise ValueError("Git executable unavailable") from exc
    if result.returncode:
        raise ValueError(f"Local Git {kind} unavailable: {name}")
    return result.stdout


def preflight(source):
    git_object(source, "commit", REV)
    return {path: git_object(source, "blob", f"{REV}:{path}")
            for path in dict.fromkeys(path for path, _ in ANCHORS.values())}


def build(root, source):
    files = preflight(source)
    evidence = {}
    for key, (path, marker) in ANCHORS.items():
        lines = files[path].decode("utf-8-sig").splitlines()
        hits = [i for i, line in enumerate(lines, 1) if marker in line]
        if len(hits) != 1:
            raise ValueError(f"Missing or ambiguous anchor: {key}")
        evidence[key] = dict(path=path, line=hits[0], anchor=marker, sha256=sha(files[path]))
    with (root / MATRIX).open(encoding="utf-8-sig", newline="") as stream:
        ids = [r["ID"] for r in csv.DictReader(stream, delimiter=";")]
    if len(ids) != len(set(ids)) or "G09" not in ids:
        raise ValueError("Invalid matrix IDs")
    previous = json.loads((root / PREVIOUS).read_text(encoding="utf-8"))
    used = {r["provisional_id"] for r in previous["rows"]}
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
                         draft_positive=cells[5], draft_negative=cells[6], required_evidence=cells[7],
                         source_anchors=list(anchors), residual=residual, acceptance="NOT_VERIFIED",
                         review="PENDING_REVIEW", canonical_id=None))
    return dict(schema="parallax.g00.proposed-setup-lifecycle/v1", source_commit=REV,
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
