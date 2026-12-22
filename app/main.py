"""Site local : FastAPI sert les pages HTML et les données JSON des graphes."""
import gzip
import hashlib
import json
import os
import time
from collections import OrderedDict
from contextlib import ExitStack, contextmanager
from datetime import date
from decimal import Decimal
from pathlib import Path

import psycopg
from fastapi import Body, FastAPI, Header, HTTPException, Query, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from starlette.middleware.gzip import GZipMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware

from config import ALLOWED_HOSTS, GROUP_LABELS
from db import connect, ensure_schema, pooled
from strava.derive import derive_all, regroup

from . import auth, stats, syncer

HERE = Path(__file__).resolve().parent
# version du code : les réponses gardées par le navigateur restent valables après une mise en veille
# du serveur, mais plus après un déploiement
BUILD = os.getenv("RENDER_GIT_COMMIT") or str(time.time())
app = FastAPI(title="Mes stats Strava")
app.mount("/static", StaticFiles(directory=HERE / "static"), name="static")
templates = Jinja2Templates(directory=HERE / "templates")
app.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=5)
# seules les adresses connues sont acceptées (bloque le « DNS rebinding »)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=ALLOWED_HOSTS)
app.add_middleware(auth.Guard)  # ajouté en dernier = exécuté en premier


def static_url(path):
    """Adresse d'un fichier statique avec sa date : le navigateur recharge dès qu'il change."""
    return f"/static/{path}?v={int((HERE / 'static' / path).stat().st_mtime)}"


templates.env.globals["static_url"] = static_url

GROUPS = ["velo", "course", "natation", "rando", "ski"]

# met la base à jour (nouvelles colonnes, rangement par sport) au lancement du site
try:
    with connect() as _c:
        ensure_schema(_c)
        if regroup(_c):
            derive_all(_c)
except Exception as _e:  # base injoignable : les pages afficheront l'erreur
    print("Base PostgreSQL injoignable :", _e)
NAV = ([("/", "Vue d'ensemble", "all")] + [(f"/sport/{g}", GROUP_LABELS[g], g) for g in GROUPS]
       + [("/activites", "Activités", "list"), ("/annee", "Mon année", "wrap")])


def _default(x):
    if isinstance(x, Decimal):
        return float(x)
    if isinstance(x, date):  # datetime compris
        return x.isoformat()
    raise TypeError(f"{type(x).__name__} non sérialisable")


def dumps(data):
    return json.dumps(data, default=_default, ensure_ascii=False, separators=(",", ":")).encode()


def as_json(data):
    return Response(dumps(data), media_type="application/json")


_cache = OrderedDict()  # adresse -> (version des données, réponse compressée)
CACHE_MAX = 60


@contextmanager
def lazy_conn():
    """Connexion prise seulement si on en a besoin (rien à lire en base si la réponse est en mémoire)."""
    with ExitStack() as stack:
        yield lambda: stack.enter_context(pooled())


_info = None  # (heure, version des données, état de la synchro), relu en base au plus toutes les 15 s


def info():
    global _info
    now = _info
    if now is None or time.monotonic() - now[0] > 15:
        with pooled() as conn:
            version = hashlib.sha256(f"{stats.data_version(conn)}|{BUILD}".encode()).hexdigest()[:16]
            now = _info = (time.monotonic(), version, stats.sync_status(conn))
    return now


def forget_info():
    global _info
    _info = None


def cached(request, compute):
    """Réponse gardée en mémoire tant que les données ne changent pas (synchro, exclusion, jour suivant)."""
    version = info()[1]
    with lazy_conn() as conn:
        # seuls les paramètres connus comptent, pour ne pas remplir la mémoire
        key = f"{request.url.path}?{request.query_params.get('year', '')}"
        etag = '"' + hashlib.sha256(f"{key}|{version}".encode()).hexdigest()[:24] + '"'
        # adresse qui porte la version actuelle : le navigateur la garde sans redemander
        fresh = request.query_params.get("v") == version
        headers = {"ETag": etag, "Vary": "Accept-Encoding",
                   "Cache-Control": "private, max-age=604800, immutable" if fresh else "private, no-cache"}
        if etag in request.headers.get("if-none-match", ""):
            return Response(status_code=304, headers=headers)
        hit = _cache.get(key)
        if hit and hit[0] == version:
            body = hit[1]
        else:
            data = compute(conn())
            if data is None:
                raise HTTPException(404)
            body = gzip.compress(dumps(data), 5)
            _cache[key] = (version, body)
            while len(_cache) > CACHE_MAX:
                _cache.popitem(last=False)
    if "gzip" not in request.headers.get("accept-encoding", ""):
        return Response(gzip.decompress(body), headers=headers, media_type="application/json")
    return Response(body, headers={**headers, "Content-Encoding": "gzip"}, media_type="application/json")


@app.exception_handler(psycopg.OperationalError)
def db_down(request: Request, exc):
    msg = "Connexion à PostgreSQL impossible. Vérifie que le service tourne et les réglages PG… du fichier .env."
    print(msg, exc)
    if request.url.path.startswith("/api/"):
        return JSONResponse({"detail": msg}, status_code=503)
    return HTMLResponse(f"<!DOCTYPE html><html lang='fr'><meta charset='utf-8'><title>Base injoignable</title>"
                        f"<body style='background:#0b0b0b;color:#efefef;font-family:system-ui;padding:60px'>"
                        f"<h1>Base de données injoignable</h1><p>{msg}</p>", status_code=503)


@app.exception_handler(psycopg.errors.DataError)
def bad_value(request: Request, exc):
    return JSONResponse({"detail": "Valeur de filtre invalide"}, status_code=400)


def page(request, template, active, **ctx):
    _, version, status = info()
    # « no-cache » : toujours vérifiée auprès du site, mais le bouton Précédent reste instantané
    return templates.TemplateResponse(request, template, {"nav": NAV, "active": active, "status": status, "version": version,
                                                         "auth": auth.ENABLED, **ctx},
                                      headers={"Cache-Control": "private, no-cache"})


# ------------------------------------------------------------------ connexion
@app.get("/login", response_class=HTMLResponse)
def login_page(request: Request):
    if not auth.ENABLED or auth.valid(request.cookies.get(auth.COOKIE)):
        return RedirectResponse("/", 303)
    return templates.TemplateResponse(request, "login.html", {"error": None})


@app.post("/login")
async def login_submit(request: Request):
    if not auth.ENABLED:
        return RedirectResponse("/", 303)
    response, error = await auth.login(request)
    return response or templates.TemplateResponse(request, "login.html", {"error": error}, status_code=401)


@app.post("/logout")
def logout():
    r = RedirectResponse("/login", 303)
    r.delete_cookie(auth.COOKIE)
    r.headers["Clear-Site-Data"] = '"cache"'  # efface les données gardées par le navigateur
    return r


# ------------------------------------------------------------------ pages
@app.get("/", response_class=HTMLResponse)
def overview_page(request: Request):
    return page(request, "overview.html", "all", title="Vue d'ensemble")


@app.get("/sport/{group}", response_class=HTMLResponse)
def sport_page(request: Request, group: str):
    if group not in GROUPS:
        raise HTTPException(404)
    return page(request, "sport.html", group, title=GROUP_LABELS[group], group=group)


@app.get("/activites", response_class=HTMLResponse)
def list_page(request: Request):
    return page(request, "list.html", "list", title="Activités")


@app.get("/annee", response_class=HTMLResponse)
def wrap_page(request: Request):
    return page(request, "wrap.html", "wrap", title="Mon année")


@app.get("/activite/{aid}", response_class=HTMLResponse)
def activity_page(request: Request, aid: int):
    return page(request, "activity.html", None, title="Activité", aid=aid)


# ------------------------------------------------------------------ API JSON
@app.get("/api/overview")
def api_overview(request: Request, year: int | None = None):
    return cached(request, lambda conn: stats.overview_payload(conn, year))


@app.get("/api/sport/{group}")
def api_sport(request: Request, group: str, year: int | None = None):
    if group not in GROUPS:
        raise HTTPException(404)
    return cached(request, lambda conn: stats.sport_payload(conn, group, year))


@app.get("/api/wrap")
def api_wrap(request: Request, year: int | None = None):
    return cached(request, lambda conn: stats.wrap_payload(conn, year))


@app.get("/api/map/{group}")
def api_map(request: Request, group: str, year: int | None = None):
    return cached(request, lambda conn: stats.map_tracks(conn, group, year))


@app.get("/api/activity/{aid}")
def api_activity(request: Request, aid: int):
    return cached(request, lambda conn: stats.activity_payload(conn, aid))


@app.get("/api/filters")
def api_filters(request: Request):
    return cached(request, stats.filter_options)


@app.get("/api/activities")
def api_activities(request: Request, types: list[str] = Query(default=[]), groups: list[str] = Query(default=[]),
                   gear: list[str] = Query(default=[]), workout: list[str] = Query(default=[]),
                   limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0)):
    q = dict(request.query_params)
    q.update(types=types, groups=groups, gear=gear, workout=workout, limit=limit, offset=offset)
    with pooled() as conn:
        return as_json(stats.activities_list(conn, q))


@app.get("/api/sync")
def api_sync_status():
    forget_info()
    return syncer.status()


# l'en-tête X-Site empêche une autre page web ouverte dans le navigateur de déclencher l'action
@app.post("/api/sync")
def api_sync_start(x_site: str = Header()):
    started = syncer.start()
    return {**syncer.status(), "already": not started}


@app.delete("/api/sync")
def api_sync_stop(x_site: str = Header()):
    syncer.stop()
    return syncer.status()


@app.post("/api/activity/{aid}/flags")
def api_flags(aid: int, body: dict = Body(...)):
    with pooled() as conn:
        r = stats.set_flags(conn, aid, body.get("hidden"), body.get("excluded"))
    forget_info()
    if not r:
        raise HTTPException(404)
    return r
