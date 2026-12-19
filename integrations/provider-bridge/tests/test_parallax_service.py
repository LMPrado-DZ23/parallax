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


def test_desktop_target_status_is_read_only_and_whitelisted(monkeypatch):
    calls = []

    def state(target_id):
        calls.append(target_id)
        return {
            'id': target_id, 'name': 'Local target', 'desc': 'Desktop', 'installed': True,
            'profile_found': True, 'connected': False, 'port': None, 'private_path': 'must-not-escape',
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
    assert not cfg.CONFIG_FILE.exists()


def test_desktop_target_connect_requires_saved_provider_and_model(monkeypatch):
    called = []
    monkeypatch.setattr(cfg, 'get_providers', lambda: [{'name': 'local'}])
    monkeypatch.setattr(cfg, 'all_picker_models', lambda: [{'value': 'local/model'}])
    monkeypatch.setattr(bridge_mod, '_target_state', lambda _target: {'installed': True})
    monkeypatch.setattr(bridge_mod.Bridge, 'connect_target', lambda _self, target: called.append(target) or {'ok': True, 'port': 23456})
    assert service.dispatch('desktop_target_connect', ['codex']) == {'ok': True, 'port': 23456}
    assert called == ['codex']

    monkeypatch.setattr(cfg, 'all_picker_models', lambda: [])
    assert service.dispatch('desktop_target_connect', ['claude_code'])['ok'] is False
    assert called == ['codex']
    with pytest.raises(ValueError, match='not allowed'):
        service.dispatch('desktop_target_connect', ['arbitrary'])

    monkeypatch.setattr(bridge_mod, '_target_state', lambda _target: {'installed': False})
    assert service.dispatch('desktop_target_connect', ['codex'])['ok'] is False
    assert called == ['codex']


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


def test_add_provider_rejects_oauth_and_rolls_back_keyring_failure(monkeypatch):
    data = {
        'name': 'LocalTest', 'base_url': 'https://api.example.test/v1', 'api_key': 'synthetic-test-key',
        'models_raw': 'fake-model', 'auth': {'kind': 'oauth'},
    }
    with pytest.raises(ValueError, match='only explicit API-key'):
        service.dispatch('add_provider', [data])

    monkeypatch.setattr(cfg, '_set_key', lambda _name, _key: None)
    monkeypatch.setattr(cfg, '_get_key', lambda _name: '')
    with pytest.raises(RuntimeError, match='rolled back'):
        service.dispatch('add_provider', [{**data, 'auth': {'kind': 'api_key'}}])
    assert cfg.get_providers() == []


def test_oauth_profiles_are_local_and_list_their_models():
    result = service.dispatch('add_oauth_provider', ['gemini'])
    assert result == {'ok': True, 'name': 'Gemini CLI'}
    state = service.dispatch('state', [])
    assert any(model['value'] == 'Gemini CLI/gemini-2.5-pro' for model in state['models'])
    assert state['providers'][0]['auth_type'] == 'oauth'
    assert state['providers'][0]['auth']['connected'] is False
    assert cfg.CONFIG_FILE.exists()
    assert 'access_token' not in cfg.CONFIG_FILE.read_text('utf-8')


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
    monkeypatch.setattr(source, 'save', lambda token: saved.append(token))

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
        assert allow_save.wait(timeout=3)
        saved.append(token)

    monkeypatch.setattr(source, 'save', fake_save)
    monkeypatch.setattr(oauth, 'exchange_code', lambda *_args, **_kwargs:
                        oauth.Token(access_token='synthetic-access-token'))
    worker = Thread(target=lambda: _capture_oauth_error(state, errors))
    worker.start()
    assert save_started.wait(timeout=2)

    def cancel_login():
        cancel_started.set()
        oauth_login.cancel_provider('Codex / ChatGPT')
        cancel_finished.set()

    canceller = Thread(target=cancel_login)
    canceller.start()
    assert cancel_started.wait(timeout=2)
    assert not cancel_finished.wait(timeout=0.05)
    allow_save.set()
    worker.join(timeout=3)
    canceller.join(timeout=3)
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
    for method in ('__class__', 'test_provider', 'fetch_models', 'connect_target', 'get_oauth_login_url'):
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
