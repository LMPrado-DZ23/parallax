"""
Claude Desktop integration for AI Bridge.
Uses Claude Desktop's supported third-party inference gateway configuration on Windows.
The app's account/session data is left untouched when switching modes.
"""
import os
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

def _resolve_cfg_dir() -> Path:
    """Resolve the config directory used by the installed Claude Desktop build.

    The Microsoft Store/MSIX build can use a custom Electron user-data directory
    under %LOCALAPPDATA%\\Claude-Data\\claude_<package-family-suffix>, rather
    than the legacy %APPDATA%\\Claude path.
    """
    if sys.platform == 'win32':
        appdata = Path(os.environ.get('APPDATA', Path.home() / 'AppData' / 'Roaming'))
        local = Path(os.environ.get('LOCALAPPDATA', Path.home() / 'AppData' / 'Local'))
        legacy = appdata / 'Claude'
        data_root = local / 'Claude-Data'
        data_dirs = sorted(
            (p for p in data_root.glob('claude_*') if p.is_dir()),
            key=lambda p: (p / 'claude_desktop_config.json').exists(),
            reverse=True,
        )
        # Prefer an existing config, never create a second empty config beside it.
        for candidate in data_dirs:
            if (candidate / 'claude_desktop_config.json').is_file():
                return candidate
        if legacy.joinpath('claude_desktop_config.json').is_file():
            return legacy
        # If the Store app is installed but has not created its config yet,
        # derive its user-data folder from the MSIX package family suffix.
        package_root = local / 'Packages'
        for package_dir in sorted(package_root.glob('Claude_*')):
            suffix = package_dir.name.removeprefix('Claude_')
            candidate = data_root / f'claude_{suffix}'
            if candidate.exists() or package_dir.is_dir():
                return candidate
        if data_dirs:
            return data_dirs[0]
        return legacy
    if sys.platform == 'darwin':
        return Path.home() / 'Library' / 'Application Support' / 'Claude'
    return Path.home() / '.config' / 'Claude'


_CFG_DIR = _resolve_cfg_dir()
_AUTO_INSTALL_CHECK = object()


@dataclass
class ClaudeDesktopState:
    installed: Optional[bool]
    profile_found: bool
    connected: bool
    port: Optional[int]
    mode: str = 'original'


def _is_installed() -> bool:
    from .launchers import is_desktop_app_installed
    return is_desktop_app_installed('claude_desktop')


def connect(port: int):
    """Configure the supported Claude Desktop third-party inference gateway."""
    from . import config as cfg
    from . import claude_desktop_gateway as gateway
    return gateway.configure(port, cfg.claude_desktop_models())


def disconnect():
    """Restore the user's prior gateway values and return to signed-in mode."""
    from . import claude_desktop_gateway as gateway
    return gateway.disconnect()


def state(installed=_AUTO_INSTALL_CHECK) -> ClaudeDesktopState:
    if installed is _AUTO_INSTALL_CHECK:
        installed = _is_installed()
    profile_found = _CFG_DIR.exists()
    from . import claude_desktop_gateway as gateway
    if gateway.is_configured():
        from . import config as cfg
        return ClaudeDesktopState(installed=installed, profile_found=profile_found, connected=True, port=cfg.get_port(), mode='bridge')
    mode = gateway.deployment_mode()
    if mode == '3p':
        return ClaudeDesktopState(installed=installed, profile_found=profile_found, connected=False, port=None, mode='external')
    return ClaudeDesktopState(installed=installed, profile_found=profile_found, connected=False, port=None, mode='original')


def is_connected() -> bool:
    return state().connected
