"""
Local HTTP proxy that implements the Anthropic Messages API and routes to
OpenAI-compatible providers based on the model prefix.
"""
import json
import hmac
import os
import re
import socket
import threading
import logging
import time

from flask import Flask, request, Response, jsonify, g
import httpx

from . import config as cfg
from . import oauth
from . import translate
from . import eventlog
from . import proxy_auth

app = Flask(__name__)
app.config['MAX_CONTENT_LENGTH'] = 32 * 1024 * 1024
log = logging.getLogger(__name__)

_thread: threading.Thread | None = None
_port: int | None = None
_server = None
_LOCAL_AUTH_TOKEN = os.environ.get('AI_BRIDGE_LOCAL_TOKEN', '')

# ─── Métricas de execução (sem prompts, tokens ou credenciais) ─────────────────

_METRICS_LOCK = threading.Lock()
_EVENT_LIMIT = 50
_METRICS = {
    'requests': 0,
    'errors': 0,
    'latency_total_ms': 0.0,
    'by_path': {},
    'by_provider': {},
    'by_model': {},
    'events': [],
    'started_at': time.time(),
}


def _record_request(path: str, method: str, status: int, duration_ms: float,
                    provider: str = '', model: str = ''):
    with _METRICS_LOCK:
        _METRICS['requests'] += 1
        if status >= 400:
            _METRICS['errors'] += 1
        _METRICS['latency_total_ms'] += duration_ms
        _METRICS['by_path'][path] = _METRICS['by_path'].get(path, 0) + 1
        if provider:
            _METRICS['by_provider'][provider] = _METRICS['by_provider'].get(provider, 0) + 1
        if model:
            _METRICS['by_model'][model] = _METRICS['by_model'].get(model, 0) + 1
        _METRICS['events'].append({
            'ts': time.time(),
            'path': path,
            'method': method,
            'status': status,
            'ms': round(duration_ms, 1),
            'provider': provider,
            'model': model,
        })
        del _METRICS['events'][:-_EVENT_LIMIT]


def _is_loopback_host(host_header: str) -> bool:
    """Aceita apenas Host local: evita acesso/exposição por outro nome de máquina."""
    host = (host_header or '').split(':')[0].strip('[]').lower()
    return host in ('127.0.0.1', 'localhost', '::1')


def _origin_allowed(origin: str) -> bool:
    allowed = {item.strip().lower().rstrip('/') for item in
               os.environ.get('AI_BRIDGE_ALLOWED_ORIGINS', '').split(',') if item.strip()}
    return not origin or origin.strip().lower().rstrip('/') in allowed


@app.before_request
def _metrics_before():
    if not _is_loopback_host(request.host):
        return jsonify({'error': {'message': 'host não permitido; use 127.0.0.1', 'type': 'invalid_request_error'}}), 403
    if request.method == 'POST' and not _origin_allowed(request.headers.get('Origin', '')):
        return jsonify({'error': {'message': 'origem não autorizada', 'type': 'invalid_request_error'}}), 403
    if request.path not in proxy_auth.OPEN_PATHS and (_LOCAL_AUTH_TOKEN or proxy_auth.enforced()):
        supplied = request.headers.get('Authorization', '')
        private = bool(_LOCAL_AUTH_TOKEN) and hmac.compare_digest(supplied, f'Bearer {_LOCAL_AUTH_TOKEN}')
        if not private:
            try:
                # External clients may use scoped Bridge credentials. The private
                # Parallax control token never leaves the parent process.
                proxy_auth.authenticate(request.headers, request.path)
            except proxy_auth.AuthError as exc:
                eventlog.append({'kind': 'proxy_auth', 'reason': exc.reason,
                                 'path': request.path, 'method': request.method, 'status': exc.status})
                response = jsonify({'error': {'message': 'autenticação local necessária', 'type': exc.reason}})
                response.status_code = exc.status
                response.headers['WWW-Authenticate'] = 'Bearer realm="parallax"'
                if exc.status == 429:
                    response.headers['Retry-After'] = str(int(proxy_auth.RATE_WINDOW_SECONDS))
                return response
    g._ab_started = time.perf_counter()


@app.after_request
def _metrics_after(response):
    started = getattr(g, '_ab_started', None)
    if started is not None and request.path != '/health':
        provider, model = '', ''
        try:
            if request.method == 'POST' and request.is_json:
                payload = request.get_json(silent=True) or {}
                model = str(payload.get('model') or '')
                explicit = (request.headers.get('X-AI-Bridge-Provider')
                            or request.args.get('provider') or '').strip()
                provider = explicit or (model.split('/', 1)[0] if '/' in model else (model or ''))
        except Exception:
            provider, model = '', ''
        duration_ms = (time.perf_counter() - started) * 1000
        _record_request(request.path, request.method, response.status_code,
                        duration_ms, provider, model)
        eventlog.append({'ts': time.time(), 'path': request.path, 'method': request.method,
                         'status': response.status_code, 'ms': round(duration_ms, 1),
                         'provider': provider, 'model': model})
    return response


def get_metrics() -> dict:
    """Instantâneo agregado para a tela de monitoramento."""
    with _METRICS_LOCK:
        requests_total = _METRICS['requests']
        return {
            'ok': True,
            'requests': requests_total,
            'errors': _METRICS['errors'],
            'avg_ms': round(_METRICS['latency_total_ms'] / requests_total, 1) if requests_total else 0.0,
            'uptime_s': int(time.time() - _METRICS['started_at']),
            'by_path': dict(_METRICS['by_path']),
            'by_provider': dict(_METRICS['by_provider']),
            'by_model': dict(_METRICS['by_model']),
            'events': list(reversed(_METRICS['events'])),
        }


def reset_metrics():
    with _METRICS_LOCK:
        _METRICS.update({'requests': 0, 'errors': 0, 'latency_total_ms': 0.0,
                         'by_path': {}, 'by_provider': {}, 'by_model': {},
                         'events': [], 'started_at': time.time()})


# ─── Upstream helpers ──────────────────────────────────────────────────────────

def _auth_error(exc: oauth.MissingCredentials):
    return jsonify({
        'type': 'error',
        'error': {'type': 'authentication_error', 'message': str(exc)},
        'error_msg': str(exc),
    }), 401


def _resolve(provider: dict, *, force_refresh: bool = False) -> oauth.ResolvedAuth:
    return oauth.resolve(provider, force_refresh=force_refresh)


def _explicit_provider() -> str:
    """Provedor escolhido por nome: header X-AI-Bridge-Provider ou ?provider=."""
    return (request.headers.get('X-AI-Bridge-Provider') or request.args.get('provider') or '').strip()


_TOOL_NAME_RE = re.compile(r'[a-zA-Z0-9_-]{1,128}\Z')


def _deepseek_safe_tools(tools, model: str):
    """Drop tool definitions DeepSeek's Responses API refuses.

    Codex ships extra tool kinds (``namespace`` bundles, ``web_search``) whose
    names contain ``::`` and whose schemas use pointers DeepSeek rejects with a
    400 ("Invalid schema for function ..."). Keeping only the tools DeepSeek
    documents (``function``, ``custom``/apply_patch, and ``web_search`` on the
    pro model) keeps the request valid; the dropped ones could never run there.
    """
    if not isinstance(tools, list):
        return tools
    safe = []
    for tool in tools:
        if not isinstance(tool, dict):
            continue
        kind = tool.get('type')
        name = str(tool.get('name', ''))
        if kind == 'function' and _TOOL_NAME_RE.match(name):
            safe.append(tool)
        elif kind == 'custom' and name == 'apply_patch':
            safe.append(tool)
        elif kind == 'web_search' and str(model).startswith('deepseek-v4-pro'):
            safe.append(tool)
    return safe


def _select_target(model: str, explicit_provider: str = ''):
    """Resolve (provedor, modelo real).

    Ordem: provedor explícito (nome) > prefixo 'Provedor/modelo' > provedor do
    modelo. Com provedor explícito, o modelo pode vir sem prefixo.
    """
    model = str(model or '')
    providers = cfg.get_providers()
    if explicit_provider:
        wanted = explicit_provider.lower()
        provider = next((p for p in providers if p['name'].lower() == wanted), None)
        if provider is not None:
            prefix = provider['name'].lower() + '/'
            actual = model[len(prefix):] if model.lower().startswith(prefix) else model
            return provider, actual or model
    provider = cfg.get_provider_for_model(model)
    actual = cfg.get_model_id(model) or (model.split('/', 1)[1] if '/' in model else model)
    return provider, actual


def _post_json(provider: dict, auth: oauth.ResolvedAuth, url: str, payload: dict,
               timeout: httpx.Timeout | None = None):
    """POST JSON to upstream; on 401 refresh the OAuth token once and retry."""
    timeout = timeout or httpx.Timeout(30.0, read=300.0)
    resp = httpx.post(url, json=payload, headers=auth.headers, timeout=timeout)
    if resp.status_code == 401 and oauth.is_oauth(provider):
        try:
            retried = _resolve(provider, force_refresh=True)
        except oauth.MissingCredentials:
            return resp
        resp = httpx.post(url, json=payload, headers=retried.headers, timeout=timeout)
    return resp


def _post_json_resilient(provider, auth, url, payload, timeout=None):
    """Retry only explicitly permitted, compatible destinations on transient failures."""
    from . import routing
    policy = cfg.get_routing_policy()
    if not policy['allow_fallback'] or not url.rstrip('/').endswith('/chat/completions'):
        return _post_json(provider, auth, url, payload, timeout=timeout)
    try:
        ordered = routing.resolve_order(cfg.get_providers(), explicit=[provider['name']])
    except routing.RoutingError:
        return _post_json(provider, auth, url, payload, timeout=timeout)
    model = payload.get('model')
    endpoint = '/chat/completions'
    candidates = [(provider, auth, url)]
    for candidate in ordered:
        if len(candidates) >= policy['max_attempts']:
            break
        if candidate['name'] == provider['name'] or candidate.get('protocol', 'chat') != 'chat':
            continue
        if not model or not any(item.get('id') == model for item in candidate.get('models', [])):
            continue
        candidates.append((candidate, None, None))
    candidates = candidates[:policy['max_attempts']]
    last_response = None
    last_error = None
    for index, (candidate, resolved, destination) in enumerate(candidates):
        if resolved is None:
            try:
                resolved = _resolve(candidate)
                destination = resolved.base_url.rstrip('/') + endpoint
            except (oauth.MissingCredentials, oauth.DestinationError):
                continue
        try:
            response = _post_json(candidate, resolved, destination, payload, timeout=timeout)
        except (httpx.TimeoutException, httpx.NetworkError) as exc:
            last_error = exc
            last_response = None
            continue
        last_response = response
        last_error = None
        if response.status_code not in (429, 502, 503, 504) or index == len(candidates) - 1:
            return response
    if last_error:
        raise last_error
    if last_response is not None:
        return last_response
    raise RuntimeError('No upstream attempt completed')


def _upstream_stream(url: str, payload: dict, auth: oauth.ResolvedAuth, error_event: str):
    """Pass SSE chunks through unchanged (Anthropic or Responses wire format)."""
    def generate():
        try:
            with httpx.stream('POST', url, json=payload, headers=auth.headers,
                              timeout=httpx.Timeout(30.0, read=600.0)) as r:
                if r.status_code != 200:
                    body = r.read().decode('utf-8', errors='replace')
                    err = json.dumps({'type': 'error',
                                      'error': {'type': 'api_error', 'message': body[:800]}})
                    yield f'event: {error_event}\ndata: {err}\n\n'
                    return
                for chunk in r.iter_bytes():
                    if chunk:
                        yield chunk
        except httpx.TimeoutException:
            err = json.dumps({'type': 'error',
                              'error': {'type': 'overloaded_error', 'message': 'Request timed out'}})
            yield f'event: {error_event}\ndata: {err}\n\n'
        except Exception as exc:  # noqa: BLE001 - surfaced to the client as an SSE error
            err = json.dumps({'type': 'error',
                              'error': {'type': 'api_error', 'message': str(exc)}})
            yield f'event: {error_event}\ndata: {err}\n\n'

    return Response(
        generate(),
        content_type='text/event-stream',
        headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no',
                 'Connection': 'keep-alive'},
    )


def _passthrough(auth: oauth.ResolvedAuth, url: str, payload: dict, stream: bool,
                 *, error_event: str = 'error', provider: dict | None = None):
    """Forward a request to an upstream that speaks the same protocol."""
    if stream:
        return _upstream_stream(url, payload, auth, error_event)
    if provider is not None:
        resp = _post_json(provider, auth, url, payload,
                          timeout=httpx.Timeout(30.0, read=600.0))
    else:
        resp = httpx.post(url, json=payload, headers=auth.headers,
                          timeout=httpx.Timeout(30.0, read=600.0))
    if resp.status_code != 200:
        return jsonify({'type': 'error',
                        'error': {'type': 'api_error', 'message': resp.text[:800]}}), resp.status_code
    return jsonify(resp.json())



# ─── Routes ────────────────────────────────────────────────────────────────────

@app.route('/health')
def health():
    return jsonify({'status': 'ok', 'port': _port})


def _oauth_page(message: str, ok: bool) -> str:
    import html

    safe = html.escape(message)
    color = '#16a34a' if ok else '#dc2626'
    return (
        '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">'
        '<title>Parallax — login OAuth</title></head>'
        '<body style="font-family:system-ui;background:#0b0f19;color:#e5e7eb;'
        'display:flex;align-items:center;justify-content:center;height:100vh;margin:0">'
        f'<div style="text-align:center;max-width:32rem"><h2 style="color:{color}">Parallax</h2>'
        f'<p>{safe}</p></div></body></html>'
    )


@app.route('/oauth/callback')
def oauth_callback():
    """Loopback redirect for the bridge's own PKCE login."""
    from . import oauth_login

    error = request.args.get('error', '')
    if error:
        # Providers may include internal details in the OAuth error description.
        # Never reflect callback parameters into the browser page or application logs.
        oauth_login.cancel_from_callback(request.args.get('state', ''))
        return _oauth_page('Login OAuth não concluído. Volte ao Parallax e tente novamente.', ok=False), 400
    try:
        oauth_login.complete(request.args.get('state', ''), request.args.get('code', ''))
    except Exception:  # noqa: BLE001 - OAuth/provider errors can contain secrets
        log.warning('oauth callback failed')
        return _oauth_page('Falha no login OAuth. Volte ao Parallax e tente novamente.', ok=False), 400
    return _oauth_page('Login concluído. Pode fechar esta aba e voltar ao AI Bridge.', ok=True)



@app.route('/v1/messages', methods=['POST'])
def messages():
    data = request.get_json(force=True, silent=True) or {}
    model = data.get('model', '')

    provider, _actual_model = _select_target(model, _explicit_provider())
    if provider is None:
        return jsonify({
            'type': 'error',
            'error': {'type': 'not_found_error', 'message': f'Model not found in AI Bridge: {model}'},
        }), 404

    try:
        auth = _resolve(provider)
    except oauth.MissingCredentials as exc:
        return _auth_error(exc)

    actual_model = _actual_model
    stream = data.get('stream', False)

    # Provider speaks Anthropic natively (ex.: Claude Code OAuth): pass through.
    if auth.protocol == 'anthropic':
        url = auth.base_url.rstrip('/') + '/messages'
        return _passthrough(auth, url, {**data, 'model': actual_model}, stream, provider=provider)

    oai_req = translate.to_openai_request(data, actual_model)
    headers = auth.headers
    url = auth.base_url.rstrip('/') + '/chat/completions'


    try:
        if stream:
            def generate():
                try:
                    with httpx.stream(
                        'POST', url,
                        json=oai_req,
                        headers=headers,
                        timeout=httpx.Timeout(30.0, read=300.0),
                    ) as r:
                        if r.status_code != 200:
                            body = r.read()
                            err = json.dumps({
                                'type': 'error',
                                'error': {'type': 'api_error', 'message': body.decode('utf-8', errors='replace')},
                            })
                            yield f"event: error\ndata: {err}\n\n"
                            return
                        yield from translate.stream_to_anthropic(r.iter_lines(), model)
                except httpx.TimeoutException:
                    err = json.dumps({'type': 'error', 'error': {'type': 'overloaded_error', 'message': 'Request timed out'}})
                    yield f"event: error\ndata: {err}\n\n"
                except httpx.ConnectError as e:
                    err = json.dumps({'type': 'error', 'error': {'type': 'api_error', 'message': str(e)}})
                    yield f"event: error\ndata: {err}\n\n"

            return Response(
                generate(),
                content_type='text/event-stream',
                headers={
                    'Cache-Control': 'no-cache',
                    'X-Accel-Buffering': 'no',
                    'Connection': 'keep-alive',
                },
            )

        else:
            resp = _post_json_resilient(provider, auth, url, oai_req)
            if resp.status_code != 200:
                return jsonify({
                    'type': 'error',
                    'error': {'type': 'api_error', 'message': resp.text[:500]},
                }), resp.status_code
            return jsonify(translate.to_anthropic_response(resp.json(), model))

    except httpx.TimeoutException:
        return jsonify({
            'type': 'error',
            'error': {'type': 'overloaded_error', 'message': 'Request timed out'},
        }), 529
    except httpx.ConnectError as e:
        return jsonify({
            'type': 'error',
            'error': {'type': 'api_error', 'message': f'Connection failed: {e}'},
        }), 502
    except Exception as e:
        log.exception('Unexpected proxy error')
        return jsonify({
            'type': 'error',
            'error': {'type': 'api_error', 'message': str(e)},
        }), 500


@app.route('/v1/results', methods=['GET'])
def results_list():
    from . import task_results
    if not task_results.enabled():
        return jsonify({'error': {'type': 'results_disabled', 'message': 'Armazenamento desativado.'}}), 409
    limit = max(1, min(request.args.get('limit', type=int) or 50, 200))
    items = task_results.listing()[:limit]
    return jsonify({'ok': True, 'count': len(items), 'results': items})


@app.route('/v1/results/<result_id>', methods=['GET'])
def results_read(result_id):
    from . import task_results
    if not task_results.enabled():
        return jsonify({'error': {'type': 'results_disabled', 'message': 'Armazenamento desativado.'}}), 409
    try:
        return jsonify(task_results.read(result_id))
    except task_results.NotFound:
        return jsonify({'error': {'type': 'not_found', 'message': 'Resultado não encontrado.'}}), 404
    except task_results.ResultsError as exc:
        return jsonify({'error': {'type': exc.reason, 'message': 'Não foi possível ler o resultado.'}}), 409


def _model_records():
    """Project configured models to public OpenAI metadata only."""
    data = []
    for p in cfg.get_providers():
        for m in p.get('models', []):
            label = m.get('label', m['id'])
            data.append({
                'id': f"{p['name']}/{m['id']}",
                'object': 'model',
                'created': 0,
                'owned_by': p['name'],
                'display_name': f"{label} · {p['name']}",
            })
    return data


@app.route('/v1/models')
def models():
    """List all configured models in OpenAI format."""
    return jsonify({'object': 'list', 'data': _model_records()})


@app.route('/v1/models/<path:model_id>', methods=['GET'])
def retrieve_model(model_id):
    """Retrieve an exact catalog ID, including provider and nested model names."""
    record = next((item for item in _model_records() if item['id'] == model_id), None)
    if record is None:
        return jsonify({'error': {'message': 'Model not found',
                                 'type': 'invalid_request_error',
                                 'code': 'model_not_found'}}), 404
    return jsonify(record)


@app.route('/v1/codex-models')
def codex_models():
    """Return non-secret Codex model metadata for the loopback-only model picker.

    Codex may fetch model_catalog_url without forwarding provider authorization.
    The route exposes only configured model IDs/labels, never provider credentials.
    """
    catalog = []
    for provider in cfg.get_providers():
        for model in provider.get('models', []):
            model_id = f"{provider['name']}/{model['id']}"
            label = model.get('label', model['id'])
            catalog.append({
                'slug': model_id,
                # Match Codex Desktop's local model_catalog_json schema.
                'displayName': f"{label} · {provider['name']}",
                'display_name': f"{label} · {provider['name']}",
                'provider': 'ai_bridge',
                'hidden': False,
                'description': f"{label} via AI Bridge ({provider['name']}).",
                'default_reasoning_level': 'medium',
                'supported_reasoning_levels': [
                    {'effort': 'low', 'description': 'Respostas mais rápidas.'},
                    {'effort': 'medium', 'description': 'Equilíbrio entre velocidade e profundidade.'},
                    {'effort': 'high', 'description': 'Maior profundidade para tarefas complexas.'},
                ],
                'shell_type': 'shell_command',
                'visibility': 'list',
                'supported_in_api': True,
                'priority': len(catalog) + 1,
                'additional_speed_tiers': [],
                'service_tiers': [],
                'default_service_tier': None,
                'availability_nux': None,
                'upgrade': None,
                'support_verbosity': False,
                'default_verbosity': None,
                'apply_patch_tool_type': 'freeform',
                'web_search_tool_type': 'text',
                'truncation_policy': {'mode': 'tokens', 'limit': 10000},
                'effective_context_window_percent': 95,
                'experimental_supported_tools': [],
                'input_modalities': ['text'],
                'base_instructions': 'Modelo externo conectado pelo AI Bridge. Siga as instruções do usuário.',
            })
    return jsonify({'models': catalog})


@app.route('/v1/responses', methods=['POST'])
def responses():
    """Responses API adapter used by Codex; upstream remains OpenAI Chat Completions."""
    from . import responses_api
    data = request.get_json(force=True, silent=True) or {}
    model = str(data.get('model', ''))
    provider, _actual_model = _select_target(model, _explicit_provider())
    if provider is None:
        return jsonify({
            'error': {'message': f'Model not found in AI Bridge: {model}', 'type': 'invalid_request_error'}
        }), 404
    actual_model = cfg.get_model_id(model) or model

    try:
        auth = _resolve(provider)
    except oauth.MissingCredentials as exc:
        return _auth_error(exc)

    # Provider speaks the Responses API natively (Codex/ChatGPT OAuth, DeepSeek):
    # forward the request untouched so tools, reasoning items and streaming match.
    if auth.protocol == 'responses':
        url = auth.base_url.rstrip('/') + '/responses'
        payload = {**data, 'model': actual_model}
        if 'deepseek.com' in auth.base_url.lower() and 'tools' in payload:
            payload['tools'] = _deepseek_safe_tools(payload.get('tools'), actual_model)
        # O backend do ChatGPT (Codex OAuth) recusa a requisição sem "store": false
        # explícito; outros provedores Responses decidem por conta própria.
        if (auth.source == 'codex' or 'chatgpt.com' in auth.base_url) and 'store' not in payload:
            payload['store'] = False
        return _passthrough(auth, url, payload,
                            bool(data.get('stream')), provider=provider)

    try:
        chat_request = responses_api.to_chat_request(
            data, actual_model, supports_reasoning=bool(provider.get('supports_reasoning')))
    except ValueError as exc:
        return jsonify({'error': {'message': str(exc), 'type': 'invalid_request_error'}}), 400

    headers = auth.headers
    url = auth.base_url.rstrip('/') + '/chat/completions'
    try:
        if data.get('stream'):
            # Open and validate before committing SSE headers so upstream HTTP
            # failures retain the endpoint's normal HTTP status and JSON body.
            stream_ctx = httpx.stream(
                'POST', url, json={**chat_request, 'stream': True}, headers=headers,
                timeout=httpx.Timeout(30.0, read=300.0),
            )
            upstream = stream_ctx.__enter__()
            if upstream.status_code != 200:
                try:
                    body = upstream.read().decode('utf-8', errors='replace')[:500]
                finally:
                    stream_ctx.__exit__(None, None, None)
                return jsonify({'error': {'message': body, 'type': 'upstream_error'}}), upstream.status_code

            def generate_responses():
                try:
                    yield from responses_api.stream_from_chat(upstream.iter_lines(), model)
                except httpx.TimeoutException:
                    yield 'event: error\ndata: ' + json.dumps({
                        'type': 'error', 'error': {'type': 'server_error', 'message': 'Upstream request timed out'}}) + '\n\n'
                except ValueError:
                    yield 'event: error\ndata: ' + json.dumps({
                        'type': 'error', 'error': {'type': 'server_error',
                                                  'message': 'Upstream streamed tool calls that cannot be represented'}}) + '\n\n'
                except Exception:
                    yield 'event: error\ndata: ' + json.dumps({
                        'type': 'error', 'error': {'type': 'server_error',
                                                  'message': 'Upstream streaming request failed'}}) + '\n\n'
                finally:
                    stream_ctx.__exit__(None, None, None)

            return Response(generate_responses(), content_type='text/event-stream',
                            headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'})

        # The adapter returns a valid Responses event sequence for streaming clients.
        resp = _post_json_resilient(provider, auth, url, chat_request)
        if resp.status_code != 200:
            return jsonify({
                'error': {'message': resp.text[:500], 'type': 'upstream_error'}
            }), resp.status_code
        response_data = responses_api.from_chat_response(resp.json(), model)
        return jsonify(response_data)
    except httpx.TimeoutException:
        return jsonify({'error': {'message': 'Request timed out', 'type': 'server_error'}}), 529
    except httpx.ConnectError:
        return jsonify({'error': {'message': 'Connection failed to provider', 'type': 'server_error'}}), 502
    except Exception as exc:
        log.exception('Unexpected error (Responses API)')
        return jsonify({'error': {'message': str(exc), 'type': 'server_error'}}), 500


@app.route('/v1/chat/completions', methods=['POST'])
def chat_completions():
    """OpenAI-compatible endpoint — for Codex, Cursor and other OpenAI clients."""
    data = request.get_json(force=True, silent=True) or {}
    model = data.get('model', '')

    provider, _actual_model = _select_target(model, _explicit_provider())
    if provider is None:
        return jsonify({
            'error': {
                'message': f'Model not found in AI Bridge: {model}',
                'type': 'invalid_request_error',
                'code': 'model_not_found',
            }
        }), 404

    actual_model = _actual_model
    req = {**data, 'model': actual_model}

    try:
        auth = _resolve(provider)
    except oauth.MissingCredentials as exc:
        return _auth_error(exc)

    if auth.protocol == 'responses':
        return jsonify({'error': {
            'message': 'Este provedor fala Responses API; use /v1/responses.',
            'type': 'invalid_request_error',
        }}), 501

    headers = auth.headers
    url = auth.base_url.rstrip('/') + '/chat/completions'
    stream = data.get('stream', False)


    try:
        if stream:
            def gen_oai():
                try:
                    with httpx.stream(
                        'POST', url, json=req, headers=headers,
                        timeout=httpx.Timeout(30.0, read=300.0),
                    ) as r:
                        if r.status_code != 200:
                            body = r.read()
                            yield f"data: {json.dumps({'error': {'message': body.decode('utf-8', errors='replace')}})}\n\n"
                            yield 'data: [DONE]\n\n'
                            return
                        for line in r.iter_lines():
                            if line:
                                yield line + '\n\n'
                except Exception as exc:
                    yield f"data: {json.dumps({'error': {'message': str(exc)}})}\n\n"
                    yield 'data: [DONE]\n\n'

            return Response(
                gen_oai(),
                content_type='text/event-stream',
                headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'},
            )

        resp = _post_json_resilient(provider, auth, url, req)
        if resp.status_code != 200:
            return jsonify({'error': {'message': resp.text[:500]}}), resp.status_code
        return jsonify(resp.json())

    except httpx.TimeoutException:
        return jsonify({'error': {'message': 'Request timed out', 'type': 'server_error'}}), 529
    except httpx.ConnectError as e:
        return jsonify({'error': {'message': f'Connection failed: {e}', 'type': 'server_error'}}), 502
    except Exception as e:
        log.exception('Unexpected proxy error (chat/completions)')
        return jsonify({'error': {'message': str(e), 'type': 'server_error'}}), 500


# ─── Server lifecycle ───────────────────────────────────────────────────────────

def _find_port(preferred: int) -> int:
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        s.bind(('127.0.0.1', preferred))
        s.close()
        return preferred
    except OSError:
        s.close()
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.bind(('127.0.0.1', 0))
    port = s.getsockname()[1]
    s.close()
    return port


def start() -> int:
    global _thread, _port, _server
    if _thread and _thread.is_alive():
        return _port  # type: ignore[return-value]
    # Standalone use must initialize authentication before binding. The desktop
    # host already supplies its private, ephemeral credential.
    if not _LOCAL_AUTH_TOKEN:
        proxy_auth.ensure_bootstrap()
        if not proxy_auth.enforced():
            raise RuntimeError('Não foi possível inicializar a autenticação do gateway.')
    from werkzeug.serving import make_server
    preferred = cfg.get_port()
    try:
        _server = make_server('127.0.0.1', preferred, app, threaded=True)
    except OSError:
        _server = make_server('127.0.0.1', 0, app, threaded=True)
    _port = int(_server.server_port)
    logging.getLogger('werkzeug').setLevel(logging.ERROR)
    _thread = threading.Thread(target=_server.serve_forever, daemon=True, name='ai-bridge-proxy')
    _thread.start()
    return _port  # type: ignore[return-value]


def stop() -> None:
    global _thread, _port, _server
    server, thread = _server, _thread
    _server = None
    _thread = None
    _port = None
    if server is not None:
        server.shutdown()
        server.server_close()
    if thread is not None and thread is not threading.current_thread():
        thread.join(timeout=3)


def get_port() -> int | None:
    return _port


def is_running() -> bool:
    return _thread is not None and _thread.is_alive()
