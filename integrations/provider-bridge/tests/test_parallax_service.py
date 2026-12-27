import io
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Event, Thread
import time

import httpx
import pytest

from ai_bridge import config as cfg
from ai_bridge import bridge as bridge_mod
from ai_bridge import oauth
from ai_bridge import parallax_service as service
from ai_bridge import eventlog, oauth_login, proxy


@pytest.fixture(autouse=True)
def isolated_config(tmp_path, monkeypatch):
    monkeypatch.setattr(cfg, 'CONFIG_DIR', tmp_path / 'bridge')
    monkeypatch.setattr(cfg, 'CONFIG_FILE', tmp_path / 'bridge' / 'config.json')
    monkeypatch.setattr(cfg, '_KEYRING_SERVICE', 'parallax-test-only')


@pytest.fixture
def offline_provider_sync(monkeypatch):
    monkeypatch.setattr(bridge_mod.Bridge, '_sync_connected_targets', lambda self: None)


def test_state_and_catalog_use_local_config_without_returning_credentials():
    result = service.dispatch('state', [])
    assert result == {
        'ok': True,
        'providers': [],
        'models': [],
        'active_model': '',
        'model_count': 0,
    }
    assert service.dispatch('catalog', [])['ok'] is True
    assert not cfg.CONFIG_FILE.exists()


def test_catalog_exposes_every_oauth_cli_source_with_effective_endpoint_defaults():
    original_urls = {item['id']: item.get('base_url', '') for item in bridge_mod.CATALOG if item.get('kind') == 'oauth'}

    result = service.dispatch('catalog', [])
    oauth_entries = [item for item in result['catalog'] if item.get('kind') == 'oauth']

    assert {item['source'] for item in oauth_entries} == {
        'codex', 'claude', 'gemini', 'huggingface', 'cloudflare', 'copilot', 'gcloud',
    }
    by_source = {item['source']: item for item in oauth_entries}
    assert by_source['huggingface']['base_url'] == oauth.get_source('huggingface').default_base_url
    assert by_source['copilot']['base_url'] == oauth.get_source('copilot').default_base_url
    assert by_source['cloudflare']['base_url'] == ''
    assert all(item['protocol'] == oauth.get_source(item['source']).default_protocol for item in oauth_entries)
    assert {item['id']: item.get('base_url', '') for item in bridge_mod.CATALOG if item.get('kind') == 'oauth'} == original_urls


def test_dsh_preview_sanitizes_paths_and_import_is_explicit_and_offline(monkeypatch):
    captured = []
    monkeypatch.setattr(bridge_mod.Bridge, 'get_dsh_providers', lambda _self: {
        'ok': True, 'providers': [{
            'name': 'local', 'display': 'Local', 'base_url': 'http://127.0.0.1:11434/v1',
            'env_key': 'LOCAL_TOKEN', 'env_available': True, 'already': False,
            'model_count': 1, 'models': [{'id': 'model-a', 'label': 'Model A'}],
            'source_file': 'C:/private/cordis.patch.yml', 'secret': 'must-not-escape',
        }],
    })
    monkeypatch.setattr(bridge_mod.Bridge, 'import_dsh_providers',
                        lambda _self, names, discover_models=True: captured.append((names, discover_models)) or {
                            'ok': True, 'imported': names, 'skipped': [], 'auto_models': {},
                        })

    preview = service.dispatch('dsh_providers', [])
    assert preview['providers'][0]['name'] == 'local'
    assert 'source_file' not in str(preview)
    assert 'must-not-escape' not in str(preview)
    assert service.dispatch('import_dsh_providers', [['local']])['imported'] == ['local']
    assert captured == [(['local'], False)]
    with pytest.raises(ValueError, match='non-empty list'):
        service.dispatch('import_dsh_providers', [[]])
    with pytest.raises(ValueError, match='accepts no arguments'):
        service.dispatch('dsh_providers', ['unexpected'])


def test_desktop_settings_allowlist_persists_only_booleans():
    initial = service.dispatch('get_settings', [])
    assert initial['ok'] is True
    assert initial['settings']['close_to_tray'] is False
    assert initial['settings']['start_with_windows'] is False
    assert 'autostart' not in initial  # OS login-item state belongs to Electron main.

    saved = service.dispatch('set_setting', ['close_to_tray', True])
    assert saved['ok'] is True
    assert service.dispatch('get_settings', [])['settings']['close_to_tray'] is True
    with pytest.raises(ValueError, match='allowed preference'):
        service.dispatch('set_setting', ['start_minimized', True])
    with pytest.raises(ValueError, match='allowed preference'):
        service.dispatch('set_setting', ['close_to_tray', 'true'])
    with pytest.raises(ValueError, match='accepts no arguments'):
        service.dispatch('get_settings', [True])


def test_get_logs_returns_sanitized_bounded_events_without_filesystem_path(monkeypatch):
    events = [{'ts': 1, 'path': '/v1/models', 'method': 'GET', 'status': 200, 'ms': 4.2}]
    monkeypatch.setattr(eventlog, 'read_recent', lambda limit: events if limit == 25 else [])

    result = service.dispatch('get_logs', [25])

    assert result['ok'] is True and result['events'] == events and result['count'] == 1
    assert set(result['log_status']) == {'writable', 'error'}
    assert 'dir' not in result
    with pytest.raises(ValueError, match='between 1 and 200'):
        service.dispatch('get_logs', [201])
    with pytest.raises(ValueError, match='integer limit'):
        service.dispatch('get_logs', [True])


def test_get_logs_projects_legacy_and_rotated_records_to_metadata(tmp_path, monkeypatch):
    log_dir = tmp_path / 'logs'
    log_dir.mkdir()
    monkeypatch.setattr(eventlog, 'LOG_DIR', log_dir)
    (log_dir / 'events.jsonl').write_bytes(
        b'{"ts":1,"path":"/v1/models","authorization":"private-token"}\n'
        b'not-json\n\xff\n[]\n'
        b'{"ts":2,"model":{"prompt":"private-payload"}}\n'
        b'{"ts":3,"kind":"proxy_auth","reason":"invalid","prompt":"private-prompt"}\n')
    (log_dir / 'events.1.jsonl').write_text(
        '{"ts":0,"method":"GET","cookie":"private-cookie"}\n', encoding='utf-8')

    result = service.dispatch('get_logs', [3])

    assert result['events'] == [
        {'ts': 3, 'kind': 'proxy_auth', 'reason': 'invalid'},
        {'ts': 1, 'path': '/v1/models'},
        {'ts': 0, 'method': 'GET'},
    ]
    assert result['count'] == 3
    assert result['log_status']['writable'] is True
    assert 'private-' not in json.dumps(result)
    assert service.dispatch('get_logs', [1])['events'] == [result['events'][0]]


def test_get_metrics_is_read_only_and_returns_proxy_snapshot(monkeypatch):
    snapshot = {'ok': True, 'requests': 2, 'errors': 1, 'events': []}
    monkeypatch.setattr(proxy, 'get_metrics', lambda: dict(snapshot))
    monkeypatch.setattr(proxy, 'get_port', lambda: 4567)
    monkeypatch.setattr(proxy, 'is_running', lambda: True)

    result = service.dispatch('get_metrics', [])

    assert result == {**snapshot, 'port': 4567, 'running': True}
    with pytest.raises(ValueError, match='accepts no arguments'):
        service.dispatch('get_metrics', ['unexpected'])


def test_fetch_models_is_allowlisted_validates_endpoint_and_forwards_api_key(monkeypatch):
    captured = []
    monkeypatch.setattr(bridge_mod.Bridge, 'fetch_models', lambda _self, *args: captured.extend(args) or {
        'ok': True, 'models': [{'id': 'model-a', 'label': 'Model A', 'free': False}], 'total': 1, 'free_count': 0,
    })

    result = service.dispatch('fetch_models', ['https://api.example.test/v1', 'synthetic-api-key'])

    assert result['ok'] is True
    assert captured == ['', 'https://api.example.test/v1', 'synthetic-api-key', '', {'kind': 'api_key'}]
    for endpoint in ('ftp://api.example.test/v1', 'https://user:secret@api.example.test/v1',
                     'https://api.example.test/v1#fragment', 'https://api.example.test:99999/v1'):
        with pytest.raises(ValueError, match='provider base URL'):
            service.dispatch('fetch_models', [endpoint, 'synthetic-api-key'])


def test_test_provider_uses_only_model_listing_and_returns_no_secret(monkeypatch):
    calls = []
    monkeypatch.setattr(bridge_mod.Bridge, 'fetch_models', lambda _self, *args: calls.append(args) or {
        'ok': True,
        'models': [{'id': 'model-a', 'label': 'Model A', 'free': False}],
        'total': 1,
        'free_count': 0,
    })

    result = service.dispatch('test_provider', ['https://api.example.test/v1', 'synthetic-api-key'])

    assert result == {
        'ok': True,
        'models_count': 1,
        'message': 'Conexão confirmada pelo endpoint de modelos; nenhuma inferência foi enviada.',
    }
    assert calls == [('', 'https://api.example.test/v1', 'synthetic-api-key', '', {'kind': 'api_key'})]
    assert 'synthetic-api-key' not in str(result)
    assert service.dispatch('test_provider', ['https://api.example.test/v1', ''])['ok'] is False


def test_cookie_model_discovery_and_connection_probe_use_cookie_auth_without_inference(monkeypatch):
    calls = []
    monkeypatch.setattr(bridge_mod.Bridge, 'fetch_models', lambda _self, *args: calls.append(args) or {
        'ok': True,
        'models': [{'id': 'cookie-model', 'label': 'Cookie model'}],
        'total': 1,
        'free_count': 0,
    })
    cookie = 'session-cookie-fixture-only'
    base_url = 'https://cookie.example.test/v1'

    found = service.dispatch('fetch_models', [base_url, cookie, 'cookie', ''])
    checked = service.dispatch('test_provider', [base_url, cookie, 'cookie', ''])

    assert found['models'][0]['id'] == 'cookie-model'
    assert checked == {
        'ok': True,
        'cookie': True,
        'models_count': 1,
        'message': 'Cookie accepted by the model-list endpoint; no inference was sent.',
    }
    assert calls == [
        ('', base_url, cookie, '', {'kind': 'cookie'}),
        ('', base_url, cookie, '', {'kind': 'cookie'}),
    ]
    assert cookie not in str(found) and cookie not in str(checked)


def test_desktop_target_status_is_read_only_and_whitelisted(monkeypatch):
    calls = []

    def state(target_id):
        calls.append(target_id)
        return {
            'id': target_id, 'name': 'Local target', 'desc': 'Desktop', 'installed': True,
            'profile_found': True, 'connected': False, 'port': None, 'mode': 'original',
            'restart_required': True, 'private_path': 'must-not-escape',
        }

    monkeypatch.setattr(bridge_mod, '_target_state', lambda target_id, _installations=None: state(target_id))
    monkeypatch.setattr(bridge_mod.launchers, 'desktop_app_installation_states', lambda: {'claude_desktop': True, 'codex': True})
    monkeypatch.setattr(bridge_mod.proxy, 'is_running', lambda: False)
    result = service.dispatch('desktop_targets', [])
    assert result['ok'] is True
    assert calls == ['claude_code', 'claude_desktop', 'codex']
    assert all('private_path' not in target for target in result['targets'])
    assert all(target['connected'] is False for target in result['targets'])
    assert all(target['gateway_running'] is False for target in result['targets'])
    assert all(target['profile_found'] is True for target in result['targets'])
    assert all(target['mode'] == 'original' and target['restart_required'] is True for target in result['targets'])
    assert not cfg.CONFIG_FILE.exists()


def test_desktop_target_connect_requires_saved_provider_and_model(monkeypatch):
    called = []
    monkeypatch.setattr(cfg, 'get_providers', lambda: [{'name': 'local'}])
    monkeypatch.setattr(cfg, 'all_picker_models', lambda: [{'value': 'local/model'}])
    monkeypatch.setattr(bridge_mod, '_target_state', lambda _target: {'installed': True})
    monkeypatch.setattr(bridge_mod.Bridge, 'connect_target', lambda _self, target: called.append(target) or {'ok': True, 'port': 23456})
    assert service.dispatch('desktop_target_connect', ['claude_desktop']) == {'ok': True, 'port': 23456}
    assert called == ['claude_desktop']

    monkeypatch.setattr(cfg, 'all_picker_models', lambda: [])
    assert service.dispatch('desktop_target_connect', ['claude_code'])['ok'] is False
    assert called == ['claude_desktop']
    with pytest.raises(ValueError, match='not allowed'):
        service.dispatch('desktop_target_connect', ['arbitrary'])

    monkeypatch.setattr(bridge_mod, '_target_state', lambda _target: {'installed': False})
    assert service.dispatch('desktop_target_connect', ['claude_desktop'])['ok'] is False
    assert called == ['claude_desktop']


def test_desktop_target_disconnect_is_allowlisted(monkeypatch):
    called = []
    monkeypatch.setattr(bridge_mod, '_target_state', lambda _target: {'connected': True})
    monkeypatch.setattr(bridge_mod.Bridge, 'disconnect_target', lambda _self, target: called.append(target) or {'ok': True})
    assert service.dispatch('desktop_target_disconnect', ['claude_desktop']) == {'ok': True}
    assert called == ['claude_desktop']
    with pytest.raises(ValueError, match='not allowed'):
        service.dispatch('desktop_target_disconnect', ['arbitrary'])

    monkeypatch.setattr(bridge_mod, '_target_state', lambda _target: {'connected': False})
    assert service.dispatch('desktop_target_disconnect', ['claude_desktop'])['ok'] is False
    assert called == ['claude_desktop']


def test_desktop_target_activate_delegates_allowlisted_modes_without_live_provider(monkeypatch):
    calls = []
    monkeypatch.setattr(bridge_mod, '_target_state', lambda _target: {'installed': True})
    monkeypatch.setattr(bridge_mod.Bridge, 'activate_target', lambda _self, target, mode: calls.append((target, mode)) or {
        'ok': True, 'mode': mode, 'launched': True, 'restarted': False, 'message': 'synthetic local result',
    })
    assert service.dispatch('desktop_target_activate', ['codex', 'bridge'])['ok'] is True
    assert service.dispatch('desktop_target_activate', ['claude_desktop', 'original'])['mode'] == 'original'
    assert calls == [('codex', 'bridge'), ('claude_desktop', 'original')]
    monkeypatch.setattr(bridge_mod.Bridge, 'activate_target', lambda _self, _target, _mode: {
        'ok': False, 'error': 'synthetic preflight failure',
    })
    assert service.dispatch('desktop_target_activate', ['codex', 'bridge']) == {
        'ok': False, 'error': 'synthetic preflight failure',
    }
    with pytest.raises(ValueError, match='not allowed'):
        service.dispatch('desktop_target_activate', ['arbitrary', 'bridge'])
    with pytest.raises(ValueError, match='not allowed'):
        service.dispatch('desktop_target_activate', ['codex', ['bridge']])
    monkeypatch.setattr(bridge_mod, '_target_state', lambda _target: {'installed': False})
    assert service.dispatch('desktop_target_activate', ['codex', 'original'])['ok'] is False
    assert calls == [('codex', 'bridge'), ('claude_desktop', 'original')]


def test_add_provider_saves_api_key_only_to_isolated_keyring(monkeypatch):
    stored = {}
    monkeypatch.setattr(cfg, '_set_key', lambda name, key: stored.__setitem__(name, key))
    monkeypatch.setattr(cfg, '_get_key', lambda name: stored.get(name, ''))
    result = service.dispatch('add_provider', [{
        'name': 'LocalTest',
        'base_url': 'http://127.0.0.1:6543/v1',
        'api_key': 'synthetic-test-key',
        'models_raw': 'fake-model|Fake model',
        'auth': {'kind': 'api_key'},
        'protocol': 'chat',
    }])
    assert result == {'ok': True}
    assert stored == {'LocalTest': 'synthetic-test-key'}
    assert 'synthetic-test-key' not in cfg.CONFIG_FILE.read_text('utf-8')
    state = service.dispatch('state', [])
    assert state['models'] == [{'value': 'LocalTest/fake-model', 'label': 'Fake model · LocalTest'}]
    assert state['providers'][0]['auth_type'] == 'api_key'


def test_add_provider_preserves_cookie_session_auth_in_isolated_keyring(monkeypatch):
    stored = {}
    monkeypatch.setattr(cfg, '_set_key', lambda name, value: stored.__setitem__(name, value))
    monkeypatch.setattr(cfg, '_get_key', lambda name: stored.get(name, ''))
    monkeypatch.setattr(cfg, '_delete_key', lambda name: stored.pop(name, None))
    cookie = 'session-cookie-fixture-only'

    result = service.dispatch('add_provider', [{
        'name': 'CookieProfile',
        'base_url': 'https://cookie.example.test/v1',
        'api_key': '',
        'cookie': cookie,
        'models_raw': 'cookie-model|Cookie model',
        'auth': {'kind': 'cookie'},
        'protocol': 'chat',
    }])

    assert result == {'ok': True}
    assert stored == {cfg._cookie_key('CookieProfile'): cookie}
    assert cookie not in cfg.CONFIG_FILE.read_text('utf-8')
    state = service.dispatch('state', [])
    assert state['providers'][0]['auth_type'] == 'cookie'
    assert state['providers'][0]['auth']['has_cookie'] is True


@pytest.mark.parametrize('cookie, auth', [('', {'kind': 'cookie'}), ('secret', {'kind': 'unsupported'})])
def test_add_provider_rejects_missing_cookie_or_unsupported_auth_without_persisting(monkeypatch, cookie, auth):
    stored = {}
    monkeypatch.setattr(cfg, '_set_key', lambda name, value: stored.__setitem__(name, value))
    monkeypatch.setattr(cfg, '_get_key', lambda name: stored.get(name, ''))
    monkeypatch.setattr(cfg, '_delete_key', lambda name: stored.pop(name, None))
    with pytest.raises(ValueError):
        service.dispatch('add_provider', [{
            'name': 'CookieProfile', 'base_url': 'https://cookie.example.test/v1',
            'api_key': '', 'cookie': cookie, 'models_raw': 'cookie-model', 'auth': auth,
        }])
    assert stored == {}


def test_update_provider_edits_profile_without_returning_or_replacing_saved_secret(monkeypatch):
    stored = {}
    monkeypatch.setattr(cfg, '_set_key', lambda name, key: stored.__setitem__(name, key))
    monkeypatch.setattr(cfg, '_get_key', lambda name: stored.get(name, ''))
    monkeypatch.setattr(cfg, '_delete_key', lambda name: stored.pop(name, None))
    cfg.add_provider('LocalTest', 'https://old.example.test/v1', 'original-secret', [{'id': 'old', 'label': 'Old'}])

    result = service.dispatch('update_provider', ['LocalTest', {
        'base_url': 'https://old.example.test/v2', 'api_key': '',
        'models_raw': 'new-model|New model', 'protocol': 'responses',
    }])

    assert result == {'ok': True, 'name': 'LocalTest'}
    assert stored == {'LocalTest': 'original-secret'}
    assert cfg.get_provider('LocalTest')['base_url'] == 'https://old.example.test/v2'
    assert cfg.get_provider('LocalTest')['models'] == [{'id': 'new-model', 'label': 'New model'}]
    assert cfg.get_provider('LocalTest')['protocol'] == 'responses'
    assert 'original-secret' not in str(service.dispatch('provider_detail', ['LocalTest']))
    assert 'original-secret' not in cfg.CONFIG_FILE.read_text('utf-8')


def test_update_provider_rejects_invalid_input_and_rolls_back_keyring_failure(monkeypatch):
    stored = {'LocalTest': 'original-secret'}

    def set_key(name, key):
        if key != 'replacement-secret':
            stored[name] = key

    monkeypatch.setattr(cfg, '_set_key', set_key)
    monkeypatch.setattr(cfg, '_get_key', lambda name: stored.get(name, ''))
    monkeypatch.setattr(cfg, '_delete_key', lambda name: stored.pop(name, None))
    cfg.add_provider('LocalTest', 'https://old.example.test/v1', 'original-secret', [{'id': 'old', 'label': 'Old'}])

    with pytest.raises(RuntimeError, match='keyring'):
        service.dispatch('update_provider', ['LocalTest', {
            'base_url': 'https://new.example.test/v1', 'api_key': 'replacement-secret',
            'models_raw': 'new-model', 'protocol': 'chat',
        }])
    assert cfg.get_provider('LocalTest')['base_url'] == 'https://old.example.test/v1'
    assert cfg.get_api_key('LocalTest') == 'original-secret'
    with pytest.raises(ValueError, match='unsupported or missing'):
        service.dispatch('update_provider', ['LocalTest', {
            'base_url': 'https://x.test', 'api_key': '', 'models_raw': 'm', 'protocol': 'chat', 'auth': {'kind': 'oauth'},
        }])
    assert service.dispatch('update_provider', ['Missing', {
        'base_url': 'https://x.test', 'api_key': '', 'models_raw': 'm', 'protocol': 'chat',
    }])['ok'] is False


def test_update_provider_preserves_oauth_identity_and_profile_credentials():
    cfg.add_provider('Codex', 'https://oauth.example.test/v1', '', [{'id': 'old', 'label': 'Old'}],
                     auth={'kind': 'oauth', 'source': 'codex'}, protocol='responses')

    result = service.dispatch('update_provider', ['Codex', {
        'base_url': 'https://oauth.example.test/v2', 'api_key': '',
        'models_raw': 'new-model', 'protocol': 'responses',
    }])

    assert result['ok'] is True
    provider = cfg.get_provider('Codex')
    assert provider['auth'] == {'kind': 'oauth', 'source': 'codex'}
    assert provider['base_url'] == 'https://oauth.example.test/v2'
    assert cfg.get_api_key('Codex') == ''


def test_update_provider_preserves_cookie_auth_and_stored_cookie(monkeypatch):
    stored = {}
    monkeypatch.setattr(cfg, '_set_key', lambda name, value: stored.__setitem__(name, value))
    monkeypatch.setattr(cfg, '_get_key', lambda name: stored.get(name, ''))
    monkeypatch.setattr(cfg, '_delete_key', lambda name: stored.pop(name, None))
    cfg.add_provider('CookieProfile', 'https://cookie.example.test/v1', '', [{'id': 'old', 'label': 'Old'}],
                     auth={'kind': 'cookie'}, cookie='stored-session-cookie')
    result = service.dispatch('update_provider', ['CookieProfile', {
        'base_url': 'https://cookie.example.test/v2', 'api_key': '', 'cookie': '',
        'models_raw': 'new-model', 'protocol': 'chat',
    }])
    assert result == {'ok': True, 'name': 'CookieProfile'}
    assert cfg.get_provider('CookieProfile')['auth'] == {'kind': 'cookie'}
    assert cfg.get_cookie('CookieProfile') == 'stored-session-cookie'


@pytest.mark.usefixtures('offline_provider_sync')
@pytest.mark.parametrize('kind', ['api_key', 'cookie'])
@pytest.mark.parametrize('url', [
    'https://other.example.test/v1', 'http://old.example.test/v1',
    'https://old.example.test:8443/v1',
])
def test_update_provider_rejects_saved_credential_on_new_origin(kind, url):
    auth = {'kind': kind} if kind == 'cookie' else None
    cfg.add_provider('Profile', 'https://old.example.test/v1',
                     'saved-key' if kind == 'api_key' else '', [{'id': 'm', 'label': 'm'}],
                     auth=auth, cookie='saved-cookie' if kind == 'cookie' else None)
    before = cfg.load()
    for replacement in ('', 'saved-key' if kind == 'api_key' else 'saved-cookie'):
        with pytest.raises(ValueError, match='new (API key|session cookie)'):
            service.dispatch('update_provider', ['Profile', {
                'name': 'Renamed', 'base_url': url, 'api_key': replacement if kind == 'api_key' else '',
                'cookie': replacement if kind == 'cookie' else '', 'models_raw': 'm', 'protocol': 'chat',
            }])
        assert cfg.load() == before
    assert cfg.get_api_key('Profile') == ('saved-key' if kind == 'api_key' else '')
    assert cfg.get_cookie('Profile') == ('saved-cookie' if kind == 'cookie' else '')
    assert not cfg.get_api_key('Renamed') and not cfg.get_cookie('Renamed')


@pytest.mark.usefixtures('offline_provider_sync')
@pytest.mark.parametrize('kind', ['api_key', 'cookie'])
def test_update_provider_accepts_explicit_new_credential_on_new_origin(kind):
    cfg.add_provider('Profile', 'https://old.example.test/v1',
                     'old-key' if kind == 'api_key' else '', [{'id': 'm', 'label': 'm'}],
                     auth={'kind': kind} if kind == 'cookie' else None,
                     cookie='old-cookie' if kind == 'cookie' else None)
    result = service.dispatch('update_provider', ['Profile', {
        'base_url': 'https://new.example.test/v1', 'api_key': 'new-key' if kind == 'api_key' else '',
        'cookie': 'new-cookie' if kind == 'cookie' else '', 'models_raw': 'm', 'protocol': 'chat',
    }])
    assert result['ok']
    assert cfg.get_provider('Profile')['base_url'] == 'https://new.example.test/v1'
    assert (cfg.get_api_key('Profile') if kind == 'api_key' else cfg.get_cookie('Profile')) == (
        'new-key' if kind == 'api_key' else 'new-cookie')


@pytest.mark.usefixtures('offline_provider_sync')
def test_update_provider_normalizes_origin_and_rejects_oauth_rebinding():
    cfg.add_provider('OAuth', 'https://old.example.test/v1', '', [{'id': 'm', 'label': 'm'}],
                     auth={'kind': 'oauth', 'source': 'codex'})
    data = {'base_url': 'https://OLD.example.test:443/v2', 'api_key': '', 'models_raw': 'm', 'protocol': 'chat'}
    assert service.dispatch('update_provider', ['OAuth', data])['ok']
    with pytest.raises(ValueError, match='OAuth provider origin'):
        service.dispatch('update_provider', ['OAuth', {**data, 'base_url': 'https://other.example.test'}])
    assert cfg.get_provider('OAuth')['base_url'] == data['base_url']


@pytest.mark.usefixtures('offline_provider_sync')
def test_update_provider_requires_new_environment_reference_for_new_origin():
    cfg.add_provider('Env', 'https://old.example.test/v1', '', [{'id': 'm', 'label': 'm'}], env_key='OLD_KEY')
    data = {'base_url': 'https://new.example.test/v1', 'api_key': '', 'models_raw': 'm', 'protocol': 'chat'}
    with pytest.raises(ValueError, match='new API key or a new environment'):
        service.dispatch('update_provider', ['Env', data])
    assert cfg.get_provider('Env')['base_url'] == 'https://old.example.test/v1'
    assert service.dispatch('update_provider', ['Env', {**data, 'env_key': 'NEW_KEY'}])['ok']
    assert cfg.get_provider('Env')['env_key'] == 'NEW_KEY'


@pytest.mark.usefixtures('offline_provider_sync')
def test_update_provider_drops_old_environment_fallback_when_replacing_key():
    cfg.add_provider('Mixed', 'https://old.example.test/v1', 'old-key', [{'id': 'm', 'label': 'm'}],
                     env_key='OLD_KEY')
    assert service.dispatch('update_provider', ['Mixed', {
        'base_url': 'https://new.example.test/v1', 'api_key': 'new-key', 'models_raw': 'm', 'protocol': 'chat',
    }])['ok']
    assert 'env_key' not in cfg.get_provider('Mixed')
    assert cfg.get_api_key('Mixed') == 'new-key'


def test_update_provider_renames_profile_and_moves_key_without_exposing_it(monkeypatch):
    stored = {}
    monkeypatch.setattr(cfg, '_set_key', lambda name, value: stored.__setitem__(name, value))
    monkeypatch.setattr(cfg, '_get_key', lambda name: stored.get(name, ''))
    monkeypatch.setattr(cfg, '_delete_key', lambda name: stored.pop(name, None))
    cfg.add_provider('OldName', 'https://old.example.test/v1', 'rename-secret', [{'id': 'model', 'label': 'Model'}])
    cfg.set_active_model('OldName/model')

    result = service.dispatch('update_provider', ['OldName', {
        'name': 'NewName', 'base_url': 'https://old.example.test/v2', 'api_key': '',
        'models_raw': 'model|Model', 'protocol': 'chat',
    }])

    assert result == {'ok': True, 'name': 'NewName'}
    assert cfg.get_provider('OldName') is None
    assert cfg.get_api_key('OldName') == ''
    assert cfg.get_api_key('NewName') == 'rename-secret'
    assert cfg.get_active_model() == 'NewName/model'
    assert 'rename-secret' not in str(service.dispatch('provider_detail', ['NewName']))


def test_update_provider_rename_rolls_back_when_destination_keyring_fails(monkeypatch):
    stored = {'OldName': 'rename-secret'}

    def set_key(name, value):
        if name == 'OldName' or value != 'rename-secret':
            stored[name] = value

    monkeypatch.setattr(cfg, '_set_key', set_key)
    monkeypatch.setattr(cfg, '_get_key', lambda name: stored.get(name, ''))
    monkeypatch.setattr(cfg, '_delete_key', lambda name: stored.pop(name, None))
    cfg.add_provider('OldName', 'https://old.example.test/v1', 'rename-secret', [{'id': 'model', 'label': 'Model'}])
    before = cfg.load()

    with pytest.raises(RuntimeError, match='keyring'):
        service.dispatch('update_provider', ['OldName', {
            'name': 'NewName', 'base_url': 'https://old.example.test/v2', 'api_key': '',
            'models_raw': 'model|Model', 'protocol': 'chat',
        }])

    assert cfg.load() == before
    assert cfg.get_api_key('OldName') == 'rename-secret'
    assert cfg.get_api_key('NewName') == ''


def test_add_provider_supports_explicit_oauth_source_without_copying_credentials(monkeypatch):
    stored = {}
    monkeypatch.setattr(cfg, '_set_key', lambda name, value: stored.__setitem__(name, value))
    monkeypatch.setattr(cfg, '_get_key', lambda name: stored.get(name, ''))
    monkeypatch.setattr(cfg, '_delete_key', lambda name: stored.pop(name, None))
    data = {
        'name': 'Cloudflare OAuth', 'base_url': 'https://api.cloudflare.test/accounts/demo/ai/v1', 'api_key': '',
        'models_raw': 'model-a|Model A', 'auth': {'kind': 'oauth', 'source': 'cloudflare'},
    }
    result = service.dispatch('add_provider', [data])
    assert result == {'ok': True}
    provider = cfg.get_provider('Cloudflare OAuth')
    assert provider['auth'] == {'kind': 'oauth', 'source': 'cloudflare', 'credential_mode': 'parallax'}
    assert cfg.get_api_key('Cloudflare OAuth') == ''
    assert cfg.get_cookie('Cloudflare OAuth') == ''
    assert stored == {}

    with pytest.raises(ValueError, match='Fonte OAuth desconhecida'):
        service.dispatch('add_provider', [{**data, 'name': 'Unknown OAuth', 'auth': {'kind': 'oauth', 'source': 'unknown'}}])

    api_data = {**data, 'name': 'LocalTest', 'base_url': 'https://api.example.test/v1', 'api_key': 'synthetic-test-key',
                'models_raw': 'fake-model', 'auth': {'kind': 'api_key'}}
    monkeypatch.setattr(cfg, '_set_key', lambda _name, _key: None)
    monkeypatch.setattr(cfg, '_get_key', lambda _name: '')
    with pytest.raises(RuntimeError, match='rolled back'):
        service.dispatch('add_provider', [api_data])
    assert [provider['name'] for provider in cfg.get_providers()] == ['Cloudflare OAuth']


def test_oauth_profiles_are_local_and_list_their_models():
    result = service.dispatch('add_oauth_provider', ['gemini'])
    assert result == {'ok': True, 'name': 'Gemini CLI'}
    state = service.dispatch('state', [])
    assert any(model['value'] == 'Gemini CLI/gemini-2.5-pro' for model in state['models'])
    assert state['providers'][0]['auth_type'] == 'oauth'
    assert state['providers'][0]['auth']['connected'] is False
    assert state['providers'][0]['auth']['credential_mode'] == 'parallax'
    assert cfg.CONFIG_FILE.exists()
    assert 'access_token' not in cfg.CONFIG_FILE.read_text('utf-8')


def test_existing_cli_session_requires_explicit_opt_in_and_can_be_revoked(monkeypatch):
    service.dispatch('add_oauth_provider', ['codex'])
    source = oauth.SOURCES['codex']
    reads = []
    monkeypatch.setattr(source, 'load', lambda: reads.append(True) or None)

    before = service.dispatch('oauth_status', ['Codex / ChatGPT'])
    assert before['auth']['credential_mode'] == 'parallax'
    assert reads == []

    allowed = service.dispatch('oauth_set_credential_mode', ['Codex / ChatGPT', 'cli-consented'])
    assert allowed['ok'] is True
    assert allowed['auth']['credential_mode'] == 'cli-consented'
    assert reads == [True]

    revoked = service.dispatch('oauth_set_credential_mode', ['Codex / ChatGPT', 'parallax'])
    assert revoked['ok'] is True
    assert revoked['auth']['credential_mode'] == 'parallax'
    assert reads == [True]


def test_cli_refresh_writeback_is_a_separate_reversible_consent(monkeypatch):
    service.dispatch('add_oauth_provider', ['codex'])
    monkeypatch.setattr(oauth.SOURCES['codex'], 'load', lambda: None)

    with pytest.raises(ValueError, match='read consent'):
        service.dispatch('oauth_set_cli_refresh_writeback', ['Codex / ChatGPT', True])

    service.dispatch('oauth_set_credential_mode', ['Codex / ChatGPT', 'cli-consented'])
    enabled = service.dispatch('oauth_set_cli_refresh_writeback', ['Codex / ChatGPT', True])
    assert enabled['ok'] is True
    assert enabled['auth']['cli_refresh_writeback_supported'] is True
    assert enabled['auth']['cli_refresh_writeback'] is True
    assert 'access_token' not in json.dumps(enabled)

    revoked = service.dispatch('oauth_set_cli_refresh_writeback', ['Codex / ChatGPT', False])
    assert revoked['ok'] is True
    assert revoked['auth']['cli_refresh_writeback'] is False

    service.dispatch('oauth_set_cli_refresh_writeback', ['Codex / ChatGPT', True])
    service.dispatch('oauth_set_credential_mode', ['Codex / ChatGPT', 'parallax'])
    status = service.dispatch('oauth_status', ['Codex / ChatGPT'])
    assert status['auth']['credential_mode'] == 'parallax'
    assert status['auth']['cli_refresh_writeback'] is False


def test_revoking_cli_consent_deletes_derived_token_from_keyring(monkeypatch):
    vault = {}
    monkeypatch.setattr(cfg, '_set_key', lambda key, value: vault.__setitem__(key, value))
    monkeypatch.setattr(cfg, '_get_key', lambda key: vault.get(key, ''))
    monkeypatch.setattr(cfg, '_delete_key', lambda key: vault.pop(key, None))
    monkeypatch.setattr(oauth.SOURCES['codex'], 'load', lambda: None)
    service.dispatch('add_oauth_provider', ['codex'])
    service.dispatch('oauth_set_credential_mode', ['Codex / ChatGPT', 'cli-consented'])
    oauth.store_provider_token('Codex / ChatGPT', oauth.Token(access_token='synthetic-derived-token'))
    assert 'oauth-session::Codex / ChatGPT' in vault

    result = service.dispatch('oauth_set_credential_mode', ['Codex / ChatGPT', 'parallax'])

    assert result['ok'] is True
    assert result['auth']['credential_mode'] == 'parallax'
    assert 'oauth-session::Codex / ChatGPT' not in vault
    assert result['auth']['connected'] is False


def test_oauth_mode_change_restores_previous_token_if_config_commit_fails(monkeypatch):
    vault = {}
    monkeypatch.setattr(cfg, '_set_key', lambda key, value: vault.__setitem__(key, value))
    monkeypatch.setattr(cfg, '_get_key', lambda key: vault.get(key, ''))
    monkeypatch.setattr(cfg, '_delete_key', lambda key: vault.pop(key, None))
    service.dispatch('add_oauth_provider', ['codex'])
    token = oauth.Token(access_token='synthetic-parallax-token', refresh_token='synthetic-refresh')
    oauth.store_provider_token('Codex / ChatGPT', token)
    original_save = cfg.save
    monkeypatch.setattr(cfg, 'save', lambda _data: (_ for _ in ()).throw(OSError('synthetic config failure')))

    with pytest.raises(OSError, match='synthetic config failure'):
        service.dispatch('oauth_set_credential_mode', ['Codex / ChatGPT', 'cli-consented'])

    monkeypatch.setattr(cfg, 'save', original_save)
    assert cfg.get_provider('Codex / ChatGPT')['auth']['credential_mode'] == 'parallax'
    assert oauth._read_keyring_token('Codex / ChatGPT') == token


def test_oauth_credential_mode_rejects_unknown_provider_or_mode():
    assert service.dispatch('oauth_set_credential_mode', ['missing', 'cli-consented']) == {
        'ok': False, 'error': 'Provedor OAuth não encontrado',
    }
    with pytest.raises(ValueError, match='unsupported OAuth credential mode'):
        service.dispatch('oauth_set_credential_mode', ['Codex / ChatGPT', 'automatic'])


def test_oauth_cli_refresh_writeback_rejects_bad_arguments():
    assert service.dispatch('oauth_set_cli_refresh_writeback', ['missing', True]) == {
        'ok': False, 'error': 'Provedor OAuth não encontrado',
    }
    with pytest.raises(ValueError, match='boolean consent'):
        service.dispatch('oauth_set_cli_refresh_writeback', ['Codex / ChatGPT', 'true'])


def test_oauth_begin_and_cancel_use_allowlisted_provider(monkeypatch):
    service.dispatch('add_oauth_provider', ['codex'])
    calls = []
    monkeypatch.setattr(oauth_login, 'begin', lambda _provider: {
        'url': 'https://auth.openai.com/oauth/authorize?state=test',
        'state': 'test-state', 'source': 'codex', 'redirect_uri': 'http://127.0.0.1:0/callback',
    })
    monkeypatch.setattr(oauth_login, 'cancel', lambda state: calls.append(state))
    result = service.dispatch('oauth_begin', ['Codex / ChatGPT'])
    assert result['ok'] is True
    assert result['state'] == 'test-state'
    assert service.dispatch('oauth_cancel', ['test-state']) == {'ok': True}
    assert calls == ['test-state']
    with pytest.raises(ValueError, match='perfil'):
        service.dispatch('add_oauth_provider', ['cloudflare'])


def test_oauth_refresh_returns_only_non_secret_session_state(monkeypatch):
    service.dispatch('add_oauth_provider', ['codex'])
    calls = []
    monkeypatch.setattr(oauth, 'resolve', lambda provider, *, force_refresh=False: (
        calls.append((provider['name'], force_refresh)) or oauth.ResolvedAuth(
            headers={'Authorization': 'Bearer synthetic-secret-token'},
            base_url='https://chatgpt.com/backend-api/codex', protocol='responses',
            source='codex', account_id='account-fixture')))

    result = service.dispatch('oauth_refresh', ['Codex / ChatGPT'])

    assert result == {
        'ok': True, 'renewed': True, 'source': 'codex', 'protocol': 'responses',
        'account_id': 'account-fixture', 'message': 'Sessão renovada.',
    }
    assert calls == [('Codex / ChatGPT', True)]
    assert 'synthetic-secret-token' not in json.dumps(result)


def test_oauth_refresh_requests_browser_login_when_credentials_are_missing(monkeypatch):
    service.dispatch('add_oauth_provider', ['codex'])
    monkeypatch.setattr(oauth, 'resolve', lambda *_args, **_kwargs:
                        (_ for _ in ()).throw(oauth.MissingCredentials('Codex', 'codex', 'login required')))

    result = service.dispatch('oauth_refresh', ['Codex / ChatGPT'])

    assert result == {'ok': True, 'needs_login': True, 'source': 'codex'}
    assert 'login required' not in json.dumps(result)


def test_oauth_refresh_rejects_non_oauth_profiles_and_invalid_arguments(monkeypatch):
    monkeypatch.setattr(cfg, 'get_provider', lambda _name: {
        'name': 'API', 'auth': {'kind': 'api_key'}, 'api_key': 'not-returned',
    })
    assert service.dispatch('oauth_refresh', ['API']) == {
        'ok': False, 'error': 'Provedor OAuth não encontrado',
    }
    with pytest.raises(ValueError, match='provider name'):
        service.dispatch('oauth_refresh', [])


def test_oauth_login_never_binds_a_non_loopback_callback():
    provider = {
        'name': 'Unsafe callback',
        'auth': {'kind': 'oauth', 'source': 'codex', 'redirect_uri': 'http://0.0.0.0:1455/callback'},
    }
    before = set(oauth_login._PENDING)
    with pytest.raises(ValueError, match='localhost'):
        oauth_login.begin(provider)
    assert set(oauth_login._PENDING) == before


def test_oauth_callback_error_requires_matching_state_and_sanitizes_provider_error():
    state = 'only-the-authorized-state'
    server = ThreadingHTTPServer(('127.0.0.1', 0), oauth_login._make_handler('/callback'))
    thread = Thread(target=server.serve_forever, daemon=True)
    with oauth_login._LOCK:
        oauth_login._PENDING[state] = oauth_login.PendingLogin('Codex', 'codex', 'verifier',
                                                               f'http://127.0.0.1:{server.server_port}/callback', time.time())
        oauth_login._SERVERS[state] = server
    thread.start()
    try:
        base = f'http://127.0.0.1:{server.server_port}/callback'
        forged = httpx.get(base, params={'error': 'sensitive-provider-detail', 'state': 'attacker-state'}, trust_env=False)
        assert forged.status_code == 400
        assert 'sensitive-provider-detail' not in forged.text
        assert state in oauth_login._PENDING
        assert oauth_login._SERVERS.get(state) is server

        denied = httpx.get(base, params={'error': 'sensitive-provider-detail', 'state': state}, trust_env=False)
        assert denied.status_code == 400
        assert 'Login cancelado pelo provedor.' in denied.text
        assert 'sensitive-provider-detail' not in denied.text
        assert state not in oauth_login._PENDING
        thread.join(timeout=2)
        assert not thread.is_alive()
    finally:
        oauth_login.cancel(state)
        if thread.is_alive():
            server.shutdown()
            thread.join(timeout=2)
        server.server_close()


def test_oauth_expiry_prune_closes_callback_listener(monkeypatch):
    closed = Event()

    class FakeServer:
        def shutdown(self):
            return None

        def server_close(self):
            closed.set()

    state = 'expired-state'
    with oauth_login._LOCK:
        oauth_login._PENDING[state] = oauth_login.PendingLogin('Expired', 'codex', 'verifier',
                                                               'http://localhost:1234/callback', 1)
        oauth_login._SERVERS[state] = FakeServer()
    monkeypatch.setattr(oauth_login.time, 'time', lambda: 1 + oauth_login.PENDING_TTL_SECONDS + 1)
    oauth_login._prune()
    assert state not in oauth_login._PENDING
    assert state not in oauth_login._SERVERS
    assert closed.wait(timeout=2)


def test_oauth_completion_cancels_when_profile_was_removed():
    state = 'removed-profile-state'
    with oauth_login._LOCK:
        oauth_login._PENDING[state] = oauth_login.PendingLogin('Removed profile', 'codex', 'verifier',
                                                               'http://localhost:1234/callback', time.time())
    with pytest.raises(ValueError, match='perfil OAuth foi removido'):
        oauth_login.complete(state, 'synthetic-code')
    assert state not in oauth_login._PENDING


def test_oauth_completion_rejects_expired_pending_state(monkeypatch):
    service.dispatch('add_oauth_provider', ['codex'])
    state = 'expired-before-completion'
    with oauth_login._LOCK:
        oauth_login._PENDING[state] = oauth_login.PendingLogin('Codex / ChatGPT', 'codex', 'verifier',
                                                               'http://localhost:1234/callback', 1)
    monkeypatch.setattr(oauth_login.time, 'time', lambda: 1 + oauth_login.PENDING_TTL_SECONDS + 2)
    with pytest.raises(ValueError, match='Login expirado'):
        oauth_login.complete(state, 'synthetic-code')
    assert state not in oauth_login._PENDING


def test_oauth_browser_login_stores_in_parallax_keyring_without_mutating_cli_file(monkeypatch):
    service.dispatch('add_oauth_provider', ['codex'])
    state = 'parallax-keyring-login-state'
    with oauth_login._LOCK:
        oauth_login._PENDING[state] = oauth_login.PendingLogin('Codex / ChatGPT', 'codex', 'verifier',
                                                               'http://localhost:1234/callback', time.time())
    token = oauth.Token(access_token='synthetic-access-token', refresh_token='synthetic-refresh-token')
    stored = []
    monkeypatch.setattr(oauth, 'exchange_code', lambda *_args, **_kwargs: token)
    monkeypatch.setattr(oauth, 'store_provider_token', lambda name, value: stored.append((name, value)))
    monkeypatch.setattr(oauth.SOURCES['codex'], 'save', lambda *_args: pytest.fail('CLI credential file must not be changed'))

    assert oauth_login.complete(state, 'synthetic-code') == token
    assert stored == [('Codex / ChatGPT', token)]
    assert cfg.get_provider('Codex / ChatGPT')['auth']['credential_mode'] == 'parallax'


def test_oauth_provider_removal_cancels_pending_callback():
    service.dispatch('add_oauth_provider', ['codex'])
    state = 'pending-removal-state'
    with oauth_login._LOCK:
        oauth_login._PENDING[state] = oauth_login.PendingLogin('Codex / ChatGPT', 'codex', 'verifier',
                                                               'http://localhost:1234/callback', time.time())
    assert service.dispatch('remove_provider', ['Codex / ChatGPT']) == {'ok': True}
    assert state not in oauth_login._PENDING
    assert cfg.get_providers() == []


def test_oauth_cancellation_during_exchange_prevents_token_persistence(monkeypatch):
    service.dispatch('add_oauth_provider', ['codex'])
    state = 'processing-removal-state'
    with oauth_login._LOCK:
        oauth_login._PENDING[state] = oauth_login.PendingLogin('Codex / ChatGPT', 'codex', 'verifier',
                                                               'http://localhost:1234/callback', time.time())
    exchange_started = Event()
    resume_exchange = Event()
    saved = []
    errors = []
    source = oauth.SOURCES['codex']
    monkeypatch.setattr(oauth, 'store_provider_token', lambda _name, token: saved.append(token))

    def fake_exchange(*_args, **_kwargs):
        exchange_started.set()
        assert resume_exchange.wait(timeout=3)
        return oauth.Token(access_token='synthetic-access-token')

    monkeypatch.setattr(oauth, 'exchange_code', fake_exchange)
    worker = Thread(target=lambda: _capture_oauth_error(state, errors))
    worker.start()
    assert exchange_started.wait(timeout=2)
    oauth_login.cancel_provider('Codex / ChatGPT')
    resume_exchange.set()
    worker.join(timeout=3)
    assert not worker.is_alive()
    assert errors and 'cancelado' in str(errors[0]).lower()
    assert saved == []
    assert state not in oauth_login._PROCESSING
    assert state not in oauth_login._CANCELED


def test_oauth_cancel_is_serialized_with_credential_commit(monkeypatch):
    service.dispatch('add_oauth_provider', ['codex'])
    state = 'commit-race-state'
    with oauth_login._LOCK:
        oauth_login._PENDING[state] = oauth_login.PendingLogin('Codex / ChatGPT', 'codex', 'verifier',
                                                               'http://localhost:1234/callback', time.time())
    save_started = Event()
    allow_save = Event()
    cancel_started = Event()
    cancel_finished = Event()
    saved = []
    errors = []
    source = oauth.SOURCES['codex']

    def fake_save(token):
        save_started.set()
        assert allow_save.wait(timeout=30)
        saved.append(token)

    monkeypatch.setattr(oauth, 'store_provider_token', lambda _name, token: fake_save(token))
    monkeypatch.setattr(oauth, 'exchange_code', lambda *_args, **_kwargs:
                        oauth.Token(access_token='synthetic-access-token'))
    worker = Thread(target=lambda: _capture_oauth_error(state, errors))
    worker.start()
    assert save_started.wait(timeout=15)

    def cancel_login():
        cancel_started.set()
        oauth_login.cancel_provider('Codex / ChatGPT')
        cancel_finished.set()

    canceller = Thread(target=cancel_login)
    canceller.start()
    assert cancel_started.wait(timeout=15)
    assert not cancel_finished.wait(timeout=0.05)
    allow_save.set()
    worker.join(timeout=15)
    canceller.join(timeout=15)
    assert not worker.is_alive()
    assert not canceller.is_alive()
    assert errors == []
    assert len(saved) == 1
    assert cancel_finished.is_set()
    assert state not in oauth_login._PROCESSING
    assert state not in oauth_login._CANCELED


def test_oauth_exchange_can_defer_persisting_until_profile_is_revalidated(monkeypatch):
    source = oauth.SOURCES['codex']
    saved = []
    monkeypatch.setattr(source, 'save', lambda token: saved.append(token))

    class Response:
        status_code = 200

        @staticmethod
        def json():
            return {'access_token': 'synthetic-access-token', 'expires_in': 1200}

    monkeypatch.setattr(oauth.httpx, 'post', lambda *_args, **_kwargs: Response())
    token = oauth.exchange_code(source, code='synthetic-code', verifier='synthetic-verifier',
                                redirect_uri='http://localhost/callback', persist=False)
    assert token.access_token == 'synthetic-access-token'
    assert saved == []


def test_oauth_exchange_error_does_not_include_provider_response_body(monkeypatch):
    source = oauth.SOURCES['codex']

    class Response:
        status_code = 400
        text = 'synthetic-secret-response-body'

    monkeypatch.setattr(oauth.httpx, 'post', lambda *_args, **_kwargs: Response())
    with pytest.raises(ValueError) as exc:
        oauth.exchange_code(source, code='synthetic-code', verifier='synthetic-verifier',
                            redirect_uri='http://localhost/callback')
    assert 'synthetic-secret-response-body' not in str(exc.value)


def _capture_oauth_error(state, errors):
    try:
        oauth_login.complete(state, 'synthetic-code')
    except Exception as exc:
        errors.append(exc)


def test_dispatch_does_not_expose_dynamic_or_external_operations():
    for method in ('__class__', 'connect_target', 'get_oauth_login_url'):
        with pytest.raises(ValueError, match='unsupported'):
            service.dispatch(method, [])


def test_jsonl_channel_returns_bounded_errors_and_keeps_serving():
    payload = b'\n'.join([
        json.dumps({'id': 1, 'method': 'ping', 'args': []}).encode(),
        json.dumps({'id': 2, 'method': 'remove_provider', 'args': ['missing']}).encode(),
        json.dumps({'id': 3, 'method': '__class__', 'args': []}).encode(),
    ]) + b'\n'
    output = io.BytesIO()
    assert service.serve(io.BytesIO(payload), output) == 0
    rows = [json.loads(line) for line in output.getvalue().splitlines()]
    assert rows[0] == {'id': 1, 'ok': True, 'result': {'ok': True, 'service': 'parallax-provider-bridge'}}
    assert rows[1] == {'id': 2, 'ok': True, 'result': {'ok': True}}
    assert rows[2]['id'] == 3
    assert rows[2]['ok'] is False
    assert len(rows[2]['error']['message']) <= 500


def test_rejects_oversized_jsonl_request_without_traceback():
    output = io.BytesIO()
    service.serve(io.BytesIO(b' ' * (service.MAX_REQUEST_BYTES + 1) + b'\n'), output)
    response = json.loads(output.getvalue())
    assert response['ok'] is False
    assert response['error']['message'] == 'request exceeds the size limit'


def test_local_proxy_requires_private_token_and_routes_to_local_fake_provider(monkeypatch):
    received = {}

    class FakeProvider(BaseHTTPRequestHandler):
        def do_POST(self):
            received['authorization'] = self.headers.get('Authorization')
            received['body'] = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
            body = json.dumps({
                'id': 'local-test',
                'choices': [{'index': 0, 'message': {'role': 'assistant', 'content': 'local-ok'}, 'finish_reason': 'stop'}],
            }).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *_args):
            return

    upstream = ThreadingHTTPServer(('127.0.0.1', 0), FakeProvider)
    thread = Thread(target=upstream.serve_forever, daemon=True)
    thread.start()
    provider = {
        'name': 'LocalTest',
        'base_url': f'http://127.0.0.1:{upstream.server_port}/v1',
        'api_key': 'upstream-test-key',
        'models': [{'id': 'fake-model', 'label': 'Fake model'}],
        'auth': {'kind': 'api_key'},
        'protocol': 'chat',
    }
    monkeypatch.setattr(cfg, 'get_providers', lambda: [provider])
    monkeypatch.setattr(cfg, 'get_provider_for_model', lambda model: provider if model == 'LocalTest/fake-model' else None)
    monkeypatch.setattr(cfg, 'get_model_id', lambda _model: 'fake-model')
    monkeypatch.setattr(eventlog, 'append', lambda _event: None)
    monkeypatch.setattr(proxy, '_LOCAL_AUTH_TOKEN', 'parallax-private-token')

    try:
        client = proxy.app.test_client()
        assert client.get('/health').status_code == 200
        denied = client.post('/v1/chat/completions', json={'model': 'LocalTest/fake-model', 'messages': []})
        assert denied.status_code == 401
        response = client.post(
            '/v1/chat/completions',
            headers={'Authorization': 'Bearer parallax-private-token'},
            json={'model': 'LocalTest/fake-model', 'messages': [{'role': 'user', 'content': 'local only'}]},
        )
        assert response.status_code == 200
        assert response.json['choices'][0]['message']['content'] == 'local-ok'
        assert received['authorization'] == 'Bearer upstream-test-key'
        assert received['body']['model'] == 'fake-model'
    finally:
        upstream.shutdown()
        upstream.server_close()
        thread.join(timeout=2)


def test_oauth_model_is_listed_and_proxy_uses_resolved_bearer_token(monkeypatch):
    received = {}

    class FakeProvider(BaseHTTPRequestHandler):
        def do_POST(self):
            received['authorization'] = self.headers.get('Authorization')
            received['body'] = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
            body = json.dumps({'id': 'oauth-local', 'choices': [{'index': 0, 'message': {'role': 'assistant', 'content': 'oauth-local-ok'}, 'finish_reason': 'stop'}]}).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *_args):
            return

    upstream = ThreadingHTTPServer(('127.0.0.1', 0), FakeProvider)
    thread = Thread(target=upstream.serve_forever, daemon=True)
    thread.start()
    provider = {
        'name': 'OAuthTest', 'base_url': 'https://provider.invalid/v1', 'api_key': '',
        'models': [{'id': 'oauth-model', 'label': 'OAuth model'}],
        'auth': {'kind': 'oauth', 'source': 'codex'}, 'protocol': 'chat',
    }
    monkeypatch.setattr(cfg, 'get_providers', lambda: [provider])
    monkeypatch.setattr(cfg, 'get_provider_for_model', lambda model: provider if model == 'OAuthTest/oauth-model' else None)
    monkeypatch.setattr(cfg, 'get_model_id', lambda _model: 'oauth-model')
    monkeypatch.setattr(eventlog, 'append', lambda _event: None)
    monkeypatch.setattr(proxy, '_LOCAL_AUTH_TOKEN', 'parallax-private-token')
    monkeypatch.setattr(oauth, 'resolve', lambda *_args, **_kwargs: oauth.ResolvedAuth(
        headers={'Authorization': 'Bearer synthetic-oauth-token'},
        base_url=f'http://127.0.0.1:{upstream.server_port}/v1', protocol='chat', source='codex',
    ))

    try:
        client = proxy.app.test_client()
        response = client.post('/v1/chat/completions', headers={'Authorization': 'Bearer parallax-private-token'},
                               json={'model': 'OAuthTest/oauth-model', 'messages': [{'role': 'user', 'content': 'local'}]})
        assert response.status_code == 200
        assert response.json['choices'][0]['message']['content'] == 'oauth-local-ok'
        assert received['authorization'] == 'Bearer synthetic-oauth-token'
        assert received['body']['model'] == 'oauth-model'
    finally:
        upstream.shutdown()
        upstream.server_close()
        thread.join(timeout=2)
