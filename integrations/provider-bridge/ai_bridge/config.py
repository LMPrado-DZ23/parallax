import json
import logging
import os
import time
import shutil
import tempfile
from pathlib import Path
from typing import Optional
from threading import RLock

# Acquired after any provider guard. Never acquire a provider guard while held.
CONFIG_LOCK = RLock()

_keyring_error: str = ''

try:
    import keyring
    import keyring.errors
    _KEYRING_AVAILABLE = True
except ImportError as e:
    _KEYRING_AVAILABLE = False
    _keyring_error = str(e)
    logging.getLogger(__name__).warning(
        'keyring not available — API keys will NOT be persisted: %s', e
    )

log = logging.getLogger(__name__)

CONFIG_DIR = Path(os.environ.get('AI_BRIDGE_HOME', str(Path.home() / '.ai-bridge'))).expanduser()
CONFIG_FILE = CONFIG_DIR / 'config.json'
DEFAULT_PORT = 38771

def get_routing_policy() -> dict:
    stored = load().get('routing') or {}
    if not isinstance(stored, dict) or stored.get('allow_fallback') is not True:
        return {'allow_fallback': False, 'max_attempts': 1}
    try:
        attempts = max(1, min(5, int(stored.get('max_attempts', 1))))
    except (TypeError, ValueError):
        attempts = 1
    return {'allow_fallback': True, 'max_attempts': attempts}
_KEYRING_SERVICE = os.environ.get('AI_BRIDGE_KEYRING_SERVICE', 'ai-bridge')


def _default() -> dict:
    return {'providers': [], 'port': DEFAULT_PORT}


SETTINGS_DEFAULTS = {
    'close_to_tray': False,
    'start_with_windows': False,
    'start_minimized': False,
}


def load() -> dict:
    if not CONFIG_FILE.exists():
        return _default()
    try:
        data = json.loads(CONFIG_FILE.read_text('utf-8'))
    except json.JSONDecodeError:
        # Configuração corrompida: preserva o arquivo para diagnóstico em vez de
        # apagá-lo silenciosamente, e segue com os padrões.
        try:
            backup = CONFIG_FILE.with_name(f'config.corrupt-{int(time.time())}.json')
            CONFIG_FILE.replace(backup)
            log.error('config: JSON inválido; arquivo preservado em %s', backup.name)
        except OSError:
            log.error('config: JSON inválido e não foi possível preservar o arquivo')
        return _default()
    if not isinstance(data, dict):
        log.error('config: conteúdo inesperado; usando padrões')
        return _default()
    return data


def get_settings() -> dict:
    """Preferências de desktop com padrões garantidos."""
    data = load()
    stored = data.get('settings') if isinstance(data.get('settings'), dict) else {}
    merged = dict(SETTINGS_DEFAULTS)
    merged.update({k: v for k, v in stored.items() if k in SETTINGS_DEFAULTS})
    return merged


def update_settings(**changes) -> dict:
    with CONFIG_LOCK:
        data = load()
        stored = data.get('settings') if isinstance(data.get('settings'), dict) else {}
        settings = {**SETTINGS_DEFAULTS, **{k: v for k, v in stored.items() if k in SETTINGS_DEFAULTS}}
        for key, value in changes.items():
            if key in SETTINGS_DEFAULTS:
                settings[key] = bool(value) if isinstance(SETTINGS_DEFAULTS[key], bool) else value
        data['settings'] = settings
        save(data)
        return settings


def save(data: dict):
    CONFIG_DIR.mkdir(parents=True, exist_ok=True)
    # Concurrent saves in the same process must never share a temporary file.
    # Replacement remains on the same filesystem for atomic publication.
    fd, path = tempfile.mkstemp(prefix='.config-', suffix='.tmp', dir=CONFIG_DIR)
    tmp = Path(path)
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as stream:
            json.dump(data, stream, indent=2, ensure_ascii=False)
        # Windows may deny simultaneous replacements of the same destination.
        with CONFIG_LOCK:
            tmp.replace(CONFIG_FILE)
    finally:
        tmp.unlink(missing_ok=True)


# ─── Keyring helpers ────────────────────────────────────────────────────────

def _set_key(name: str, api_key: str):
    if not _KEYRING_AVAILABLE:
        return
    try:
        keyring.set_password(_KEYRING_SERVICE, name, api_key)
    except Exception as e:
        log.warning('keyring: could not save key for %r: %s', name, e)


def _get_key(name: str) -> str:
    if not _KEYRING_AVAILABLE:
        return ''
    try:
        return keyring.get_password(_KEYRING_SERVICE, name) or ''
    except Exception:
        return ''


def _delete_key(name: str):
    if not _KEYRING_AVAILABLE:
        return
    try:
        keyring.delete_password(_KEYRING_SERVICE, name)
    except Exception:
        pass


def _get_key_for_removal(name: str) -> str:
    if not _KEYRING_AVAILABLE:
        raise RuntimeError('O armazenamento seguro do sistema está indisponível.')
    try:
        return keyring.get_password(_KEYRING_SERVICE, name) or ''
    except Exception as exc:
        raise RuntimeError('Não foi possível consultar as credenciais locais.') from exc


def _restore_oauth_session_after_failed_config_save(name: str, token: str, cause: Exception):
    if not token:
        return
    key = f'oauth-session::{name}'
    _set_key(key, token)
    if _get_key(key) != token:
        raise RuntimeError('OAuth configuration was not saved and the previous local session could not be confirmed restored.') from cause


def _migrate_legacy_keys(data: dict) -> bool:
    """Move plaintext api_key fields from JSON into the system keyring.
    Returns True if any migration occurred (caller should re-save)."""
    migrated = False
    for p in data.get('providers', []):
        if 'api_key' in p:
            key = p.pop('api_key')
            if key:
                _set_key(p['name'], key)
            migrated = True
    return migrated


def _migrate_escaped_model_lines(data: dict) -> bool:
    """Repair model lists pasted with literal \\n separators instead of actual newlines."""
    changed = False
    for provider in data.get('providers', []):
        repaired = []
        for model in provider.get('models', []):
            model_id = str(model.get('id', ''))
            label = str(model.get('label', model_id))
            if r'\n' in model_id and label == model_id:
                parts = [part.strip() for part in model_id.split(r'\n') if part.strip()]
                if len(parts) > 1:
                    repaired.extend({'id': part, 'label': part} for part in parts)
                    changed = True
                    continue
            repaired.append(model)
        provider['models'] = repaired
    if changed:
        selected = data.get('active_model', '')
        for provider in data.get('providers', []):
            prefix = provider.get('name', '') + '/'
            if selected.startswith(prefix) and r'\n' in selected:
                first = selected[len(prefix):].split(r'\n', 1)[0].strip()
                data['active_model'] = prefix + first
                break
    return changed


# ─── Public API ─────────────────────────────────────────────────────────────

def get_providers() -> list:
    data = load()
    providers = data.get('providers', [])

    if any('api_key' in p for p in providers) and _migrate_legacy_keys(data):
        # Complete the existing keyring migration before creating any backup,
        # so a backup never duplicates plaintext API credentials.
        save(data)
        providers = data.get('providers', [])

    if _migrate_escaped_model_lines(data):
        if CONFIG_FILE.is_file():
            backup = CONFIG_FILE.with_name('config.json.ai-bridge-models-backup.json')
            if not backup.exists():
                shutil.copy2(CONFIG_FILE, backup)
        save(data)
        providers = data.get('providers', [])

    # OAuth providers carry no API key: the credential comes from oauth.resolve().
    def _public(provider: dict) -> dict:
        auth = provider.get('auth') or {}
        kind = str(auth.get('kind', '')).lower()
        if kind == 'oauth':
            return {**provider, 'api_key': '', 'cookie': ''}
        if kind == 'cookie':
            return {**provider, 'api_key': '', 'cookie': _get_key(_cookie_key(provider['name']))}
        return {**provider, 'api_key': _get_key(provider['name']), 'cookie': ''}

    return [_public(p) for p in providers]


def get_provider(name: str) -> Optional[dict]:
    """Return one provider (with its api_key when it is API-key based)."""
    for provider in get_providers():
        if provider['name'] == name:
            return provider
    return None



def get_api_key(name: str) -> str:
    """Return the stored API key for a provider, or '' if not found."""
    return _get_key(name)


def _cookie_key(name: str) -> str:
    return f'cookie::{name}'


def get_cookie(name: str) -> str:
    """Cookie de sessão (opt-in) guardado no keyring, nunca no JSON."""
    return _get_key(_cookie_key(name))


def get_port() -> int:
    return load().get('port', DEFAULT_PORT)


def add_provider(name: str, base_url: str, api_key: str, models: list,
                 auth: Optional[dict] = None, protocol: Optional[str] = None,
                 env_key: Optional[str] = None, cookie: Optional[str] = None):
    """Create/update a provider.

    ``auth`` (e.g. ``{'kind': 'oauth', 'source': 'codex'}``) turns the provider
    into an OAuth one; in that case no API key is stored. ``protocol`` forces
    the upstream wire format (``chat``, ``responses`` or ``anthropic``).
    ``env_key`` names an environment variable holding the key (DSH style), used
    when no key is kept in the keyring.
    """
    from . import oauth
    with oauth.provider_guard(name), CONFIG_LOCK:
        _add_provider_locked(name, base_url, api_key, models, auth, protocol, env_key, cookie)


def _add_provider_locked(name: str, base_url: str, api_key: str, models: list,
                         auth: Optional[dict], protocol: Optional[str],
                         env_key: Optional[str], cookie: Optional[str]):
    from . import oauth
    data = load()
    existing = next((p for p in data.get('providers', []) if p.get('name') == name), None)
    old_auth = (existing or {}).get('auth') or {}
    new_auth = auth or {}
    identity_fields = ('kind', 'source', 'client_id', 'client_secret', 'token_url', 'credential_mode')
    old_identity = tuple(str(old_auth.get(key, '')) for key in identity_fields)
    new_identity = tuple(str(new_auth.get(key, '')) for key in identity_fields)
    session_to_restore = ''
    if str(old_auth.get('kind', '')).lower() == 'oauth' and old_identity != new_identity:
        session_to_restore = _get_key(f'oauth-session::{name}')
        oauth.delete_provider_token(name)

    kind = str((auth or {}).get('kind', '')).lower()
    if kind == 'oauth':
        _delete_key(name)
        api_key = ''
        cookie = None
    elif kind == 'cookie':
        _delete_key(name)
        api_key = ''
        if cookie:
            _set_key(_cookie_key(name), cookie)
        else:
            # em branco na edição = manter o cookie existente
            cookie = None
    else:
        auth = None
        cookie = None
    if api_key:
        _set_key(name, api_key)
    providers = [p for p in data.get('providers', []) if p['name'] != name]
    entry = {
        'name': name,
        'base_url': (base_url or '').rstrip('/'),
        'models': models,
        # api_key stored in system keyring, not here
    }
    if auth:
        entry['auth'] = dict(auth)
    if protocol:
        entry['protocol'] = protocol
    if env_key:
        entry['env_key'] = env_key
    providers.append(entry)
    data['providers'] = providers
    try:
        save(data)
    except Exception as exc:
        _restore_oauth_session_after_failed_config_save(name, session_to_restore, exc)
        raise
    oauth.invalidate(name)


def remove_provider(name: str):
    from . import oauth
    with oauth.provider_guard(name), CONFIG_LOCK:
        data = load()
        data['providers'] = [p for p in data.get('providers', []) if p['name'] != name]
        keys = (name, _cookie_key(name), f'oauth-session::{name}')
        previous = {key: _get_key_for_removal(key) for key in keys}
        try:
            for key in keys:
                _delete_key(key)
                if _get_key_for_removal(key):
                    raise RuntimeError('O sistema não confirmou a remoção das credenciais locais.')
            save(data)
        except Exception as exc:
            restore_failed = False
            for key, token in previous.items():
                if token:
                    _set_key(key, token)
                    try:
                        restore_failed |= _get_key_for_removal(key) != token
                    except RuntimeError:
                        restore_failed = True
            if restore_failed:
                raise RuntimeError('Não foi possível confirmar a restauração das credenciais locais.') from exc
            raise
        oauth.invalidate(name)


def set_oauth_auth(name: str, auth: dict):
    """Update only the OAuth auth metadata for an existing provider."""
    from . import oauth
    with oauth.provider_guard(name), CONFIG_LOCK:
        data = load()
        provider = next((p for p in data.get('providers', []) if p.get('name') == name), None)
        if not provider or str((provider.get('auth') or {}).get('kind', '')).lower() != 'oauth':
            raise ValueError('OAuth provider not found')
        if str(auth.get('kind', '')).lower() != 'oauth':
            raise ValueError('OAuth auth metadata required')
        old_auth = provider.get('auth') or {}
        identity_fields = ('source', 'client_id', 'client_secret', 'token_url', 'credential_mode')
        session_to_restore = ''
        if any(str(old_auth.get(key, '')) != str(auth.get(key, '')) for key in identity_fields):
            session_to_restore = _get_key(f'oauth-session::{name}')
            oauth.delete_provider_token(name)
        provider['auth'] = dict(auth)
        try:
            save(data)
        except Exception as exc:
            _restore_oauth_session_after_failed_config_save(name, session_to_restore, exc)
            raise
        oauth.invalidate(name)


def get_active_model() -> str:
    """Return the selected model value, falling back safely to the first model."""
    models = all_picker_models()
    if not models:
        return ''
    selected = load().get('active_model')
    if selected and any(model['value'] == selected for model in models):
        return selected
    return models[0]['value']


def set_active_model(value: str):
    with CONFIG_LOCK:
        if not any(model['value'] == value for model in all_picker_models()):
            raise ValueError('O modelo selecionado não existe nos provedores salvos.')
        data = load()
        data['active_model'] = value
        save(data)


def _claude_desktop_alias_map() -> dict:
    """Map Claude-compatible picker IDs to real upstream provider/model IDs.

    Claude Desktop filters its gateway picker for Claude-shaped model IDs.
    The visible label still names the actual upstream model/provider; proxy
    requests are translated back through this map.
    """
    models = all_picker_models()
    active = get_active_model()
    models.sort(key=lambda model: (model['value'] != active, model['value'].casefold()))
    aliases = {}
    for index, model in enumerate(models, start=1):
        alias = 'claude-sonnet-5' if index == 1 else f'claude-sonnet-5-{index}'
        aliases[alias] = model['value']
    # Claude Desktop can retain the previously selected gateway model across
    # profile changes. Keep the known Invision preset ID routable during
    # migration, but do not advertise it as an extra picker option.
    if active:
        aliases['claude-opus-5-5'] = active
    return aliases


def claude_desktop_models() -> list:
    """Return Claude Desktop gateway model objects with valid IDs and honest labels."""
    aliases = _claude_desktop_alias_map()
    labels = {model['value']: model['label'] for model in all_picker_models()}
    return [
        {'name': alias, 'labelOverride': f"{labels[upstream]} (AI Bridge)"}
        for alias, upstream in aliases.items()
        if alias != 'claude-opus-5-5'
    ]


def claude_code_models() -> list:
    """Build the documented Claude Code modelPicker options format."""
    result = []
    for model in all_picker_models():
        option = {'model': model['value'], 'label': model['label']}
        if 'claude' not in model['value'].lower():
            option['behavesAs'] = 'claude-sonnet-5'
        result.append(option)
    return result


def get_provider_for_model(model: str) -> Optional[dict]:
    model = _claude_desktop_alias_map().get(model, model)
    for provider in get_providers():
        for configured_model in provider.get('models', []):
            label = configured_model.get('label', configured_model['id'])
            if model in (
                f"{provider['name']}/{configured_model['id']}",
                configured_model['id'],
                f"{label} · {provider['name']}",
            ):
                return provider
    return None


def get_model_id(model: str) -> Optional[str]:
    """Return the actual upstream model ID for any supported client model ID."""
    model = _claude_desktop_alias_map().get(model, model)
    for provider in get_providers():
        for configured_model in provider.get('models', []):
            label = configured_model.get('label', configured_model['id'])
            if model in (
                f"{provider['name']}/{configured_model['id']}",
                configured_model['id'],
                f"{label} · {provider['name']}",
            ):
                return configured_model['id']
    return None


def all_picker_models() -> list:
    result = []
    for p in get_providers():
        for m in p.get('models', []):
            result.append({
                'value': f"{p['name']}/{m['id']}",
                'label': f"{m.get('label', m['id'])} · {p['name']}",
            })
    return result
