"""In-process lock shared by provider and client configuration transactions."""
import threading

BRIDGE_OPERATION_LOCK = threading.RLock()
