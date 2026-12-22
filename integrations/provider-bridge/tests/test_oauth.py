"""OAuth credential sources + PKCE tests (no real secrets, fixtures only)."""
import base64
import json
import os
import stat
import threading
import time

import httpx
import pytest

from ai_bridge import oauth


def _jwt(exp: float, extra: dict | None = None) -> str:
    payload = {'exp': int(exp), 'sub': 'test'}
    if extra:
        payload.update(extra)
    body = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode().rstrip('=')
    return f'eyJhbGciOiJub25lIn0.{body}.sig'


@pytest.fixture(autouse=True)
def _clear_cache():
    oauth._CACHE.clear()
    yield
    oauth._CACHE.clear()


@pytest.fixture
def codex_home(tmp_path, monkeypatch):
    monkeypatch.setenv('CODEX_HOME', str(tmp_path))
    return tmp_path


def _write_codex_auth(home, access, refresh='rt-old', account='acc-123'):
    (home / 'auth.json').write_text(json.dumps({
        'auth_mode': 'chatgpt',
        'tokens': {
            'access_token': access,
            'refresh_token': refresh,
            'id_token': 'idt',
            'account_id': account,
        },
        'last_refresh': '2026-01-01T00:00:00Z',
    }), 'utf-8')


def _codex_provider(name='Codex'):
    return {
        'name': name,
        'base_url': '',
        'api_key': '',
        'auth': {'kind': 'oauth', 'source': 'codex', 'credential_mode': 'cli-consented'},
        'models': [{'id': 'gpt-6-luna', 'label': 'GPT-6 Luna'}],
    }


def test_codex_source_loads_cli_session(codex_home):
    _write_codex_auth(codex_home, _jwt(time.time() + 3600))

    auth = oauth.resolve(_codex_provider())

    assert auth.protocol == 'responses'
    assert auth.base_url == 'https://chatgpt.com/backend-api/codex'
    assert auth.source == 'codex'
    assert auth.headers['Authorization'].startswith('Bearer ')
    assert auth.headers['chatgpt-account-id'] == 'acc-123'
    assert auth.headers['originator'] == 'codex_cli_rs'


def test_expired_codex_token_refreshes_without_writing_to_cli_credentials(codex_home, monkeypatch):
    _write_codex_auth(codex_home, _jwt(time.time() - 60), refresh='rt-old')
    calls = {}
    saved_tokens = []
    monkeypatch.setattr(oauth, 'store_provider_token', lambda name, token: saved_tokens.append((name, token)))

    def fake_post(url, json=None, timeout=None, headers=None):
        calls['url'] = url
        calls['body'] = json
        return httpx.Response(200, json={
            'access_token': _jwt(time.time() + 3600),
            'refresh_token': 'rt-new',
            'expires_in': 3600,
            'id_token': 'idt-new',
        })

    monkeypatch.setattr(oauth.httpx, 'post', fake_post)

    auth = oauth.resolve(_codex_provider())

    assert calls['url'] == 'https://auth.openai.com/oauth/token'
    assert calls['body']['grant_type'] == 'refresh_token'
    assert calls['body']['refresh_token'] == 'rt-old'
    assert calls['body']['client_id'] == oauth.CodexSource.client_id
    original = json.loads((codex_home / 'auth.json').read_text('utf-8'))
    assert original['tokens']['refresh_token'] == 'rt-old'
    assert saved_tokens[0][0] == 'Codex'
    assert saved_tokens[0][1].refresh_token == 'rt-new'


def test_expired_codex_token_writes_back_only_after_separate_consent(codex_home, monkeypatch):
    _write_codex_auth(codex_home, _jwt(time.time() - 60), refresh='rt-old')
    monkeypatch.setattr(oauth, 'store_provider_token', lambda *_args: None)

    def fake_post(url, json=None, timeout=None, headers=None):
        return httpx.Response(200, json={
            'access_token': _jwt(time.time() + 3600),
            'refresh_token': 'rt-rotated',
            'expires_in': 3600,
            'id_token': 'id-rotated',
        })

    monkeypatch.setattr(oauth.httpx, 'post', fake_post)
    provider = _codex_provider()
    provider['auth']['cli_refresh_writeback'] = True

    auth = oauth.resolve(provider)

    saved = json.loads((codex_home / 'auth.json').read_text('utf-8'))
    assert saved['tokens']['refresh_token'] == 'rt-rotated'
    assert auth.headers['Authorization'].startswith('Bearer ')


@pytest.mark.parametrize('contents', [
    '{not-json',
    '[]',
    '{"auth_mode":"api_key","tokens":{"access_token":"keep-this"}}',
    '{"auth_mode":"chatgpt","tokens":{}}',
])
def test_codex_writeback_refuses_invalid_or_unrelated_file_without_overwriting(codex_home, contents):
    path = codex_home / 'auth.json'
    original = contents.encode('utf-8')
    path.write_bytes(original)

    with pytest.raises((ValueError, TypeError), match='write-back refused'):
        oauth.CodexSource().save(oauth.Token('rotated-access', 'rotated-refresh'))

    assert path.read_bytes() == original


def test_codex_writeback_refuses_missing_file_without_creating_it(codex_home):
    path = codex_home / 'auth.json'

    with pytest.raises((ValueError, TypeError), match='write-back refused'):
        oauth.CodexSource().save(oauth.Token('rotated-access', 'rotated-refresh'))

    assert not path.exists()


@pytest.mark.parametrize('contents', [
    '{not-json',
    '{"claudeAiOauth":null,"accessToken":"keep-this"}',
])
def test_claude_writeback_refuses_invalid_file_without_overwriting(tmp_path, monkeypatch, contents):
    path = tmp_path / 'claude-credentials.json'
    original = contents.encode('utf-8')
    path.write_bytes(original)
    monkeypatch.setenv('AI_BRIDGE_CLAUDE_CREDENTIALS', str(path))

    with pytest.raises((ValueError, TypeError), match='write-back refused'):
        oauth.ClaudeSource().save(oauth.Token('rotated-access', 'rotated-refresh'))

    assert path.read_bytes() == original


def test_claude_writeback_preserves_supported_cli_document(tmp_path, monkeypatch):
    path = tmp_path / 'claude-credentials.json'
    path.write_text(json.dumps({'other': {'kept': True}, 'claudeAiOauth': {
        'accessToken': 'old-access', 'refreshToken': 'old-refresh', 'subscriptionType': 'pro',
    }}), 'utf-8')
    monkeypatch.setenv('AI_BRIDGE_CLAUDE_CREDENTIALS', str(path))

    oauth.ClaudeSource().save(oauth.Token('rotated-access', 'rotated-refresh', expires_at=1234))

    saved = json.loads(path.read_text('utf-8'))
    assert saved['other'] == {'kept': True}
    assert saved['claudeAiOauth'] == {
        'accessToken': 'rotated-access', 'refreshToken': 'rotated-refresh',
        'subscriptionType': 'pro', 'expiresAt': 1234000,
    }


def test_claude_writeback_preserves_supported_root_format(tmp_path, monkeypatch):
    path = tmp_path / 'claude-credentials.json'
    path.write_text(json.dumps({'accessToken': 'old-access', 'refreshToken': 'old-refresh',
                                'subscriptionType': 'pro'}), 'utf-8')
    monkeypatch.setenv('AI_BRIDGE_CLAUDE_CREDENTIALS', str(path))

    oauth.ClaudeSource().save(oauth.Token('rotated-access', 'rotated-refresh', expires_at=1234))

    saved = json.loads(path.read_text('utf-8'))
    assert 'claudeAiOauth' not in saved
    assert saved == {'accessToken': 'rotated-access', 'refreshToken': 'rotated-refresh',
                     'subscriptionType': 'pro', 'expiresAt': 1234000}


def test_atomic_write_replaces_document_and_leaves_no_temporary_file(tmp_path):
    path = tmp_path / 'auth.json'
    path.write_text('{"old":true}', 'utf-8')

    oauth._atomic_write(path, {'new': True})

    assert json.loads(path.read_text('utf-8')) == {'new': True}
    assert list(tmp_path.glob('.auth.json.*.ai-bridge.tmp')) == []


def test_atomic_write_failure_preserves_original_and_cleans_temporary_file(tmp_path, monkeypatch):
    path = tmp_path / 'auth.json'
    original = b'{"old":true}'
    path.write_bytes(original)

    def fail_replace(_source, _destination):
        raise OSError('synthetic replace failure')

    monkeypatch.setattr(oauth.os, 'replace', fail_replace)
    with pytest.raises(OSError, match='synthetic replace failure'):
        oauth._atomic_write(path, {'new': True})

    assert path.read_bytes() == original
    assert list(tmp_path.glob('.auth.json.*.ai-bridge.tmp')) == []


def test_atomic_write_refuses_stale_snapshot_without_overwriting_newer_data(tmp_path):
    path = tmp_path / 'auth.json'
    path.write_text('{"old":true}', 'utf-8')
    data, target, original_content, identity = oauth._load_existing_cli_document(path)
    path.write_text('{"newer":true}', 'utf-8')
    data['rotated'] = True

    with pytest.raises(ValueError, match='changed during refresh'):
        oauth._atomic_write(target, data, expected_content=original_content, expected_identity=identity)

    assert json.loads(path.read_text('utf-8')) == {'newer': True}
    assert list(tmp_path.glob('.auth.json.*.ai-bridge.tmp')) == []


@pytest.mark.skipif(os.name != 'posix', reason='symlink behavior is not exercised on this Windows host')
def test_atomic_write_preserves_symlink_and_updates_its_target(tmp_path):
    target = tmp_path / 'real-auth.json'
    link = tmp_path / 'auth.json'
    target.write_text('{"old":true}', 'utf-8')
    link.symlink_to(target)

    oauth._atomic_write(link, {'updated': True})

    assert link.is_symlink()
    assert json.loads(target.read_text('utf-8')) == {'updated': True}


@pytest.mark.skipif(os.name != 'posix', reason='POSIX mode bits are not a Windows ACL check')
def test_atomic_write_uses_private_new_file_mode_and_preserves_existing_mode(tmp_path):
    path = tmp_path / 'auth.json'
    oauth._atomic_write(path, {'new': True})
    assert stat.S_IMODE(path.stat().st_mode) == 0o600

    path.chmod(0o640)
    oauth._atomic_write(path, {'updated': True})
    assert stat.S_IMODE(path.stat().st_mode) == 0o640


@pytest.mark.parametrize('contents', ['{not-json', '[]', '{"other":"value"}'])
def test_gemini_writeback_refuses_invalid_or_unrelated_file_without_overwriting(tmp_path, monkeypatch, contents):
    path = tmp_path / 'gemini-oauth.json'
    original = contents.encode('utf-8')
    path.write_bytes(original)
    monkeypatch.setenv('AI_BRIDGE_GEMINI_CREDENTIALS', str(path))

    with pytest.raises((ValueError, TypeError), match='write-back refused'):
        oauth.GeminiSource().save(oauth.Token('rotated-access', 'rotated-refresh'))

    assert path.read_bytes() == original


def test_gemini_writeback_preserves_supported_cli_document(tmp_path, monkeypatch):
    path = tmp_path / 'gemini-oauth.json'
    path.write_text(json.dumps({'access_token': 'old-access', 'refresh_token': 'old-refresh',
                                'expiry_date': 1234, 'other': 'keep'}), 'utf-8')
    monkeypatch.setenv('AI_BRIDGE_GEMINI_CREDENTIALS', str(path))

    oauth.GeminiSource().save(oauth.Token('rotated-access', 'rotated-refresh', expires_at=2345))

    saved = json.loads(path.read_text('utf-8'))
    assert saved == {'access_token': 'rotated-access', 'refresh_token': 'rotated-refresh',
                     'expiry_date': 2345000, 'other': 'keep'}


def test_cli_refresh_writeback_consent_is_separate_and_source_limited(monkeypatch):
    from ai_bridge import config

    changes = []
    monkeypatch.setattr(config, 'set_oauth_auth', lambda name, auth: changes.append((name, dict(auth))))
    codex = _codex_provider()

    with pytest.raises(ValueError, match='read consent'):
        oauth.set_cli_refresh_writeback({**codex, 'auth': {'kind': 'oauth', 'source': 'codex'}}, True)
    unsupported = {**codex, 'name': 'gcloud', 'auth': {
        'kind': 'oauth', 'source': 'gcloud', 'credential_mode': 'cli-consented',
    }}
    with pytest.raises(ValueError, match='does not support'):
        oauth.set_cli_refresh_writeback(unsupported, True)

    oauth.set_cli_refresh_writeback(codex, True)
    assert changes[-1][0] == 'Codex'
    assert changes[-1][1]['cli_refresh_writeback'] is True
    oauth.set_cli_refresh_writeback(codex, False)
    assert changes[-1][1]['cli_refresh_writeback'] is False
    with pytest.raises(ValueError, match='boolean'):
        oauth.set_cli_refresh_writeback(codex, 1)


def test_cli_refresh_writeback_failure_keeps_parallax_token_and_reports_nonsecret_status(
        codex_home, monkeypatch, caplog):
    _write_codex_auth(codex_home, _jwt(time.time() - 60), refresh='rt-old')
    monkeypatch.setattr(oauth, 'store_provider_token', lambda *_args: None)
    source = oauth.SOURCES['codex']
    monkeypatch.setattr(source, 'save', lambda _token: (_ for _ in ()).throw(OSError('synthetic permission failure')))

    def fake_post(url, json=None, timeout=None, headers=None):
        return httpx.Response(200, json={
            'access_token': _jwt(time.time() + 3600),
            'refresh_token': 'rt-rotated',
            'expires_in': 3600,
        })

    monkeypatch.setattr(oauth.httpx, 'post', fake_post)
    provider = _codex_provider()
    provider['auth']['cli_refresh_writeback'] = True
    oauth.invalidate('Codex')

    resolved = oauth.resolve(provider)
    status = oauth.status(provider)

    assert resolved.headers['Authorization'].startswith('Bearer ')
    assert status['cli_refresh_writeback_failed'] is True
    assert 'synthetic permission failure' not in caplog.text
    assert 'rt-rotated' not in caplog.text
    original = json.loads((codex_home / 'auth.json').read_text('utf-8'))
    assert original['tokens']['refresh_token'] == 'rt-old'


def test_revoking_writeback_waits_for_inflight_refresh_and_prevents_later_writes(monkeypatch):
    from ai_bridge import config

    provider = _codex_provider('race-provider')
    provider['auth']['cli_refresh_writeback'] = True
    expired = oauth.Token('expired-access', 'old-refresh', expires_at=time.time() - 10)
    rotated = oauth.Token('new-access', 'new-refresh', expires_at=time.time() + 3600)
    refresh_started = threading.Event()
    revoke_lock_attempted = threading.Event()
    revoke_lock_blocked = threading.Event()
    allow_refresh = threading.Event()
    revoke_done = threading.Event()
    thread_errors = []
    saved = []
    current_auth = dict(provider['auth'])
    source = oauth.SOURCES['codex']

    monkeypatch.setattr(config, 'get_provider', lambda _name: None)
    original_provider_lock = oauth._provider_lock

    def observed_provider_lock(name):
        if threading.current_thread().name == 'oauth-revoker':
            revoke_lock_attempted.set()
            wrapped = original_provider_lock(name)

            class ObservedLock:
                def __enter__(self):
                    if not wrapped.acquire(blocking=False):
                        revoke_lock_blocked.set()
                        wrapped.acquire()
                    return self

                def __exit__(self, _type, _value, _traceback):
                    wrapped.release()

            return ObservedLock()
        return original_provider_lock(name)

    monkeypatch.setattr(oauth, '_provider_lock', observed_provider_lock)
    monkeypatch.setattr(config, '_get_key', lambda _key: '')
    monkeypatch.setattr(oauth, '_read_keyring_token', lambda _name: expired)
    monkeypatch.setattr(oauth, 'store_provider_token', lambda *_args: None)
    monkeypatch.setattr(source, 'refresh', lambda *_args, **_kwargs: (
        refresh_started.set(), allow_refresh.wait(2), rotated
    )[-1])
    monkeypatch.setattr(source, 'save', lambda token: saved.append(token.refresh_token))

    def persist_auth(_name, auth):
        current_auth.update(auth)

    monkeypatch.setattr(config, 'set_oauth_auth', persist_auth)
    oauth.invalidate(provider['name'])

    def run_refresh():
        try:
            oauth.resolve(provider)
        except BaseException as exc:
            thread_errors.append(exc)

    def revoke():
        try:
            oauth.set_cli_refresh_writeback(provider, False)
            revoke_done.set()
        except BaseException as exc:
            thread_errors.append(exc)

    refresh_thread = threading.Thread(target=run_refresh)
    revoke_thread = threading.Thread(target=revoke, name='oauth-revoker')
    refresh_thread.start()
    assert refresh_started.wait(1), 'refresh did not start'
    revoke_thread.start()
    try:
        assert revoke_lock_attempted.wait(1), 'revocation did not reach provider lock'
        assert revoke_lock_blocked.wait(1), 'revocation did not block behind the active refresh'
        assert not revoke_done.is_set(), 'revocation completed while refresh still held provider lock'
    finally:
        allow_refresh.set()
        refresh_thread.join(2)
        revoke_thread.join(2)

    assert not refresh_thread.is_alive()
    assert not revoke_thread.is_alive()
    assert revoke_done.is_set()
    assert not thread_errors
    assert saved == ['new-refresh']  # the already-running operation completed before revocation
    assert current_auth['cli_refresh_writeback'] is False

    oauth.invalidate(provider['name'])
    monkeypatch.setattr(oauth, '_read_keyring_token', lambda _name: expired)
    oauth.resolve({**provider, 'auth': current_auth})
    assert saved == ['new-refresh']


@pytest.mark.parametrize('mutation', ['add_provider', 'set_oauth_auth'])
def test_failed_oauth_identity_config_save_restores_previous_session(monkeypatch, mutation):
    from copy import deepcopy
    from ai_bridge import config

    name = 'rollback-provider'
    old_provider = {
        'name': name,
        'base_url': 'https://old.example.test/v1',
        'models': [],
        'auth': {'kind': 'oauth', 'source': 'codex', 'credential_mode': 'cli-consented'},
    }
    session_key = f'oauth-session::{name}'
    keyring = {session_key: 'previous-session-token'}
    monkeypatch.setattr(config, 'load', lambda: {'providers': [deepcopy(old_provider)]})
    monkeypatch.setattr(config, '_get_key', lambda key: keyring.get(key, ''))
    monkeypatch.setattr(config, '_delete_key', lambda key: keyring.pop(key, None))
    monkeypatch.setattr(config, '_set_key', lambda key, value: keyring.__setitem__(key, value))
    monkeypatch.setattr(config, 'save', lambda _data: (_ for _ in ()).throw(OSError('synthetic config save failure')))

    with pytest.raises(OSError, match='synthetic config save failure'):
        if mutation == 'add_provider':
            config.add_provider(name, 'https://new.example.test/v1', '', [],
                                auth={'kind': 'oauth', 'source': 'claude', 'credential_mode': 'cli-consented'})
        else:
            config.set_oauth_auth(name, {
                'kind': 'oauth', 'source': 'claude', 'credential_mode': 'cli-consented',
            })

    assert keyring[session_key] == 'previous-session-token'


def test_missing_session_raises_actionable_error(codex_home):
    with pytest.raises(oauth.MissingCredentials) as excinfo:
        oauth.resolve(_codex_provider())
    message = str(excinfo.value)
    assert 'Codex' in message
    assert 'codex login' in message


def test_parallax_mode_does_not_read_existing_cli_session(codex_home, monkeypatch):
    _write_codex_auth(codex_home, _jwt(time.time() + 3600))
    monkeypatch.setattr(oauth, '_read_keyring_token', lambda _name: None)
    provider = _codex_provider()
    provider['auth']['credential_mode'] = 'parallax'

    with pytest.raises(oauth.MissingCredentials):
        oauth.resolve(provider)


def test_parallax_token_is_stored_only_through_verified_keyring(monkeypatch):
    from ai_bridge import config

    vault = {}
    monkeypatch.setattr(config, '_set_key', lambda key, value: vault.__setitem__(key, value))
    monkeypatch.setattr(config, '_get_key', lambda key: vault.get(key, ''))
    token = oauth.Token(access_token='synthetic-access', refresh_token='synthetic-refresh',
                        expires_at=time.time() + 1000, account_id='synthetic-account')

    oauth.store_provider_token('Parallax Test', token)
    loaded = oauth._read_keyring_token('Parallax Test')

    assert loaded == token
    assert list(vault) == ['oauth-session::Parallax Test']
    assert 'synthetic-access' not in json.dumps({'key': list(vault)})


def test_parallax_token_storage_fails_closed_when_keyring_does_not_confirm(monkeypatch):
    from ai_bridge import config
    monkeypatch.setattr(config, '_set_key', lambda *_args: None)
    monkeypatch.setattr(config, '_get_key', lambda _key: '')

    with pytest.raises(RuntimeError, match='Parallax'):
        oauth.store_provider_token('Parallax Test', oauth.Token(access_token='synthetic-access'))


def test_local_oauth_revocation_fails_closed_when_keyring_keeps_token(monkeypatch):
    from ai_bridge import config
    monkeypatch.setattr(config, '_delete_key', lambda *_args: None)
    monkeypatch.setattr(config, '_get_key', lambda _key: 'synthetic-token-remains')

    with pytest.raises(RuntimeError, match='revogação local'):
        oauth.delete_provider_token('Parallax Test')


def test_api_key_provider_is_unchanged():
    auth = oauth.resolve({
        'name': 'DeepSeek',
        'base_url': 'https://api.deepseek.com/v1',
        'api_key': 'sk-test',
        'models': [],
    })
    assert auth.protocol == 'chat'
    assert auth.headers['Authorization'] == 'Bearer sk-test'
    assert auth.source == 'api_key'


def test_status_never_leaks_token(codex_home):
    _write_codex_auth(codex_home, _jwt(time.time() + 3600))
    status = oauth.status(_codex_provider())
    assert status['connected'] is True
    assert status['source'] == 'codex'
    assert status['account_id'] == 'acc-123'
    serialized = json.dumps(status)
    assert 'eyJ' not in serialized  # nenhum JWT no payload do UI


def test_pkce_pair_is_s256():
    verifier, challenge = oauth.new_pkce_pair()
    assert len(verifier) >= 43
    assert '=' not in challenge
    url = oauth.authorize_url(oauth.SOURCES['codex'], 'http://127.0.0.1:5555/callback', 'st',
                              challenge=challenge)
    assert url.startswith('https://auth.openai.com/oauth/authorize?')
    assert 'code_challenge_method=S256' in url
    assert 'code_challenge=' in url
    assert oauth.CodexSource.client_id in url


def test_gemini_authorize_url_has_offline_access():
    src = oauth.SOURCES['gemini']
    url = oauth.authorize_url(src, 'http://127.0.0.1:5555/callback', 'st',
                              client_id='cid.apps.googleusercontent.com', challenge='x')
    assert 'accounts.google.com' in url
    assert 'access_type=offline' in url
    assert 'prompt=consent' in url


def test_exchange_code_does_not_persist_to_cli_credentials_by_default(codex_home, monkeypatch):
    def fake_post(url, json=None, timeout=None, headers=None):
        return httpx.Response(200, json={
            'access_token': _jwt(time.time() + 3600),
            'refresh_token': 'rt-from-code',
            'expires_in': 3600,
        })

    monkeypatch.setattr(oauth.httpx, 'post', fake_post)
    token = oauth.exchange_code(oauth.SOURCES['codex'], code='abc', verifier='ver',
                                redirect_uri='http://127.0.0.1:5555/callback')
    assert token.refresh_token == 'rt-from-code'
    assert not (codex_home / 'auth.json').exists()


def test_claude_session_uses_anthropic_passthrough(tmp_path, monkeypatch):
    creds = tmp_path / 'claude-creds.json'
    monkeypatch.setenv('AI_BRIDGE_CLAUDE_CREDENTIALS', str(creds))
    creds.write_text(json.dumps({'claudeAiOauth': {
        'accessToken': _jwt(time.time() + 3600),
        'refreshToken': 'c-rt',
        'expiresAt': int((time.time() + 3600) * 1000),
        'subscriptionType': 'max',
    }}), 'utf-8')
    provider = {'name': 'Claude', 'base_url': '', 'api_key': '',
                'auth': {'kind': 'oauth', 'source': 'claude', 'credential_mode': 'cli-consented'}, 'models': []}

    auth = oauth.resolve(provider)

    assert auth.protocol == 'anthropic'
    assert auth.base_url == 'https://api.anthropic.com/v1'
    assert auth.headers['anthropic-beta'] == 'oauth-2025-04-20'

def test_gcloud_adc_refreshes_on_first_use(tmp_path, monkeypatch):
    adc = tmp_path / 'adc.json'
    adc.write_text(json.dumps({
        'type': 'authorized_user', 'client_id': 'cid-1', 'client_secret': 'sec-1',
        'refresh_token': 'g-rt',
    }), 'utf-8')
    monkeypatch.setenv('AI_BRIDGE_GCLOUD_ADC', str(adc))
    calls = {}

    def fake_post(url, json=None, timeout=None, headers=None):
        calls.update(url=url, body=json)
        return httpx.Response(200, json={'access_token': 'g-at', 'expires_in': 3600})

    monkeypatch.setattr(oauth.httpx, 'post', fake_post)
    monkeypatch.setattr(oauth, 'store_provider_token', lambda *_args: None)
    provider = {'name': 'GCloud', 'base_url': 'https://x.example/v1', 'api_key': '',
                'auth': {'kind': 'oauth', 'source': 'gcloud', 'credential_mode': 'cli-consented'}, 'models': []}

    auth = oauth.resolve(provider)

    assert auth.headers['Authorization'] == 'Bearer g-at'
    assert calls['body']['client_id'] == 'cid-1'
    assert calls['body']['client_secret'] == 'sec-1'
    assert calls['body']['refresh_token'] == 'g-rt'
    assert 'scope' not in calls['body']  # Google recusa scope no refresh do ADC


def test_huggingface_token_file(tmp_path, monkeypatch):
    token_file = tmp_path / 'token'
    token_file.write_text('hf_abc123\n', 'utf-8')
    monkeypatch.setenv('AI_BRIDGE_HF_TOKEN_FILE', str(token_file))
    provider = {'name': 'HF', 'base_url': '', 'api_key': '',
                'auth': {'kind': 'oauth', 'source': 'huggingface', 'credential_mode': 'cli-consented'}, 'models': []}

    auth = oauth.resolve(provider)

    assert auth.headers['Authorization'] == 'Bearer hf_abc123'
    assert auth.base_url == 'https://router.huggingface.co/v1'
    assert auth.protocol == 'chat'


def test_copilot_reads_gh_hosts(tmp_path, monkeypatch):
    hosts = tmp_path / 'hosts.yml'
    hosts.write_text('github.com:\n    oauth_token: gho_xyz\n    user: alguem\n', 'utf-8')
    monkeypatch.setenv('AI_BRIDGE_GH_HOSTS', str(hosts))
    monkeypatch.delenv('GH_TOKEN', raising=False)
    monkeypatch.delenv('GITHUB_TOKEN', raising=False)
    provider = {'name': 'Copilot', 'base_url': '', 'api_key': '',
                'auth': {'kind': 'oauth', 'source': 'copilot', 'credential_mode': 'cli-consented'}, 'models': []}

    auth = oauth.resolve(provider)

    assert auth.headers['Authorization'] == 'Bearer gho_xyz'
    assert auth.headers['Copilot-Integration-Id'] == 'vscode-chat'
    assert auth.base_url == 'https://api.githubcopilot.com'


def test_config_stores_oauth_provider_without_key(monkeypatch):
    from ai_bridge import config

    monkeypatch.setattr(config, '_set_key', lambda *a, **k: None)
    monkeypatch.setattr(config, '_delete_key', lambda *a, **k: None)
    saved = {}
    monkeypatch.setattr(config, 'load', lambda: saved if saved else {'providers': [], 'port': 1})
    monkeypatch.setattr(config, 'save', lambda data: saved.update(data))

    config.add_provider('Codex', '', '', [{'id': 'gpt-6-luna', 'label': 'GPT-6 Luna'}],
                        auth={'kind': 'oauth', 'source': 'codex'}, protocol='responses')

    entry = saved['providers'][0]
    assert entry['auth'] == {'kind': 'oauth', 'source': 'codex'}
    assert entry['protocol'] == 'responses'
    assert 'api_key' not in entry

def test_cloudflare_wrangler_token(tmp_path, monkeypatch):
    cfg = tmp_path / 'default.toml'
    cfg.write_text(
        'oauth_token = "cf-at"\n'
        'refresh_token = "cf-rt"\n'
        'expiration_time = "2999-01-01T00:00:00Z"\n'
        'scopes = "account:read user:read"\n',
        'utf-8',
    )
    monkeypatch.setenv('AI_BRIDGE_WRANGLER_CONFIG', str(cfg))
    provider = {
        'name': 'Cloudflare', 'api_key': '', 'auth': {'kind': 'oauth', 'source': 'cloudflare', 'credential_mode': 'cli-consented'},
        'base_url': 'https://api.cloudflare.com/client/v4/accounts/acc-1/ai/v1',
        'models': [],
    }

    auth = oauth.resolve(provider)

    assert auth.headers['Authorization'] == 'Bearer cf-at'
    assert auth.base_url.endswith('/accounts/acc-1/ai/v1')
    assert auth.protocol == 'chat'


def test_cloudflare_refreshes_without_rewriting_cli_toml(tmp_path, monkeypatch):
    cfg = tmp_path / 'default.toml'
    cfg.write_text(
        'oauth_token = "cf-old"\n'
        'refresh_token = "cf-rt-old"\n'
        'expiration_time = "2000-01-01T00:00:00Z"\n'
        'scopes = "account:read"\n',
        'utf-8',
    )
    monkeypatch.setenv('AI_BRIDGE_WRANGLER_CONFIG', str(cfg))
    calls = {}

    def fake_post(url, json=None, timeout=None, headers=None):
        calls.update(url=url, body=json)
        return httpx.Response(200, json={
            'access_token': 'cf-new', 'refresh_token': 'cf-rt-new', 'expires_in': 3600,
        })

    monkeypatch.setattr(oauth.httpx, 'post', fake_post)
    saved_tokens = []
    monkeypatch.setattr(oauth, 'store_provider_token', lambda name, token: saved_tokens.append((name, token)))
    provider = {
        'name': 'Cloudflare', 'api_key': '', 'auth': {'kind': 'oauth', 'source': 'cloudflare', 'credential_mode': 'cli-consented'},
        'base_url': 'https://api.cloudflare.com/client/v4/accounts/acc-1/ai/v1',
        'models': [],
    }

    auth = oauth.resolve(provider)

    assert auth.headers['Authorization'] == 'Bearer cf-new'
    assert calls['url'] == 'https://dash.cloudflare.com/oauth2/token'
    text = cfg.read_text('utf-8')
    assert 'oauth_token = "cf-old"' in text
    assert 'refresh_token = "cf-rt-old"' in text
    assert saved_tokens[0][0] == 'Cloudflare'
    assert saved_tokens[0][1].refresh_token == 'cf-rt-new'
    assert 'scopes = "account:read"' in text  # preserva o que não é nosso


@pytest.mark.parametrize('contents', ['invalid = [toml', 'unrelated = "value"'])
def test_cloudflare_writeback_refuses_invalid_or_unrelated_file_without_overwriting(tmp_path, monkeypatch, contents):
    path = tmp_path / 'default.toml'
    original = contents.encode('utf-8')
    path.write_bytes(original)
    monkeypatch.setenv('AI_BRIDGE_WRANGLER_CONFIG', str(path))

    with pytest.raises((ValueError, TypeError), match='write-back refused'):
        oauth.CloudflareSource().save(oauth.Token('rotated-access', 'rotated-refresh'))

    assert path.read_bytes() == original


def test_cloudflare_writeback_preserves_supported_cli_document(tmp_path, monkeypatch):
    path = tmp_path / 'default.toml'
    path.write_text('oauth_token = "old-access"\nrefresh_token = "old-refresh"\nscopes = "account:read"\n', 'utf-8')
    monkeypatch.setenv('AI_BRIDGE_WRANGLER_CONFIG', str(path))

    oauth.CloudflareSource().save(oauth.Token('rotated-access', 'rotated-refresh', expires_at=2345))

    saved = path.read_text('utf-8')
    assert 'oauth_token = "rotated-access"' in saved
    assert 'refresh_token = "rotated-refresh"' in saved
    assert 'expiration_time = "1970-01-01T00:39:05Z"' in saved
    assert 'scopes = "account:read"' in saved

def test_oauth_source_without_default_base_url_requires_it(tmp_path, monkeypatch):
    cfg = tmp_path / 'default.toml'
    cfg.write_text('oauth_token = "cf-at"\nexpiration_time = "2999-01-01T00:00:00Z"\n', 'utf-8')
    monkeypatch.setenv('AI_BRIDGE_WRANGLER_CONFIG', str(cfg))
    provider = {'name': 'Cloudflare', 'base_url': '', 'api_key': '',
                'auth': {'kind': 'oauth', 'source': 'cloudflare', 'credential_mode': 'cli-consented'}, 'models': []}

    with pytest.raises(oauth.ConfigurationError) as excinfo:
        oauth.resolve(provider)

    assert 'base_url' in str(excinfo.value)

def test_api_key_provider_can_use_env_var(monkeypatch):
    monkeypatch.setenv('AI_BRIDGE_ENV_KEY_TEST', 'env-secret')
    provider = {'name': 'Env', 'base_url': 'https://api.example.com/v1', 'api_key': '',
                'env_key': 'AI_BRIDGE_ENV_KEY_TEST', 'models': []}
    auth = oauth.resolve(provider)
    assert auth.headers['Authorization'] == 'Bearer env-secret'
    assert oauth.status(provider)['has_key'] is True


def test_api_key_provider_env_var_missing(monkeypatch):
    monkeypatch.delenv('AI_BRIDGE_ENV_KEY_MISSING', raising=False)
    provider = {'name': 'Env', 'base_url': 'https://api.example.com/v1', 'api_key': '',
                'env_key': 'AI_BRIDGE_ENV_KEY_MISSING', 'models': []}
    resolved = oauth.resolve(provider)
    assert 'Authorization' not in resolved.headers  # sem chave, sem header vazio
    assert oauth.status(provider)['has_key'] is False


def test_gemini_authorize_url_has_default_client():
    url = oauth.authorize_url(oauth.SOURCES['gemini'], 'http://localhost:8085/oauth2callback',
                              'st', challenge='x')
    assert 'client_id=681255809395' in url


def test_gemini_begin_builds_url_without_secret():
    from ai_bridge import oauth_login
    provider = {'name': 'Gemini Test', 'base_url': '',
                'auth': {'kind': 'oauth', 'source': 'gemini'}, 'models': []}
    try:
        begun = oauth_login.begin(provider)
    except ValueError as exc:
        # porta 8085 ocupada no ambiente de teste: aceitável
        assert '8085' in str(exc)
        return
    assert begun['redirect_uri'] == 'http://localhost:8085/oauth2callback'
    assert 'code_challenge=' in begun['url']
    oauth_login.cancel(begun['state'])
