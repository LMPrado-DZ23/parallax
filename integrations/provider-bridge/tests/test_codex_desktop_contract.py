"""Desktop support must not be inferred from CLI configuration."""

from ai_bridge import bridge, codex, parallax_service


def test_legacy_profile_is_reported_as_configured_but_unverified(monkeypatch):
    monkeypatch.setattr(codex, 'state', lambda installed: codex.CodexState(installed, True, True, 12345))
    state = bridge._target_state('codex', {'codex': True})
    assert state['configured'] is True
    assert state['connected'] is False
    assert state['port'] == 12345
    assert state['diagnostic'] == codex.DESKTOP_CONTRACT_DIAGNOSTIC


def test_connect_and_activate_do_not_start_gateway_or_launch(monkeypatch):
    def unexpected(*args, **kwargs):
        raise AssertionError('unverified desktop must not be started')

    monkeypatch.setattr(bridge.proxy, 'start', unexpected)
    monkeypatch.setattr(bridge.launchers, 'launch_target', unexpected)
    client = bridge.Bridge()
    for result in (client.connect_target('codex'), client.activate_target('codex', 'bridge'),
                   parallax_service.dispatch('desktop_target_connect', ['codex'])):
        assert result == {'ok': False, 'error': codex.DESKTOP_CONTRACT_DIAGNOSTIC}


def test_legacy_profile_can_be_restored_through_service(monkeypatch):
    monkeypatch.setattr(bridge, '_target_state', lambda target: {'connected': False, 'configured': True})
    calls = []
    monkeypatch.setattr(bridge.Bridge, 'disconnect_target', lambda self, target: calls.append(target) or {'ok': True})
    assert parallax_service.dispatch('desktop_target_disconnect', ['codex']) == {'ok': True}
    assert calls == ['codex']
