from ai_bridge import config, parallax_service
from ai_bridge.bridge import Bridge


def test_catalog_refresh_preserves_profile_and_rejects_empty(monkeypatch):
    config.save({'providers': [{'name': 'local', 'base_url': 'http://localhost:1234/v1',
                               'protocol': 'chat', 'models': [{'id': 'old', 'label': 'Old'}],
                               'priority': 7}]})
    monkeypatch.setattr(Bridge, '_sync_connected_targets', lambda self: None)
    monkeypatch.setattr(Bridge, 'fetch_models', lambda self, name: {'ok': False})
    assert not parallax_service.dispatch('refresh_provider_catalog', ['local'])['ok']
    assert config.get_provider('local')['models'][0]['id'] == 'old'
    monkeypatch.setattr(Bridge, 'fetch_models', lambda self, name: {
        'ok': True, 'models': [{'id': 'new', 'label': 'New'}, {'id': 'new'}, {'id': '../bad!'}]})
    assert parallax_service.dispatch('refresh_provider_catalog', ['local'])['count'] == 1
    profile = config.get_provider('local')
    assert profile['models'] == [{'id': 'new', 'label': 'New'}]
    assert profile['priority'] == 7 and profile['protocol'] == 'chat'


def test_catalog_refresh_rejects_concurrent_changes(monkeypatch):
    config.save({'providers': [{'name': 'local', 'base_url': 'http://localhost:1234/v1',
                               'models': [{'id': 'old', 'label': 'Old'}]}]})
    def fetch(self, name):
        data = config.load()
        data['providers'][0]['models'] = [{'id': 'edited', 'label': 'Edited'}]
        config.save(data)
        return {'ok': True, 'models': [{'id': 'remote'}]}
    monkeypatch.setattr(Bridge, 'fetch_models', fetch)
    assert not parallax_service.dispatch('refresh_provider_catalog', ['local'])['ok']
    assert config.get_provider('local')['models'][0]['id'] == 'edited'
