"""Offline contract tests and mandatory local-source integration gate."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from g00_setup_lifecycle_reconcile import (
    ANCHORS, INPUTS, REV, build, git_object, input_sha, preflight,
)

ROOT = Path(__file__).resolve().parents[1]
PROPOSAL = ROOT / "docs/migration/g00/S05_SETUP_LIFECYCLE_PROPOSED.json"


class ContractTests(unittest.TestCase):
    def test_provisional_scope(self):
        proposal = json.loads(PROPOSAL.read_text(encoding="utf-8"))
        rows = proposal["rows"]
        self.assertEqual(proposal["source_commit"], REV)
        self.assertEqual([r["alias"] for r in rows],
                         [f"DRAFT-S05-{n}" for n in range(26, 33)])
        self.assertEqual(len({r["provisional_id"] for r in rows}), 7)
        self.assertEqual(proposal["subset_rows"], 7)
        self.assertEqual(proposal["approved_links"], 0)
        self.assertEqual(proposal["verified_rows"], 0)
        self.assertIsNone(proposal["canonical_denominator"])
        for row in rows:
            self.assertEqual(row["provisional_id"], "G00-PROP-" + row["alias"][6:])
            self.assertIsNone(row["canonical_id"])
            self.assertEqual(row["acceptance"], "NOT_VERIFIED")
            self.assertEqual(row["review"], "PENDING_REVIEW")
            self.assertEqual(row["relation"], "RELATED_NOT_EQUIVALENT")
            self.assertTrue(row["source_anchors"])
            self.assertTrue(set(row["source_anchors"]) <= set(ANCHORS))

    def test_stable_input_hashes(self):
        proposal = json.loads(PROPOSAL.read_text(encoding="utf-8"))
        self.assertEqual(set(proposal["inputs_sha256"]), set(INPUTS))
        for name in INPUTS:
            raw = (ROOT / name).read_bytes().replace(b"\r\n", b"\n")
            self.assertEqual(input_sha(raw), proposal["inputs_sha256"][name])
            self.assertEqual(input_sha(raw.replace(b"\n", b"\r\n")), input_sha(raw))

    def test_missing_source_rejected(self):
        with self.assertRaisesRegex(ValueError, "G00_DZ23_SOURCE"):
            preflight(None)

    def test_missing_commit_and_blob_rejected_without_fetch(self):
        failure = subprocess.CompletedProcess([], 1, b"", b"missing")
        success = subprocess.CompletedProcess([], 0, b"commit", b"")
        for results, kind in (([failure], "commit"), ([success, failure], "blob")):
            with self.subTest(kind=kind):
                with patch("g00_setup_lifecycle_reconcile.subprocess.run", side_effect=results) as run:
                    with self.assertRaisesRegex(ValueError, f"Local Git {kind} unavailable"):
                        preflight(Path("local"))
                    for call in run.call_args_list:
                        self.assertEqual(call.kwargs["env"]["GIT_ALLOW_PROTOCOL"], "")
                        self.assertEqual(call.kwargs["env"]["GIT_NO_LAZY_FETCH"], "1")

    def test_gate_requires_source(self):
        env = os.environ.copy()
        env.pop("G00_DZ23_SOURCE", None)
        result = subprocess.run(
            [sys.executable, "-B", str(Path(__file__).resolve()), "SourceTests"],
            env=env, capture_output=True, text=True,
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("G00_DZ23_SOURCE", result.stderr)

    def test_pinned_blob_ignores_git_replace_refs(self):
        with tempfile.TemporaryDirectory() as directory:
            env = {k: v for k, v in os.environ.items()
                   if not k.startswith("GIT_")}

            def git(*args, data=None):
                return subprocess.run(["git", "-C", directory, *args], input=data,
                                      capture_output=True, env=env, check=True).stdout

            git("init", "--quiet")
            original = git("hash-object", "-w", "--stdin", data=b"original").decode().strip()
            replacement = git("hash-object", "-w", "--stdin", data=b"replacement").decode().strip()
            git("update-ref", f"refs/replace/{original}", replacement)
            self.assertEqual(git("cat-file", "blob", original), b"replacement")
            self.assertEqual(git_object(Path(directory), "blob", original), b"original")


class SourceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        source = os.environ.get("G00_DZ23_SOURCE")
        if not source:
            raise RuntimeError("G00_DZ23_SOURCE is required for the G00 gate")
        cls.source = Path(source)
        preflight(cls.source)

    def test_proposal_reproduces_from_pinned_objects(self):
        self.assertEqual(json.loads(PROPOSAL.read_text(encoding="utf-8")),
                         build(ROOT, self.source))


if __name__ == "__main__":
    unittest.main()
