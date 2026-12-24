"""Bridge-owned OAuth login (PKCE) used when the CLI has no session.

Flow:
1. ``begin(provider)`` builds the authorize URL, remembers verifier/state and,
   when possible, starts the local callback server on the redirect URI that the
   provider client registered (Codex: http://localhost:1455/auth/callback).
2. The UI opens that URL in the browser.
3. The provider redirects to the local callback with ``code``; the handler calls
   ``complete()``, which exchanges the code and stores the session in the same
   file the CLI uses.
4. The page tells the user to return to the app.

State lives in memory only (single-user desktop app); nothing secret is logged.
"""
from __future__ import annotations

import html
import http.server
import logging
import hashlib
import json
import secrets
import threading
import time
import urllib.parse
from dataclasses import dataclass
from typing import Optional

from . import oauth

log = logging.getLogger(__name__)

PENDING_TTL_SECONDS = 900
_PENDING: dict[str, 'PendingLogin'] = {}
_SERVERS: dict[str, http.server.HTTPServer] = {}
_PROCESSING: dict[str, str] = {}
_CANCELED: set[str] = set()
_LOCK = threading.RLock()


@dataclass
class PendingLogin:
    provider_name: str
    source: str
    verifier: str
    redirect_uri: str
    created_at: float
    profile_digest: str = ''


def _profile_digest(provider: dict) -> str:
    identity = [provider.get('name'), provider.get('base_url'), provider.get('auth')]
    return hashlib.sha256(json.dumps(identity, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def _prune():
    now = time.time()
    expired_servers = []
    with _LOCK:
        for state, pending in list(_PENDING.items()):
            if now - pending.created_at > PENDING_TTL_SECONDS:
                _PENDING.pop(state, None)
                server = _SERVERS.pop(state, None)
                if server is not None:
                    expired_servers.append(server)
    for server in expired_servers:
        _shutdown_server_async(server)


def _shutdown_server(server: http.server.HTTPServer) -> None:
    try:
        server.shutdown()
    finally:
        server.server_close()


def _shutdown_server_async(server: http.server.HTTPServer) -> None:
    threading.Thread(target=_shutdown_server, args=(server,), daemon=True,
                     name='ab-oauth-callback-close').start()


def _consume_pending(state: str) -> tuple[Optional[PendingLogin], Optional[http.server.HTTPServer]]:
    if not state or len(state) > 256:
        return None, None
    with _LOCK:
        pending = _PENDING.pop(state, None)
        server = _SERVERS.pop(state, None)
    return pending, server


def cancel_provider(provider_name: str) -> None:
    with _LOCK:
        states = [state for state, pending in _PENDING.items()
                  if pending.provider_name == provider_name]
        for state, active_provider in _PROCESSING.items():
            if active_provider == provider_name:
                _CANCELED.add(state)
    for state in states:
        cancel(state)


def cancel_from_callback(state: str) -> bool:
    pending, server = _consume_pending(state)
    if pending is None:
        return False
    if server is not None:
        _shutdown_server_async(server)
    return True


def _page(message: str, ok: bool) -> str:
    color = '#34d399' if ok else '#f87171'
    return (
        '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">'
        '<title>AI Bridge — login</title></head>'
        '<body style="font-family:system-ui;background:#0b0f19;color:#e5e7eb;'
        'display:flex;align-items:center;justify-content:center;height:100vh;margin:0">'
        f'<div style="text-align:center;max-width:34rem;padding:24px">'
        f'<h2 style="color:{color};margin:0 0 8px">AI Bridge</h2>'
        f'<p style="color:#cbd5e1">{html.escape(message)}</p>'
        '<p style="color:#64748b;font-size:13px">Pode fechar esta aba e voltar ao AI Bridge.</p>'
        '</div></body></html>'
    )


def _make_handler(callback_path: str):
    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802 - stdlib naming
            parsed = urllib.parse.urlparse(self.path)
            if parsed.path != callback_path:
                self.send_response(404)
                self.end_headers()
                return
            query = urllib.parse.parse_qs(parsed.query)
            state = (query.get('state') or [''])[0]
            code = (query.get('code') or [''])[0]
            error = (query.get('error') or [''])[0]
            try:
                if error:
                    if not cancel_from_callback(state):
                        raise ValueError('Login expirado ou desconhecido.')
                    body, status = _page('Login cancelado pelo provedor.', False), 400
                elif not code:
                    raise ValueError('Callback OAuth sem código de autorização.')
                else:
                    complete(state, code)
                    body, status = _page('Login concluído com sucesso.', True), 200
            except Exception as exc:  # noqa: BLE001 - details may contain secrets
                log.warning('oauth callback failed (%s)', type(exc).__name__)
                body, status = _page('Falha no login. Volte ao Parallax e tente novamente.', False), 400
            payload = body.encode('utf-8')
            self.send_response(status)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        def log_message(self, *args):  # silence per-request logging
            return

    return Handler


def _start_callback_server(redirect_uri: str, state: str) -> Optional[http.server.HTTPServer]:
    parsed = urllib.parse.urlsplit(redirect_uri)
    host = parsed.hostname or '127.0.0.1'
    port = parsed.port or (443 if parsed.scheme == 'https' else 80)
    path = parsed.path or '/'
    handler = _make_handler(path)
    try:
        server = http.server.HTTPServer((host, port), handler)
    except OSError as exc:
        raise ValueError(
            f'Não consegui abrir {host}:{port} para receber o login ({exc}). '
            'Feche um login em andamento (codex login) e tente de novo.'
        ) from exc
    threading.Thread(target=server.serve_forever, daemon=True, name='ab-oauth-callback').start()
    with _LOCK:
        _SERVERS[state] = server
    return server


def begin(provider: dict, redirect_uri: str = '') -> dict:
    """Create a pending login, start the callback server and return the URL."""
    auth = provider.get('auth') or {}
    source = oauth.get_source(str(auth.get('source', '')))
    verifier, challenge = oauth.new_pkce_pair()
    state = secrets.token_urlsafe(24)

    redirect = (redirect_uri or str(auth.get('redirect_uri') or '')
                or getattr(source, 'callback_url', '') or '')
    if not redirect:
        redirect = 'http://127.0.0.1:0/oauth/callback'  # substituído abaixo

    parsed_redirect = urllib.parse.urlsplit(redirect)
    try:
        parsed_redirect.port  # force validation of malformed/out-of-range ports
    except ValueError as exc:
        raise ValueError('Callback OAuth local inválido.') from exc
    if (parsed_redirect.scheme != 'http' or parsed_redirect.hostname not in {'127.0.0.1', 'localhost'}
            or parsed_redirect.username or parsed_redirect.password):
        raise ValueError('Por segurança, o callback OAuth precisa usar HTTP em localhost.')

    if ':0/' in redirect:
        # Porta livre escolhida pelo SO, depois de subir o servidor.
        try:
            parsed = urllib.parse.urlsplit(redirect)
            temp = http.server.HTTPServer((parsed.hostname or '127.0.0.1', 0), _make_handler(parsed.path or '/'))
            port = temp.server_address[1]
            redirect = f'http://{parsed.hostname or "127.0.0.1"}:{port}{parsed.path or "/"}'
            _prune()
            with _LOCK:
                _PENDING[state] = PendingLogin(
                    provider_name=str(provider.get('name', '')), source=source.name,
                    verifier=verifier, redirect_uri=redirect, created_at=time.time(), profile_digest=_profile_digest(provider),
                )
                _SERVERS[state] = temp
            threading.Thread(target=temp.serve_forever, daemon=True, name='ab-oauth-callback').start()
        except Exception:
            cancel(state)
            raise
    else:
        _prune()
        with _LOCK:
            _PENDING[state] = PendingLogin(
                provider_name=str(provider.get('name', '')), source=source.name,
                verifier=verifier, redirect_uri=redirect, created_at=time.time(), profile_digest=_profile_digest(provider),
            )
        try:
            _start_callback_server(redirect, state)
        except Exception:
            cancel(state)
            raise

    # Encerra o servidor se o usuário abandonar o login.
    def _expire():
        time.sleep(PENDING_TTL_SECONDS)
        cancel(state)
    threading.Thread(target=_expire, daemon=True, name='ab-oauth-expire').start()

    try:
        url = oauth.authorize_url(
            source, redirect, state,
            client_id=str(auth.get('client_id', '') or ''),
            challenge=challenge,
        )
    except Exception:
        cancel(state)
        raise
    return {'url': url, 'state': state, 'source': source.name, 'redirect_uri': redirect}


def complete(state: str, code: str) -> oauth.Token:
    with _LOCK:
        pending = _PENDING.get(state)
    if pending is None:
        raise ValueError('Login expirado ou desconhecido. Comece o login novamente.')
    if time.time() - pending.created_at > PENDING_TTL_SECONDS:
        cancel(state)
        raise ValueError('Login expirado. Comece o fluxo OAuth novamente.')
    from . import config as cfg  # local import to avoid cycles

    provider = next((candidate for candidate in cfg.get_providers()
                     if candidate['name'] == pending.provider_name), None)
    if provider is None:
        cancel(state)
        raise ValueError('O perfil OAuth foi removido. Inicie o login novamente.')
    auth = dict(provider.get('auth') or {})
    if pending.profile_digest and pending.profile_digest != _profile_digest(provider):
        cancel(state)
        raise ValueError('O perfil OAuth mudou. Inicie o login novamente.')
    profile_digest = _profile_digest(provider)
    with _LOCK:
        if _PENDING.get(state) is not pending:
            raise ValueError('Login cancelado ou expirado. Inicie o login novamente.')
        _PENDING.pop(state, None)
        server = _SERVERS.pop(state, None)
        _PROCESSING[state] = pending.provider_name
    if server is not None:
        _shutdown_server_async(server)
    source = oauth.get_source(pending.source)
    try:
        token = oauth.exchange_code(source, code=code, verifier=pending.verifier,
                                    redirect_uri=pending.redirect_uri,
                                    client_id=str(auth.get('client_id', '') or ''),
                                    client_secret=str(auth.get('client_secret', '') or ''),
                                    token_url=str(auth.get('token_url', '') or ''),
                                    persist=False)
        with oauth.provider_guard(pending.provider_name), cfg.CONFIG_LOCK, _LOCK:
            current = next((candidate for candidate in cfg.get_providers()
                            if candidate['name'] == pending.provider_name), None)
            if state in _CANCELED or current is None or _profile_digest(current) != profile_digest:
                raise ValueError('Login cancelado ou perfil OAuth alterado durante a autenticação.')
            # Serialize the final authorization check and keyring commit with
            # cancel()/cancel_provider(). Otherwise a cancellation can land after
            # the check but before persistence, storing a cancelled login.
            # Browser OAuth belongs to Parallax's own keyring profile. Do not
            # overwrite or synchronize the credential file of the provider CLI.
            oauth.set_credential_mode(current, 'parallax')
            oauth.store_provider_token(pending.provider_name, token)
            oauth.invalidate(pending.provider_name)
    finally:
        with _LOCK:
            _PROCESSING.pop(state, None)
            _CANCELED.discard(state)
    return token


def cancel(state: str = '') -> None:
    with _LOCK:
        states = [state] if state else list(_PENDING)
        if state and state in _PROCESSING:
            _CANCELED.add(state)
        elif not state:
            _CANCELED.update(_PROCESSING)
        servers = []
        for key in states:
            _PENDING.pop(key, None)
            server = _SERVERS.pop(key, None)
            if server is not None:
                servers.append(server)
    for server in servers:
        _shutdown_server_async(server)
