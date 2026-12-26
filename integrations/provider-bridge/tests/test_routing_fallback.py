from types import SimpleNamespace
from concurrent.futures import ThreadPoolExecutor
from threading import Event, local
import json
import os
import subprocess
import sys
from pathlib import Path

import httpx
import pytest

from ai_bridge import config, parallax_service, proxy


def test_fallback_requires_consent_and_compatible_model(monkeypatch):
    first = {'name': 'first'}
    second = {'name': 'second', 'protocol': 'chat', 'models': [{'id': 'model'}]}
    other = {'name': 'other', 'protocol': 'chat', 'models': [{'id': 'different'}]}
    auth = SimpleNamespace(base_url='https://first.example/v1')
    alternate = SimpleNamespace(base_url='https://second.example/v1')
    monkeypatch.setattr(config, 'get_providers', lambda: [first, second, other])
    monkeypatch.setattr(proxy, '_resolve', lambda provider: alternate)
    calls = []
    def post(provider, resolved, url, payload, timeout=None):
        calls.append((provider['name'], url))
        return SimpleNamespace(status_code=503 if provider is first else 200)
    monkeypatch.setattr(proxy, '_post_json', post)
    payload = {'model': 'model'}
    url = 'https://first.example/v1/chat/completions'
    assert proxy._post_json_resilient(first, auth, url, payload).status_code == 503
    assert len(calls) == 1
    assert parallax_service.dispatch('routing_set', [True, 2])['policy']['allow_fallback']
    calls.clear()
    assert proxy._post_json_resilient(first, auth, url, payload).status_code == 200
    assert calls == [('first', url), ('second', 'https://second.example/v1/chat/completions')]


def test_fallback_never_retries_auth_errors(monkeypatch):
    monkeypatch.setattr(config, 'get_routing_policy', lambda: {'allow_fallback': True, 'max_attempts': 2})
    monkeypatch.setattr(config, 'get_providers', lambda: [
        {'name': 'first'}, {'name': 'second', 'models': [{'id': 'm'}]}])
    monkeypatch.setattr(proxy, '_resolve', lambda _: SimpleNamespace(base_url='https://second.example'))
    calls = []
    def post(*args, **kwargs):
        calls.append(args)
        return SimpleNamespace(status_code=401)
    monkeypatch.setattr(proxy, '_post_json', post)
    assert proxy._post_json_resilient({'name': 'first'}, object(), 'https://first.example', {'model': 'm'}).status_code == 401
    assert len(calls) == 1


def test_invalid_policy_is_rejected():
    with pytest.raises(ValueError):
        parallax_service.dispatch('routing_set', [True, 6])


@pytest.mark.parametrize(('enabled', 'attempts', 'expected'), [
    (True, 1, 1), (True, 5, 5), (False, 5, 1),
])
def test_routing_policy_survives_service_restart(enabled, attempts, expected):
    policy = {'allow_fallback': enabled, 'max_attempts': expected}
    assert parallax_service.dispatch('routing_set', [enabled, attempts])['policy'] == policy
    assert parallax_service.dispatch('routing_status', [])['policy'] == policy
    env = {**os.environ, 'AI_BRIDGE_HOME': str(config.CONFIG_DIR)}
    result = subprocess.run(
        [sys.executable, '-c',
         "import json; from ai_bridge.parallax_service import dispatch; "
         "print(json.dumps(dispatch('routing_status', [])))"],
        cwd=Path(__file__).resolve().parents[1], env=env,
        capture_output=True, text=True, timeout=120, check=True,
    )
    assert json.loads(result.stdout)['policy'] == policy


@pytest.mark.parametrize('args', [[], [True], [True, 0], [True, 6], [True, True],
                                  [1, 2], [True, '2'], [True, 2, 3]])
def test_routing_rejects_invalid_inputs_without_changing_policy(args):
    before = parallax_service.dispatch('routing_set', [True, 3])['policy']
    with pytest.raises(ValueError):
        parallax_service.dispatch('routing_set', args)
    assert parallax_service.dispatch('routing_status', [])['policy'] == before


def test_routing_write_failure_preserves_previous_policy(monkeypatch):
    before = parallax_service.dispatch('routing_set', [True, 3])['policy']

    def fail_save(_data):
        raise OSError('simulated filesystem failure')

    monkeypatch.setattr(config, 'save', fail_save)
    with pytest.raises(OSError, match='simulated filesystem failure'):
        parallax_service.dispatch('routing_set', [True, 5])
    assert parallax_service.dispatch('routing_status', [])['policy'] == before


def test_routing_update_preserves_concurrent_desktop_settings(monkeypatch):
    # Hold the routing read while a desktop preference update starts. Both
    # changes must survive regardless of which writer acquires the lock first.
    read = Event()
    release = Event()
    settings_started = Event()
    settings_done = Event()
    thread_state = local()
    original_load = config.load

    def coordinated_load():
        data = original_load()
        if getattr(thread_state, 'hold_read', False):
            thread_state.hold_read = False
            read.set()
            assert release.wait(10), 'routing read was not released'
        return data

    monkeypatch.setattr(config, 'load', coordinated_load)

    def set_routing():
        thread_state.hold_read = True
        return parallax_service.dispatch('routing_set', [True, 3])

    def set_settings():
        settings_started.set()
        result = config.update_settings(close_to_tray=True)
        settings_done.set()
        return result

    with ThreadPoolExecutor(max_workers=2) as pool:
        routing = pool.submit(set_routing)
        try:
            assert read.wait(10)
            settings = pool.submit(set_settings)
            assert settings_started.wait(10)
            # Without the shared lock the settings write can complete here,
            # before the stale routing snapshot is published.
            settings_done.wait(1)
        finally:
            release.set()
        assert routing.result(timeout=10)['policy'] == {'allow_fallback': True, 'max_attempts': 3}
        assert settings.result(timeout=10)['close_to_tray'] is True

    assert config.get_routing_policy() == {'allow_fallback': True, 'max_attempts': 3}
    assert config.get_settings()['close_to_tray'] is True
