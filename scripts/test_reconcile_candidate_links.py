import unittest
from pathlib import Path

from reconcile_candidate_links import reconcile, resolve_links


class CandidateLinksTest(unittest.TestCase):
    def test_ranges_and_document_references(self):
        links, unresolved = resolve_links('G00–G02 / CLI-01, GOAL, H01–H03',
                                         {'G00', 'G01', 'G02', 'CLI-01', 'H01', 'H03'})
        self.assertEqual(links, ['CLI-01', 'G00', 'G01', 'G02', 'H01', 'H03'])
        self.assertEqual(unresolved, ['GOAL', 'H02'])

    def test_shorthand_ranges_do_not_invent_matrix_ids(self):
        links, unresolved = resolve_links('CLI-01–05/PLAN10-07/08',
                                         {'CLI-01', 'CLI-03', 'CLI-05', 'PLAN10-07'})
        self.assertEqual(links, ['CLI-01', 'CLI-03', 'CLI-05', 'PLAN10-07'])
        self.assertEqual(unresolved, ['CLI-02', 'CLI-04', 'PLAN10-08'])

    def test_frozen_candidates_remain_unapproved(self):
        result = reconcile(Path(__file__).resolve().parents[1])
        self.assertEqual(result['candidate_count'], 151)
        self.assertEqual(len({row['candidate_id'] for row in result['rows']}), 151)
        cli = [row for row in result['rows'] if row['candidate_id'].startswith('CLI-ADD-')]
        self.assertEqual(len(cli), 7)
        self.assertTrue(all(row['candidate_links'] for row in cli))
        self.assertTrue(all(not row['unresolved_references'] for row in cli))
        self.assertIsNone(result['denominator'])
        self.assertTrue(all(row['canonical_link'] == 'PENDING_REVIEW' for row in result['rows']))
        self.assertTrue(all(row['acceptance'] == 'NOT_VERIFIED' for row in result['rows']))
        self.assertEqual([(row['candidate_id'], row['unresolved_references'])
                          for row in result['rows'] if row['unresolved_references']],
                         [('V32-15-AUTHORIZATION-CHECKPOINT', ['GOAL']),
                          ('V32-15-CONTINUE-TO-GATES', ['GOAL'])])


if __name__ == '__main__':
    unittest.main()
