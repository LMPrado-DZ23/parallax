import importlib.util
import tempfile
import unittest
import subprocess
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

    def test_untracked_files_are_opt_in_and_ignored_files_stay_excluded(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source, destination = root / 'source', root / 'destination'
            source.mkdir()
            destination.mkdir()
            subprocess.run(['git', 'init', '-q', str(source)], check=True)
            (source / 'tracked').write_text('one', encoding='utf-8')
            subprocess.run(['git', '-C', str(source), 'add', 'tracked'], check=True)
            subprocess.run(['git', '-C', str(source), '-c', 'user.name=Fixture',
                            '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'fixture'], check=True)
            (source / '.gitignore').write_text('ignored\n', encoding='utf-8')
            (source / 'new').write_text('two', encoding='utf-8')
            (source / 'ignored').write_text('three', encoding='utf-8')
            self.assertEqual([row['path'] for row in comparison.compare(source, destination)['entries']], ['tracked'])
            rows = comparison.compare(source, destination, include_untracked=True)['entries']
            self.assertEqual({row['path']: row['origin'] for row in rows},
                             {'.gitignore': 'UNTRACKED', 'new': 'UNTRACKED', 'tracked': 'TRACKED'})
