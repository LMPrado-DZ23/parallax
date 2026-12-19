"""Build the isolated Parallax control service without the legacy webview UI."""
from pathlib import Path
import sys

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
