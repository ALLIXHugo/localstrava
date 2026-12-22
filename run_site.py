"""Étape 4 : lance le site sur http://localhost:8000

    python run_site.py
"""
import threading
import webbrowser

import uvicorn

from config import SITE_PORT

if __name__ == "__main__":
    url = f"http://localhost:{SITE_PORT}"
    print(f"Site lancé sur {url}  (Ctrl+C pour arrêter)")
    threading.Timer(1.5, lambda: webbrowser.open(url)).start()
    uvicorn.run("app.main:app", host="127.0.0.1", port=SITE_PORT, reload=False)
