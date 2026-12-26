import importlib.util
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('inspect_v41_matrix', Path(__file__).with_name('inspect-v41-matrix.py'))
matrix = importlib.util.module_from_spec(spec)
spec.loader.exec_module(matrix)


class MatrixInspectionTests(unittest.TestCase):
    def test_family_counts_do_not_claim_atomic_progress(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root) / 'matrix.csv'
            path.write_text('ID;Estado V4;ID atômico vinculado;Vínculo atômico;Prioridade\n'
                            'G00;VERIFIED;;;P0\nG01;NOT_VERIFIED;;;MUST\n', encoding='utf-8')
            result = matrix.inspect(path)
            self.assertEqual(result['priorities'], {'P0': 1, 'MUST': 1})
            self.assertEqual(result['states']['VERIFIED'], 1)
            self.assertEqual(result['functional_progress'], 'NOT_VERIFIED')

    def test_duplicate_ids_are_rejected(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root) / 'matrix.csv'
            path.write_text('ID;Estado V4;ID atômico vinculado;Vínculo atômico;Prioridade\n'
                            'G00;NOT_VERIFIED;;;P0\nG00;NOT_VERIFIED;;;P0\n', encoding='utf-8')
            with self.assertRaises(ValueError):
                matrix.inspect(path)
