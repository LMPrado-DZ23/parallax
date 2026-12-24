import pytest

from ai_bridge import config, parallax_service
from ai_bridge.bridge import Bridge


@pytest.mark.parametrize('discovery', [None, False, True])
def test_import_discovers_models_only_when_explicitly_requested(monkeypatch, discovery):
    profile = {'name': 'Local', 'base_url': 'http://127.0.0.1:1234/v1',
               'env_key': 'LOCAL_KEY', 'models': [{'id': 'original'}], 'already': False}
    monkeypatch.setattr(Bridge, 'get_dsh_providers', lambda self: {'ok': True, 'providers': [profile]})
    monkeypatch.setattr(Bridge, '_sync_connected_targets', lambda self: None)
    calls = []

    def fetch(self, name):
        calls.append(name)
        return {'ok': True, 'models': [{'id': 'discovered'}], 'total': 1}

    monkeypatch.setattr(Bridge, 'fetch_models', fetch)
    args = [['Local']] if discovery is None else [['Local'], discovery]
    result = parallax_service.dispatch('import_dsh_providers', args)
    assert result['imported'] == ['Local']
    assert calls == (['Local'] if discovery else [])
    assert result['auto_models'] == ({'Local': 1} if discovery else {})
    assert config.get_provider('Local')['models'][0]['id'] == ('discovered' if discovery else 'original')


def test_discovery_failure_preserves_imported_models(monkeypatch):
    profile = {'name': 'Local', 'base_url': 'http://127.0.0.1:1234/v1',
               'env_key': '', 'models': [{'id': 'original'}], 'already': False}
    monkeypatch.setattr(Bridge, 'get_dsh_providers', lambda self: {'ok': True, 'providers': [profile]})
    monkeypatch.setattr(Bridge, '_sync_connected_targets', lambda self: None)

    def fail(self, name):
        raise RuntimeError('discovery unavailable')

    monkeypatch.setattr(Bridge, 'fetch_models', fail)
    result = parallax_service.dispatch('import_dsh_providers', [['Local'], True])
    assert result['imported'] == ['Local']
    assert result['auto_models'] == {}
    assert config.get_provider('Local')['models'][0]['id'] == 'original'


@pytest.mark.parametrize('flag', ['true', 1, None])
def test_discovery_requires_boolean(flag):
    with pytest.raises(ValueError):
        parallax_service.dispatch('import_dsh_providers', [['Local'], flag])
