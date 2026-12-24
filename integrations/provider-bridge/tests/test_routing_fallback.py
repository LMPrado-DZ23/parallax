from types import SimpleNamespace

import httpx
import pytest

from ai_bridge import config, parallax_service, proxy


def test_fallback_requires_consent_and_compatible_model(monkeypatch):
    first = {'name': 'first'}
    second = {'name': 'second', 'protocol': 'chat', 'models': [{'id': 'model'}]}
    other = {'name': 'other', 'protocol': 'chat', 'models': [{'id': 'different'}]}
    auth = SimpleNamespace(base_url='https://first.example/v1')
    alternate = SimpleNamespace(base_url='https://second.example/v1')
    monkeypatch.setattr(config, 'get_providers', lambda: [first, second, other])
    monkeypatch.setattr(proxy, '_resolve', lambda provider: alternate)
    calls = []
    def post(provider, resolved, url, payload, timeout=None):
        calls.append((provider['name'], url))
        return SimpleNamespace(status_code=503 if provider is first else 200)
    monkeypatch.setattr(proxy, '_post_json', post)
    payload = {'model': 'model'}
    url = 'https://first.example/v1/chat/completions'
    assert proxy._post_json_resilient(first, auth, url, payload).status_code == 503
    assert len(calls) == 1
    assert parallax_service.dispatch('routing_set', [True, 2])['policy']['allow_fallback']
    calls.clear()
    assert proxy._post_json_resilient(first, auth, url, payload).status_code == 200
    assert calls == [('first', url), ('second', 'https://second.example/v1/chat/completions')]


def test_fallback_never_retries_auth_errors(monkeypatch):
    monkeypatch.setattr(config, 'get_routing_policy', lambda: {'allow_fallback': True, 'max_attempts': 2})
    monkeypatch.setattr(config, 'get_providers', lambda: [
        {'name': 'first'}, {'name': 'second', 'models': [{'id': 'm'}]}])
    monkeypatch.setattr(proxy, '_resolve', lambda _: SimpleNamespace(base_url='https://second.example'))
    calls = []
    def post(*args, **kwargs):
        calls.append(args)
        return SimpleNamespace(status_code=401)
    monkeypatch.setattr(proxy, '_post_json', post)
    assert proxy._post_json_resilient({'name': 'first'}, object(), 'https://first.example', {'model': 'm'}).status_code == 401
    assert len(calls) == 1


def test_invalid_policy_is_rejected():
    with pytest.raises(ValueError):
        parallax_service.dispatch('routing_set', [True, 6])
