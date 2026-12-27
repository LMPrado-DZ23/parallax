"""Offline contract and pinned-source reproduction for G00 S05-44..52."""
import json
import os
from pathlib import Path
import subprocess
import sys
import unittest
from unittest.mock import patch

from g00_review_transfer_gate_reconcile import ANCHORS, INPUTS, REV, build, input_sha

ROOT = Path(__file__).resolve().parents[1]
PROPOSAL = ROOT / "docs/migration/g00/S05_REVIEW_TRANSFER_GATE_PROPOSED.json"


class ContractTests(unittest.TestCase):
    def test_scope_and_unapproved_status(self):
        proposal = json.loads(PROPOSAL.read_text(encoding="utf-8"))
        previous = json.loads((ROOT / INPUTS[2]).read_text(encoding="utf-8"))
        used = {row["provisional_id"] for row in previous["rows"]}
        rows = proposal["rows"]
        self.assertEqual(proposal["source_commit"], REV)
        self.assertEqual([r["alias"] for r in rows], [f"DRAFT-S05-{n}" for n in range(44, 53)])
        self.assertEqual(proposal["subset_rows"], len(rows))
        self.assertEqual(len({r["provisional_id"] for r in rows}), len(rows))
        self.assertEqual(proposal["approved_links"], 0)
        self.assertEqual(proposal["verified_rows"], 0)
        self.assertIsNone(proposal["canonical_denominator"])
        for row in rows:
            self.assertNotIn(row["provisional_id"], used)
            self.assertEqual(row["provisional_id"], "G00-PROP-S05-" + row["alias"][-2:])
            self.assertIsNone(row["canonical_id"])
            self.assertEqual(row["acceptance"], "NOT_VERIFIED")
            self.assertEqual(row["review"], "PENDING_REVIEW")
            self.assertEqual(row["relation"], "RELATED_NOT_EQUIVALENT")
            self.assertTrue(row["source_anchors"])
            self.assertTrue(set(row["source_anchors"]) <= set(ANCHORS))
            for field in ("draft_positive", "draft_negative", "required_evidence", "residual"):
                self.assertTrue(row[field])

    def test_input_hashes_and_line_endings(self):
        proposal = json.loads(PROPOSAL.read_text(encoding="utf-8"))
        self.assertEqual(set(proposal["inputs_sha256"]), set(INPUTS))
        for name in INPUTS:
            raw = (ROOT / name).read_bytes().replace(b"\r\n", b"\n")
            self.assertEqual(input_sha(raw), proposal["inputs_sha256"][name])
            self.assertEqual(input_sha(raw.replace(b"\n", b"\r\n")), input_sha(raw))

    def test_missing_source_rejected(self):
        with patch("g00_review_transfer_gate_reconcile.git_object", side_effect=ValueError("missing commit")):
            with self.assertRaisesRegex(ValueError, "missing commit"):
                build(ROOT, Path("missing"))

    def test_ambiguous_anchor_rejected(self):
        marker = ANCHORS["consensus"][1].encode()
        with patch("g00_review_transfer_gate_reconcile.git_object", return_value=marker + b"\n" + marker):
            with self.assertRaisesRegex(ValueError, "Missing or ambiguous anchor: consensus"):
                build(ROOT, Path("local"))

    def test_gate_requires_source(self):
        env = os.environ.copy()
        env.pop("G00_DZ23_SOURCE", None)
        result = subprocess.run([sys.executable, "-B", str(Path(__file__).resolve()), "SourceTests"],
                                env=env, capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("G00_DZ23_SOURCE", result.stderr)


class SourceTests(unittest.TestCase):
    def test_proposal_reproduces_from_pinned_objects(self):
        source = os.environ.get("G00_DZ23_SOURCE")
        if not source:
            self.fail("G00_DZ23_SOURCE is required for the G00 gate")
        self.assertEqual(json.loads(PROPOSAL.read_text(encoding="utf-8")), build(ROOT, Path(source)))


if __name__ == "__main__":
    unittest.main()
