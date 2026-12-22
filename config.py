"""Configuration centrale : lit le fichier .env et expose les réglages."""
import os
import sys
from pathlib import Path

from dotenv import load_dotenv

# évite les erreurs d'accents / emojis dans la console Windows
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")


def _int(name, default):
    val = os.getenv(name, "").strip()
    return int(val) if val else default


# --- PostgreSQL ---
# adresse complète d'une base en ligne ; si elle est remplie, les PG… ci-dessous sont ignorés
DATABASE_URL = os.getenv("DATABASE_URL", "").strip()
PG = {
    "host": os.getenv("PGHOST", "localhost"),
    "port": _int("PGPORT", 5432),
    "user": os.getenv("PGUSER", "postgres"),
    "password": os.getenv("PGPASSWORD", ""),
    "dbname": os.getenv("PGDATABASE", "strava"),
}

# --- Strava ---
STRAVA_CLIENT_ID = os.getenv("STRAVA_CLIENT_ID", "").strip()
STRAVA_CLIENT_SECRET = os.getenv("STRAVA_CLIENT_SECRET", "").strip()
AUTH_PORT = _int("AUTH_PORT", 8765)
REDIRECT_URI = f"http://localhost:{AUTH_PORT}/callback"
# read_all : activités privées incluses ; profile:read_all : zones cardio
STRAVA_SCOPE = "read,activity:read_all,profile:read_all"

# --- Physiologie (secours si Strava ne renvoie pas de zones) ---
FC_MAX = _int("FC_MAX", 190)
FC_REPOS = _int("FC_REPOS", 55)

# --- Site ---
SITE_PORT = _int("SITE_PORT", 8000)
# mot de passe demandé à l'ouverture (vide = pas de connexion, réservé à l'usage local)
SITE_PASSWORD = os.getenv("SITE_PASSWORD", "")
SESSION_SECRET = os.getenv("SESSION_SECRET", "")
# RENDER est défini automatiquement par l'hébergeur
ONLINE = bool(os.getenv("RENDER") or os.getenv("SITE_ONLINE"))
ALLOWED_HOSTS = ["localhost", "127.0.0.1"] + [
    h.strip() for h in (os.getenv("RENDER_EXTERNAL_HOSTNAME", "") + "," + os.getenv("ALLOWED_HOSTS", "")).split(",") if h.strip()]

# --- Regroupement des sports ---
# Chaque sport_type Strava est rangé dans une page. Tout ce qui n'est pas listé
# part dans "autre" (visible seulement sur la vue d'ensemble).
SPORT_GROUPS = {
    "velo": ["Ride", "VirtualRide", "GravelRide", "MountainBikeRide",
             "EBikeRide", "EMountainBikeRide", "Velomobile", "Handcycle"],
    "course": ["Run", "TrailRun", "VirtualRun"],
    "natation": ["Swim"],
    "rando": ["Hike", "Walk"],
    "ski": ["AlpineSki", "BackcountrySki", "NordicSki", "Snowboard", "Snowshoe", "RollerSki"],
}

GROUP_LABELS = {
    "velo": "Vélo",
    "course": "Course à pied",
    "natation": "Natation",
    "rando": "Rando & marche",
    "ski": "Ski",
    "autre": "Autres sports",
}


def sport_group(sport_type: str) -> str:
    for group, types in SPORT_GROUPS.items():
        if sport_type in types:
            return group
    return "autre"
