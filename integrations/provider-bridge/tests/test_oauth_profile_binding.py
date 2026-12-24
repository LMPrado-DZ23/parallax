import time
from threading import Event, Thread

import pytest

from ai_bridge import config, oauth, oauth_login


def test_changed_profile_before_callback_never_exchanges_code(monkeypatch):
    name = 'test-oauth'
    config.add_provider(name, 'https://example.test/v1', '', [], auth={'kind': 'oauth', 'source': 'codex'})
    provider = config.get_provider(name)
    state = 'changed-before-callback'
    with oauth_login._LOCK:
        oauth_login._PENDING[state] = oauth_login.PendingLogin(name, 'codex', 'verifier',
            'http://localhost/callback', time.time(), oauth_login._profile_digest(provider))
    config.set_oauth_auth(name, {'kind': 'oauth', 'source': 'claude'})
    monkeypatch.setattr(oauth, 'exchange_code', lambda *_a, **_kw: pytest.fail('unexpected exchange'))
    with pytest.raises(ValueError, match='mudou'):
        oauth_login.complete(state, 'synthetic-code')
    assert state not in oauth_login._PENDING


def test_changed_profile_during_exchange_cannot_store_token(monkeypatch):
    name = 'test-oauth'
    config.add_provider(name, 'https://example.test/v1', '', [], auth={'kind': 'oauth', 'source': 'codex'})
    provider = config.get_provider(name)
    state = 'bound-profile-test'
    with oauth_login._LOCK:
        oauth_login._PENDING[state] = oauth_login.PendingLogin(name, 'codex', 'verifier',
            'http://localhost/callback', time.time(), oauth_login._profile_digest(provider))
    started, resume = Event(), Event()
    errors, stored = [], []
    def exchange(*_args, **_kwargs):
        started.set()
        assert resume.wait(5)
        return oauth.Token(access_token='synthetic')
    def complete():
        try:
            oauth_login.complete(state, 'synthetic-code')
        except Exception as exc:
            errors.append(exc)
    monkeypatch.setattr(oauth, 'exchange_code', exchange)
    monkeypatch.setattr(oauth, 'store_provider_token', lambda *args: stored.append(args))
    thread = Thread(target=complete, daemon=True)
    thread.start()
    assert started.wait(5)
    try:
        config.set_oauth_auth(name, {'kind': 'oauth', 'source': 'claude'})
    finally:
        resume.set()
        thread.join(5)
    assert not thread.is_alive()
    assert len(errors) == 1 and isinstance(errors[0], ValueError)
    assert stored == []
