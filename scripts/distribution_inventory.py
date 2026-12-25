"""Generate a local distribution inventory. No network access or build steps."""
import argparse
import hashlib
import json
from pathlib import Path


def sha256(path):
    digest = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def inventory(root, artifacts):
    root = root.resolve()
    packages = []
    for lock in ('package-lock.json', 'integrations/agents-runtime/package-lock.json'):
        data = json.loads((root / lock).read_text(encoding='utf-8'))
        for location, entry in sorted(data['packages'].items()):
            if not location or entry.get('link'):
                continue
            packages.append({'lock': lock, 'location': location, 'name': entry.get('name') or location.rsplit('node_modules/', 1)[-1],
                             'version': entry.get('version'), 'license': entry.get('license'),
                             'integrity': entry.get('integrity'), 'dev': bool(entry.get('dev'))})
    files = []
    for name in sorted(artifacts):
        relative = Path(name)
        path = root / relative
        if relative.is_absolute() or '..' in relative.parts or not path.resolve().is_relative_to(root):
            raise ValueError(f'Artifact outside root: {name}')
        if not path.is_file() or path.is_symlink() or path.resolve() != path:
            raise ValueError(f'Missing or non-regular artifact: {name}')
        files.append({'path': name, 'bytes': path.stat().st_size, 'sha256': sha256(path)})
    return {'schema': 'parallax.distribution-inventory/v1', 'scope': 'lockfile inventory and named artifacts; not proof of bundled package inclusion',
            'packages': packages, 'artifacts': files}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--root', type=Path, default=Path.cwd())
    parser.add_argument('--artifact', action='append', required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    for name in args.artifact:
        if Path(name).is_absolute() or '..' in Path(name).parts:
            parser.error('artifact paths must be relative and cannot traverse parents')
    result = inventory(args.root, args.artifact)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
