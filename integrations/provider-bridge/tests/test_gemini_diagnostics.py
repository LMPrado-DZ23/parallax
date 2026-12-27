import pytest

from ai_bridge.gemini_diagnostics import diagnose_gemini
from ai_bridge.parallax_service import dispatch


@pytest.mark.parametrize('url,kind,source,protocol,status', [
    ('https://generativelanguage.googleapis.com/v1beta/openai', 'api_key', '', 'chat', 'configuration_valid'),
    ('https://generativelanguage.googleapis.com/v1beta/openai', 'env_key', '', 'responses', 'incompatible_developer_api_route'),
    ('https://generativelanguage.googleapis.com.evil.test/v1beta/openai', 'api_key', '', 'chat', 'custom_endpoint_unverified'),
    ('https://us-central1-aiplatform.googleapis.com/v1/projects/p', 'api_key', '', 'chat', 'vertex_configuration_required'),
    ('', 'oauth', 'gemini', 'chat', 'oauth_route_unverified'),
    ('', 'oauth', 'gcloud', 'chat', 'vertex_configuration_required'),
    ('', 'cli', 'gemini', 'chat', 'execution_adapter_required'),
    ('https://user:password@example.test', 'api_key', '', 'chat', 'invalid_endpoint'),
    ('https://example.test:bad', 'api_key', '', 'chat', 'invalid_endpoint'),
    ('https://example.test?key=secret', 'api_key', '', 'chat', 'invalid_endpoint'),
])
def test_gemini_diagnostic_routes(url, kind, source, protocol, status):
    result = diagnose_gemini(url, kind, source, protocol)
    assert result['status'] == status
    assert result.get('inference_verified', False) is False
    assert result['ok'] is (status == 'configuration_valid')


def test_dispatch_diagnostic_validates_arguments():
    with pytest.raises(ValueError):
        dispatch('diagnose_gemini', ['only-url'])
    result = dispatch('diagnose_gemini', ['', 'oauth', 'gemini', 'chat'])
    assert result['status'] == 'oauth_route_unverified'
