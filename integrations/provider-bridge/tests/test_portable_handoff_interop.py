"""Cross-language contract for the portable V1 handoff (no provider calls)."""
import json
from pathlib import Path

from ai_bridge import context_exchange


def test_v1_canonical_hash_matches_typescript_fixture():
    fixture = Path(__file__).resolve().parents[3] / 'scripts' / 'fixtures' / 'portable-handoff-v1.json'
    payload = json.loads(fixture.read_text(encoding='utf-8'))
    assert context_exchange.validate(payload) == payload
    assert context_exchange.digest(payload) == payload['sha256']
