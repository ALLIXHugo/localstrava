"""Connexion par mot de passe : un seul utilisateur, un cookie signé."""
import asyncio
import hashlib
import hmac
import time
from collections import deque
from urllib.parse import parse_qs

from starlette.requests import Request
from starlette.responses import JSONResponse, PlainTextResponse, RedirectResponse

from config import ONLINE, SESSION_SECRET, SITE_PASSWORD

COOKIE = "session"
DAYS = 90
MIN_LEN = 12
ENABLED = bool(SITE_PASSWORD)
OPEN_PATHS = ("/static/", "/login")

if ONLINE and (len(SITE_PASSWORD) < MIN_LEN or len(SESSION_SECRET) < 16):
    raise SystemExit(f"Site en ligne : SITE_PASSWORD ({MIN_LEN} caractères minimum) et SESSION_SECRET "
                     "(16 minimum) sont obligatoires. Démarrage refusé.")

# la clé dépend du mot de passe : le changer déconnecte tous les appareils
_key = hashlib.scrypt(SITE_PASSWORD.encode(), salt=(SESSION_SECRET or "local").encode(), n=2**14, r=8, p=1)
_failures = deque(maxlen=20)


def _sign(exp):
    return hmac.new(_key, str(exp).encode(), hashlib.sha256).hexdigest()


def valid(cookie):
    exp, _, sig = (cookie or "").partition(".")
    return exp.isascii() and exp.isdigit() and hmac.compare_digest(sig.encode(), _sign(exp).encode()) and int(exp) > time.time()


async def login(request: Request):
    """Vérifie le formulaire. Renvoie (réponse, None) ou (None, message d'erreur)."""
    now = time.time()
    if len(_failures) == _failures.maxlen and now - _failures[0] < 600:
        return None, "Trop d'essais. Réessaie dans quelques minutes."
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > 4096:
            return None, "Demande invalide."
    pwd = parse_qs(body.decode("utf-8", "replace")).get("password", [""])[0]
    if not hmac.compare_digest(pwd.encode(), SITE_PASSWORD.encode()):
        _failures.append(now)
        await asyncio.sleep(1)
        return None, "Mot de passe incorrect."
    exp = int(now) + DAYS * 86400
    r = RedirectResponse("/", status_code=303)
    r.set_cookie(COOKIE, f"{exp}.{_sign(exp)}", max_age=DAYS * 86400, httponly=True, secure=ONLINE, samesite="lax")
    return r, None


class Guard:
    """Première couche du site : rien n'est servi sans connexion, sauf l'habillage."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        path = scope["path"]
        if path == "/healthz":  # l'hébergeur vérifie que le site répond
            return await PlainTextResponse("ok")(scope, receive, send)

        async def private_send(msg):
            if msg["type"] == "http.response.start":
                msg["headers"] = [*msg["headers"], (b"x-robots-tag", b"noindex, nofollow"),
                                  (b"x-frame-options", b"DENY"), (b"x-content-type-options", b"nosniff"),
                                  (b"referrer-policy", b"strict-origin-when-cross-origin")]
                if path.startswith("/static/"):
                    if msg["status"] == 200:  # adresse datée (?v=) : gardée un an ; bibliothèques : 30 jours
                        dated = b"v=" in scope.get("query_string", b"")
                        age = 31536000 if dated else 2592000 if "/vendor/" in path else 0
                        msg["headers"].append((b"cache-control", b"public, max-age=%d" % age))
                elif not any(k == b"cache-control" for k, _ in msg["headers"]):
                    msg["headers"].append((b"cache-control", b"no-store"))
            await send(msg)

        if ENABLED and not path.startswith(OPEN_PATHS) and not valid(Request(scope).cookies.get(COOKIE)):
            r = (JSONResponse({"detail": "Connexion requise"}, 401) if path.startswith("/api/")
                 else RedirectResponse("/login", 303))
            return await r(scope, receive, private_send)
        await self.app(scope, receive, private_send)
