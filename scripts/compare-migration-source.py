"""Read-only tracked-file comparison. Reports paths and hashes, never file contents."""
import argparse
import hashlib
import json
import subprocess
from pathlib import Path


def git(root, *args):
    return subprocess.check_output(['git', '-C', str(root), *args])


def digest(root, relative):
    path = root / relative
    if path.is_symlink() or not path.resolve().is_relative_to(root.resolve()):
        return None, None, 'UNSUPPORTED_LINK'
    if not path.is_file():
        return None, None, 'MISSING'
    raw = path.read_bytes()
    # Report newline-only differences separately without treating them as byte parity.
    normalized = raw.replace(b'\r\n', b'\n') if b'\0' not in raw else raw
    return hashlib.sha256(raw).hexdigest(), hashlib.sha256(normalized).hexdigest(), 'FILE'


def compare(source, destination, include_untracked=False):
    tracked = {p.decode('utf-8', 'surrogateescape') for p in git(source, 'ls-files', '-z').split(b'\0') if p}
    untracked = ({p.decode('utf-8', 'surrogateescape') for p in
                  git(source, 'ls-files', '--others', '--exclude-standard', '-z').split(b'\0') if p}
                 if include_untracked else set())
    paths = sorted(tracked | untracked)
    entries = []
    for relative in paths:
        if Path(relative).is_absolute() or '..' in Path(relative).parts:
            raise ValueError('Unsafe tracked path')
        src, src_normalized, src_state = digest(source, relative)
        dst, dst_normalized, dst_state = digest(destination, relative)
        status = ('SOURCE_' + src_state if src_state != 'FILE' else
                  'DESTINATION_' + dst_state if dst_state != 'FILE' else
                  'IDENTICAL' if src == dst else 'NEWLINE_ONLY' if src_normalized == dst_normalized else 'DIFFERENT')
        entries.append({'path': relative, 'origin': 'UNTRACKED' if relative in untracked else 'TRACKED',
                        'status': status, 'source_sha256': src, 'destination_sha256': dst})
    from collections import Counter
    return {'source_head': git(source, 'rev-parse', 'HEAD').decode().strip(),
            'source_worktree_dirty': bool(git(source, 'status', '--porcelain', '-z')),
            'counts': dict(Counter(item['status'] for item in entries)), 'entries': entries,
            'scope': ('tracked and non-ignored untracked paths' if include_untracked else 'tracked paths only')
                     + '; byte comparison does not establish functional parity'}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('destination', type=Path)
    parser.add_argument('--include-untracked', action='store_true',
                        help='Include non-ignored untracked source files')
    args = parser.parse_args()
    print(json.dumps(compare(args.source, args.destination, args.include_untracked), ensure_ascii=True, indent=2))
