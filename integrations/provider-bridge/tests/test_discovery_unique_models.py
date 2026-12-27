"""Regression tests for provider model catalog normalization."""

from ai_bridge import discovery


def test_parse_preserves_distinct_ids_and_first_label():
    payload = {'data': [
        {'id': 'org/model', 'display_name': 'First label'},
        'org/model',
        {'id': 'org/model', 'display_name': 'Later label'},
        {'id': 'org/Model'},
        {'name': 'other/model'},
        '', '   ', {'id': 123}, None,
    ]}
    assert discovery._parse_models(payload) == [
        {'id': 'org/model', 'label': 'First label'},
        {'id': 'org/Model', 'label': 'org/Model'},
        {'id': 'other/model', 'label': 'other/model'},
    ]


def test_fetch_counts_unique_models(monkeypatch):
    class Response:
        status_code = 200

        def json(self):
            return {'models': ['sample:free', {'name': 'sample:free'}, 'paid']}

    monkeypatch.setattr(discovery.httpx, 'get', lambda *args, **kwargs: Response())
    result = discovery.fetch_models('https://example.com/v1', {})
    assert result['ok'] is True
    assert result['total'] == 2
    assert result['free_count'] == 1
    assert [model['id'] for model in result['models']] == ['paid', 'sample:free']
