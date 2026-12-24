"""Log de eventos: rotação, saneamento e integração com o proxy."""
from pathlib import Path
import json

from ai_bridge import eventlog, proxy


def test_preserves_audit_metadata_without_recording_credentials(tmp_path, monkeypatch):
    monkeypatch.setattr(eventlog, 'LOG_DIR', tmp_path / 'logs')
    eventlog.append({'kind': 'auth_denied', 'reason': 'missing_scope', 'token_name': 'local-client',
                     'scope': 'models:read', 'authorization': 'Bearer private', 'prompt': 'private'})
    event = eventlog.read_recent(1)[0]
    assert {key: event[key] for key in ('kind', 'reason', 'token_name', 'scope')} == {
        'kind': 'auth_denied', 'reason': 'missing_scope', 'token_name': 'local-client', 'scope': 'models:read'}
    assert 'authorization' not in event and 'prompt' not in event


def test_status_reports_unwritable_directory_without_exposing_path(tmp_path, monkeypatch):
    blocked = tmp_path / 'file'
    blocked.write_text('not a directory', encoding='utf-8')
    monkeypatch.setattr(eventlog, 'LOG_DIR', blocked / 'logs')
    status = eventlog.status()
    assert status['writable'] is False and status['error']
    assert str(tmp_path) not in status['error']


def test_rejected_local_auth_records_metadata_without_token(tmp_path, monkeypatch):
    _setup(tmp_path, monkeypatch, max_bytes=10000)
    monkeypatch.setattr(proxy, '_LOCAL_AUTH_TOKEN', 'expected-private-token')
    response = proxy.app.test_client().get('/v1/models', headers={'Authorization': 'Bearer supplied-private-token'})
    assert response.status_code == 401
    event = eventlog.read_recent(1)[0]
    assert event['kind'] == 'proxy_auth' and event['reason'] == 'invalid'
    assert 'private-token' not in json.dumps(event)


def _setup(tmp_path, monkeypatch, max_bytes=400):
    monkeypatch.setattr(eventlog, 'LOG_DIR', tmp_path / 'logs')
    monkeypatch.setattr(eventlog, 'MAX_BYTES', max_bytes)
    eventlog.clear()


def test_append_and_read_recent(tmp_path, monkeypatch):
    _setup(tmp_path, monkeypatch)
    eventlog.append({'path': '/v1/models', 'method': 'GET', 'status': 200, 'ms': 3.2,
                     'provider': 'DeepSeek', 'model': 'DeepSeek/x'})
    events = eventlog.read_recent()
    assert len(events) == 1
    assert events[0]['path'] == '/v1/models'
    assert events[0]['ts']


def test_extra_fields_are_dropped(tmp_path, monkeypatch):
    _setup(tmp_path, monkeypatch)
    eventlog.append({'path': '/x', 'prompt': 'segredo', 'authorization': 'Bearer abc'})
    raw = (tmp_path / 'logs' / 'events.jsonl').read_text(encoding='utf-8')
    assert 'segredo' not in raw
    assert 'Bearer' not in raw


def test_rotation_keeps_bounded_files(tmp_path, monkeypatch):
    _setup(tmp_path, monkeypatch, max_bytes=120)
    for i in range(30):
        eventlog.append({'path': f'/p{i}', 'method': 'GET', 'status': 200, 'ms': 1})
    files = sorted(p.name for p in (tmp_path / 'logs').iterdir())
    assert 'events.jsonl' in files
    assert len(files) <= eventlog.KEEP_FILES
    recent = eventlog.read_recent(5)
    assert 1 <= len(recent) <= eventlog.KEEP_FILES


def test_read_recent_on_missing_dir_returns_empty(tmp_path, monkeypatch):
    _setup(tmp_path, monkeypatch)
    assert eventlog.read_recent() == []


def test_proxy_writes_event_log(tmp_path, monkeypatch):
    _setup(tmp_path, monkeypatch)
    proxy.reset_metrics()
    client = proxy.app.test_client()
    client.post('/v1/chat/completions', json={'model': 'DeepSeek/z', 'messages': []})
    events = eventlog.read_recent()
    assert events and events[0]['path'] == '/v1/chat/completions'
    assert events[0]['provider'] == 'DeepSeek'
    assert 'prompt' not in events[0]


def test_logs_screen_is_wired():
    root = Path(__file__).resolve().parents[1]
    html = (root / 'ai_bridge' / 'ui' / 'index.html').read_text(encoding='utf-8')
    js = (root / 'ai_bridge' / 'ui' / 'app.js').read_text(encoding='utf-8')
    assert 'data-screen="logs"' in html
    assert 'id="btn-logs"' in html
    assert 'id="logs-list"' in html
    assert 'renderLogs' in js and "api('get_logs'" in js
