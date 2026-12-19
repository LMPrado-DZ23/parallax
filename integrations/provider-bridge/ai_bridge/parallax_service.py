"""Private JSONL control channel used by the Parallax desktop host.

No HTTP management endpoint is opened. Network calls and edits to third-party
CLI configuration remain outside this initial read/configuration-only contract.
"""
from __future__ import annotations

import json
import re
import sys
from typing import Any
from urllib.parse import urlparse

from . import config as cfg
from . import oauth

MAX_REQUEST_BYTES = 1_048_576
DESKTOP_TARGET_IDS = frozenset({'claude_code', 'claude_desktop', 'codex'})


def _desktop_targets() -> list[dict[str, Any]]:
    from . import bridge

    visible = ('id', 'name', 'desc', 'icon', 'protocol', 'installed', 'profile_found', 'connected', 'port', 'mode')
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


def dispatch(method: str, args: list[Any]) -> Any:
    """Allow only local read/configuration methods; never dynamic getattr dispatch."""
    if method == 'ping':
        if args:
            raise ValueError('ping accepts no arguments')
        return {'ok': True, 'service': 'parallax-provider-bridge'}
    if method == 'state':
        if args:
            raise ValueError('state accepts no arguments')
        return _state()
    if method == 'desktop_targets':
        if args:
            raise ValueError('desktop_targets accepts no arguments')
        return {'ok': True, 'targets': _desktop_targets()}
    if method == 'desktop_target_connect':
        if len(args) != 1 or not isinstance(args[0], str) or args[0] not in DESKTOP_TARGET_IDS:
            raise ValueError('desktop target is not allowed')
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
        if bridge._target_state(args[0]).get('connected') is not True:
            return {'ok': False, 'error': 'O aplicativo não está conectado ao gateway local.'}
        from .bridge import Bridge
        result = Bridge().disconnect_target(args[0])
        if result.get('ok') is not True:
            return {'ok': False, 'error': 'Não foi possível restaurar a configuração original do aplicativo.'}
        return {'ok': True}
    if method == 'catalog':
        if args:
            raise ValueError('catalog accepts no arguments')
        from .bridge import Bridge
        return Bridge().get_catalog()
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
    if method == 'add_provider':
        if len(args) != 1 or not isinstance(args[0], dict):
            raise ValueError('add_provider requires a provider object')
        data = args[0]
        required = {'name', 'base_url', 'api_key', 'models_raw'}
        if set(data) - (required | {'auth', 'protocol', 'env_key'}):
            raise ValueError('provider object contains unsupported fields')
        if not required.issubset(data):
            raise ValueError('provider object is incomplete')
        name = data['name'].strip()
        base_url = data['base_url'].strip()
        api_key = data['api_key'].strip()
        auth = data.get('auth') or {'kind': 'api_key'}
        parsed = urlparse(base_url)
        if not name or len(name) > 100:
            raise ValueError('provider name must contain 1–100 characters')
        if any(provider['name'].casefold() == name.casefold() for provider in cfg.get_providers()):
            raise ValueError('provider name already exists')
        if parsed.scheme not in ('http', 'https') or not parsed.netloc:
            raise ValueError('provider base URL must use HTTP or HTTPS')
        if not api_key or len(api_key) > 16_384:
            raise ValueError('an API key is required for this integration mode')
        if data.get('env_key'):
            raise ValueError('environment-key providers are not enabled in the isolated service')
        if str(auth.get('kind', 'api_key')).lower() != 'api_key':
            raise ValueError('only explicit API-key profiles are enabled in this integration mode')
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
        cfg.add_provider(name, base_url, api_key, models, protocol=data.get('protocol') or 'chat')
        if cfg.get_api_key(name) != api_key:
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
        cfg.add_provider(name, base_url, '', models, auth={'kind': 'oauth', 'source': source.name}, protocol=str(entry.get('protocol') or source.default_protocol))
        return {'ok': True, 'name': name}
    if method == 'remove_provider':
        if len(args) != 1 or not isinstance(args[0], str):
            raise ValueError('remove_provider requires a provider name')
        from . import oauth_login
        oauth_login.cancel_provider(args[0])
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
