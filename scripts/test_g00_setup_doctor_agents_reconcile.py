"""Required G00 documentary gate. Missing source configuration fails the gate."""
import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from g00_setup_doctor_agents_reconcile import (
    ANCHORS, DRAFT, MATRIX, REV, S05, build, input_sha, source_files,
)

ROOT = Path(__file__).resolve().parents[1]
PROPOSAL = ROOT / "docs/migration/g00/S05_SETUP_DOCTOR_AGENTS_PROPOSED.json"


class ProposalTests(unittest.TestCase):
    def test_provisional_contract(self):
        proposal = json.loads(PROPOSAL.read_text(encoding="utf-8"))
        rows = proposal["rows"]
        self.assertEqual(proposal["source_commit"], REV)
        self.assertEqual(proposal["subset_rows"], len(rows))
        self.assertEqual(len({r["provisional_id"] for r in rows}), 6)
        self.assertEqual({r["alias"] for r in rows},
                         {"DRAFT-S05-" + n for n in ("07", "08", "09", "23", "24", "25")})
        self.assertEqual(proposal["approved_links"], 0)
        self.assertEqual(proposal["verified_rows"], 0)
        self.assertIsNone(proposal["canonical_denominator"])
        for row in rows:
            self.assertIsNone(row["canonical_id"])
            self.assertEqual(row["acceptance"], "NOT_VERIFIED")
            self.assertEqual(row["review"], "PENDING_REVIEW")
            self.assertTrue(set(row["source_anchors"]) <= set(ANCHORS))

    def test_input_hash_is_independent_of_checkout_endings(self):
        for name in (MATRIX, DRAFT, S05):
            raw = (ROOT / name).read_bytes()
            lf = raw.replace(b"\r\n", b"\n")
            self.assertEqual(input_sha(lf), input_sha(lf.replace(b"\n", b"\r\n")))
            proposal = json.loads(PROPOSAL.read_text(encoding="utf-8"))
            self.assertEqual(input_sha(raw), proposal["inputs_sha256"][name])

    def test_missing_source_rejected(self):
        with self.assertRaisesRegex(ValueError, "G00_DZ23_SOURCE"):
            source_files(None)

    def test_invalid_checkout_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            with self.assertRaisesRegex(ValueError, "Local Git commit unavailable"):
                source_files(Path(folder))

    def test_missing_blob_rejected_without_fetch(self):
        def run(command, **kwargs):
            self.assertEqual(kwargs["env"]["GIT_ALLOW_PROTOCOL"], "")
            self.assertEqual(kwargs["env"]["GIT_NO_LAZY_FETCH"], "1")
            if command[-2] == "commit":
                return subprocess.CompletedProcess(command, 0, b"commit", b"")
            return subprocess.CompletedProcess(command, 1, b"", b"missing")

        with patch("g00_setup_doctor_agents_reconcile.subprocess.run", side_effect=run):
            with self.assertRaisesRegex(ValueError, "Local Git blob unavailable"):
                source_files(Path("local"))

    def test_missing_commit_rejected_without_fetch(self):
        failure = subprocess.CompletedProcess([], 1, b"", b"missing")
        with patch("g00_setup_doctor_agents_reconcile.subprocess.run", return_value=failure) as run:
            with self.assertRaisesRegex(ValueError, "Local Git commit unavailable"):
                source_files(Path("local"))
            self.assertEqual(run.call_count, 1)
            self.assertEqual(run.call_args.kwargs["env"]["GIT_ALLOW_PROTOCOL"], "")

    def test_required_gate_fails_without_environment(self):
        env = os.environ.copy()
        env.pop("G00_DZ23_SOURCE", None)
        result = subprocess.run(
            [os.sys.executable, "-B", str(Path(__file__).resolve()), "SourceIntegrationTests"],
            env=env, capture_output=True, text=True,
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("G00_DZ23_SOURCE", result.stderr)


class SourceIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        source = os.environ.get("G00_DZ23_SOURCE")
        if not source:
            raise RuntimeError("G00_DZ23_SOURCE is required for the G00 gate")
        cls.source = Path(source)
        source_files(cls.source)  # Fail before tests if any pinned object is missing.

    def test_committed_proposal_matches_generator(self):
        self.assertEqual(json.loads(PROPOSAL.read_text(encoding="utf-8")), build(ROOT, self.source))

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
                build(root, self.source)

    def test_build_with_crlf_inputs(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            for name in (MATRIX, DRAFT, S05):
                dest = root / name
                dest.parent.mkdir(parents=True, exist_ok=True)
                raw = (ROOT / name).read_bytes().replace(b"\r\n", b"\n")
                dest.write_bytes(raw.replace(b"\n", b"\r\n"))
            self.assertEqual(build(root, self.source), build(ROOT, self.source))


if __name__ == "__main__":
    unittest.main()
