from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest

from ai_bridge import config


def test_concurrent_saves_use_distinct_temporary_files(monkeypatch):
    barrier = Barrier(4, timeout=10)
    dump = config.json.dump

    def synchronized_dump(data, stream, **kwargs):
        barrier.wait()
        return dump(data, stream, **kwargs)

    monkeypatch.setattr(config.json, 'dump', synchronized_dump)
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(config.save, [{'revision': i, 'payload': 'x' * 1000} for i in range(4)]))
    result = config.load()
    assert result['revision'] in range(4)
    assert result['payload'] == 'x' * 1000
    assert list(config.CONFIG_DIR.glob('*.tmp')) == []


def test_failed_serialization_preserves_previous_config():
    config.save({'revision': 1})
    with pytest.raises(TypeError):
        config.save({'invalid': object()})
    assert config.load() == {'revision': 1}
    assert list(config.CONFIG_DIR.glob('*.tmp')) == []


def test_read_error_does_not_rename_or_replace_configuration(monkeypatch):
    config.save({'revision': 1})
    def denied(*_args, **_kwargs):
        raise PermissionError('read denied')
    monkeypatch.setattr(type(config.CONFIG_FILE), 'read_text', denied)
    with pytest.raises(PermissionError, match='read denied'):
        config.load()
    assert config.CONFIG_FILE.exists()
    assert list(config.CONFIG_DIR.glob('config.corrupt-*')) == []


def test_concurrent_settings_updates_preserve_each_other():
    config.save({'providers': [{'name': 'untouched'}]})
    with ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(lambda key: config.update_settings(**{key: True}), config.SETTINGS_DEFAULTS))
    result = config.load()
    assert result['providers'] == [{'name': 'untouched'}]
    assert all(result['settings'][key] for key in config.SETTINGS_DEFAULTS)


def test_concurrent_provider_updates_preserve_each_other():
    config.save({'providers': []})
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(lambda i: config.add_provider(f'provider-{i}', 'https://example.test', '', []), range(4)))
    assert {p['name'] for p in config.load()['providers']} == {f'provider-{i}' for i in range(4)}
