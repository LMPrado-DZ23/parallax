from copy import deepcopy

import pytest

from ai_bridge import config


@pytest.fixture
def profile_store(monkeypatch):
    name = 'test-profile'
    data = {'providers': [{'name': name}, {'name': 'other'}]}
    keys = {name: 'api-test', f'cookie::{name}': 'cookie-test', f'oauth-session::{name}': 'oauth-test', 'other': 'other-test'}
    monkeypatch.setattr(config, 'load', lambda: deepcopy(data))
    monkeypatch.setattr(config, 'save', lambda updated: (data.clear(), data.update(updated)))
    monkeypatch.setattr(config, '_get_key', lambda key: keys.get(key, ''))
    monkeypatch.setattr(config, '_get_key_for_removal', lambda key: keys.get(key, ''))
    monkeypatch.setattr(config, '_set_key', lambda key, value: keys.__setitem__(key, value))
    monkeypatch.setattr(config, '_delete_key', lambda key: keys.pop(key, None))
    return name, data, keys


def test_removal_cleans_only_selected_profile(profile_store):
    name, data, keys = profile_store
    config.remove_provider(name)
    assert data['providers'] == [{'name': 'other'}]
    assert keys == {'other': 'other-test'}


def test_failed_save_restores_all_credentials(profile_store, monkeypatch):
    name, data, keys = profile_store
    previous = keys.copy()
    monkeypatch.setattr(config, 'save', lambda _: (_ for _ in ()).throw(OSError('save failed')))
    with pytest.raises(OSError, match='save failed'):
        config.remove_provider(name)
    assert keys == previous
    assert len(data['providers']) == 2


def test_failed_key_deletion_restores_previously_deleted_keys(profile_store, monkeypatch):
    name, data, keys = profile_store
    previous = keys.copy()
    def delete(key):
        if key != f'cookie::{name}':
            keys.pop(key, None)
    monkeypatch.setattr(config, '_delete_key', delete)
    with pytest.raises(RuntimeError, match='remoção'):
        config.remove_provider(name)
    assert keys == previous
    assert len(data['providers']) == 2


def test_failed_restoration_is_reported(profile_store, monkeypatch):
    name, _, _ = profile_store
    monkeypatch.setattr(config, 'save', lambda _: (_ for _ in ()).throw(OSError('save failed')))
    monkeypatch.setattr(config, '_set_key', lambda *_: None)
    with pytest.raises(RuntimeError, match='restauração'):
        config.remove_provider(name)


def test_unreadable_keyring_does_not_delete_anything(profile_store, monkeypatch):
    name, data, keys = profile_store
    previous = keys.copy()
    def unreadable(_):
        raise RuntimeError('keyring unavailable')
    monkeypatch.setattr(config, '_get_key_for_removal', unreadable)
    with pytest.raises(RuntimeError, match='unavailable'):
        config.remove_provider(name)
    assert keys == previous
    assert len(data['providers']) == 2


def test_keyring_read_errors_are_not_treated_as_missing(monkeypatch):
    monkeypatch.setattr(config, '_KEYRING_AVAILABLE', True)
    class BrokenKeyring:
        def get_password(self, *_):
            raise OSError('backend unavailable')
    monkeypatch.setattr(config, 'keyring', BrokenKeyring(), raising=False)
    with pytest.raises(RuntimeError, match='consultar'):
        config._get_key_for_removal('test')
