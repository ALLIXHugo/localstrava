"""Lance sync.py depuis le site, en arrière-plan, et suit son avancement."""
import atexit
import os
import subprocess
import sys
import threading
from collections import deque

from config import BASE_DIR

_lock = threading.Lock()
_proc = None
_lines = deque(maxlen=60)


def _read(proc):
    for line in proc.stdout:
        if line.strip():
            _lines.append(line.strip())


def start():
    """Démarre une synchro. Renvoie False si une autre est déjà en cours."""
    global _proc
    with _lock:
        if _proc and _proc.poll() is None:
            return False
        _lines.clear()
        _proc = subprocess.Popen(
            [sys.executable, "-u", str(BASE_DIR / "sync.py")], cwd=BASE_DIR,
            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            text=True, encoding="utf-8", errors="replace", env={**os.environ, "PYTHONIOENCODING": "utf-8"},
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        threading.Thread(target=_read, args=(_proc,), daemon=True).start()
        return True


def stop():
    """Arrête la synchro (sans risque : elle reprend où elle en était la fois suivante)."""
    if _proc and _proc.poll() is None:
        _proc.terminate()


def status():
    running = bool(_proc and _proc.poll() is None)
    return {"running": running, "started": _proc is not None,
            "code": None if running or not _proc else _proc.returncode, "lines": list(_lines)[-8:]}


atexit.register(stop)
