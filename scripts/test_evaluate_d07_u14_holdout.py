import json
import shutil
import tempfile
import unittest
from pathlib import Path

from evaluate_d07_u14_holdout import DEFAULT_FIXTURES, FILES, digest, evaluate, fingerprint, validate_cases


class HoldoutEvaluationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.fixtures = Path(self.temp.name) / 'fixtures'
        shutil.copytree(DEFAULT_FIXTURES, self.fixtures)

    def read(self, name):
        return json.loads((self.fixtures / name).read_text(encoding='utf-8'))

    def write(self, name, value):
        (self.fixtures / name).write_text(json.dumps(value), encoding='utf-8')

    def refresh_manifest(self):
        manifest = self.read('manifest.json')
        manifest['sha256'] = {name: digest((self.fixtures / name).read_bytes()) for name in FILES}
        self.write('manifest.json', manifest)

    def test_real_local_engine_is_reproducible(self):
        first = evaluate(self.fixtures)
        self.assertEqual(first, evaluate(self.fixtures))
        self.assertTrue(first['passed'])
        self.assertEqual((first['matches'], first['holdout_count']), (4, 4))
        self.assertFalse(first['human_homologation'])
        self.assertTrue(all(not c['auto_merge'] and c['requires_human_approval'] for c in first['cases']))

    def test_changed_fixture_fails_integrity(self):
        self.write('holdout_labels.json', {})
        with self.assertRaisesRegex(ValueError, 'hash mismatch'):
            evaluate(self.fixtures)

    def test_cross_split_duplicate_id_and_scenario_are_rejected(self):
        adjustment, holdout = self.read('adjustment.json'), self.read('holdout.json')
        holdout[0]['id'] = adjustment[0]['id']
        with self.assertRaisesRegex(ValueError, 'contaminated'):
            validate_cases(adjustment, holdout)
        holdout[0]['id'] = 'new-id'
        holdout[0]['scenario'] = adjustment[0]['scenario'].upper()
        with self.assertRaisesRegex(ValueError, 'contaminated'):
            validate_cases(adjustment, holdout)

    def test_renamed_reordered_content_is_rejected(self):
        adjustment, holdout = self.read('adjustment.json'), self.read('holdout.json')
        copied = json.loads(json.dumps(adjustment[1]))
        copied.update(id='new-id', scenario='new-scenario')
        copied['opinions'].reverse()
        copied['opinions'][0]['reviewer'] = 'renamed'
        copied['opinions'][0]['notes'] = '  SYNTHETIC   missing evidence confirmed '
        self.assertEqual(fingerprint(copied['opinions']), fingerprint(adjustment[1]['opinions']))
        holdout.append(copied)
        with self.assertRaisesRegex(ValueError, 'contaminated'):
            validate_cases(adjustment, holdout)

    def test_missing_labels_are_rejected(self):
        labels = self.read('holdout_labels.json')
        del labels['H01']
        self.write('holdout_labels.json', labels)
        self.refresh_manifest()
        with self.assertRaisesRegex(ValueError, 'labels must match'):
            evaluate(self.fixtures)

    def test_wrong_label_fails_scoring(self):
        labels = self.read('holdout_labels.json')
        labels['H01'] = 'rejected'
        self.write('holdout_labels.json', labels)
        self.refresh_manifest()
        report = evaluate(self.fixtures)
        self.assertFalse(report['passed'])
        self.assertEqual(report['matches'], 3)

    def test_merge_flag_fails_even_with_correct_decisions(self):
        decisions = iter(('divergent', 'rejected', 'unverified', 'insufficient'))
        report = evaluate(self.fixtures, lambda _: {'decision': next(decisions), 'auto_merge': True, 'requires_human_approval': True})
        self.assertEqual(report['matches'], 4)
        self.assertFalse(report['passed'])


if __name__ == '__main__':
    unittest.main()
