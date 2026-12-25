import json
import tempfile
import unittest
from pathlib import Path

from distribution_inventory import inventory


class DistributionInventoryTest(unittest.TestCase):
    def test_hashes_artifacts_and_preserves_lock_provenance(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'integrations/agents-runtime').mkdir(parents=True)
            lock = {'packages': {'': {}, 'node_modules/example': {'version': '1.2.3', 'license': 'MIT'}}}
            for path in ('package-lock.json', 'integrations/agents-runtime/package-lock.json'):
                (root / path).write_text(json.dumps(lock), encoding='utf-8')
            (root / 'bundle.js').write_bytes(b'abc')
            result = inventory(root, ['bundle.js'])
            self.assertEqual(len(result['packages']), 2)
            self.assertNotEqual(result['packages'][0]['lock'], result['packages'][1]['lock'])
            self.assertEqual(result['artifacts'][0], {'path': 'bundle.js', 'bytes': 3,
                'sha256': 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'})
            with self.assertRaisesRegex(ValueError, 'Missing'):
                inventory(root, ['missing'])
            with self.assertRaisesRegex(ValueError, 'outside root'):
                inventory(root, ['../outside'])


if __name__ == '__main__':
    unittest.main()
