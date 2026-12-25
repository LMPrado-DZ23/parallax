"""Local regression coverage for provider creation and wire protocols."""
import pytest

from ai_bridge import config, parallax_service


@pytest.fixture(autouse=True)
def isolated_config(tmp_path, monkeypatch):
    monkeypatch.setattr(config, 'CONFIG_DIR', tmp_path / 'bridge')
    monkeypatch.setattr(config, 'CONFIG_FILE', tmp_path / 'bridge' / 'config.json')
    monkeypatch.setattr(config, '_set_key', lambda *_: pytest.fail('unexpected keyring write'))


def oauth_profile(protocol):
    return {
        'name': 'Local OAuth fixture', 'base_url': 'https://example.invalid/v1',
        'api_key': '', 'models_raw': 'test-model|Test model',
        'auth': {'kind': 'oauth', 'source': 'codex'}, 'protocol': protocol,
    }


@pytest.mark.parametrize('protocol', ['unknown', 'RESPONSES', None, 42, ['chat']])
def test_creation_rejects_unsupported_protocol_before_persisting(protocol):
    with pytest.raises(ValueError, match='protocol is not supported'):
        parallax_service.dispatch('add_provider', [oauth_profile(protocol)])
    assert config.get_providers() == []
    assert not config.CONFIG_FILE.exists()


@pytest.mark.parametrize('protocol', ['chat', 'responses', 'anthropic', ''])
def test_creation_preserves_supported_protocol_or_oauth_default(protocol):
    result = parallax_service.dispatch('add_provider', [oauth_profile(protocol)])
    assert result['ok'] is True
    profile = config.get_provider('Local OAuth fixture')
    assert profile['protocol'] == (protocol or 'responses')
    assert profile['auth'] == {'kind': 'oauth', 'source': 'codex', 'credential_mode': 'parallax'}
