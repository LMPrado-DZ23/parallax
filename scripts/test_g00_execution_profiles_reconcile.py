"""Offline reproduction and rejection checks for the §06 profile proposal."""
import json
import os
from pathlib import Path
import subprocess
import sys
import unittest
from unittest.mock import patch

from g00_execution_profiles_reconcile import ANCHORS, INPUTS, REV, SCOPE, build, input_sha

ROOT = Path(__file__).resolve().parents[1]
PROPOSAL = ROOT / "docs/migration/g00/S06_EXECUTION_PROFILES_PROPOSED.json"


class ContractTests(unittest.TestCase):
    def test_scope_and_unapproved_status(self):
        proposal = json.loads(PROPOSAL.read_text(encoding="utf-8"))
        self.assertEqual(proposal["source_commit"], REV)
        self.assertEqual([r["provisional_id"] for r in proposal["rows"]],
                         ["G00-PROP-S06-" + s[0] for s in SCOPE])
        self.assertEqual(proposal["subset_rows"], len(SCOPE))
        self.assertEqual(proposal["approved_links"], 0)
        self.assertEqual(proposal["verified_rows"], 0)
        self.assertIsNone(proposal["canonical_denominator"])
        for row in proposal["rows"]:
            self.assertIsNone(row["canonical_id"])
            self.assertEqual(row["acceptance"], "NOT_VERIFIED")
            self.assertEqual(row["review"], "PENDING_REVIEW")
            self.assertEqual(row["relation"], "RELATED_NOT_EQUIVALENT")
            self.assertTrue(set(row["source_anchors"]) <= set(ANCHORS))
            self.assertTrue(row["residual"])

    def test_input_hashes(self):
        proposal = json.loads(PROPOSAL.read_text(encoding="utf-8"))
        self.assertEqual(set(proposal["inputs_sha256"]), set(INPUTS))
        for name in INPUTS:
            raw = (ROOT / name).read_bytes()
            self.assertEqual(input_sha(raw), proposal["inputs_sha256"][name])
            self.assertEqual(input_sha(raw), input_sha(raw.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")))

    def test_missing_source_rejected(self):
        with patch("g00_execution_profiles_reconcile.git_object", side_effect=ValueError("missing commit")):
            with self.assertRaisesRegex(ValueError, "missing commit"):
                build(ROOT, Path("missing"))

    def test_ambiguous_anchor_rejected(self):
        marker = ANCHORS["read"][1].encode()
        with patch("g00_execution_profiles_reconcile.git_object", return_value=marker + b"\n" + marker):
            with self.assertRaisesRegex(ValueError, "Missing or ambiguous anchor: read"):
                build(ROOT, Path("local"))

    def test_gate_requires_source(self):
        env = os.environ.copy()
        env.pop("G00_DZ23_SOURCE", None)
        result = subprocess.run([sys.executable, "-B", str(Path(__file__).resolve()), "SourceTests"],
                                env=env, capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("G00_DZ23_SOURCE", result.stderr)


class SourceTests(unittest.TestCase):
    def test_reproduces_from_pinned_objects(self):
        source = os.environ.get("G00_DZ23_SOURCE")
        if not source:
            self.fail("G00_DZ23_SOURCE is required for the G00 gate")
        self.assertEqual(json.loads(PROPOSAL.read_text(encoding="utf-8")), build(ROOT, Path(source)))


if __name__ == "__main__":
    unittest.main()
