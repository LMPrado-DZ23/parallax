"""PyInstaller entry point for Parallax's private AI Bridge service."""
from ai_bridge.parallax_service import serve


if __name__ == '__main__':
    raise SystemExit(serve())
