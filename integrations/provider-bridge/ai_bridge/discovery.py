"""Descoberta automática de modelos de qualquer provedor.

Busca ``GET {base_url}/models`` (OpenAI-compatible e Anthropic), com fallback
para o endpoint nativo do Ollama (``/api/tags``), e marca quais modelos são
gratuitos quando o provedor sinaliza isso no id (``:free``, prefixo ``free-``)
ou quando o endpoint é local.
"""
from __future__ import annotations

import logging
from urllib.parse import urlencode, urlsplit

import httpx

log = logging.getLogger(__name__)

FREE_MARKERS = (':free', '-free', 'free-', '/free')


def is_local(base_url: str) -> bool:
    host = (urlsplit(base_url).hostname or '').lower()
    return host in ('localhost', '127.0.0.1', '0.0.0.0', '::1')


def classify_free(provider_name: str, model_id: str, base_url: str) -> bool:
    if is_local(base_url):
        return True
    lowered = model_id.lower()
    return any(marker in lowered for marker in FREE_MARKERS)


def _parse_models(payload) -> list[dict]:
    """Accept OpenAI (data[]), Anthropic (data[] with display_name) and Ollama."""
    items = []
    if isinstance(payload, dict):
        if isinstance(payload.get('data'), list):
            items = payload['data']
        elif isinstance(payload.get('models'), list):
            items = payload['models']
    elif isinstance(payload, list):
        items = payload
    models = []
    seen = set()
    for item in items:
        if isinstance(item, str):
            model_id, label = item, item
        elif isinstance(item, dict):
            model_id = item.get('id') or item.get('name') or item.get('model')
            label = item.get('display_name') or item.get('displayName') or item.get('name') or model_id
        else:
            continue
        if not model_id or not isinstance(model_id, str) or not model_id.strip():
            continue
        # IDs are case-sensitive and may contain provider namespace separators.
        if model_id in seen:
            continue
        seen.add(model_id)
        models.append({'id': model_id, 'label': str(label)})
    return models


def fetch_models(base_url: str, headers: dict, provider_name: str = '',
                 timeout: float = 20.0) -> dict:
    """Return ``{ok, models:[{id,label,free}], total, free_count}`` or an error."""
    base = (base_url or '').rstrip('/')
    if not base:
        return {'ok': False, 'error': 'Informe a URL base do provedor.'}
    # Cabeçalhos vazios ("Bearer ") quebram o httpx; provedores sem chave
    # (Ollama local, por exemplo) funcionam sem Authorization.
    cleaned_headers = {}
    for key, value in (headers or {}).items():
        if not isinstance(value, str):
            continue
        stripped = value.strip()
        if not stripped:
            continue
        if key.lower() == 'authorization' and stripped.lower() == 'bearer':
            continue
        cleaned_headers[key] = stripped
    headers = cleaned_headers

    attempts = [(base + '/models', headers)]
    # Ollama expõe /api/tags no servidor nativo, além de /v1/models.
    if is_local(base) and base.endswith('/v1'):
        attempts.append((base[: -len('/v1')] + '/api/tags', headers))

    last_error = ''
    for url, request_headers in attempts:
        try:
            # Never follow a provider-controlled redirect from a user-entered endpoint.
            resp = httpx.get(url, headers=request_headers, timeout=timeout, follow_redirects=False)
        except httpx.HTTPError as exc:
            # Exception strings can include URLs with user information or query secrets.
            last_error = f'falha de conexão ({type(exc).__name__})'
            continue
        if resp.status_code != 200:
            last_error = f'HTTP {resp.status_code}'
            continue
        try:
            payload = resp.json()
        except ValueError:
            last_error = 'resposta não é JSON'
            continue
        models = _parse_models(payload)
        if not models:
            last_error = 'nenhum modelo retornado'
            continue
        # Claude's Models API is paginated with has_more/last_id and after_id.
        # Only use this protocol for the Anthropic endpoint or an explicitly
        # versioned Anthropic-compatible endpoint. Never follow response URLs.
        anthropic = (urlsplit(base).hostname == 'api.anthropic.com' or
                     any(key.lower() == 'anthropic-version' for key in headers))
        if anthropic and isinstance(payload, dict):
            seen_ids = {model['id'] for model in models}
            cursors = set()
            for _ in range(99):
                if not payload.get('has_more'):
                    break
                cursor = payload.get('last_id')
                if not isinstance(cursor, str) or not cursor or cursor in cursors:
                    return {'ok': False, 'error': 'paginação de modelos inválida'}
                cursors.add(cursor)
                try:
                    page = httpx.get(url + '?' + urlencode({'after_id': cursor}),
                                     headers=request_headers, timeout=timeout, follow_redirects=False)
                    if page.status_code != 200:
                        return {'ok': False, 'error': f'HTTP {page.status_code} na paginação'}
                    payload = page.json()
                except httpx.HTTPError as exc:
                    return {'ok': False, 'error': f'falha de conexão ({type(exc).__name__})'}
                except ValueError:
                    return {'ok': False, 'error': 'resposta de paginação não é JSON'}
                if not isinstance(payload, dict) or not isinstance(payload.get('data'), list):
                    return {'ok': False, 'error': 'paginação de modelos inválida'}
                for model in _parse_models(payload):
                    if model['id'] not in seen_ids:
                        seen_ids.add(model['id'])
                        models.append(model)
            if payload.get('has_more'):
                return {'ok': False, 'error': 'limite de páginas de modelos excedido'}
        for model in models:
            model['free'] = classify_free(provider_name, model['id'], base_url)
        models.sort(key=lambda m: m['id'].lower())
        return {
            'ok': True,
            'models': models,
            'total': len(models),
            'free_count': sum(1 for model in models if model['free']),
        }
    return {'ok': False, 'error': last_error or 'falha ao buscar modelos'}
