"""Offline documentary checks. Requires the local pinned DZ23 Git object."""
import os
import shutil
import tempfile
import unittest
from pathlib import Path

from g00_setup_doctor_agents_reconcile import build, MATRIX, DRAFT, S05

ROOT = Path(__file__).resolve().parents[1]
SOURCE = os.environ.get("G00_DZ23_SOURCE")


@unittest.skipUnless(SOURCE, "set G00_DZ23_SOURCE to a local DZ23 Git checkout")
class SetupDoctorAgentsTests(unittest.TestCase):
    def test_real_inputs_and_provisional_status(self):
        result = build(ROOT, Path(SOURCE))
        self.assertEqual(result["subset_rows"], 6)
        self.assertEqual(result["approved_links"], 0)
        self.assertEqual(result["verified_rows"], 0)
        self.assertIsNone(result["canonical_denominator"])
        self.assertEqual(len({r["provisional_id"] for r in result["rows"]}), 6)
        self.assertTrue(all(r["canonical_id"] is None and r["acceptance"] == "NOT_VERIFIED"
                            and r["review"] == "PENDING_REVIEW" for r in result["rows"]))
        self.assertEqual(result, build(ROOT, Path(SOURCE)))

    def test_missing_draft_alias_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            for name in (MATRIX, DRAFT, S05):
                dest = root / name
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, dest)
            draft = root / DRAFT
            draft.write_text(draft.read_text(encoding="utf-8").replace("| DRAFT-S05-08 |", "| REMOVED |"), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "invalid reference"):
                build(root, Path(SOURCE))

    def test_committed_proposal_matches_generator(self):
        import json
        proposal = ROOT / "docs/migration/g00/S05_SETUP_DOCTOR_AGENTS_PROPOSED.json"
        self.assertEqual(json.loads(proposal.read_text(encoding="utf-8")), build(ROOT, Path(SOURCE)))


if __name__ == "__main__":
    unittest.main()
