"""Cross-language contract for the portable V1 handoff (no provider calls)."""
import json
import subprocess
from pathlib import Path

import pytest

from ai_bridge import context_exchange


def test_v1_canonical_hash_matches_typescript_fixture():
    fixture = Path(__file__).resolve().parents[3] / 'scripts' / 'fixtures' / 'portable-handoff-v1.json'
    payload = json.loads(fixture.read_text(encoding='utf-8'))
    assert context_exchange.validate(payload) == payload
    assert context_exchange.digest(payload) == payload['sha256']


def test_v2_context_only_preserves_mode_and_rejects_invalid_mode():
    fixture = Path(__file__).resolve().parents[3] / 'scripts' / 'fixtures' / 'portable-handoff-v2.json'
    payload = json.loads(fixture.read_text(encoding='utf-8'))
    assert context_exchange.validate(payload) == payload
    assert payload['handoff_mode'] == context_exchange.HANDOFF_CONTEXT_ONLY
    payload['handoff_mode'] = 'NATIVE_SESSION'
    payload['sha256'] = context_exchange.digest(payload)
    with pytest.raises(ValueError, match='modo'):
        context_exchange.validate(payload)


@pytest.mark.parametrize('change', [
    {'allowed_files': ['../outside']}, {'allowed_files': [42]}, {'allowed_files': ['config/.env']},
    {'diff': 'x' * (context_exchange.MAX_DIFF_BYTES + 1)},
    {'diff_truncated': 'false'}, {'base_sha': 'not-a-sha'}, {'extra': True},
])
def test_rejects_malformed_even_with_valid_hash(change):
    fixture = Path(__file__).resolve().parents[3] / 'scripts' / 'fixtures' / 'portable-handoff-v1.json'
    payload = json.loads(fixture.read_text(encoding='utf-8'))
    payload.update(change)
    payload['sha256'] = context_exchange.digest(payload)
    with pytest.raises(ValueError):
        context_exchange.validate(payload)


def test_destination_requires_valid_payload_and_explicit_allowlist():
    fixture = Path(__file__).resolve().parents[3] / 'scripts' / 'fixtures' / 'portable-handoff-v2.json'
    payload = json.loads(fixture.read_text(encoding='utf-8'))
    with pytest.raises(PermissionError):
        context_exchange.for_destination(payload, 'reviewer', consent=True)
    with pytest.raises(PermissionError):
        context_exchange.for_destination(payload, 'reviewer', allowed=['reviewer'])
    with pytest.raises(ValueError):
        context_exchange.for_destination({**payload, 'objective': 'changed'}, 'reviewer',
                                         consent=True, allowed=['reviewer'])
    marked = context_exchange.for_destination(payload, 'reviewer', consent=True, allowed=['reviewer'])
    assert context_exchange.validate(marked)['destination'] == 'reviewer'
    assert marked['sha256'] != payload['sha256']


def test_working_diff_requires_explicit_safe_file_selection(tmp_path):
    def git(*args):
        subprocess.run(['git', '-C', str(tmp_path), *args], check=True, capture_output=True)

    git('init', '-q')
    for name in ('selected.txt', 'other.txt'):
        (tmp_path / name).write_text('before\n', encoding='utf-8')
    git('add', '.')
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'base')
    for name in ('selected.txt', 'other.txt'):
        (tmp_path / name).write_text('after\n', encoding='utf-8')
    git('add', 'selected.txt')
    assert context_exchange.working_diff(tmp_path) == ''
    diff = context_exchange.working_diff(tmp_path, ['selected.txt'])
    assert 'selected.txt' in diff and 'other.txt' not in diff
    with pytest.raises(ValueError):
        context_exchange.working_diff(tmp_path, ['../outside'])


def test_selected_diff_failure_is_not_reported_as_empty(tmp_path):
    with pytest.raises(ValueError, match='raiz do repositório'):
        context_exchange.working_diff(tmp_path / 'missing-workspace', ['selected.txt'])


def test_selected_diff_refuses_nested_repository_scope(tmp_path):
    subprocess.run(['git', '-C', str(tmp_path), 'init', '-q'], check=True)
    nested = tmp_path / 'nested'
    nested.mkdir()
    with pytest.raises(ValueError, match='raiz do repositório'):
        context_exchange.working_diff(nested, ['selected.txt'])


def test_build_context_only_is_explicit_and_v1_remains_default(tmp_path):
    subprocess.run(['git', '-C', str(tmp_path), 'init', '-q'], check=True)
    legacy = context_exchange.build('Review', tmp_path, include_diff=False)
    portable = context_exchange.build('Review', tmp_path, include_diff=False, context_only=True)
    assert legacy['schema'] == context_exchange.SCHEMA
    assert 'handoff_mode' not in legacy
    assert portable['schema'] == context_exchange.CONTEXT_ONLY_SCHEMA
    assert portable['handoff_mode'] == context_exchange.HANDOFF_CONTEXT_ONLY
    assert context_exchange.validate(portable) == portable


def test_build_preserves_file_selection_from_iterator(tmp_path, monkeypatch):
    def selected_diff(workspace, files):
        assert workspace == tmp_path
        assert list(files) == ['src/one.py', 'src/two.py']
        return '+selected change\n'

    monkeypatch.setattr(context_exchange, 'working_diff', selected_diff)
    monkeypatch.setattr(context_exchange, 'base_sha', lambda workspace: 'a' * 40)
    files = (name for name in ('src/one.py', 'src/two.py'))
    payload = context_exchange.build('Review', tmp_path, allowed_files=files, context_only=True)
    assert payload['allowed_files'] == ['src/one.py', 'src/two.py']
    assert payload['diff'] == '+selected change\n'
    assert context_exchange.from_json(context_exchange.to_json(payload)) == payload


def test_selected_new_file_is_included_without_unselected_files(tmp_path):
    subprocess.run(['git', '-C', str(tmp_path), 'init', '-q'], check=True)
    subprocess.run(['git', '-C', str(tmp_path), '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
                    'commit', '--allow-empty', '-qm', 'base'], check=True)
    (tmp_path / 'selected.txt').write_text('selected content\n', encoding='utf-8')
    (tmp_path / 'other.txt').write_text('other content\n', encoding='utf-8')
    diff = context_exchange.working_diff(tmp_path, ['selected.txt'])
    assert '+selected content' in diff and 'other content' not in diff


def test_selected_diff_has_total_size_limit(tmp_path):
    subprocess.run(['git', '-C', str(tmp_path), 'init', '-q'], check=True)
    subprocess.run(['git', '-C', str(tmp_path), '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
                    'commit', '--allow-empty', '-qm', 'base'], check=True)
    names = ['one.txt', 'two.txt', 'three.txt']
    for name in names:
        (tmp_path / name).write_text('x' * (800 * 1024), encoding='utf-8')
    with pytest.raises(ValueError, match='2 MiB'):
        context_exchange.working_diff(tmp_path, names)


def test_selected_symlink_is_rejected(tmp_path):
    subprocess.run(['git', '-C', str(tmp_path), 'init', '-q'], check=True)
    target = tmp_path / 'real.txt'
    target.write_text('context', encoding='utf-8')
    link = tmp_path / 'link.txt'
    try:
        link.symlink_to(target)
    except OSError:
        pytest.skip('symlinks unavailable on this host')
    with pytest.raises(ValueError, match='links'):
        context_exchange.working_diff(tmp_path, ['link.txt'])


def test_directory_cannot_expand_selected_diff(tmp_path):
    subprocess.run(['git', '-C', str(tmp_path), 'init', '-q'], check=True)
    (tmp_path / 'folder').mkdir()
    with pytest.raises(ValueError, match='arquivos individuais'):
        context_exchange.working_diff(tmp_path, ['folder'])


def test_git_environment_does_not_inherit_provider_credentials(monkeypatch):
    monkeypatch.setenv('EXAMPLE_PROVIDER_API_KEY', 'synthetic-value')
    monkeypatch.setenv('GIT_CONFIG_COUNT', '1')
    env = context_exchange._git_environment()
    assert 'EXAMPLE_PROVIDER_API_KEY' not in env
    assert 'GIT_CONFIG_COUNT' not in env
    assert env['GIT_OPTIONAL_LOCKS'] == '0'
