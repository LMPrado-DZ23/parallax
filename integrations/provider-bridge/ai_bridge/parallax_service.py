"""Private JSONL control channel used by the Parallax desktop host.

No HTTP management endpoint is opened. Network calls and edits to third-party
CLI configuration remain outside this initial read/configuration-only contract.
"""
from __future__ import annotations

import copy
import json
import re
import sys
from typing import Any
from urllib.parse import urlparse

from . import config as cfg
from . import eventlog
from . import oauth

MAX_REQUEST_BYTES = 1_048_576
DESKTOP_TARGET_IDS = frozenset({'claude_code', 'claude_desktop', 'codex'})


def _desktop_targets() -> list[dict[str, Any]]:
    from . import bridge

    visible = ('id', 'name', 'desc', 'icon', 'protocol', 'installed', 'profile_found', 'connected', 'port', 'mode', 'restart_required', 'configured', 'diagnostic')
    result = []
    installation_states = bridge.launchers.desktop_app_installation_states()
    for meta in bridge._TARGETS_META:
        state = bridge._target_state(meta['id'], installation_states)
        target = {key: state[key] for key in visible if key in state}
        target['gateway_running'] = bool(state.get('connected') and bridge.proxy.is_running())
        result.append(target)
    return result


def _state() -> dict[str, Any]:
    providers = []
    for provider in cfg.get_providers():
        auth = provider.get('auth') or {'kind': 'api_key'}
        providers.append({
            'name': provider['name'],
            'base_url': provider.get('base_url', ''),
            'models': [
                {'id': model['id'], 'label': model.get('label', model['id'])}
                for model in provider.get('models', [])
            ],
            'auth': oauth.status(provider),
            'auth_type': auth.get('kind', 'api_key'),
            'protocol': provider.get('protocol') or (
                oauth.get_source(str(auth.get('source', 'codex'))).default_protocol
                if oauth.is_oauth(provider) else 'chat'
            ),
        })
    models = [
        {
            'value': f"{provider['name']}/{model['id']}",
            'label': f"{model.get('label', model['id'])} · {provider['name']}",
        }
        for provider in providers
        for model in provider['models']
    ]
    return {
        'ok': True,
        'providers': providers,
        'models': models,
        'active_model': cfg.get_active_model(),
        'model_count': len(models),
    }


def _validate_provider_endpoint(base_url: str, api_key: str) -> tuple[str, str]:
    base_url, api_key = base_url.strip(), api_key.strip()
    if (not base_url or len(base_url) > 2048 or len(api_key) > 16_384
            or '\\' in base_url or any(ord(char) < 33 or ord(char) == 127 for char in base_url)):
        raise ValueError('provider URL or API key exceeds the supported size')
    try:
        parsed = urlparse(base_url)
        parsed.port  # validate malformed and out-of-range ports
    except ValueError as exc:
        raise ValueError('provider base URL is invalid') from exc
    if (parsed.scheme not in ('http', 'https') or not parsed.hostname
            or parsed.username or parsed.password or parsed.fragment):
        raise ValueError('provider base URL must be HTTP(S) without embedded credentials or fragments')
    return base_url, api_key


def _provider_origin(url: str) -> tuple[str, str, int] | None:
    """Return the HTTP origin used to bind saved provider credentials."""
    if not url:
        return None
    _validate_provider_endpoint(url, '')
    parsed = urlparse(url)
    port = parsed.port if parsed.port is not None else (443 if parsed.scheme == 'https' else 80)
    return parsed.scheme.lower(), parsed.hostname.lower(), port


def dispatch(method: str, args: list[Any]) -> Any:
    """Allow only local read/configuration methods; never dynamic getattr dispatch."""
    if method == 'review_analyze':
        from . import review
        if len(args) != 1 or not isinstance(args[0], list):
            raise ValueError('review_analyze requires a list of findings')
        return {'ok': True, 'result': review.analyze(args[0])}
    if method == 'review_synthesize':
        from . import consensus
        if len(args) != 1 or not isinstance(args[0], list):
            raise ValueError('review_synthesize requires a list of opinions')
        # No workspace is supplied over this channel. Line references remain
        # unchecked until explicitly verified against an authorized workspace.
        return {'ok': True, 'result': consensus.synthesize(args[0])}
    if method == 'ping':
        if args:
            raise ValueError('ping accepts no arguments')
        return {'ok': True, 'service': 'parallax-provider-bridge'}
    if method == 'routing_status':
        if args:
            raise ValueError('routing_status accepts no arguments')
        return {'ok': True, 'policy': cfg.get_routing_policy()}
    if method == 'routing_set':
        if (len(args) != 2 or type(args[0]) is not bool or type(args[1]) is not int
                or not 1 <= args[1] <= 5):
            raise ValueError('invalid routing policy')
        with cfg.CONFIG_LOCK:
            data = cfg.load()
            data['routing'] = {'allow_fallback': args[0], 'max_attempts': args[1] if args[0] else 1}
            cfg.save(data)
            return {'ok': True, 'policy': cfg.get_routing_policy()}
    if method == 'proxy_auth_status':
        if args:
            raise ValueError('proxy_auth_status accepts no arguments')
        from . import proxy_auth
        result = proxy_auth.status()
        result.pop('file', None)
        return result
    if method == 'results_status':
        if args:
            raise ValueError('results_status accepts no arguments')
        from . import task_results
        # Disabled storage must not create a database just to render the panel.
        if not task_results.enabled():
            return {'ok': True, 'enabled': False, 'settings': task_results.settings(),
                    'counts': {'total': 0, 'bytes': 0}, 'items': []}
        result = task_results.status()
        result.pop('db', None)
        return result
    if method == 'results_set_enabled':
        if len(args) != 1 or type(args[0]) is not bool:
            raise ValueError('results_set_enabled requires a boolean')
        from . import task_results
        return {'ok': True, 'enabled': task_results.set_enabled(args[0])}
    if method == 'results_save':
        if (len(args) != 3 or any(not isinstance(item, str) for item in args)
                or not re.fullmatch(r'[a-zA-Z0-9_-]{1,120}', args[0])
                or not 1 <= len(args[1]) <= 60 or not 1 <= len(args[2].encode('utf-8')) <= 262144):
            raise ValueError('invalid result')
        from . import task_results
        try:
            # Only the trusted desktop control channel can dispatch this operation.
            return {'ok': True, 'result': task_results.save(args[0], args[1], args[2], consent=True)}
        except task_results.ResultsError as exc:
            return {'ok': False, 'error': exc.reason}
    if method in {'results_read', 'results_export', 'results_delete'}:
        if len(args) != 1 or not isinstance(args[0], str) or not re.fullmatch(r'[a-f0-9]{16}', args[0]):
            raise ValueError('invalid result identifier')
        from . import task_results
        if method == 'results_delete':
            return {'ok': task_results.delete(args[0])}
        if not task_results.enabled():
            return {'ok': False, 'error': 'Armazenamento desativado.'}
        try:
            return {'ok': True, 'result': task_results.export(args[0]) if method == 'results_export' else task_results.read(args[0])}
        except task_results.ResultsError as exc:
            return {'ok': False, 'error': exc.reason}
    if method == 'proxy_auth_create':
        if (len(args) != 2 or not isinstance(args[0], str) or not 1 <= len(args[0].strip()) <= 40
                or not isinstance(args[1], list) or not args[1] or len(args[1]) > 4):
            raise ValueError('invalid proxy credential arguments')
        from . import proxy_auth
        return {'ok': True, **proxy_auth.create(args[0], scopes=args[1])}
    if method == 'proxy_auth_revoke':
        if len(args) != 1 or not isinstance(args[0], str) or not 1 <= len(args[0]) <= 40:
            raise ValueError('invalid proxy credential identifier')
        from . import proxy_auth
        return {'ok': proxy_auth.revoke(args[0])}
    if method == 'state':
        if args:
            raise ValueError('state accepts no arguments')
        return _state()
    if method == 'get_logs':
        if len(args) > 1 or (args and (isinstance(args[0], bool) or not isinstance(args[0], int))):
            raise ValueError('get_logs accepts one integer limit')
        limit = args[0] if args else 100
        if not 1 <= limit <= 200:
            raise ValueError('get_logs limit must be between 1 and 200')
        events = eventlog.read_recent(limit)
        # Do not reveal the sidecar's filesystem path to the renderer.
        return {'ok': True, 'events': events, 'count': len(events), 'log_status': eventlog.status()}
    if method == 'get_metrics':
        if args:
            raise ValueError('get_metrics accepts no arguments')
        from . import proxy as provider_proxy
        metrics = provider_proxy.get_metrics()
        metrics['port'] = provider_proxy.get_port()
        metrics['running'] = provider_proxy.is_running()
        return metrics
    if method == 'desktop_targets':
        if args:
            raise ValueError('desktop_targets accepts no arguments')
        return {'ok': True, 'targets': _desktop_targets()}
    if method == 'desktop_target_connect':
        if len(args) != 1 or not isinstance(args[0], str) or args[0] not in DESKTOP_TARGET_IDS:
            raise ValueError('desktop target is not allowed')
        if args[0] == 'codex':
            from . import codex
            return {'ok': False, 'error': codex.DESKTOP_CONTRACT_DIAGNOSTIC}
        if not cfg.get_providers() or not cfg.all_picker_models():
            return {'ok': False, 'error': 'Adicione ao menos um provedor e um modelo antes de conectar um aplicativo.'}
        from . import bridge
        target_state = bridge._target_state(args[0])
        if target_state.get('installed') is not True:
            return {'ok': False, 'error': 'O aplicativo de destino não foi detectado como instalado.'}
        from .bridge import Bridge
        result = Bridge().connect_target(args[0])
        if result.get('ok') is not True:
            return {'ok': False, 'error': 'Não foi possível configurar o aplicativo de destino. Verifique a configuração e tente novamente.'}
        return {'ok': True, 'port': result.get('port')}
    if method == 'desktop_target_disconnect':
        if len(args) != 1 or not isinstance(args[0], str) or args[0] not in DESKTOP_TARGET_IDS:
            raise ValueError('desktop target is not allowed')
        from . import bridge
        state = bridge._target_state(args[0])
        if state.get('connected') is not True and not (args[0] == 'codex' and state.get('configured') is True):
            return {'ok': False, 'error': 'O aplicativo não está conectado ao gateway local.'}
        from .bridge import Bridge
        result = Bridge().disconnect_target(args[0])
        if result.get('ok') is not True:
            return {'ok': False, 'error': 'Não foi possível restaurar a configuração original do aplicativo.'}
        return {'ok': True}
    if method == 'desktop_target_activate':
        if (len(args) != 2 or not isinstance(args[0], str) or args[0] not in DESKTOP_TARGET_IDS
                or not isinstance(args[1], str) or args[1] not in {'bridge', 'original'}):
            raise ValueError('desktop target activation arguments are not allowed')
        from . import bridge
        target_state = bridge._target_state(args[0])
        if target_state.get('installed') is not True:
            return {'ok': False, 'error': 'O aplicativo de destino não foi detectado como instalado.'}
        from .bridge import Bridge
        return Bridge().activate_target(args[0], args[1])
    if method == 'catalog':
        if args:
            raise ValueError('catalog accepts no arguments')
        from .bridge import Bridge
        result = Bridge().get_catalog()
        result['catalog'] = [dict(entry) for entry in result.get('catalog', [])]
        for entry in result['catalog']:
            if entry.get('kind') != 'oauth' or not entry.get('source'):
                continue
            source = oauth.get_source(str(entry['source']))
            entry['base_url'] = str(entry.get('base_url') or source.default_base_url or '')
            entry['protocol'] = str(entry.get('protocol') or source.default_protocol or 'chat')
        return result
    if method == 'get_settings':
        if args:
            raise ValueError('get_settings accepts no arguments')
        from . import proxy
        return {'ok': True, 'settings': cfg.get_settings(), 'port': proxy.get_port(),
                'running': proxy.is_running()}
    if method == 'set_setting':
        if (len(args) != 2 or not isinstance(args[0], str)
                or args[0] not in {'close_to_tray', 'start_with_windows'}
                or not isinstance(args[1], bool)):
            raise ValueError('set_setting requires an allowed preference and boolean value')
        settings = cfg.update_settings(**{args[0]: args[1]})
        return {'ok': True, 'settings': settings}
    if method == 'dsh_providers':
        if args:
            raise ValueError('dsh_providers accepts no arguments')
        from .bridge import Bridge
        result = Bridge().get_dsh_providers()
        if not result.get('ok'):
            return {'ok': False, 'error': 'Não foi possível ler perfis do DeepSeek Harness.'}
        # Never expose filesystem paths or environment values to the renderer.
        visible = ({'name', 'display', 'base_url', 'env_key', 'models',
                    'env_available', 'already', 'model_count'})
        return {'ok': True, 'providers': [
            {key: value for key, value in item.items() if key in visible}
            for item in result.get('providers', [])
        ]}
    if method == 'import_dsh_providers':
        if (len(args) not in {1, 2} or not isinstance(args[0], list) or not 1 <= len(args[0]) <= 50
                or (len(args) == 2 and not isinstance(args[1], bool))):
            raise ValueError('import_dsh_providers requires a non-empty list of provider names')
        names = args[0]
        if any(not isinstance(name, str) or not name or len(name) > 100 for name in names) or len(set(names)) != len(names):
            raise ValueError('DSH provider names are invalid')
        from .bridge import Bridge
        # Discovery contacts provider endpoints and must be explicitly requested.
        return Bridge().import_dsh_providers(names, discover_models=args[1] if len(args) == 2 else False)
    if method == 'presets':
        if args:
            raise ValueError('presets accepts no arguments')
        from .bridge import Bridge
        return Bridge().get_presets()
    if method == 'provider_detail':
        if len(args) != 1 or not isinstance(args[0], str):
            raise ValueError('provider_detail requires a provider name')
        from .bridge import Bridge
        return Bridge().get_provider_detail(args[0])
    if method == 'update_provider':
        if len(args) != 2 or not isinstance(args[0], str) or not isinstance(args[1], dict):
            raise ValueError('update_provider requires a provider name and update object')
        name, data = args
        if not name or len(name) > 100:
            raise ValueError('provider name is invalid')
        allowed = {'name', 'base_url', 'api_key', 'models_raw', 'protocol', 'env_key', 'cookie'}
        if set(data) - allowed or not {'base_url', 'api_key', 'models_raw', 'protocol'}.issubset(data):
            raise ValueError('provider update contains unsupported or missing fields')
        if any(not isinstance(value, str) for value in data.values()):
            raise ValueError('provider update fields must be strings')
        if data['protocol'] not in {'chat', 'responses', 'anthropic'}:
            raise ValueError('provider protocol is not supported')
        if any(len(data[field]) > limit for field, limit in {
            'name': 100, 'base_url': 2048, 'api_key': 16_384, 'models_raw': 32_768,
            'protocol': 32, 'env_key': 256, 'cookie': 32_768,
        }.items() if field in data):
            raise ValueError('provider update field exceeds the supported size')
        new_name = data.get('name', name).strip()
        if not new_name:
            raise ValueError('provider name is required')

        existing = cfg.get_provider(name)
        if not existing:
            return {'ok': False, 'error': 'Provedor não encontrado.'}
        if any(provider['name'].casefold() == new_name.casefold() and provider['name'] != name
               for provider in cfg.get_providers()):
            return {'ok': False, 'error': 'Já existe um perfil com esse nome.'}
        auth = existing.get('auth') or {'kind': 'api_key'}
        auth_kind = str(auth.get('kind', 'api_key')).lower()
        if auth_kind not in {'api_key', 'oauth', 'cookie'}:
            return {'ok': False, 'error': 'Método de autenticação deste perfil não pode ser editado aqui.'}

        models = []
        for line in data['models_raw'].splitlines():
            line = line.strip()
            if not line:
                continue
            model_id, separator, label = line.partition('|')
            model_id = model_id.strip()
            label = label.strip() if separator else model_id
            if (not model_id or len(model_id) > 300 or not re.fullmatch(r'[A-Za-z0-9._:/-]+', model_id)
                    or not label or len(label) > 300):
                raise ValueError('model id or label is invalid')
            models.append({'id': model_id, 'label': label})
        if not models:
            raise ValueError('at least one model is required')

        base_url = data['base_url'].strip().rstrip('/')
        if base_url:
            _validate_provider_endpoint(base_url, '')
        elif auth_kind != 'oauth':
            raise ValueError('provider base URL is required')
        previous_key = cfg.get_api_key(name)
        previous_cookie = cfg.get_cookie(name)
        api_key = data['api_key'].strip() or previous_key
        cookie = data.get('cookie', '').strip() or previous_cookie
        env_key = data.get('env_key', existing.get('env_key', '')).strip()
        if _provider_origin(existing.get('base_url', '')) != _provider_origin(base_url):
            # Blank fields retain saved credentials. Never send those credentials
            # to a different origin, including through a renamed profile.
            if auth_kind == 'oauth':
                raise ValueError('OAuth provider origin cannot be changed; create a new profile.')
            if auth_kind == 'cookie' and (not data.get('cookie', '').strip()
                                          or data['cookie'].strip() == previous_cookie):
                raise ValueError('Changing provider origin requires a new session cookie.')
            if auth_kind == 'api_key':
                replacement = data['api_key'].strip()
                new_env = data.get('env_key', '').strip()
                old_env = str(existing.get('env_key') or '').strip()
                if replacement:
                    if replacement == previous_key:
                        raise ValueError('Changing provider origin requires a new API key.')
                    # Do not retain an environment fallback bound to the old origin.
                    if env_key == old_env:
                        env_key = ''
                elif previous_key or not new_env or new_env == old_env:
                    raise ValueError('Changing provider origin requires a new API key or a new environment credential reference.')
        if auth_kind == 'api_key' and not api_key and not env_key:
            raise ValueError('API key is unavailable; enter a replacement key to save this profile')
        if auth_kind == 'cookie' and not cookie:
            raise ValueError('session cookie is unavailable; enter one to save this profile')

        previous_config = cfg.load()
        if new_name != name and auth_kind == 'api_key' and cfg.get_api_key(new_name):
            raise ValueError('The destination profile name already has a keyring credential.')
        if new_name != name and auth_kind == 'cookie' and cfg.get_cookie(new_name):
            raise ValueError('The destination profile name already has a keyring cookie.')
        try:
            credential_name = new_name
            if auth_kind == 'api_key' and api_key and (new_name != name or data['api_key'].strip()):
                cfg._set_key(credential_name, api_key)
                if cfg.get_api_key(credential_name) != api_key:
                    raise RuntimeError('The operating-system keyring did not confirm the profile credential update.')
            elif auth_kind == 'cookie' and cookie and (new_name != name or data.get('cookie', '').strip()):
                cfg._set_key(cfg._cookie_key(credential_name), cookie)
                if cfg.get_cookie(credential_name) != cookie:
                    raise RuntimeError('The operating-system keyring did not confirm the session cookie update.')

            updated_config = copy.deepcopy(previous_config)
            raw_providers = updated_config.get('providers', [])
            raw_provider = next((provider for provider in raw_providers if provider.get('name') == name), None)
            if not raw_provider:
                raise RuntimeError('The source profile disappeared during the update.')
            updated_provider = dict(raw_provider)
            updated_provider.update({'name': new_name, 'base_url': base_url, 'models': models})
            updated_provider.pop('api_key', None)
            updated_provider.pop('cookie', None)
            updated_provider['protocol'] = data['protocol'].strip()
            if env_key:
                updated_provider['env_key'] = env_key
            else:
                updated_provider.pop('env_key', None)
            raw_providers[raw_providers.index(raw_provider)] = updated_provider
            previous_active = updated_config.get('active_model', '')
            if isinstance(previous_active, str) and previous_active.startswith(f'{name}/'):
                updated_config['active_model'] = f'{new_name}/{previous_active[len(name) + 1:]}'
            updated_config['providers'] = raw_providers
            cfg.save(updated_config)

            if new_name != name and auth_kind == 'api_key' and previous_key:
                cfg._delete_key(name)
                if cfg.get_api_key(name):
                    raise RuntimeError('The old API credential could not be removed after renaming the profile.')
            elif new_name != name and auth_kind == 'cookie' and previous_cookie:
                cfg._delete_key(cfg._cookie_key(name))
                if cfg.get_cookie(name):
                    raise RuntimeError('The old session cookie could not be removed after renaming the profile.')
        except Exception:
            try:
                cfg.save(previous_config)
                if auth_kind == 'api_key':
                    if previous_key:
                        cfg._set_key(name, previous_key)
                    if new_name != name:
                        cfg._delete_key(new_name)
                    elif not previous_key and data['api_key'].strip():
                        cfg._delete_key(name)
                elif auth_kind == 'cookie':
                    if previous_cookie:
                        cfg._set_key(cfg._cookie_key(name), previous_cookie)
                    if new_name != name:
                        cfg._delete_key(cfg._cookie_key(new_name))
                    elif not previous_cookie and data.get('cookie', '').strip():
                        cfg._delete_key(cfg._cookie_key(name))
            except Exception:
                pass
            raise

        from .bridge import Bridge
        Bridge()._sync_connected_targets()
        return {'ok': True, 'name': new_name}
    if method == 'add_provider':
        if len(args) != 1 or not isinstance(args[0], dict):
            raise ValueError('add_provider requires a provider object')
        data = args[0]
        required = {'name', 'base_url', 'api_key', 'models_raw'}
        if set(data) - (required | {'auth', 'protocol', 'env_key', 'cookie'}):
            raise ValueError('provider object contains unsupported fields')
        if not required.issubset(data):
            raise ValueError('provider object is incomplete')
        # Creation must enforce the same wire-protocol contract as updates.
        # Otherwise an unknown protocol is persisted and can fall through to chat routing.
        if 'protocol' in data and (not isinstance(data['protocol'], str)
                                   or data['protocol'] not in {'', 'chat', 'responses', 'anthropic'}):
            raise ValueError('provider protocol is not supported')
        name = data['name'].strip()
        base_url = data['base_url'].strip()
        api_key = data['api_key'].strip()
        auth = data.get('auth') or {'kind': 'api_key'}
        if not isinstance(auth, dict) or set(auth) - {'kind', 'source'}:
            raise ValueError('provider auth mode must be an object')
        auth_kind = str(auth.get('kind', 'api_key')).lower()
        cookie = data.get('cookie', '')
        if not isinstance(cookie, str) or len(cookie) > 32_768:
            raise ValueError('session cookie exceeds the supported size')
        cookie = cookie.strip()
        if not name or len(name) > 100:
            raise ValueError('provider name must contain 1–100 characters')
        if any(provider['name'].casefold() == name.casefold() for provider in cfg.get_providers()):
            raise ValueError('provider name already exists')
        oauth_source = None
        if auth_kind == 'api_key':
            if not api_key or len(api_key) > 16_384:
                raise ValueError('an API key is required for this integration mode')
            if cookie:
                raise ValueError('cookie credentials are not accepted for API-key profiles')
        elif auth_kind == 'cookie':
            if not cookie or api_key:
                raise ValueError('a session cookie is required for this integration mode')
        elif auth_kind == 'oauth':
            if api_key or cookie:
                raise ValueError('OAuth profiles do not accept copied API-key or cookie credentials')
            source_name = auth.get('source')
            if not isinstance(source_name, str) or not source_name:
                raise ValueError('an OAuth source is required')
            oauth_source = oauth.get_source(source_name)
            if not base_url and not oauth_source.default_base_url:
                raise ValueError(f'{oauth_source.label}: a provider base URL is required')
        else:
            raise ValueError('only explicit API-key, cookie or supported OAuth profiles are enabled')
        if not base_url and (oauth_source is None or not oauth_source.default_base_url):
            raise ValueError('provider base URL is required')
        if base_url:
            try:
                parsed = urlparse(base_url)
                parsed.port
            except ValueError as exc:
                raise ValueError('provider base URL is invalid') from exc
            if (parsed.scheme not in ('http', 'https') or not parsed.netloc
                    or parsed.username or parsed.password or parsed.fragment):
                raise ValueError('provider base URL must use HTTP or HTTPS without credentials or fragments')
        if data.get('env_key'):
            raise ValueError('environment-key providers are not enabled in the isolated service')
        models = []
        for line in data['models_raw'].splitlines():
            line = line.strip()
            if not line:
                continue
            model_id, separator, label = line.partition('|')
            model_id = model_id.strip()
            label = label.strip() if separator else model_id
            if not model_id or len(model_id) > 300 or not re.fullmatch(r'[A-Za-z0-9._:/-]+', model_id):
                raise ValueError('model id contains unsupported characters')
            if not label or len(label) > 300:
                raise ValueError('model label must contain 1–300 characters')
            models.append({'id': model_id, 'label': label})
        if not models:
            raise ValueError('at least one model is required')
        cfg.add_provider(
            name, base_url, api_key if auth_kind == 'api_key' else '', models,
            auth=({'kind': 'oauth', 'source': oauth_source.name, 'credential_mode': 'parallax'}
                  if oauth_source else {'kind': auth_kind}), protocol=data.get('protocol') or (oauth_source.default_protocol if oauth_source else 'chat'),
            cookie=cookie if auth_kind == 'cookie' else None,
        )
        stored_credential = cfg.get_api_key(name) if auth_kind == 'api_key' else cfg.get_cookie(name) if auth_kind == 'cookie' else ''
        expected_credential = api_key if auth_kind == 'api_key' else cookie if auth_kind == 'cookie' else ''
        if stored_credential != expected_credential:
            cfg.remove_provider(name)
            raise RuntimeError('The operating-system keyring did not confirm storage; the new profile was rolled back.')
        return {'ok': True}
    if method == 'add_oauth_provider':
        if len(args) != 1 or not isinstance(args[0], str):
            raise ValueError('add_oauth_provider requires a catalog id')
        from .bridge import CATALOG
        entry = next((item for item in CATALOG if item['id'] == args[0] and item.get('kind') == 'oauth'), None)
        if not entry or entry.get('source') not in {'codex', 'claude', 'gemini'}:
            raise ValueError('OAuth do navegador não está habilitado para esse perfil')
        name = str(entry['label'])
        if any(provider['name'].casefold() == name.casefold() for provider in cfg.get_providers()):
            raise ValueError('provider name already exists')
        source = oauth.get_source(str(entry['source']))
        base_url = str(entry.get('base_url') or source.default_base_url or '')
        if not base_url:
            raise ValueError('OAuth provider has no verified default endpoint')
        models = []
        for line in str(entry.get('models', '')).splitlines():
            model_id, separator, label = line.partition('|')
            model_id = model_id.strip()
            label = (label.strip() if separator else model_id)
            if model_id and re.fullmatch(r'[A-Za-z0-9._:/-]+', model_id):
                models.append({'id': model_id, 'label': label or model_id})
        cfg.add_provider(name, base_url, '', models,
                         auth={'kind': 'oauth', 'source': source.name, 'credential_mode': 'parallax'},
                         protocol=str(entry.get('protocol') or source.default_protocol))
        return {'ok': True, 'name': name}
    if method == 'fetch_models':
        if (len(args) not in {2, 4} or not all(isinstance(value, str) for value in args[:2])
                or (len(args) == 4 and (not isinstance(args[2], str) or args[2] not in {'api_key', 'cookie'}
                                        or not isinstance(args[3], str)))):
            raise ValueError('fetch_models requires a base URL, credential, and optional auth mode/profile')
        from .bridge import Bridge
        base_url, credential = args[:2]
        auth_kind = args[2] if len(args) == 4 else 'api_key'
        provider_name = args[3] if len(args) == 4 else ''
        if auth_kind == 'cookie':
            base_url, _ = _validate_provider_endpoint(base_url, '')
            if len(credential) > 32_768 or len(provider_name) > 100:
                raise ValueError('cookie discovery input exceeds the supported size')
            if provider_name and not credential:
                provider = cfg.get_provider(provider_name)
                if not provider or str((provider.get('auth') or {}).get('kind', '')).lower() != 'cookie':
                    raise ValueError('cookie provider was not found')
                return Bridge().fetch_models(provider_name, '', '', '', {'kind': 'cookie'})
            if not credential:
                raise ValueError('a session cookie is required to search models')
            return Bridge().fetch_models('', base_url, credential, '', {'kind': 'cookie'})
        base_url, api_key = _validate_provider_endpoint(base_url, credential)
        return Bridge().fetch_models('', base_url, api_key, '', {'kind': 'api_key'})
    if method == 'refresh_provider_catalog':
        if len(args) != 1 or not isinstance(args[0], str) or not 1 <= len(args[0]) <= 100:
            raise ValueError('invalid provider name')
        provider = cfg.get_provider(args[0])
        if not provider:
            return {'ok': False, 'error': 'Provedor não encontrado.'}
        from .bridge import Bridge
        bridge = Bridge()
        found = bridge.fetch_models(args[0])
        if not found.get('ok') or not found.get('models'):
            return {'ok': False, 'error': 'A descoberta não retornou modelos; o catálogo foi preservado.'}
        # Preserve all existing profile metadata and credentials.
        models = []
        seen = set()
        for item in found['models']:
            model_id = str(item.get('id', '') if isinstance(item, dict) else item).strip()
            if not re.fullmatch(r'[A-Za-z0-9._:/-]{1,300}', model_id) or model_id in seen:
                continue
            seen.add(model_id)
            models.append({'id': model_id, 'label': str(item.get('label') or model_id)[:300] if isinstance(item, dict) else model_id})
        if not models:
            return {'ok': False, 'error': 'Catálogo inválido; o perfil foi preservado.'}
        with oauth.provider_guard(args[0]), cfg.CONFIG_LOCK:
            data = cfg.load()
            current = next((p for p in data.get('providers', []) if p.get('name') == args[0]), None)
            if not current or current.get('base_url') != provider.get('base_url') or current.get('auth') != provider.get('auth'):
                return {'ok': False, 'error': 'O perfil mudou durante a descoberta.'}
            if current.get('models') != provider.get('models'):
                return {'ok': False, 'error': 'O catálogo foi alterado durante a descoberta.'}
            current['models'] = models
            active = data.get('active_model', '')
            if isinstance(active, str) and active.startswith(args[0] + '/'):
                active_id = active[len(args[0]) + 1:]
                if active_id not in seen:
                    data['active_model'] = args[0] + '/' + models[0]['id']
            cfg.save(data)
        bridge._sync_connected_targets()
        return {'ok': True, 'count': len(models)}
    if method == 'diagnose_gemini':
        from .gemini_diagnostics import diagnose_gemini
        if len(args) != 4 or not all(isinstance(value, str) and len(value) <= 2048 for value in args):
            raise ValueError('diagnose_gemini requires URL, auth kind, source and protocol')
        return diagnose_gemini(*args)
    if method == 'test_provider':
        if (len(args) not in {2, 4} or not all(isinstance(value, str) for value in args[:2])
                or (len(args) == 4 and (not isinstance(args[2], str) or args[2] not in {'api_key', 'cookie'}
                                        or not isinstance(args[3], str)))):
            raise ValueError('test_provider requires a base URL, credential, and optional auth mode/profile')
        from .bridge import Bridge
        base_url, credential = args[:2]
        auth_kind = args[2] if len(args) == 4 else 'api_key'
        provider_name = args[3] if len(args) == 4 else ''
        if auth_kind == 'cookie':
            base_url, _ = _validate_provider_endpoint(base_url, '')
            if len(credential) > 32_768 or len(provider_name) > 100:
                raise ValueError('cookie test input exceeds the supported size')
            if provider_name and not credential:
                provider = cfg.get_provider(provider_name)
                if not provider or str((provider.get('auth') or {}).get('kind', '')).lower() != 'cookie':
                    return {'ok': False, 'error': 'Cookie provider was not found.'}
                result = Bridge().fetch_models(provider_name, '', '', '', {'kind': 'cookie'})
            elif credential:
                result = Bridge().fetch_models('', base_url, credential, '', {'kind': 'cookie'})
            else:
                return {'ok': False, 'error': 'Enter a session cookie to test the endpoint.'}
            if not result.get('ok'):
                return result
            return {
                'ok': True,
                'cookie': True,
                'models_count': result.get('total', len(result.get('models') or [])),
                'message': 'Cookie accepted by the model-list endpoint; no inference was sent.',
            }
        base_url, api_key = _validate_provider_endpoint(base_url, credential)
        if not api_key:
            return {'ok': False, 'error': 'Informe uma chave API para testar o endpoint.'}
        result = Bridge().fetch_models('', base_url, api_key, '', {'kind': 'api_key'})
        if not result.get('ok'):
            return result
        return {
            'ok': True,
            'models_count': result.get('total', len(result.get('models') or [])),
            'message': 'Conexão confirmada pelo endpoint de modelos; nenhuma inferência foi enviada.',
        }
    if method == 'remove_provider':
        if len(args) != 1 or not isinstance(args[0], str):
            raise ValueError('remove_provider requires a provider name')
        from . import oauth_login
        oauth_login.cancel_provider(args[0])
        oauth.delete_provider_token(args[0])
        cfg.remove_provider(args[0])
        return {'ok': True}
    if method == 'set_active_model':
        if len(args) != 1 or not isinstance(args[0], str):
            raise ValueError('set_active_model requires a model id')
        cfg.set_active_model(args[0])
        return {'ok': True, 'active_model': cfg.get_active_model()}
    if method == 'oauth_status':
        if len(args) != 1 or not isinstance(args[0], str):
            raise ValueError('oauth_status requires a provider name')
        provider = cfg.get_provider(args[0])
        if not provider:
            return {'ok': False, 'error': 'Provedor não encontrado'}
        return {'ok': True, 'auth': oauth.status(provider)}
    if method == 'oauth_set_credential_mode':
        if len(args) != 2 or not isinstance(args[0], str) or not args[0] or len(args[0]) > 100:
            raise ValueError('oauth_set_credential_mode requires provider name and mode')
        if args[1] not in {'parallax', 'cli-consented'}:
            raise ValueError('unsupported OAuth credential mode')
        provider = cfg.get_provider(args[0])
        if not provider or not oauth.is_oauth(provider):
            return {'ok': False, 'error': 'Provedor OAuth não encontrado'}
        oauth.set_credential_mode(provider, args[1])
        return {'ok': True, 'auth': oauth.status(cfg.get_provider(args[0]))}
    if method == 'oauth_set_cli_refresh_writeback':
        if (len(args) != 2 or not isinstance(args[0], str) or not args[0]
                or len(args[0]) > 100 or type(args[1]) is not bool):
            raise ValueError('oauth_set_cli_refresh_writeback requires provider name and boolean consent')
        provider = cfg.get_provider(args[0])
        if not provider or not oauth.is_oauth(provider):
            return {'ok': False, 'error': 'Provedor OAuth não encontrado'}
        oauth.set_cli_refresh_writeback(provider, args[1])
        return {'ok': True, 'auth': oauth.status(cfg.get_provider(args[0]))}
    if method == 'oauth_refresh':
        if len(args) != 1 or not isinstance(args[0], str) or not args[0] or len(args[0]) > 100:
            raise ValueError('oauth_refresh requires a provider name')
        provider = cfg.get_provider(args[0])
        if not provider or not oauth.is_oauth(provider):
            return {'ok': False, 'error': 'Provedor OAuth não encontrado'}
        source_name = str((provider.get('auth') or {}).get('source', ''))
        try:
            resolved = oauth.resolve(provider, force_refresh=True)
        except oauth.MissingCredentials:
            return {'ok': True, 'needs_login': True, 'source': source_name}
        except Exception:
            # Provider exceptions may contain remote response details. Keep the
            # local control channel free of token or upstream diagnostic data.
            return {'ok': False, 'error': 'Não foi possível renovar a sessão OAuth.'}
        return {
            'ok': True,
            'renewed': True,
            'source': resolved.source,
            'protocol': resolved.protocol,
            'account_id': resolved.account_id,
            'message': 'Sessão renovada.',
        }
    if method == 'oauth_begin':
        if len(args) != 1 or not isinstance(args[0], str):
            raise ValueError('oauth_begin requires a provider name')
        provider = cfg.get_provider(args[0])
        if not provider or not oauth.is_oauth(provider):
            return {'ok': False, 'error': 'Provedor OAuth não encontrado'}
        from . import oauth_login
        begun = oauth_login.begin(provider)
        return {
            'ok': True,
            'url': begun['url'],
            'state': begun['state'],
            'source': begun['source'],
            'redirect_uri': begun.get('redirect_uri', ''),
        }
    if method == 'oauth_cancel':
        if len(args) != 1 or not isinstance(args[0], str) or not args[0] or len(args[0]) > 256:
            raise ValueError('oauth_cancel requires a valid login state')
        from . import oauth_login
        oauth_login.cancel(args[0])
        return {'ok': True}
    if method == 'start_proxy':
        if args:
            raise ValueError('start_proxy accepts no arguments')
        from . import proxy
        port = proxy.start()
        return {'ok': True, 'port': port, 'base_url': f'http://127.0.0.1:{port}/v1'}
    if method == 'stop_proxy':
        if args:
            raise ValueError('stop_proxy accepts no arguments')
        from . import proxy
        proxy.stop()
        return {'ok': True}
    raise ValueError('unsupported bridge operation')


def serve(stdin=None, stdout=None) -> int:
    source = stdin or sys.stdin.buffer
    target = stdout or sys.stdout.buffer
    while True:
        line = source.readline(MAX_REQUEST_BYTES + 1)
        if not line:
            from . import proxy
            proxy.stop()
            return 0
        if len(line) > MAX_REQUEST_BYTES or not line.endswith(b'\n'):
            # Drain the rest of the oversized record in bounded chunks so its
            # tail cannot be mistaken for a second JSON-RPC request.
            while line and not line.endswith(b'\n'):
                line = source.readline(MAX_REQUEST_BYTES + 1)
            target.write((json.dumps({
                'id': None,
                'ok': False,
                'error': {'message': 'request exceeds the size limit'},
            }, separators=(',', ':')) + '\n').encode('utf-8'))
            target.flush()
            if not line:
                return 0
            continue
        request_id = None
        try:
            request = json.loads(line)
            if not isinstance(request, dict):
                raise ValueError('request must be an object')
            request_id = request.get('id')
            if not isinstance(request_id, (str, int)) or isinstance(request_id, bool):
                raise ValueError('request id must be a string or integer')
            method = request.get('method')
            args = request.get('args', [])
            if not isinstance(method, str) or not isinstance(args, list):
                raise ValueError('method and positional args are required')
            result = dispatch(method, args)
            response = {'id': request_id, 'ok': True, 'result': result}
        except Exception as exc:  # protocol errors are returned without tracebacks/secrets
            response = {
                'id': request_id,
                'ok': False,
                'error': {'message': str(exc)[:500]},
            }
        target.write((json.dumps(response, ensure_ascii=False, separators=(',', ':')) + '\n').encode('utf-8'))
        target.flush()


if __name__ == '__main__':
    raise SystemExit(serve())
