import hashlib
import csv
import tempfile
import unittest
from pathlib import Path

from verify_v41_spec_snapshot import verify


class SnapshotVerificationTests(unittest.TestCase):
    def test_repository_snapshot(self):
        root = Path(__file__).resolve().parents[1] / 'docs/migration/specs/v4.1'
        self.assertEqual(verify(root), [])

    def test_working_matrix_preserves_frozen_requirements(self):
        root = Path(__file__).resolve().parents[1] / 'docs/migration'
        def rows(path):
            with path.open(encoding='utf-8-sig', newline='') as stream:
                return list(csv.DictReader(stream, delimiter=';'))
        frozen = rows(root / 'specs/v4.1/PARALLAX_DZ23_MATRIZ_V4.1.csv')
        working = rows(root / 'evidence/G00_MATRIX_WORKING_20261224.csv')
        self.assertEqual([row['ID'] for row in frozen], [row['ID'] for row in working])
        for original, current in zip(frozen, working):
            changed = {key for key in original if original[key] != current[key]}
            allowed = ({'Estado V4', 'Tipo de prova', 'SHA e hash da árvore', 'Comando executado',
                        'Código de saída', 'Resultado observado', 'Artefato e SHA-256',
                        'Revisor independente', 'Bloqueio e próxima ação', 'Verificado em',
                        'Registro de evidência', 'Validade'} if original['ID'] == 'G00' else
                       {'Registro de evidência'} if original['ID'] == 'H14' else set())
            self.assertFalse(changed - allowed, (original['ID'], changed - allowed))

    def test_changed_duplicate_and_missing_entries_fail(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'example.txt').write_bytes(b'original')
            digest = hashlib.sha256(b'original').hexdigest()
            (root / 'SHA256SUMS.txt').write_text(f'{digest}  example.txt\n{digest}  example.txt\n{digest}  ../escape\n', encoding='utf-8')
            (root / 'example.txt').write_bytes(b'changed')
            errors = verify(root)
            self.assertIn('Hash mismatch: example.txt', errors)
            self.assertIn('Duplicate entry: example.txt', errors)
            self.assertIn('Invalid manifest line 3', errors)
            self.assertTrue(any(e.startswith('Missing manifest entry:') for e in errors))


if __name__ == '__main__':
    unittest.main()
