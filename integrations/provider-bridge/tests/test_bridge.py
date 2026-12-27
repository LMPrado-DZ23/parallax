"""Regression tests for provider validation in the desktop bridge."""
from unittest.mock import Mock
from threading import Event, Thread

import httpx

from ai_bridge.bridge import Bridge


def test_resize_window_clamps_to_minimum_and_maximum():
    app = Bridge()
    window = Mock()
    app.set_window(window)

    result = app.resize_window(100, 100)

    assert result == {"ok": True, "width": 520, "height": 500}
    window.resize.assert_called_once_with(520, 500)

    result = app.resize_window(9000, 9000)

    assert result == {"ok": True, "width": 1600, "height": 1200}
    window.resize.assert_called_with(1600, 1200)


def test_resize_window_rejects_invalid_dimensions_without_crashing():
    app = Bridge()
    window = Mock()
    app.set_window(window)

    result = app.resize_window("invalid", 700)

    assert result == {"ok": False, "error": "Dimensões inválidas."}
    window.resize.assert_not_called()


def test_resize_window_reports_missing_window():
    result = Bridge().resize_window(680, 700)

    assert result == {"ok": False, "error": "Janela indisponível."}


def test_close_exits_instead_of_hiding_to_tray():
    app = Bridge()
    window = Mock()
    tray = Mock()
    app.set_window(window)
    app.set_tray(tray)

    result = app.close()

    assert result == {"ok": True, "closing": True}
    tray.stop.assert_called_once_with()
    window.destroy.assert_called_once_with()
    assert app._window is None
    assert app._tray is None


def test_close_to_tray_is_explicit_and_keeps_process_alive():
    app = Bridge()
    window = Mock()
    tray = Mock()
    app.set_window(window)
    app.set_tray(tray)

    result = app.close_to_tray()

    assert result == {"ok": True, "hidden": True}
    window.hide.assert_called_once_with()
    window.destroy.assert_not_called()


def test_test_provider_returns_model_count(monkeypatch):
    response = Mock()
    response.status_code = 200
    response.json.return_value = {
        "data": [{"id": "model-a"}, {"id": "model-b"}]
    }
    monkeypatch.setattr("ai_bridge.bridge.httpx.get", lambda *args, **kwargs: response)

    result = Bridge().test_provider("https://example.com/v1", "test-key")

    assert result["ok"] is True
    assert result["models"] == ["model-a", "model-b"]
    assert result["models_count"] == 2


def test_test_provider_requires_api_key():
    result = Bridge().test_provider("https://example.com/v1", "")

    assert result == {"ok": False, "error": "Chave API não informada."}


def test_test_provider_reports_actionable_401_without_exposing_key(monkeypatch):
    response = Mock()
    response.status_code = 401
    response.json.return_value = {
        "error": {"message": "invalid key bad-key"}
    }
    monkeypatch.setattr("ai_bridge.bridge.httpx.get", lambda *args, **kwargs: response)

    result = Bridge().test_provider("https://example.com/v1", "bad-key", "DeepSeek")

    assert result["ok"] is False
    assert result["status_code"] == 401
    assert "HTTP 401" in result["error"]
    assert "autenticação recusada" in result["error"]
    assert "bad-key" not in result["error"]
    assert "[chave ocultada]" in result["error"]


def test_test_provider_reports_timeout(monkeypatch):
    def timeout(*args, **kwargs):
        request = httpx.Request("GET", "https://example.com/v1/models")
        raise httpx.TimeoutException("timeout", request=request)

    monkeypatch.setattr("ai_bridge.bridge.httpx.get", timeout)

    result = Bridge().test_provider("https://example.com/v1", "test-key")

    assert result == {"ok": False, "error": "Timeout ao conectar."}


def test_connect_target_stops_only_a_proxy_started_by_the_failed_attempt(monkeypatch):
    from ai_bridge import bridge as bridge_module

    monkeypatch.setattr(bridge_module.cfg, "get_providers", lambda: [{"name": "local"}])
    monkeypatch.setattr(bridge_module.cfg, "claude_code_models", lambda: [{"model": "local/model"}])
    monkeypatch.setattr(bridge_module.proxy, "start", lambda: 38771)
    monkeypatch.setattr(bridge_module.claude_code, "connect", lambda *_args: (_ for _ in ()).throw(OSError("synthetic config write failure")))
    stopped = []
    monkeypatch.setattr(bridge_module.proxy, "stop", lambda: stopped.append(True))

    monkeypatch.setattr(bridge_module.proxy, "is_running", lambda: False)
    result = Bridge().connect_target("claude_code")
    assert result["ok"] is False
    assert stopped == [True]

    monkeypatch.setattr(bridge_module.proxy, "is_running", lambda: True)
    result = Bridge().connect_target("claude_code")
    assert result["ok"] is False
    assert stopped == [True], "a failed additional target must not stop a proxy already used elsewhere"


def test_connect_target_rejects_unknown_destination_before_starting_proxy(monkeypatch):
    from ai_bridge import bridge as bridge_module

    monkeypatch.setattr(bridge_module.proxy, "start", lambda: (_ for _ in ()).throw(AssertionError("proxy must not start")))
    result = Bridge().connect_target("unknown")
    assert result["ok"] is False
    assert "Target desconhecido" in result["error"]


def test_failed_target_setup_cannot_stop_proxy_claimed_by_concurrent_target(monkeypatch):
    from ai_bridge import bridge as bridge_module

    monkeypatch.setattr(bridge_module.cfg, "get_providers", lambda: [{"name": "local"}])
    monkeypatch.setattr(bridge_module.cfg, "claude_code_models", lambda: [{"model": "local/model"}])
    first_started = Event()
    let_first_fail = Event()
    second_configured = Event()
    running = {"value": False}
    port_count = {"value": 0}

    def start_proxy():
        port_count["value"] += 1
        running["value"] = True
        if port_count["value"] == 1:
            first_started.set()
            return 38771
        return 38772

    def fail_first_connect(*_args):
        assert let_first_fail.wait(2)
        raise OSError("synthetic first-target failure")

    monkeypatch.setattr(bridge_module.proxy, "is_running", lambda: running["value"])
    monkeypatch.setattr(bridge_module.proxy, "start", start_proxy)
    monkeypatch.setattr(bridge_module.proxy, "stop", lambda: running.update(value=False))
    monkeypatch.setattr(bridge_module.claude_code, "connect", fail_first_connect)
    monkeypatch.setattr(bridge_module.claude_desktop, "connect", lambda _port: second_configured.set())

    results = {}
    first = Thread(target=lambda: results.setdefault("first", Bridge().connect_target("claude_code")))
    second = Thread(target=lambda: results.setdefault("second", Bridge().connect_target("claude_desktop")))
    first.start()
    assert first_started.wait(2)
    second.start()
    assert not second_configured.wait(0.05), "the shared lifecycle lock must serialize all Bridge instances"
    let_first_fail.set()
    first.join(2)
    second.join(2)

    assert not first.is_alive() and not second.is_alive()
    assert results["first"]["ok"] is False
    assert results["second"]["ok"] is True
    assert port_count["value"] == 2
    assert running["value"] is True


def test_activate_target_switches_in_one_action_and_restarts_running_client(monkeypatch):
    from ai_bridge import bridge as bridge_module
    app = bridge_module.Bridge()
    monkeypatch.setattr(bridge_module, "_target_state", lambda _target: {
        "id": "claude_desktop", "installed": True, "connected": False, "mode": "original"
    })
    monkeypatch.setattr(bridge_module.launchers, "is_running", lambda _target: True)
    monkeypatch.setattr(app, "_preflight_active_provider", lambda: {"ok": True})
    monkeypatch.setattr(app, "connect_target", lambda target: {"ok": True, "port": 38771})
    calls = []
    monkeypatch.setattr(bridge_module.launchers, "launch_target", lambda target, restart=False: (calls.append((target, restart)) or {"launched": True, "restarted": True}))

    result = app.activate_target("claude_desktop", "bridge")

    assert result["ok"] is True
    assert result["mode"] == "bridge"
    assert calls == [("claude_desktop", True)]
    assert "confirm_restart" not in result


def test_activate_target_configures_and_restarts_in_one_action(monkeypatch):
    from ai_bridge import bridge as bridge_module
    app = bridge_module.Bridge()
    calls = []
    monkeypatch.setattr(bridge_module, "_target_state", lambda _target: {
        "id": "claude_desktop", "installed": True, "connected": False, "mode": "original"
    })
    monkeypatch.setattr(bridge_module.launchers, "is_running", lambda _target: True)
    monkeypatch.setattr(app, "_preflight_active_provider", lambda: {"ok": True})
    monkeypatch.setattr(app, "connect_target", lambda _target: {"ok": True, "port": 38771})
    monkeypatch.setattr(bridge_module.launchers, "launch_target", lambda target, restart=False: (
        calls.append((target, restart)) or {"launched": True, "restarted": True}
    ))

    result = app.activate_target("claude_desktop", "bridge")

    assert result["ok"] is True
    assert result["mode"] == "bridge"
    assert calls == [("claude_desktop", True)]


def test_activate_original_mode_restores_and_opens_codex(monkeypatch):
    from ai_bridge import bridge as bridge_module
    app = bridge_module.Bridge()
    calls = []
    monkeypatch.setattr(bridge_module, "_target_state", lambda _target: {
        "id": "codex", "installed": True, "connected": True, "port": 38771
    })
    monkeypatch.setattr(bridge_module.launchers, "is_running", lambda _target: False)
    monkeypatch.setattr(app, "disconnect_target", lambda _target: {"ok": True})
    monkeypatch.setattr(bridge_module.launchers, "launch_target", lambda target, restart=False: (
        calls.append((target, restart)) or {"launched": True, "restarted": False}
    ))

    result = app.activate_target("codex", "original")

    assert result["ok"] is True
    assert result["mode"] == "original"
    assert calls == [("codex", False)]


def test_activate_bridge_blocks_when_selected_provider_fails_preflight(monkeypatch):
    from ai_bridge import bridge as bridge_module
    app = bridge_module.Bridge()
    monkeypatch.setattr(bridge_module, "_target_state", lambda _target: {
        "id": "claude_desktop", "installed": True, "connected": False, "mode": "original", "port": None
    })
    monkeypatch.setattr(app, "_preflight_active_provider", lambda: {
        "ok": False, "error": "O provedor DeepSeek não passou no teste: HTTP 401"
    })
    monkeypatch.setattr(app, "connect_target", lambda _target: (_ for _ in ()).throw(AssertionError("must not change config")))
    monkeypatch.setattr(bridge_module.launchers, "launch_target", lambda *args, **kwargs: (_ for _ in ()).throw(AssertionError("must not launch")))

    result = app.activate_target("claude_desktop", "bridge")

    assert result["ok"] is False
    assert "HTTP 401" in result["error"]


def test_failed_restart_rolls_back_the_requested_mode(monkeypatch):
    from ai_bridge import bridge as bridge_module
    app = bridge_module.Bridge()
    calls = []
    monkeypatch.setattr(bridge_module, "_target_state", lambda _target: {
        "id": "claude_desktop", "installed": True, "connected": True, "mode": "bridge", "port": 38771
    })
    monkeypatch.setattr(bridge_module.launchers, "is_running", lambda _target: True)
    monkeypatch.setattr(app, "disconnect_target", lambda target: calls.append(("disconnect", target)) or {"ok": True})
    monkeypatch.setattr(app, "connect_target", lambda target: calls.append(("connect", target)) or {"ok": True, "port": 38771})
    monkeypatch.setattr(bridge_module.launchers, "launch_target", lambda *args, **kwargs: (_ for _ in ()).throw(RuntimeError("app did not restart")))

    result = app.activate_target("claude_desktop", "original")

    assert result["ok"] is False
    assert "configuração anterior foi restaurada" in result["error"]
    assert calls == [("disconnect", "claude_desktop"), ("connect", "claude_desktop")]


def test_clicking_original_mode_again_restarts_stale_claude_window(monkeypatch):
    from ai_bridge import bridge as bridge_module
    app = bridge_module.Bridge()
    calls = []
    monkeypatch.setattr(bridge_module, "_target_state", lambda _target: {
        "id": "claude_desktop", "installed": True, "connected": False, "mode": "original"
    })
    monkeypatch.setattr(bridge_module.launchers, "is_running", lambda _target: True)
    monkeypatch.setattr(bridge_module.launchers, "launch_target", lambda target, restart=False: (
        calls.append((target, restart)) or {"launched": True, "restarted": True}
    ))

    result = app.activate_target("claude_desktop", "original")

    assert result["ok"] is True
    assert calls == [("claude_desktop", True)]
