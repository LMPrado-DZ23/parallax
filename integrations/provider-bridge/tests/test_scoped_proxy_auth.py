import json
import time

from ai_bridge import parallax_service, proxy, proxy_auth


def test_scoped_proxy_credentials_and_private_host_token(monkeypatch):
    monkeypatch.setattr(proxy, '_LOCAL_AUTH_TOKEN', 'private-host-test')
    client = proxy.app.test_client()
    token = proxy_auth.create('catalog-client', scopes=['models:read'])['secret']
    headers = {'Authorization': f'Bearer {token}'}
    assert client.get('/health').status_code == 200
    assert client.get('/v1/models').status_code == 401
    assert client.get('/v1/models', headers=headers).status_code not in (401, 403)
    assert client.post('/v1/messages', headers=headers, json={}).status_code == 403
    assert client.get('/v1/models', headers={'Authorization': 'Bearer private-host-test'}).status_code not in (401, 403)
    proxy_auth.revoke('catalog-client')
    assert client.get('/v1/models', headers=headers).status_code == 401


def test_expiry_replay_rate_limit_and_no_secret_in_store(monkeypatch):
    monkeypatch.setattr(proxy, '_LOCAL_AUTH_TOKEN', 'private-host-test')
    monkeypatch.setenv('AI_BRIDGE_RATE_LIMIT', '2')
    client = proxy.app.test_client()
    expired = proxy_auth.create('expired', scopes=['models:read'], expires_at=time.time() - 1)['secret']
    assert client.get('/v1/models', headers={'x-api-key': expired}).status_code == 401
    created = proxy_auth.create('limited', scopes=['models:read'])
    secret = created['secret']
    headers = {'X-Bridge-Token': secret, 'X-Bridge-Nonce': 'unique-test-nonce'}
    assert client.get('/v1/models', headers=headers).status_code not in (401, 403, 429)
    assert client.get('/v1/models', headers=headers).status_code == 401
    assert client.get('/v1/models', headers=headers).status_code == 429
    stored = proxy_auth.tokens_file().read_text(encoding='utf-8')
    assert secret not in stored
    assert 'hash' not in created['token']
    assert json.loads(stored)['schema'] == proxy_auth.SCHEMA


def test_browser_origin_rejected_even_with_valid_credential(monkeypatch):
    monkeypatch.setattr(proxy, '_LOCAL_AUTH_TOKEN', 'private-host-test')
    monkeypatch.delenv('AI_BRIDGE_ALLOWED_ORIGINS', raising=False)
    client = proxy.app.test_client()
    headers = {'Authorization': 'Bearer private-host-test', 'Origin': 'https://untrusted.example'}
    assert client.post('/v1/messages', headers=headers, json={}).status_code == 403
    monkeypatch.setenv('AI_BRIDGE_ALLOWED_ORIGINS', 'https://trusted.example')
    headers['Origin'] = 'https://trusted.example'
    assert client.post('/v1/messages', headers=headers, json={}).status_code != 403


def test_private_control_channel_credential_lifecycle():
    created = parallax_service.dispatch('proxy_auth_create', ['test-client', ['models:read']])
    assert created['secret'].startswith('ab_')
    status = parallax_service.dispatch('proxy_auth_status', [])
    assert 'file' not in status
    assert created['secret'] not in json.dumps(status)
    assert parallax_service.dispatch('proxy_auth_revoke', [created['token']['id']])['ok']
    assert not parallax_service.dispatch('proxy_auth_revoke', [created['token']['id']])['ok']


def test_private_control_channel_rejects_invalid_scopes_and_arguments():
    import pytest
    with pytest.raises(ValueError):
        parallax_service.dispatch('proxy_auth_create', ['test-client', ['invalid']])
    with pytest.raises(ValueError):
        parallax_service.dispatch('proxy_auth_status', ['unexpected'])
    with pytest.raises(ValueError):
        parallax_service.dispatch('proxy_auth_revoke', [''])


def test_standalone_proxy_bootstraps_authentication_before_listening(monkeypatch):
    monkeypatch.setattr(proxy, '_LOCAL_AUTH_TOKEN', '')
    assert not proxy_auth.enforced()
    try:
        port = proxy.start()
        assert isinstance(port, int)
        assert proxy_auth.enforced()
        client = proxy.app.test_client()
        assert client.get('/v1/models').status_code == 401
        token = (proxy_auth.tokens_file().parent / 'proxy-token.txt').read_text().strip()
        assert client.get('/v1/models', headers={'Authorization': f'Bearer {token}'}).status_code == 200
    finally:
        proxy.stop()


def test_managed_client_cannot_reuse_a_broader_token():
    old = proxy_auth.client_token('codex', ['inference', 'models:read', 'results:read'])
    new = proxy_auth.client_token('codex', ['inference', 'models:read'])
    assert old != new
    assert proxy_auth._find_by_secret(old)['revoked_at']
    assert set(proxy_auth._find_by_secret(new)['scopes']) == {'inference', 'models:read'}
