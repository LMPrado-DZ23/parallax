"""OAuth credentials for AI Bridge providers.

A provider can authenticate in two ways:

* **API key** (existing behaviour): the key lives in the OS keyring and is sent
  as ``Authorization: Bearer <key>`` to the provider ``base_url``.
* **OAuth** (new): the token comes from an OAuth session. The bridge first
  reuses the session a CLI already stored (``codex login``, ``claude``,
  ``gemini``) and refreshes it with the same token endpoint. When no session
  exists, ``ai_bridge.pkce`` starts the bridge's own PKCE/browser flow.

Providers opt in with::

    {"name": "Codex", "base_url": "...", "auth": {"kind": "oauth", "source": "codex", "credential_mode": "parallax"}}

``resolve()`` returns everything a route needs to talk to the upstream:
headers (with a valid bearer token), base URL and wire protocol
(``chat``, ``responses`` or ``anthropic``). Tokens created by Parallax and
refreshed tokens are stored in the Parallax OS keyring. Reading an existing
CLI session requires explicit ``cli-consented`` mode. Writing rotated tokens
back to supported CLI stores is a separate, opt-in consent and is disabled by
default.
"""
from __future__ import annotations

import base64
import json
import logging
import os
import tempfile
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

import httpx

try:  # Python 3.11+; usado apenas pelo adaptador do Wrangler
    import tomllib
except ImportError:  # pragma: no cover - Python 3.10
    tomllib = None  # type: ignore[assignment]


log = logging.getLogger(__name__)

# Refresh a token slightly before it actually expires.
EXPIRY_SKEW_SECONDS = 90
USER_AGENT = 'ai-bridge/1.0.0'


class MissingCredentials(RuntimeError):
    """Raised when an OAuth provider has no usable session."""

    def __init__(self, provider_name: str, source: str, hint: str = ''):
        self.provider_name = provider_name
        self.source = source
        self.hint = hint
        message = (
            f'Sessão OAuth não encontrada para o provedor "{provider_name}" '
            f'(fonte: {source}).'
        )
        if hint:
            message += f' {hint}'
        super().__init__(message)


class ConfigurationError(MissingCredentials):
    """Raised when the provider is missing required configuration (ex.: base_url)."""



@dataclass
class Token:
    access_token: str
    refresh_token: str = ''
    expires_at: float = 0.0
    account_id: str = ''
    id_token: str = ''
    extra: dict = field(default_factory=dict)

    def expired(self, skew: float = EXPIRY_SKEW_SECONDS) -> bool:
        if not self.expires_at:
            return False
        return self.expires_at <= time.time() + skew


@dataclass
class ResolvedAuth:
    """Everything needed to reach the upstream for one request."""

    headers: dict
    base_url: str
    protocol: str
    source: str = 'api_key'
    account_id: str = ''
    refreshed: bool = False


# ─── Helpers ───────────────────────────────────────────────────────────────────

def _jwt_exp(token: str) -> float:
    """Read ``exp`` from a JWT without verifying it (we only need scheduling)."""
    try:
        payload = token.split('.')[1]
        payload += '=' * (-len(payload) % 4)
        data = json.loads(base64.urlsafe_b64decode(payload.encode('ascii')))
        exp = data.get('exp')
        return float(exp) if exp else 0.0
    except Exception:
        return 0.0


def _file_identity(path: Path) -> tuple[int, int, int, int, int]:
    info = path.stat()
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns


def _read_existing_cli_file(path: Path) -> tuple[Path, bytes, tuple[int, int, int, int, int]]:
    try:
        target = path.resolve(strict=True)
        identity_before = _file_identity(target)
        content = target.read_bytes()
        identity = _file_identity(target)
    except OSError:
        raise ValueError('CLI credential file cannot be safely read; refresh write-back refused') from None
    if identity_before != identity:
        raise ValueError('CLI credential file changed while being read; refresh write-back refused')
    return target, content, identity


def _atomic_replace_text(path: Path, text: str, *, expected_content: bytes | None = None,
                         expected_identity: tuple[int, int, int, int, int] | None = None):
    path = path.resolve(strict=False)
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        existing_mode = path.stat().st_mode
    except FileNotFoundError:
        existing_mode = None
    if expected_identity is not None:
        try:
            if _file_identity(path) != expected_identity or path.read_bytes() != expected_content:
                raise ValueError('CLI credential file changed during refresh; write-back refused')
        except OSError:
            raise ValueError('CLI credential file changed during refresh; write-back refused') from None
    descriptor, temporary_name = tempfile.mkstemp(
        prefix=f'.{path.name}.', suffix='.ai-bridge.tmp', dir=path.parent)
    temporary_path = Path(temporary_name)
    replaced = False
    try:
        with os.fdopen(descriptor, 'w', encoding='utf-8') as stream:
            stream.write(text)
            stream.flush()
            os.fsync(stream.fileno())
        if existing_mode is not None:
            os.chmod(temporary_path, existing_mode)
        if expected_identity is not None:
            try:
                if _file_identity(path) != expected_identity or path.read_bytes() != expected_content:
                    raise ValueError('CLI credential file changed during refresh; write-back refused')
            except OSError:
                raise ValueError('CLI credential file changed during refresh; write-back refused') from None
        os.replace(temporary_path, path)
        replaced = True
    finally:
        if not replaced:
            try:
                os.close(descriptor)
            except OSError:
                pass
            try:
                temporary_path.unlink(missing_ok=True)
            except OSError:
                pass


def _atomic_write(path: Path, data: dict, *, expected_content: bytes | None = None,
                  expected_identity: tuple[int, int, int, int, int] | None = None):
    _atomic_replace_text(path, json.dumps(data, indent=2), expected_content=expected_content,
                         expected_identity=expected_identity)


def _load_existing_cli_document(path: Path) -> tuple[dict, Path, bytes, tuple[int, int, int, int, int]]:
    """Load an existing CLI credential document before opted-in write-back.

    Refresh write-back must never turn a missing, unreadable, malformed, or
    unrelated credential file into a new document. The usable rotated token is
    already stored in Parallax's keyring before this operation is attempted.
    """
    try:
        target, original_content, identity = _read_existing_cli_file(path)
        data = json.loads(original_content.decode('utf-8'))
    except (OSError, UnicodeError, ValueError):
        raise ValueError('CLI credential file cannot be safely read; refresh write-back refused') from None
    if not isinstance(data, dict):
        raise TypeError('CLI credential file has an unsupported structure; refresh write-back refused')
    return data, target, original_content, identity


def _home(*parts: str) -> Path:
    return Path.home().joinpath(*parts)


# ─── Sources ───────────────────────────────────────────────────────────────────

class OAuthSource:
    """Common behaviour for providers authenticated with OAuth."""

    supports_cli_refresh_writeback = False

    name = ''
    label = ''
    default_base_url = ''
    default_protocol = 'chat'
    token_url = ''
    client_id = ''
    client_secret = ''
    scope = ''
    callback_url = ''
    login_hint = ''

    # -- storage ---------------------------------------------------------
    def credentials_path(self) -> Path:  # pragma: no cover - overridden
        raise NotImplementedError

    def load(self) -> Optional[Token]:  # pragma: no cover - overridden
        raise NotImplementedError

    def save(self, token: Token) -> None:  # pragma: no cover - overridden
        raise NotImplementedError

    # -- wire ------------------------------------------------------------
    def headers(self, token: Token) -> dict:
        return {'Authorization': f'Bearer {token.access_token}'}

    def refresh_body(self, refresh_token: str, *, client_id: str, client_secret: str) -> dict:
        body = {'grant_type': 'refresh_token', 'refresh_token': refresh_token,
                'client_id': client_id}
        if client_secret:
            body['client_secret'] = client_secret
        if self.scope:
            body['scope'] = self.scope
        return body

    def default_client_id(self) -> str:
        return self.client_id

    def default_client_secret(self) -> str:
        return self.client_secret

    # -- token lifecycle --------------------------------------------------
    def refresh(self, token: Token, *, client_id: str = '', client_secret: str = '',
                token_url: str = '') -> Optional[Token]:
        if not token.refresh_token:
            return None
        url = token_url or self.token_url
        cid = client_id or self.default_client_id()
        secret = client_secret or self.default_client_secret()
        if not url or not cid:
            log.warning('%s: refresh sem token_url/client_id configurado', self.name)
            return None
        body = self.refresh_body(token.refresh_token, client_id=cid, client_secret=secret)
        try:
            resp = httpx.post(url, json=body, timeout=httpx.Timeout(20.0, read=60.0),
                              headers={'Content-Type': 'application/json', 'User-Agent': USER_AGENT})
        except httpx.HTTPError as exc:
            log.warning('%s: falha de rede ao renovar token: %s', self.name, exc)
            return None
        if resp.status_code != 200:
            log.warning('%s: refresh recusado (%s)', self.name, resp.status_code)
            return None
        try:
            payload = resp.json()
        except ValueError:
            return None
        access = payload.get('access_token') or ''
        if not access:
            return None
        expires_in = float(payload.get('expires_in') or 0)
        expires_at = time.time() + expires_in if expires_in else _jwt_exp(access)
        return Token(
            access_token=access,
            refresh_token=payload.get('refresh_token') or token.refresh_token,
            expires_at=expires_at,
            account_id=token.account_id,
            id_token=payload.get('id_token') or token.id_token,
            extra=token.extra,
        )


class CodexSource(OAuthSource):
    """Session written by ``codex login`` (ChatGPT account)."""

    name = 'codex'
    supports_cli_refresh_writeback = True
    label = 'Codex / ChatGPT'
    default_base_url = 'https://chatgpt.com/backend-api/codex'
    default_protocol = 'responses'
    token_url = 'https://auth.openai.com/oauth/token'
    client_id = 'app_EMoamEEZ73f0CkXaXp7hrann'
    scope = 'openid profile email'
    callback_url = 'http://localhost:1455/auth/callback'
    login_hint = 'Rode `codex login` no terminal e tente novamente.'

    def credentials_path(self) -> Path:
        root = Path(os.environ.get('CODEX_HOME', _home('.codex')))
        return root / 'auth.json'

    def load(self) -> Optional[Token]:
        path = self.credentials_path()
        if not path.is_file():
            return None
        try:
            data = json.loads(path.read_text('utf-8'))
        except (OSError, ValueError):
            return None
        if str(data.get('auth_mode', '')).lower() != 'chatgpt':
            return None
        tokens = data.get('tokens') or {}
        access = tokens.get('access_token') or ''
        if not access:
            return None
        return Token(
            access_token=access,
            refresh_token=tokens.get('refresh_token') or '',
            expires_at=_jwt_exp(access),
            account_id=tokens.get('account_id') or '',
            id_token=tokens.get('id_token') or '',
        )

    def save(self, token: Token) -> None:
        data, path, original_content, identity = _load_existing_cli_document(self.credentials_path())
        if str(data.get('auth_mode', '')).lower() != 'chatgpt':
            raise ValueError('CLI credential file is not a supported Codex account session; refresh write-back refused')
        tokens = data.get('tokens')
        if (not isinstance(tokens, dict) or not isinstance(tokens.get('access_token'), str)
                or not tokens['access_token']):
            raise ValueError('CLI credential file has no supported Codex token document; refresh write-back refused')
        tokens.update({
            'access_token': token.access_token,
            'refresh_token': token.refresh_token,
            'account_id': token.account_id,
        })
        if token.id_token:
            tokens['id_token'] = token.id_token
        data['tokens'] = tokens
        data.setdefault('auth_mode', 'chatgpt')
        data['last_refresh'] = datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z')
        _atomic_write(path, data, expected_content=original_content, expected_identity=identity)

    def headers(self, token: Token) -> dict:
        headers = {
            'Authorization': f'Bearer {token.access_token}',
            'originator': 'codex_cli_rs',
            'User-Agent': USER_AGENT,
        }
        if token.account_id:
            headers['chatgpt-account-id'] = token.account_id
        return headers


class ClaudeSource(OAuthSource):
    """Session written by Claude Code (Anthropic OAuth)."""

    name = 'claude'
    supports_cli_refresh_writeback = True
    label = 'Claude Code (Anthropic)'
    default_base_url = 'https://api.anthropic.com/v1'
    default_protocol = 'anthropic'
    token_url = 'https://console.anthropic.com/v1/oauth/token'
    client_id = '9d1c250a-e61b-44d9-88ed-5944d1962f5e'
    scope = 'user:inference user:profile'
    callback_url = 'http://localhost:54545/callback'
    login_hint = 'Abra o Claude Code e faça login (`claude`), depois tente novamente.'

    def credentials_path(self) -> Path:
        override = os.environ.get('AI_BRIDGE_CLAUDE_CREDENTIALS')
        if override:
            return Path(override)
        return _home('.claude', '.credentials.json')

    def load(self) -> Optional[Token]:
        path = self.credentials_path()
        if not path.is_file():
            return None
        try:
            data = json.loads(path.read_text('utf-8'))
        except (OSError, ValueError):
            return None
        oauth = data.get('claudeAiOauth') or data
        access = oauth.get('accessToken') or oauth.get('access_token') or ''
        if not access:
            return None
        expires_ms = float(oauth.get('expiresAt') or oauth.get('expires_at') or 0)
        expires_at = expires_ms / 1000.0 if expires_ms > 1e11 else expires_ms
        return Token(
            access_token=access,
            refresh_token=oauth.get('refreshToken') or oauth.get('refresh_token') or '',
            expires_at=expires_at or _jwt_exp(access),
            account_id=oauth.get('subscriptionType') or '',
        )

    def save(self, token: Token) -> None:
        data, path, original_content, identity = _load_existing_cli_document(self.credentials_path())
        if 'claudeAiOauth' not in data:
            # Some supported Claude CLI versions keep OAuth fields at the root.
            oauth = data
        else:
            oauth = data['claudeAiOauth']
            if not isinstance(oauth, dict):
                raise ValueError('CLI credential file has an unsupported Claude token structure; refresh write-back refused')
        if not any(isinstance(oauth.get(key), str) and oauth[key]
                   for key in ('accessToken', 'access_token')):
            raise ValueError('CLI credential file has no supported Claude token document; refresh write-back refused')
        oauth['accessToken'] = token.access_token
        if token.refresh_token:
            oauth['refreshToken'] = token.refresh_token
        if token.expires_at:
            oauth['expiresAt'] = int(token.expires_at * 1000)
        _atomic_write(path, data, expected_content=original_content, expected_identity=identity)

    def headers(self, token: Token) -> dict:
        return {
            'Authorization': f'Bearer {token.access_token}',
            'anthropic-version': '2023-06-01',
            'anthropic-beta': 'oauth-2025-04-20',
            'User-Agent': USER_AGENT,
        }


class GeminiSource(OAuthSource):
    """Session written by gemini-cli (Google OAuth)."""

    name = 'gemini'
    supports_cli_refresh_writeback = True
    label = 'Gemini CLI (Google)'
    default_base_url = 'https://generativelanguage.googleapis.com/v1beta/openai'
    default_protocol = 'chat'
    token_url = 'https://oauth2.googleapis.com/token'
    callback_url = 'http://localhost:8085/oauth2callback'
    # Client público do gemini-cli; o secret (se exigido) vem de
    # AI_BRIDGE_GEMINI_CLIENT_SECRET ou auth.client_secret.
    client_id = '681255809395-oo8ft2oprdrnp9e3aqf6av3hmdib135j.apps.googleusercontent.com'
    client_secret = ''
    scope = ('https://www.googleapis.com/auth/cloud-platform '
             'https://www.googleapis.com/auth/userinfo.email openid email profile')
    login_hint = 'Rode `gemini` e faça login, ou preencha auth.client_id/client_secret.'

    def credentials_path(self) -> Path:
        override = os.environ.get('AI_BRIDGE_GEMINI_CREDENTIALS')
        if override:
            return Path(override)
        return _home('.gemini', 'oauth_creds.json')

    def load(self) -> Optional[Token]:
        path = self.credentials_path()
        if not path.is_file():
            return None
        try:
            data = json.loads(path.read_text('utf-8'))
        except (OSError, ValueError):
            return None
        access = data.get('access_token') or ''
        if not access:
            return None
        expiry_ms = float(data.get('expiry_date') or 0)
        expires_at = expiry_ms / 1000.0 if expiry_ms > 1e11 else expiry_ms
        return Token(
            access_token=access,
            refresh_token=data.get('refresh_token') or '',
            expires_at=expires_at or _jwt_exp(access),
        )

    def save(self, token: Token) -> None:
        data, path, original_content, identity = _load_existing_cli_document(self.credentials_path())
        if not isinstance(data.get('access_token'), str) or not data['access_token']:
            raise ValueError('CLI credential file has no supported Gemini token document; refresh write-back refused')
        data['access_token'] = token.access_token
        if token.refresh_token:
            data['refresh_token'] = token.refresh_token
        if token.expires_at:
            data['expiry_date'] = int(token.expires_at * 1000)
        _atomic_write(path, data, expected_content=original_content, expected_identity=identity)

    def default_client_id(self) -> str:
        return os.environ.get('AI_BRIDGE_GEMINI_CLIENT_ID', '') or self.client_id

    def default_client_secret(self) -> str:
        return os.environ.get('AI_BRIDGE_GEMINI_CLIENT_SECRET', '') or self.client_secret


def _dig(data: dict, path: str, default=''):
    """Read ``a.b.c`` from nested dicts without raising."""
    cur = data
    for part in path.split('.'):
        if not isinstance(cur, dict) or part not in cur:
            return default
        cur = cur[part]
    return cur if cur is not None else default


class GcloudSource(OAuthSource):
    """gcloud Application Default Credentials (``gcloud auth application-default login``).

    O arquivo ADC não guarda access token: ele é obtido no refresh usando o
    client_id/client_secret públicos gravados no próprio arquivo.
    """

    name = 'gcloud'
    label = 'gcloud ADC (Google)'
    default_base_url = ''
    default_protocol = 'chat'
    token_url = 'https://oauth2.googleapis.com/token'
    scope = ''  # Google recusa scope no refresh deste fluxo
    login_hint = 'Rode `gcloud auth application-default login` e tente novamente.'

    def credentials_path(self) -> Path:
        override = os.environ.get('AI_BRIDGE_GCLOUD_ADC')
        if override:
            return Path(override)
        appdata = os.environ.get('APPDATA')
        candidates = []
        if appdata:
            candidates.append(Path(appdata) / 'gcloud' / 'application_default_credentials.json')
        candidates.append(_home('.config', 'gcloud', 'application_default_credentials.json'))
        for candidate in candidates:
            if candidate.is_file():
                return candidate
        return candidates[0]

    def load(self) -> Optional[Token]:
        path = self.credentials_path()
        if not path.is_file():
            return None
        try:
            data = json.loads(path.read_text('utf-8'))
        except (OSError, ValueError):
            return None
        if str(data.get('type', '')) != 'authorized_user' or not data.get('refresh_token'):
            return None
        return Token(
            access_token='',
            refresh_token=str(data.get('refresh_token') or ''),
            expires_at=0.0,
            extra={'client_id': str(data.get('client_id') or ''),
                   'client_secret': str(data.get('client_secret') or '')},
        )

    def save(self, token: Token) -> None:
        # O ADC é somente-leitura para nós: o refresh_token continua no arquivo.
        return None

    def refresh(self, token: Token, *, client_id: str = '', client_secret: str = '',
                token_url: str = '') -> Optional[Token]:
        return super().refresh(
            token,
            client_id=client_id or str(token.extra.get('client_id') or ''),
            client_secret=client_secret or str(token.extra.get('client_secret') or ''),
            token_url=token_url,
        )


class HuggingFaceSource(OAuthSource):
    """Token gravado por ``huggingface-cli login`` (router OpenAI-compatible)."""

    name = 'huggingface'
    label = 'Hugging Face'
    default_base_url = 'https://router.huggingface.co/v1'
    default_protocol = 'chat'
    login_hint = 'Rode `huggingface-cli login` (ou `hf auth login`) e tente novamente.'

    def credentials_path(self) -> Path:
        override = os.environ.get('AI_BRIDGE_HF_TOKEN_FILE')
        if override:
            return Path(override)
        hf_home = os.environ.get('HF_HOME')
        if hf_home:
            return Path(hf_home) / 'token'
        return _home('.cache', 'huggingface', 'token')

    def load(self) -> Optional[Token]:
        path = self.credentials_path()
        if not path.is_file():
            return None
        try:
            token = path.read_text('utf-8').strip()
        except OSError:
            return None
        if not token:
            return None
        return Token(access_token=token)


def _toml_flat_dump(data: dict) -> str:
    """Serialize a flat TOML table (all scalar values), used by the Wrangler config."""
    lines = []
    for key, value in data.items():
        if isinstance(value, bool):
            rendered = 'true' if value else 'false'
        elif isinstance(value, (int, float)):
            rendered = str(value)
        else:
            rendered = json.dumps(str(value))
        lines.append(f'{key} = {rendered}')
    return '\n'.join(lines) + '\n'


class CloudflareSource(OAuthSource):
    """Sessão do ``wrangler login`` (Workers AI / AI Gateway).

    O arquivo é TOML e guarda ``oauth_token``/``refresh_token``/``expiration_time``.
    O endpoint de inferência exige o ``account_id`` na URL, então o provedor
    precisa informar ``base_url`` (ex.:
    ``https://api.cloudflare.com/client/v4/accounts/<id>/ai/v1``).
    """

    name = 'cloudflare'
    supports_cli_refresh_writeback = True
    label = 'Cloudflare Wrangler (Workers AI)'
    default_base_url = ''
    default_protocol = 'chat'
    token_url = 'https://dash.cloudflare.com/oauth2/token'
    client_id = '54d11594-84e4-41aa-b438-e81b8fa78ee7'
    scope = ''
    login_hint = ('Rode `wrangler login` e informe a base_url '
                  'https://api.cloudflare.com/client/v4/accounts/<account_id>/ai/v1')

    def credentials_path(self) -> Path:
        override = os.environ.get('AI_BRIDGE_WRANGLER_CONFIG')
        if override:
            return Path(override)
        candidates = []
        appdata = os.environ.get('APPDATA')
        if appdata:
            candidates.append(Path(appdata) / '.wrangler' / 'config' / 'default.toml')
        candidates.append(_home('.wrangler', 'config', 'default.toml'))
        candidates.append(_home('.config', '.wrangler', 'config', 'default.toml'))
        for candidate in candidates:
            if candidate.is_file():
                return candidate
        return candidates[0]

    def _read(self) -> dict:
        path = self.credentials_path()
        if tomllib is None or not path.is_file():
            return {}
        try:
            return tomllib.loads(path.read_text('utf-8'))
        except (OSError, ValueError):
            return {}

    def load(self) -> Optional[Token]:
        data = self._read()
        access = str(data.get('oauth_token') or '')
        if not access:
            return None
        expires_at = 0.0
        raw_exp = data.get('expiration_time')
        if isinstance(raw_exp, str):
            try:
                expires_at = datetime.fromisoformat(raw_exp.replace('Z', '+00:00')).timestamp()
            except ValueError:
                expires_at = 0.0
        return Token(
            access_token=access,
            refresh_token=str(data.get('refresh_token') or ''),
            expires_at=expires_at or _jwt_exp(access),
        )

    def save(self, token: Token) -> None:
        if tomllib is None:
            raise ValueError('TOML support is unavailable; refresh write-back refused')
        try:
            path, original_content, identity = _read_existing_cli_file(self.credentials_path())
            data = tomllib.loads(original_content.decode('utf-8'))
        except (OSError, UnicodeError, ValueError):
            raise ValueError('CLI credential file cannot be safely read; refresh write-back refused') from None
        if (not isinstance(data, dict) or not isinstance(data.get('oauth_token'), str)
                or not data['oauth_token']):
            raise ValueError('CLI credential file has no supported Wrangler token document; refresh write-back refused')
        data['oauth_token'] = token.access_token
        if token.refresh_token:
            data['refresh_token'] = token.refresh_token
        if token.expires_at:
            data['expiration_time'] = datetime.fromtimestamp(
                token.expires_at, timezone.utc).isoformat().replace('+00:00', 'Z')
        _atomic_replace_text(path, _toml_flat_dump(data), expected_content=original_content,
                             expected_identity=identity)


class CopilotSource(OAuthSource):
    """GitHub Copilot token from the GitHub CLI session (``gh auth login``).

    O CLI do Copilot usa o mesmo OAuth do ``gh``. A API do Copilot exige
    cabeçalhos de editor; ajuste ``base_url``/``auth.headers`` se o seu plano
    usar outro endpoint.
    """

    name = 'copilot'
    label = 'GitHub Copilot CLI'
    default_base_url = 'https://api.githubcopilot.com'
    default_protocol = 'chat'
    login_hint = 'Rode `gh auth login` (com escopo copilot) e tente novamente.'

    def credentials_path(self) -> Path:
        override = os.environ.get('AI_BRIDGE_GH_HOSTS')
        if override:
            return Path(override)
        appdata = os.environ.get('APPDATA')
        if appdata:
            return Path(appdata) / 'GitHub CLI' / 'hosts.yml'
        return _home('.config', 'gh', 'hosts.yml')

    def load(self) -> Optional[Token]:
        env_token = os.environ.get('GH_TOKEN') or os.environ.get('GITHUB_TOKEN')
        if env_token:
            return Token(access_token=env_token)
        path = self.credentials_path()
        if not path.is_file():
            return None
        try:
            text = path.read_text('utf-8', errors='replace')
        except OSError:
            return None
        import re
        match = re.search(r'oauth_token:\s*(\S+)', text)
        if not match:
            return None
        return Token(access_token=match.group(1))

    def save(self, token: Token) -> None:
        return None

    def headers(self, token: Token) -> dict:
        return {
            'Authorization': f'Bearer {token.access_token}',
            'Copilot-Integration-Id': 'vscode-chat',
            'Editor-Version': 'vscode/1.95.0',
        }


SOURCES = {source.name: source for source in (CodexSource(), ClaudeSource(), GeminiSource(),
                                             GcloudSource(), HuggingFaceSource(),
                                             CloudflareSource(), CopilotSource())}
_CACHE: dict[str, Token] = {}
_LOCK = threading.RLock()
_PROVIDER_LOCKS: dict[str, object] = {}
_WRITEBACK_FAILED: set[str] = set()


def _provider_lock(provider_name: str):
    """Serialize refresh and consent changes for one provider, not all providers."""
    with _LOCK:
        lock = _PROVIDER_LOCKS.get(provider_name)
        if lock is None:
            lock = threading.RLock()
            _PROVIDER_LOCKS[provider_name] = lock
        return lock


def provider_guard(provider_name: str):
    """Internal cross-module guard for provider mutations and token use."""
    return _provider_lock(provider_name)


# ─── PKCE (login próprio, quando não existe sessão da CLI) ─────────────────────

AUTHORIZE_URLS = {
    'codex': 'https://auth.openai.com/oauth/authorize',
    'claude': 'https://console.anthropic.com/oauth/authorize',
    'gemini': 'https://accounts.google.com/o/oauth2/v2/auth',
}

# Parâmetros extras que cada provedor espera no authorize.
AUTHORIZE_EXTRA = {
    'codex': {'id_token_add_organizations': 'true', 'codex_cli_simplified_flow': 'true'},
    'claude': {'code': 'true'},
    'gemini': {'access_type': 'offline', 'prompt': 'consent', 'include_granted_scopes': 'true'},
}


def new_pkce_pair() -> tuple[str, str]:
    """Return (verifier, challenge) using S256."""
    import hashlib
    import secrets

    verifier = secrets.token_urlsafe(64)
    digest = hashlib.sha256(verifier.encode('ascii')).digest()
    challenge = base64.urlsafe_b64encode(digest).decode('ascii').rstrip('=')
    return verifier, challenge


def authorize_url(source: OAuthSource, redirect_uri: str, state: str,
                  *, client_id: str = '', challenge: str = '') -> str:
    """Build the browser URL for the bridge's own OAuth login."""
    from urllib.parse import urlencode

    name = source.name
    if name not in AUTHORIZE_URLS:
        raise ValueError(f'Login OAuth próprio não configurado para {name!r}.')
    cid = client_id or source.default_client_id()
    if not cid:
        raise ValueError(
            f'{name}: client_id não configurado. Preencha auth.client_id ou a variável de ambiente.'
        )
    params = {
        'response_type': 'code',
        'client_id': cid,
        'redirect_uri': redirect_uri,
        'scope': source.scope or 'openid profile email',
        'state': state,
    }
    if challenge:
        params['code_challenge'] = challenge
        params['code_challenge_method'] = 'S256'
    params.update(AUTHORIZE_EXTRA.get(name, {}))
    return AUTHORIZE_URLS[name] + '?' + urlencode(params)


def exchange_code(source: OAuthSource, *, code: str, verifier: str, redirect_uri: str,
                  client_id: str = '', client_secret: str = '', token_url: str = '',
                  persist: bool = False) -> Token:
    """Trade the authorization code; persistence is opt-in for callers."""
    url = token_url or source.token_url
    cid = client_id or source.default_client_id()
    secret = client_secret or source.default_client_secret()
    if not url or not cid:
        raise ValueError(f'{source.name}: endpoint/client_id de token não configurado.')
    body = {
        'grant_type': 'authorization_code',
        'code': code,
        'redirect_uri': redirect_uri,
        'client_id': cid,
        'code_verifier': verifier,
    }
    if secret:
        body['client_secret'] = secret
    resp = httpx.post(url, json=body, timeout=httpx.Timeout(20.0, read=60.0),
                      headers={'Content-Type': 'application/json', 'User-Agent': USER_AGENT})
    if resp.status_code != 200:
        raise ValueError(f'{source.name}: troca de código recusada ({resp.status_code}).')
    payload = resp.json()
    access = payload.get('access_token') or ''
    if not access:
        raise ValueError(f'{source.name}: resposta sem access_token.')
    expires_in = float(payload.get('expires_in') or 0)
    token = Token(
        access_token=access,
        refresh_token=payload.get('refresh_token') or '',
        expires_at=time.time() + expires_in if expires_in else _jwt_exp(access),
        id_token=payload.get('id_token') or '',
    )
    if source.name == 'codex':
        account_id = _account_id_from_jwt(token.id_token) or _account_id_from_jwt(access)
        token.account_id = account_id
    if persist:
        source.save(token)
    return token


def _account_id_from_jwt(token: str) -> str:
    try:
        payload = token.split('.')[1]
        payload += '=' * (-len(payload) % 4)
        data = json.loads(base64.urlsafe_b64decode(payload.encode('ascii')))
        auth = data.get('https://api.openai.com/auth') or {}
        return str(auth.get('chatgpt_account_id') or auth.get('account_id') or '')
    except Exception:
        return ''




def get_source(name: str) -> OAuthSource:
    try:
        return SOURCES[name]
    except KeyError:
        options = ', '.join(sorted(SOURCES))
        raise ValueError(f'Fonte OAuth desconhecida: {name!r} (opções: {options}).')


def is_oauth(provider: dict) -> bool:
    auth = provider.get('auth') or {}
    return str(auth.get('kind', '')).lower() == 'oauth'


def invalidate(provider_name: str) -> None:
    with _provider_lock(provider_name):
        with _LOCK:
            _CACHE.pop(provider_name, None)
            _WRITEBACK_FAILED.discard(provider_name)


def _keyring_token_key(provider_name: str) -> str:
    return f'oauth-session::{provider_name}'


def _credential_hint(source: OAuthSource, mode: str) -> str:
    if mode == 'cli-consented':
        return source.login_hint
    return 'Conecte esta conta pelo botão Entrar no Parallax.'


def _read_keyring_token(provider_name: str) -> Optional[Token]:
    from . import config as cfg
    raw = cfg._get_key(_keyring_token_key(provider_name))
    if not raw:
        return None
    try:
        data = json.loads(raw)
        access = data.get('access_token')
        if not isinstance(access, str) or not access:
            return None
        return Token(access_token=access,
                     refresh_token=str(data.get('refresh_token') or ''),
                     expires_at=float(data.get('expires_at') or 0),
                     account_id=str(data.get('account_id') or ''),
                     id_token=str(data.get('id_token') or ''),
                     extra=data.get('extra') if isinstance(data.get('extra'), dict) else {})
    except (TypeError, ValueError, json.JSONDecodeError):
        return None


def store_provider_token(provider_name: str, token: Token) -> None:
    """Persist an OAuth token only in Parallax's OS keyring and verify it."""
    from . import config as cfg
    with _provider_lock(provider_name):
        key = _keyring_token_key(provider_name)
        raw = json.dumps({'access_token': token.access_token,
                          'refresh_token': token.refresh_token,
                          'expires_at': token.expires_at,
                          'account_id': token.account_id,
                          'id_token': token.id_token,
                          'extra': token.extra}, separators=(',', ':'))
        cfg._set_key(key, raw)
        stored = cfg._get_key(key)
        if stored != raw:
            raise RuntimeError('O armazenamento seguro do sistema não confirmou a sessão OAuth do Parallax.')


def delete_provider_token(provider_name: str) -> None:
    from . import config as cfg
    with _provider_lock(provider_name):
        key = _keyring_token_key(provider_name)
        cfg._delete_key(key)
        if cfg._get_key(key):
            raise RuntimeError('O sistema não confirmou a revogação local da sessão OAuth do Parallax.')
        with _LOCK:
            _CACHE.pop(provider_name, None)


def set_credential_mode(provider: dict, mode: str) -> None:
    """Set OAuth source mode after an explicit user action."""
    if mode not in {'parallax', 'cli-consented'}:
        raise ValueError('unsupported OAuth credential mode')
    if not is_oauth(provider):
        raise ValueError('OAuth provider required')
    from . import config as cfg
    name = str(provider.get('name', ''))
    with _provider_lock(name):
        provider = cfg.get_provider(name) or provider
        auth = dict(provider.get('auth') or {})
        current_mode = str(auth.get('credential_mode') or 'parallax')
        stored_token = ''
        if current_mode != mode:
            # Switching credential origins invalidates any cached/copied token.
            stored_token = cfg._get_key(_keyring_token_key(name))
            delete_provider_token(name)
            auth['cli_refresh_writeback'] = False
        if mode != 'cli-consented':
            auth['cli_refresh_writeback'] = False
        auth['credential_mode'] = mode
        try:
            cfg.set_oauth_auth(name, auth)
        except Exception:
            if stored_token:
                key = _keyring_token_key(name)
                cfg._set_key(key, stored_token)
                if cfg._get_key(key) != stored_token:
                    raise RuntimeError('A alteração falhou e o keyring não confirmou a restauração da sessão OAuth anterior.')
            with _LOCK:
                _CACHE.pop(name, None)
            raise
        with _LOCK:
            _CACHE.pop(name, None)
            _WRITEBACK_FAILED.discard(name)


def set_cli_refresh_writeback(provider: dict, enabled: bool) -> None:
    """Explicitly opt in/out of writing rotated tokens to a CLI credential store."""
    if type(enabled) is not bool:
        raise ValueError('CLI refresh write-back consent must be a boolean')
    if not is_oauth(provider):
        raise ValueError('OAuth provider required')
    name = str(provider.get('name', ''))
    from . import config as cfg
    with _provider_lock(name):
        provider = cfg.get_provider(name) or provider
        auth = dict(provider.get('auth') or {})
        mode = str(auth.get('credential_mode') or 'parallax')
        if enabled:
            if mode != 'cli-consented':
                raise ValueError('CLI session read consent is required before refresh write-back')
            source = get_source(str(auth.get('source', '')))
            if not source.supports_cli_refresh_writeback:
                raise ValueError('This CLI credential store does not support refresh write-back')
        auth['cli_refresh_writeback'] = enabled
        cfg.set_oauth_auth(name, auth)
        with _LOCK:
            _WRITEBACK_FAILED.discard(name)
            _CACHE.pop(name, None)


def _load_or_refresh(provider: dict, *, force: bool = False) -> Token:
    name = str(provider.get('name', ''))
    with _provider_lock(name):
        return _load_or_refresh_locked(provider, force=force)


def _load_or_refresh_locked(provider: dict, *, force: bool = False) -> Token:
    from . import config as cfg
    configured = cfg.get_provider(str(provider.get('name', '')))
    if configured is not None:
        provider = configured
    auth = provider.get('auth') or {}
    source = get_source(str(auth.get('source', '')))
    name = str(provider.get('name', ''))

    mode = str(auth.get('credential_mode') or 'parallax')
    if mode not in {'parallax', 'cli-consented'}:
        raise MissingCredentials(name, source.name, 'Escolha explicitamente uma origem OAuth.')

    with _LOCK:
        token = None if force else _CACHE.get(name)

    if token is None:
        token = _read_keyring_token(name)
        if token is None and mode == 'cli-consented':
            token = source.load()
        if token is None:
            raise MissingCredentials(name, source.name, _credential_hint(source, mode))

    if not token.access_token or token.expired() or force:
        refreshed = source.refresh(
            token,
            client_id=str(auth.get('client_id', '') or ''),
            client_secret=str(auth.get('client_secret', '') or ''),
            token_url=str(auth.get('token_url', '') or ''),
        )
        if refreshed is None:
            raise MissingCredentials(name, source.name, source.login_hint)
        # Keep rotated refresh tokens private to Parallax. Never write them to
        # the CLI's credential file unless the user enabled separate write-back
        # consent for this provider.
        store_provider_token(name, refreshed)
        if (mode == 'cli-consented'
                and auth.get('cli_refresh_writeback') is True
                and source.supports_cli_refresh_writeback):
            try:
                source.save(refreshed)
            except Exception as exc:  # the Parallax keyring already owns the usable rotated token
                with _LOCK:
                    _WRITEBACK_FAILED.add(name)
                log.warning('%s: falha ao sincronizar a sessão CLI renovada (%s)',
                            source.name, type(exc).__name__)
            else:
                with _LOCK:
                    _WRITEBACK_FAILED.discard(name)
        token = refreshed

    with _LOCK:
        _CACHE[name] = token
    return token


def resolve(provider: dict, *, protocol: str = '', force_refresh: bool = False) -> ResolvedAuth:
    """Return headers/base_url/protocol for one provider (OAuth or API key)."""
    if str((provider.get('auth') or {}).get('kind', '')).lower() == 'cookie':
        cookie = str(provider.get('cookie') or provider.get('api_key') or '').strip()
        if not cookie and provider.get('env_key'):
            cookie = os.environ.get(str(provider['env_key']), '').strip()
        headers = {
            'Content-Type': 'application/json',
            'User-Agent': USER_AGENT,
        }
        if cookie:
            header_name = str((provider.get('auth') or {}).get('header') or 'Cookie')
            headers[header_name] = cookie
        return ResolvedAuth(
            headers=headers,
            base_url=str(provider.get('base_url', '')).rstrip('/'),
            protocol=protocol or str(provider.get('protocol', '') or 'chat'),
            source='cookie',
        )

    if not is_oauth(provider):
        key = str(provider.get('api_key') or '')
        if not key and provider.get('env_key'):
            key = os.environ.get(str(provider['env_key']), '')
        headers = {
            'Content-Type': 'application/json',
            'User-Agent': USER_AGENT,
        }
        if key.strip():
            headers['Authorization'] = f'Bearer {key.strip()}'
        return ResolvedAuth(
            headers=headers,
            base_url=str(provider.get('base_url', '')).rstrip('/'),
            protocol=protocol or str(provider.get('protocol', '') or 'chat'),
        )

    auth = provider.get('auth') or {}
    source = get_source(str(auth.get('source', '')))
    token = _load_or_refresh(provider, force=force_refresh)
    headers = {
        'Content-Type': 'application/json',
        'User-Agent': USER_AGENT,
        **source.headers(token),
    }
    base_url = str(provider.get('base_url', '') or source.default_base_url).rstrip('/')
    if not base_url:
        raise ConfigurationError(
            str(provider.get('name', '')), source.name,
            f'Informe a base_url do provedor (fonte {source.name} não tem padrão).',
        )
    return ResolvedAuth(
        headers=headers,
        base_url=base_url,
        protocol=protocol or str(provider.get('protocol', '') or source.default_protocol),
        source=source.name,
        account_id=token.account_id,
    )


def status(provider: dict) -> dict:
    """Non-secret status for the UI (never returns the token)."""
    if str((provider.get('auth') or {}).get('kind', '')).lower() == 'cookie':
        has_cookie = bool(provider.get('cookie'))
        return {'kind': 'cookie', 'has_key': has_cookie, 'has_cookie': has_cookie}

    if not is_oauth(provider):
        has_key = bool(provider.get('api_key'))
        if not has_key and provider.get('env_key'):
            has_key = bool(os.environ.get(str(provider['env_key']), ''))
        return {'kind': 'api_key', 'has_key': has_key,
                'env_key': provider.get('env_key', '')}
    auth = provider.get('auth') or {}
    source_name = str(auth.get('source', ''))
    try:
        source = get_source(source_name)
    except ValueError as exc:
        return {'kind': 'oauth', 'source': source_name, 'connected': False, 'error': str(exc)}
    mode = str(auth.get('credential_mode') or 'parallax')
    writeback_supported = source.supports_cli_refresh_writeback
    writeback_enabled = bool(mode == 'cli-consented' and auth.get('cli_refresh_writeback') is True)
    with _LOCK:
        writeback_failed = str(provider.get('name', '')) in _WRITEBACK_FAILED
    token = None
    try:
        with _LOCK:
            token = _CACHE.get(str(provider.get('name', '')))
        token = token or _read_keyring_token(str(provider.get('name', '')))
        if token is None and mode == 'cli-consented':
            token = source.load()
    except OSError:
        token = None
    if token is None:
        return {'kind': 'oauth', 'source': source_name, 'connected': False,
                'credential_mode': mode, 'hint': _credential_hint(source, mode),
                'cli_refresh_writeback_supported': writeback_supported,
                'cli_refresh_writeback': writeback_enabled,
                'cli_refresh_writeback_failed': writeback_failed}
    return {
        'kind': 'oauth',
        'source': source_name,
        'credential_mode': mode,
        'cli_refresh_writeback_supported': writeback_supported,
        'cli_refresh_writeback': writeback_enabled,
        'cli_refresh_writeback_failed': writeback_failed,
        'connected': True,
        'expires_at': token.expires_at,
        'expired': token.expired(0),
        'account_id': token.account_id,
    }

