"""Offline synthetic evaluation of AI Bridge review synthesis. No tuning or network calls."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_FIXTURES = Path(__file__).resolve().parent / 'fixtures' / 'd07_u14'
FILES = ('adjustment.json', 'holdout.json', 'holdout_labels.json', 'adjustment_labels.json')


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def load_json(path: Path):
    return json.loads(path.read_text(encoding='utf-8'))


def fingerprint(opinions: list) -> str:
    # Ignore reviewer order, identity and whitespace when checking duplicated content.
    def normalize(value):
        if isinstance(value, str):
            return re.sub(r'\s+', ' ', value.strip()).lower()
        if isinstance(value, dict):
            return {k: normalize(v) for k, v in value.items()}
        if isinstance(value, list):
            return [normalize(v) for v in value]
        return value
    normalized = []
    for opinion in opinions:
        item = normalize({k: v for k, v in opinion.items() if k != 'reviewer'})
        normalized.append(json.dumps(item, sort_keys=True, ensure_ascii=False, separators=(',', ':')))
    return digest(' '.join(sorted(normalized)).lower().encode('utf-8'))


def validate_cases(adjustment: list, holdout: list) -> None:
    seen_ids, seen_scenarios, seen_content = set(), set(), set()
    for split, cases in (('adjustment', adjustment), ('holdout', holdout)):
        if not isinstance(cases, list) or not cases:
            raise ValueError(f'{split}: nonempty case list required')
        for case in cases:
            if not isinstance(case, dict) or set(case) != {'id', 'scenario', 'opinions'}:
                raise ValueError(f'{split}: invalid case fields')
            ident, scenario, opinions = case['id'], case['scenario'], case['opinions']
            if not isinstance(ident, str) or not ident.strip() or not isinstance(scenario, str) or not scenario.strip():
                raise ValueError(f'{split}: invalid identity')
            if not isinstance(opinions, list) or not opinions or not all(isinstance(o, dict) for o in opinions):
                raise ValueError(f'{split}: invalid opinions')
            content = fingerprint(opinions)
            if ident in seen_ids or scenario.strip().lower() in seen_scenarios or content in seen_content:
                raise ValueError(f'{split}: duplicate or contaminated case {ident}')
            seen_ids.add(ident)
            seen_scenarios.add(scenario.strip().lower())
            seen_content.add(content)


def evaluate(directory: Path, synthesize=None) -> dict:
    manifest = load_json(directory / 'manifest.json')
    if manifest.get('synthetic') is not True or manifest.get('schema') != 'dz23.d07-u14.synthetic/v1':
        raise ValueError('synthetic fixture manifest required')
    hashes = {name: digest((directory / name).read_bytes()) for name in FILES}
    if manifest.get('sha256') != hashes:
        raise ValueError('fixture hash mismatch')
    adjustment = load_json(directory / FILES[0])
    holdout = load_json(directory / FILES[1])
    validate_cases(adjustment, holdout)
    adjustment_labels = load_json(directory / FILES[3])
    if not isinstance(adjustment_labels, dict) or set(adjustment_labels) != {c['id'] for c in adjustment}:
        raise ValueError('adjustment labels must match case IDs exactly')
    if synthesize is None:
        sys.path.insert(0, str(ROOT / 'integrations' / 'provider-bridge'))
        from ai_bridge.consensus import synthesize
    # Hashes are checked above; decode holdout labels only after prediction.
    predictions = [(case['id'], synthesize(case['opinions'])) for case in holdout]
    labels = load_json(directory / FILES[2])
    if not isinstance(labels, dict) or set(labels) != {ident for ident, _ in predictions}:
        raise ValueError('holdout labels must match case IDs exactly')
    allowed = {'insufficient', 'rejected', 'divergent', 'unverified'}
    if any(label not in allowed for label in labels.values()):
        raise ValueError('invalid expected decision')
    cases = [{'id': ident, 'expected': labels[ident], 'actual': result['decision'],
              'match': result['decision'] == labels[ident], 'auto_merge': result['auto_merge'],
              'requires_human_approval': result['requires_human_approval']} for ident, result in predictions]
    matched = sum(case['match'] for case in cases)
    passed = all(c['match'] and c['auto_merge'] is False and c['requires_human_approval'] is True for c in cases)
    return {'schema': 'dz23.d07-u14.report/v1', 'synthetic': True, 'human_homologation': False,
            'fixture_version': manifest['version'], 'fixture_sha256': hashes,
            'engine_sha256': digest((ROOT / 'integrations/provider-bridge/ai_bridge/consensus.py').read_bytes()),
            'review_sha256': digest((ROOT / 'integrations/provider-bridge/ai_bridge/review.py').read_bytes()),
            'evaluator_sha256': digest(Path(__file__).read_bytes()),
            'adjustment_count': len(adjustment), 'holdout_count': len(cases), 'matches': matched,
            'accuracy': matched / len(cases), 'passed': passed, 'cases': cases}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--fixtures', type=Path, default=DEFAULT_FIXTURES)
    args = parser.parse_args()
    try:
        report = evaluate(args.fixtures)
    except (ValueError, OSError, KeyError, TypeError) as exc:
        print(json.dumps({'error': str(exc)}, ensure_ascii=False), file=sys.stderr)
        return 2
    print(json.dumps(report, ensure_ascii=False, sort_keys=True, indent=2))
    return 0 if report['passed'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
