import json
import tempfile
import unittest
from pathlib import Path

from g00_subset_reconcile import build, SOURCE, DRAFT, MATRIX

ROOT = Path(__file__).resolve().parents[1]


class SubsetTests(unittest.TestCase):
    def test_real_inputs_and_no_approval(self):
        result = build(ROOT)
        self.assertEqual(result["subset_rows"], 6)
        self.assertEqual(result["approved_links"], 0)
        self.assertIsNone(result["canonical_denominator"])
        self.assertEqual(len({r["provisional_id"] for r in result["rows"]}), 6)
        self.assertTrue(all(r["acceptance"] == "NOT_VERIFIED" and r["canonical_id"] is None
                            and r["review"] == "PENDING_REVIEW" for r in result["rows"]))
        self.assertEqual(json.dumps(result, sort_keys=True), json.dumps(build(ROOT), sort_keys=True))

    def test_missing_alias_is_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            for name in (SOURCE, DRAFT, MATRIX):
                dest = root / name
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes((ROOT / name).read_bytes())
            draft = root / DRAFT
            draft.write_text(draft.read_text(encoding="utf-8").replace("| DRAFT-S05-01 |", "| REMOVED |"), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "missing or ambiguous"):
                build(root)


if __name__ == "__main__":
    unittest.main()
