from urllib.parse import parse_qs, urlsplit

import pytest

from ai_bridge import discovery


class Response:
    def __init__(self, payload, status=200):
        self.payload = payload
        self.status_code = status

    def json(self):
        return self.payload


def test_anthropic_catalog_collects_pages_without_following_redirects(monkeypatch):
    calls = []

    def get(url, **kwargs):
        calls.append((url, kwargs))
        if len(calls) == 1:
            return Response({'data': [{'id': 'a'}], 'has_more': True, 'last_id': 'a/+ b'})
        return Response({'data': [{'id': 'a'}, {'id': 'b'}], 'has_more': False})

    monkeypatch.setattr(discovery.httpx, 'get', get)
    result = discovery.fetch_models('https://api.anthropic.com/v1', {'x-api-key': 'test'})
    assert result['ok'] and result['total'] == 2
    assert [m['id'] for m in result['models']] == ['a', 'b']
    assert parse_qs(urlsplit(calls[1][0]).query) == {'after_id': ['a/+ b']}
    assert all(not options['follow_redirects'] for _, options in calls)
    assert calls[1][1]['headers'] == {'x-api-key': 'test'}


@pytest.mark.parametrize('page', [
    {'data': [{'id': 'b'}], 'has_more': True, 'last_id': 'a'},
    {'data': [{'id': 'b'}], 'has_more': True},
    {'unexpected': []},
])
def test_invalid_pagination_never_returns_partial_catalog(monkeypatch, page):
    pages = iter([Response({'data': [{'id': 'a'}], 'has_more': True, 'last_id': 'a'}), Response(page)])
    monkeypatch.setattr(discovery.httpx, 'get', lambda *a, **kw: next(pages))
    assert discovery.fetch_models('https://api.anthropic.com/v1', {})['ok'] is False


def test_page_error_is_reported_without_partial_success(monkeypatch):
    pages = iter([Response({'data': [{'id': 'a'}], 'has_more': True, 'last_id': 'a'}), Response({}, 429)])
    monkeypatch.setattr(discovery.httpx, 'get', lambda *a, **kw: next(pages))
    result = discovery.fetch_models('https://api.anthropic.com/v1', {})
    assert not result['ok'] and '429' in result['error']
