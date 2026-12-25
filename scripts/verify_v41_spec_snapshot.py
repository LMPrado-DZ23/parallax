"""Verify the frozen V4.1 specification files against their SHA-256 manifest."""
import argparse
import hashlib
import re
import sys
from pathlib import Path


def verify(root: Path) -> list[str]:
    errors = []
    seen = set()
    manifest = root / 'SHA256SUMS.txt'
    for number, line in enumerate(manifest.read_text(encoding='utf-8-sig').splitlines(), 1):
        match = re.fullmatch(r'([0-9a-fA-F]{64})  ([A-Za-z0-9_.-]+)', line)
        if not match or match[2] in {'.', '..'}:
            errors.append(f'Invalid manifest line {number}')
            continue
        expected, name = match.groups()
        if name in seen:
            errors.append(f'Duplicate entry: {name}')
            continue
        seen.add(name)
        target = root / name
        if target.is_symlink() or not target.is_file():
            errors.append(f'Missing or linked file: {name}')
        elif hashlib.sha256(target.read_bytes()).hexdigest() != expected.lower():
            errors.append(f'Hash mismatch: {name}')
    required = {'CHANGELOG_V4.1.txt', 'PARALLAX_DZ23_GOAL_MASTER_V4.1.txt',
                'PARALLAX_DZ23_MATRIZ_V4.1.csv', 'PARALLAX_DZ23_PLANO_MASTER_V4.1.txt',
                'PARALLAX_V41_ADENDO_ROTEAMENTO_COMPLEXIDADE.txt', 'PARECERES_V4.1.csv',
                'VALIDACAO_DOCUMENTAL_V4.1.txt'}
    for name in sorted(required - seen):
        errors.append(f'Missing manifest entry: {name}')
    return errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path, nargs='?', default=Path('docs/migration/specs/v4.1'))
    args = parser.parse_args()
    try:
        problems = verify(args.root)
    except OSError as exc:
        problems = [str(exc)]
    for problem in problems:
        print(problem, file=sys.stderr)
    if not problems:
        print('PASS: V4.1 specification hashes match the manifest')
    sys.exit(bool(problems))
