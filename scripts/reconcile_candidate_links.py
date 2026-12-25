"""Resolve documentary candidate references without granting acceptance."""
import argparse
import csv
import hashlib
import json
import re
from pathlib import Path

MATRIX = 'docs/migration/specs/v4.1/PARALLAX_DZ23_MATRIZ_V4.1.csv'
CROSSWALK = 'docs/migration/evidence/G00_V32_V41_SEMANTIC_CROSSWALK_MASTER_DRAFT_2026-12-22.csv'
LEDGER = 'docs/migration/evidence/G00_CANDIDATE_LEDGER_MASTER_UNIFIED_DRAFT_2026-12-22.md'


def resolve_links(expression, ids):
    resolved, unresolved = set(), []
    # The source uses the shorthand PLAN10-06–08 in one reference.
    expression = re.sub(r'([A-Z]+\d*-)(\d+)–(\d+)', r'\1\2–\1\3', expression)
    expression = re.sub(r'(PLAN10-\d+)/(?=\d{2}(?:[,/]|$))', r'\1/PLAN10-', expression)
    for token in re.split(r'\s*[,/]\s*', expression.strip()):
        if token in ids:
            resolved.add(token)
        elif token == 'GOAL':
            unresolved.append(token)  # document-level reference, not a matrix ID
        else:
            match = re.fullmatch(r'([A-Z0-9]+(?:-\d+)?)[–]([A-Z0-9]+(?:-\d+)?)', token)
            left = re.fullmatch(r'(.*?)(\d+)', match[1]) if match else None
            right = re.fullmatch(r'(.*?)(\d+)', match[2]) if match else None
            if left and right and left[1] == right[1] and 0 <= int(right[2])-int(left[2]) <= 200:
                expanded = [f'{left[1]}{n:0{len(left[2])}d}' for n in range(int(left[2]), int(right[2])+1)]
                resolved.update(item for item in expanded if item in ids)
                unresolved.extend(item for item in expanded if item not in ids)
            else:
                unresolved.append(token)
    return sorted(resolved), unresolved


def reconcile(root):
    def read(name):
        with (root / name).open(encoding='utf-8-sig', newline='') as stream:
            return list(csv.DictReader(stream, delimiter=';'))
    ids = {row['ID'] for row in read(MATRIX)}
    candidates = read(CROSSWALK)
    if len({row['candidate_id'] for row in candidates}) != len(candidates):
        raise ValueError('duplicate candidate IDs')
    rows = []
    for row in candidates:
        links, unresolved = resolve_links(row['v41_rows_candidate_relation'], ids)
        rows.append({'candidate_id': row['candidate_id'], 'candidate_links': links,
                     'unresolved_references': unresolved, 'residual': row['residual_not_covered'],
                     'acceptance': 'NOT_VERIFIED', 'canonical_link': 'PENDING_REVIEW'})
    # The seven separately attached CLI candidates are recorded in the unified ledger.
    for line in (root / LEDGER).read_text(encoding='utf-8').splitlines():
        cells = [cell.strip() for cell in line.split('|')]
        if len(cells) < 5 or not re.fullmatch(r'CLI-ADD-\d{2}-[A-Z-]+', cells[2]):
            continue
        links, unresolved = resolve_links(cells[3].split(';')[0].strip(), ids)
        rows.append({'candidate_id': cells[2], 'candidate_links': links,
                     'unresolved_references': unresolved, 'residual': 'See unified ledger',
                     'source': LEDGER, 'acceptance': 'NOT_VERIFIED', 'canonical_link': 'PENDING_REVIEW'})
    if len({row['candidate_id'] for row in rows}) != len(rows):
        raise ValueError('duplicate unified candidate IDs')
    return {'schema': 'parallax.g00.link-reconciliation/v1',
            'matrix_sha256': hashlib.sha256((root / MATRIX).read_bytes()).hexdigest(),
            'crosswalk_sha256': hashlib.sha256((root / CROSSWALK).read_bytes()).hexdigest(),
            'ledger_sha256': hashlib.sha256((root / LEDGER).read_bytes()).hexdigest(),
            'candidate_count': len(rows), 'rows': rows, 'denominator': None}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--root', type=Path, default=Path.cwd())
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    args.output.write_text(json.dumps(reconcile(args.root), ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
