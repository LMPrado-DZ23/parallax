"""Build the isolated Parallax control service without the legacy webview UI."""
from pathlib import Path
import subprocess
import sys

if not sys.flags.isolated:
    # Ignore user site packages, PYTHONPATH and the current directory when
    # resolving build dependencies. The project root is passed explicitly.
    raise SystemExit(subprocess.call([sys.executable, '-I', str(Path(__file__).resolve()), *sys.argv[1:]]))

from PyInstaller.__main__ import run

ROOT = Path(__file__).resolve().parent
run([
    '--noconfirm',
    '--clean',
    '--onefile',
    '--console',
    '--name', 'ParallaxProviderBridge',
    '--distpath', str(ROOT / 'dist'),
    '--workpath', str(ROOT / 'build'),
    '--specpath', str(ROOT / 'build'),
    '--paths', str(ROOT),
    str(ROOT / 'provider_bridge_service_entry.py'),
])
