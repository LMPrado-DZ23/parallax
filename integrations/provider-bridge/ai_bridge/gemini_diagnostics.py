"""Offline Gemini configuration diagnostics. No credentials, network or CLI execution."""
from urllib.parse import urlsplit


def diagnose_gemini(base_url: str, auth_kind: str, source: str = '', protocol: str = 'chat') -> dict:
    """Assess route configuration only; account access and inference remain unverified."""
    base_url = base_url.strip()
    try:
        url = urlsplit(base_url.strip())
        port = url.port
    except ValueError:
        return {'ok': False, 'status': 'invalid_endpoint'}
    if (url.username or url.password or url.query or url.fragment
            or (base_url and (url.scheme != 'https' or not url.hostname))):
        return {'ok': False, 'status': 'invalid_endpoint'}
    if not base_url and auth_kind in ('api_key', 'env_key'):
        return {'ok': False, 'status': 'invalid_endpoint'}
    host = (url.hostname or '').lower()
    path = url.path.rstrip('/')
    if auth_kind == 'cli':
        return {'ok': False, 'status': 'execution_adapter_required',
                'route': 'gemini_cli', 'inference_verified': False}
    if auth_kind == 'oauth' and source == 'gemini':
        return {'ok': False, 'status': 'oauth_route_unverified',
                'route': 'gemini_cli_oauth', 'inference_verified': False,
                'message': 'A sessão da CLI não comprova acesso à API Gemini.'}
    if auth_kind == 'oauth' and source == 'gcloud':
        return {'ok': False, 'status': 'vertex_configuration_required',
                'route': 'vertex_adc', 'inference_verified': False}
    if auth_kind not in ('api_key', 'env_key'):
        return {'ok': False, 'status': 'unsupported_auth'}
    if host == 'generativelanguage.googleapis.com':
        if port not in (None, 443) or path != '/v1beta/openai' or protocol != 'chat':
            return {'ok': False, 'status': 'incompatible_developer_api_route'}
        return {'ok': True, 'status': 'configuration_valid', 'route': 'gemini_developer_api',
                'inference_verified': False}
    if host == 'aiplatform.googleapis.com' or host.endswith('-aiplatform.googleapis.com'):
        return {'ok': False, 'status': 'vertex_configuration_required',
                'route': 'vertex', 'inference_verified': False}
    return {'ok': False, 'status': 'custom_endpoint_unverified', 'inference_verified': False}
