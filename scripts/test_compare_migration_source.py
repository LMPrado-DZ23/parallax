import importlib.util
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('comparison', Path(__file__).with_name('compare-migration-source.py'))
comparison = importlib.util.module_from_spec(spec)
spec.loader.exec_module(comparison)


class DigestTests(unittest.TestCase):
    def test_newlines_and_missing_files(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'a').write_bytes(b'hello\r\n')
            (root / 'b').write_bytes(b'hello\n')
            a, an, state = comparison.digest(root, 'a')
            b, bn, _ = comparison.digest(root, 'b')
            self.assertEqual(state, 'FILE')
            self.assertNotEqual(a, b)
            self.assertEqual(an, bn)
            self.assertEqual(comparison.digest(root, 'missing'), (None, None, 'MISSING'))
