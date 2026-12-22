"""Étape 2 : autorise l'accès à ton compte Strava (à faire une seule fois).

    python auth_strava.py

Ouvre ton navigateur sur la page d'autorisation Strava, récupère le code
renvoyé sur http://localhost:8765/callback et stocke les jetons en base.
"""
import sys
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlencode, urlparse

import requests

from config import (AUTH_PORT, REDIRECT_URI, STRAVA_CLIENT_ID,
                    STRAVA_CLIENT_SECRET, STRAVA_SCOPE)
from db import connect
from strava.client import TOKEN_URL, save_token

result = {}


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        url = urlparse(self.path)
        if url.path != "/callback":
            self.send_response(404)
            self.end_headers()
            return
        qs = parse_qs(url.query)
        result["code"] = qs.get("code", [None])[0]
        result["scope"] = qs.get("scope", [""])[0]
        result["error"] = qs.get("error", [None])[0]
        ok = result["code"] and not result["error"]
        msg = ("Autorisation reçue ✅ Tu peux fermer cet onglet et revenir au terminal."
               if ok else f"Autorisation refusée ❌ ({result['error']})")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.end_headers()
        self.wfile.write(f"<html><body style='font-family:system-ui;padding:40px'>"
                         f"<h2>{msg}</h2></body></html>".encode("utf-8"))
        threading.Thread(target=self.server.shutdown, daemon=True).start()

    def log_message(self, *args):
        pass


def main():
    if not STRAVA_CLIENT_ID or not STRAVA_CLIENT_SECRET:
        print("STRAVA_CLIENT_ID / STRAVA_CLIENT_SECRET manquants dans .env (voir README).")
        sys.exit(1)

    auth_url = "https://www.strava.com/oauth/authorize?" + urlencode({
        "client_id": STRAVA_CLIENT_ID,
        "redirect_uri": REDIRECT_URI,
        "response_type": "code",
        "approval_prompt": "force",
        "scope": STRAVA_SCOPE,
    })
    server = HTTPServer(("localhost", AUTH_PORT), Handler)
    print("Ouverture du navigateur pour autoriser l'accès à Strava…")
    print("Si rien ne s'ouvre, copie ce lien dans ton navigateur :\n", auth_url, "\n")
    webbrowser.open(auth_url)
    server.serve_forever()

    if not result.get("code"):
        print("Pas de code reçu :", result.get("error"))
        sys.exit(1)

    scope = result.get("scope", "")
    if "activity:read_all" not in scope:
        print("⚠️  Tu n'as pas coché l'accès à toutes les activités : les activités "
              "privées ne seront pas récupérées. Relance le script pour corriger.")
    if "profile:read_all" not in scope:
        print("⚠️  Accès au profil complet non accordé : les zones cardio Strava ne "
              "seront pas lues (FC_MAX du .env sera utilisée).")

    r = requests.post(TOKEN_URL, data={
        "client_id": STRAVA_CLIENT_ID,
        "client_secret": STRAVA_CLIENT_SECRET,
        "code": result["code"],
        "grant_type": "authorization_code",
    }, timeout=30)
    if r.status_code != 200:
        print("Échange du code refusé :", r.status_code, r.text)
        sys.exit(1)
    data = r.json()
    data["scope"] = scope
    with connect() as conn:
        save_token(conn, data)
    a = data.get("athlete", {})
    print(f"Connecté en tant que {a.get('firstname', '')} {a.get('lastname', '')} ✅")
    print("Étape suivante : python sync.py")


if __name__ == "__main__":
    main()
