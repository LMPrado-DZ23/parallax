"""Context exchange portátil (F5): handoff entre agentes com redaction e hash.

O V4 exige um "formato portátil versionado contendo objetivo, decisões, base SHA,
arquivos autorizados, diff, testes, pendências e referências; limite de tamanho,
hash, validação, redaction e consentimento de destino".

Regras aplicadas aqui:

* **não copia sessão nem histórico privado** — só os campos declarados;
* **redaction** de credenciais antes de qualquer serialização (o handoff viaja
  para outro agente, possivelmente em outro destino);
* **limite de tamanho** com truncamento explícito do diff (nunca silencioso);
* **hash** do conteúdo canônico para o receptor verificar integridade;
* **consentimento de destino**: o payload só recebe o destino pedido quando o
  chamador passa `consent=True`, e o destino precisa estar na lista permitida.
"""
from __future__ import annotations

import hashlib
import difflib
import json
import os
import re
import subprocess
from datetime import datetime, timezone
from pathlib import Path

SCHEMA = 'ai_bridge.handoff/v1'
CONTEXT_ONLY_SCHEMA = 'ai_bridge.handoff/v2'
HANDOFF_CONTEXT_ONLY = 'HANDOFF_CONTEXT_ONLY'
MAX_BYTES = 256 * 1024
MAX_DIFF_BYTES = 128 * 1024
MAX_LIST_ITEMS = 100

_REQUIRED = ('schema', 'objective', 'base_sha', 'diff', 'created_at', 'sha256')
_FIELDS = frozenset((*_REQUIRED, 'allowed_files', 'decisions', 'pending', 'references',
                     'tests', 'diff_truncated', 'destination'))
_PROTECTED = re.compile(
    r'^(?:\.env(?:\..*)?|.*\.env|\.(?:npmrc|yarnrc(?:\.yml)?|pypirc|netrc|git-credentials|htpasswd|pgpass|claude\.json|git|ssh|gnupg|aws|azure|kube|docker)|'
    r'_netrc|id_(?:rsa|dsa|ecdsa|ed25519)(?:\..*)?|.*\.(?:pem|key|p12|pfx|jks|keystore|kdbx|tfstate|ppk)|'
    r'[^.]*(?:secret|passw(?:or)?d|credential|private[_-]?key|api[_-]?key|access[_-]?token|auth[_-]?token|service[_-]?account|keyfile)[^.]*(?:\.(?:json|ya?ml|txt|toml|ini|conf|cfg|env|properties|xml|csv))?)$', re.I)

# Ordem importa: padrões mais específicos primeiro.
_SECRET_PATTERNS: tuple[tuple[re.Pattern, str], ...] = (
    (re.compile(r'-----BEGIN [A-Z ]*PRIVATE KEY-----.*?-----END [A-Z ]*PRIVATE KEY-----',
                re.S), '[REDACTED:private-key]'),
    (re.compile(r'sk-ant-[A-Za-z0-9_\-]{16,}'), '[REDACTED:anthropic-key]'),
    (re.compile(r'sk-[A-Za-z0-9_\-]{16,}'), '[REDACTED:api-key]'),
    (re.compile(r'gh[pousr]_[A-Za-z0-9]{20,}'), '[REDACTED:github-token]'),
    (re.compile(r'AKIA[0-9A-Z]{16}'), '[REDACTED:aws-key]'),
    (re.compile(r'(?i)\bbearer\s+[A-Za-z0-9._\-]{16,}'), 'Bearer [REDACTED]'),
    (re.compile(r'(?i)("?(?:api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|passwd)"?\s*[:=]\s*)"[^"\n]{8,}"'),
     r'\1"[REDACTED]"'),
    (re.compile(r'(?i)\b(api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|passwd)\b\s*[:=]\s*[^\s"\',}]{8,}'),
     r'\1=[REDACTED]'),
    # Quantificadores limitados: com `*`/`+` ilimitados sobre uma sequência
    # longa de letras o motor faz backtracking quadrático (medido: >4 min
    # num blob de 256 KB).
    (re.compile(r'([a-z][a-z0-9+.\-]{0,31}://)[^/\s:@]{1,128}:[^/\s@]{1,128}@', re.I),
     r'\1[REDACTED]@'),
)


def redact(text: str) -> str:
    """Remove credenciais conhecidas. Não tenta ser exaustivo — é uma barreira."""
    if not isinstance(text, str) or not text:
        return text
    cleaned = text
    for pattern, replacement in _SECRET_PATTERNS:
        cleaned = pattern.sub(replacement, cleaned)
    return cleaned


def _redact_paths(text: str) -> str:
    """Troca o home do usuário por `~` (o handoff não deve carregar PII de caminho)."""
    home = str(Path.home())
    if home and home in text:
        return text.replace(home, '~')
    return text


def _clean(value):
    if isinstance(value, str):
        return _redact_paths(redact(value))
    if isinstance(value, list):
        return [_clean(item) for item in value[:MAX_LIST_ITEMS]]
    if isinstance(value, dict):
        return {str(key): _clean(item) for key, item in value.items()}
    return value


def _git_environment():
    allowed = {'PATH', 'PATHEXT', 'SYSTEMROOT', 'SYSTEMDRIVE', 'WINDIR', 'COMSPEC', 'TEMP', 'TMP',
               'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMW6432', 'OS'}
    return {**{key: value for key, value in os.environ.items() if key.upper() in allowed},
            'GIT_CONFIG_NOSYSTEM': '1', 'GIT_OPTIONAL_LOCKS': '0'}


def _git(workspace: Path, *args: str, timeout: float = 20.0) -> str:
    """Roda git sem shell. Falha de git degrada para vazio, nunca inventa dado."""
    executable = 'git'
    try:
        completed = subprocess.run(
            [executable, '--no-pager', '-c', 'core.fsmonitor=false', '-c', 'diff.external=',
             '-C', str(workspace), *args],
            stdin=subprocess.DEVNULL, capture_output=True, text=True, env=_git_environment(),
            timeout=timeout, shell=False, errors='replace')
    except (OSError, subprocess.SubprocessError):
        return ''
    if completed.returncode != 0:
        return ''
    return completed.stdout or ''


def base_sha(workspace) -> str:
    return _git(Path(workspace), 'rev-parse', 'HEAD').strip()


def working_diff(workspace, allowed_files=()) -> str:
    """Diff apenas dos caminhos relativos explicitamente selecionados."""
    files = list(allowed_files)
    if not files:
        return ''
    if len(files) > MAX_LIST_ITEMS or any(
            not isinstance(name, str) or not name or name.startswith('/') or '\\' in name or
            re.match(r'^[A-Za-z]:', name) or
            any(part in ('', '.', '..') or _PROTECTED.fullmatch(part) for part in name.split('/'))
            for name in files):
        raise ValueError('caminhos inválidos no handoff')
    root = Path(workspace).resolve()
    if any(not (root / name).resolve().is_relative_to(root) for name in files):
        raise ValueError('caminho fora do workspace')
    for name in files:
        selected = root
        for part in name.split('/'):
            selected = selected / part
            if selected.is_symlink():
                raise ValueError('links não são permitidos no handoff')
        if selected.is_dir():
            raise ValueError('selecione arquivos individuais no handoff')
    top = _git(root, 'rev-parse', '--show-toplevel').strip()
    if not top or Path(top).resolve() != root:
        raise ValueError('workspace não é a raiz do repositório')
    args = ['--literal-pathspecs', '-c', 'core.fsmonitor=false', '-c', 'diff.external=',
            'diff', '--no-ext-diff', '--no-textconv', '--no-color', 'HEAD', '--', *files]
    try:
        completed = subprocess.run(['git', '-C', str(workspace), *args], stdin=subprocess.DEVNULL, env=_git_environment(),
                                   capture_output=True, text=True, encoding='utf-8', errors='strict',
                                   timeout=20, shell=False, check=True)
    except (OSError, subprocess.SubprocessError, UnicodeError) as error:
        raise ValueError('não foi possível verificar o diff selecionado') from error
    try:
        tracked = subprocess.run(['git', '--no-pager', '-c', 'core.fsmonitor=false', '-C', str(root),
                                  '--literal-pathspecs', 'ls-files', '--cached', '-z', '--', *files],
                                  stdin=subprocess.DEVNULL, capture_output=True, timeout=20, check=True, env=_git_environment()).stdout
        tracked_names = set(tracked.decode('utf-8').split('\0'))
        patches = [completed.stdout]
        collected_bytes = len(completed.stdout.encode('utf-8'))
        for name in dict.fromkeys(files):
            if name in tracked_names:
                continue
            selected = root / name
            if not selected.exists():
                raise ValueError('arquivo selecionado não encontrado')
            if any(part.is_symlink() for part in [selected, *selected.parents] if part != root and part.is_relative_to(root)):
                raise ValueError('links não são permitidos no handoff')
            if not selected.is_file() or selected.stat().st_size > 1024 * 1024:
                raise ValueError('arquivo selecionado inválido ou acima de 1 MiB')
            collected_bytes += selected.stat().st_size
            if collected_bytes > 2 * 1024 * 1024:
                raise ValueError('diff selecionado acima de 2 MiB')
            content = selected.read_text(encoding='utf-8')
            patches.extend(difflib.unified_diff([], content.splitlines(keepends=True),
                                                fromfile=f'a/{name}', tofile=f'b/{name}'))
    except (OSError, subprocess.SubprocessError, UnicodeError) as error:
        raise ValueError('não foi possível verificar os arquivos selecionados') from error
    result = ''.join(patches)
    # The caller truncates the portable diff, but bound the collected input too.
    if len(result.encode('utf-8')) > 2 * 1024 * 1024:
        raise ValueError('diff selecionado acima de 2 MiB')
    return result


def canonical(payload: dict) -> bytes:
    """Bytes canônicos para o hash (ordem estável, sem ASCII-escaping)."""
    body = {key: value for key, value in payload.items() if key != 'sha256'}
    return json.dumps(body, sort_keys=True, ensure_ascii=False,
                      separators=(',', ':')).encode('utf-8')


def digest(payload: dict) -> str:
    return hashlib.sha256(canonical(payload)).hexdigest()


def build(objective: str, workspace, *, decisions=(), pending=(), references=(),
          tests=(), allowed_files=(), include_diff=True, context_only=False) -> dict:
    """Monta o handoff. Tudo passa por redaction antes de sair."""
    workspace = Path(workspace)
    if not str(objective).strip():
        raise ValueError('objetivo vazio')

    # A seleção também faz parte do contrato serializado. Materialize uma vez
    # para que iteradores não sejam esgotados ao coletar o diff.
    allowed_files = list(allowed_files)
    diff = working_diff(workspace, allowed_files) if include_diff else ''
    truncated = False
    if len(diff.encode('utf-8')) > MAX_DIFF_BYTES:
        diff = diff.encode('utf-8')[:MAX_DIFF_BYTES].decode('utf-8', 'ignore')
        truncated = True

    payload = {
        'schema': CONTEXT_ONLY_SCHEMA if context_only else SCHEMA,
        'objective': str(objective),
        'base_sha': base_sha(workspace),
        'allowed_files': list(allowed_files),
        'decisions': list(decisions),
        'pending': list(pending),
        'references': list(references),
        'tests': list(tests),
        'diff': diff,
        'diff_truncated': truncated,
        'created_at': datetime.now(timezone.utc).isoformat(timespec='seconds'),
        'destination': '',
    }
    if context_only:
        payload['handoff_mode'] = HANDOFF_CONTEXT_ONLY
    payload = _clean(payload)
    payload['sha256'] = digest(payload)

    size = len(json.dumps(payload, ensure_ascii=False).encode('utf-8'))
    if size > MAX_BYTES:
        raise ValueError(f'handoff acima do limite: {size} bytes > {MAX_BYTES}')
    return validate(payload)


def validate(payload) -> dict:
    """Valida schema, campos e hash. Devolve o payload ou levanta ValueError."""
    if not isinstance(payload, dict):
        raise ValueError('handoff precisa ser um objeto')
    expected_fields = _FIELDS | ({'handoff_mode'} if payload.get('schema') == CONTEXT_ONLY_SCHEMA else set())
    missing = expected_fields - payload.keys()
    if missing:
        raise ValueError(f'campos obrigatórios ausentes: {missing}')
    if payload.keys() - expected_fields:
        raise ValueError('campos desconhecidos no handoff')
    if payload.get('schema') not in (SCHEMA, CONTEXT_ONLY_SCHEMA):
        raise ValueError(f"schema inesperado: {payload.get('schema')!r}")
    if payload.get('schema') == CONTEXT_ONLY_SCHEMA and payload.get('handoff_mode') != HANDOFF_CONTEXT_ONLY:
        raise ValueError('modo de handoff V2 inválido')
    if payload.get('schema') == SCHEMA and 'handoff_mode' in payload:
        raise ValueError('modo de handoff não pertence ao formato V1')
    if not isinstance(payload.get('objective'), str) or not payload['objective'].strip():
        raise ValueError('objetivo vazio')
    if (not isinstance(payload['base_sha'], str) or
            (payload['base_sha'] and not re.fullmatch(r'[a-fA-F0-9]{40,64}', payload['base_sha'])) or
            not isinstance(payload['diff'], str) or len(payload['diff'].encode('utf-8')) > MAX_DIFF_BYTES or
            not isinstance(payload['diff_truncated'], bool) or not isinstance(payload['destination'], str) or
            not isinstance(payload['created_at'], str) or not isinstance(payload['sha256'], str)):
        raise ValueError('campos do handoff inválidos')
    for key in ('allowed_files', 'decisions', 'pending', 'references', 'tests'):
        values = payload[key]
        if not isinstance(values, list) or len(values) > MAX_LIST_ITEMS or any(not isinstance(v, str) for v in values):
            raise ValueError(f'lista inválida: {key}')
    if any(not name or name.startswith('/') or '\\' in name or re.match(r'^[A-Za-z]:', name) or
           any(part in ('', '.', '..') or _PROTECTED.fullmatch(part) for part in name.split('/'))
           for name in payload['allowed_files']):
        raise ValueError('caminhos inválidos no handoff')
    size = len(json.dumps(payload, ensure_ascii=False).encode('utf-8'))
    if size > MAX_BYTES:
        raise ValueError(f'handoff acima do limite: {size} bytes > {MAX_BYTES}')
    expected = digest(payload)
    if str(payload.get('sha256') or '') != expected:
        raise ValueError('hash não confere: o handoff foi alterado')
    if redact(json.dumps(payload, ensure_ascii=False)) != json.dumps(payload, ensure_ascii=False):
        raise ValueError('handoff contém credencial: passe pelo build/redact antes')
    return payload


def for_destination(payload: dict, destination: str, *, consent: bool = False,
                    allowed=()) -> dict:
    """Marca o destino só com consentimento explícito e dentro da lista."""
    validate(payload)
    destination = str(destination or '').strip()
    if not destination:
        raise ValueError('destino vazio')
    if consent is not True:
        raise PermissionError('envio para outro destino exige consentimento explícito')
    if destination not in {str(item) for item in allowed}:
        raise PermissionError(f'destino não autorizado: {destination}')
    copy = dict(payload)
    copy['destination'] = _clean(destination)
    copy['sha256'] = digest(copy)
    return validate(copy)


def to_json(payload: dict) -> str:
    return json.dumps(payload, indent=2, ensure_ascii=False, sort_keys=True)


def from_json(text: str) -> dict:
    return validate(json.loads(text))


def summary(payload: dict) -> dict:
    """Resumo para log/UI — nunca inclui o diff."""
    return {
        'schema': payload.get('schema'),
        'objective': payload.get('objective', ''),
        'base_sha': payload.get('base_sha', ''),
        'files': len(payload.get('allowed_files') or []),
        'decisions': len(payload.get('decisions') or []),
        'pending': len(payload.get('pending') or []),
        'diff_bytes': len(str(payload.get('diff') or '').encode('utf-8')),
        'diff_truncated': bool(payload.get('diff_truncated')),
        'destination': payload.get('destination', ''),
        'sha256': payload.get('sha256', ''),
        'size_bytes': len(json.dumps(payload, ensure_ascii=False).encode('utf-8')),
    }


def handoff_path(root=None) -> Path:
    base = Path(root) if root else Path(os.environ.get(
        'AI_BRIDGE_HANDOFF_DIR', str(Path.home() / '.ai-bridge' / 'handoffs')))
    return base
