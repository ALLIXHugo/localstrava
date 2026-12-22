"""Client de l'API Strava avec gestion des quotas.

Strava limite les appels de lecture par application :
  - une fenêtre de 15 minutes (remise à zéro à :00, :15, :30, :45)
  - une limite journalière (remise à zéro à minuit UTC)
Par défaut : 100 / 15 min et 1000 / jour. Les vraies valeurs sont lues dans
les en-têtes de chaque réponse, donc si Strava augmente ton quota, le script
s'adapte tout seul.
"""
import time
from datetime import datetime, timedelta, timezone

import requests

from config import STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET
from db import connect

API = "https://www.strava.com/api/v3"
TOKEN_URL = "https://www.strava.com/oauth/token"
MARGE = 2  # on garde quelques appels de côté pour ne jamais dépasser


class DailyLimitReached(Exception):
    """Quota journalier atteint : il faut attendre minuit UTC."""


class StravaError(Exception):
    pass


class StravaUnavailable(StravaError):
    """Panne générale (réseau coupé, jeton refusé) : l'activité en cours n'y est pour
    rien, il faut arrêter la synchro au lieu de la marquer en erreur."""


def save_token(conn, data, athlete_id=None):
    athlete_id = athlete_id or data["athlete"]["id"]
    conn.execute(
        """INSERT INTO strava_token (athlete_id, access_token, refresh_token, expires_at, scope, updated_at)
           VALUES (%s, %s, %s, %s, %s, now())
           ON CONFLICT (athlete_id) DO UPDATE SET
             access_token = EXCLUDED.access_token,
             refresh_token = EXCLUDED.refresh_token,
             expires_at = EXCLUDED.expires_at,
             scope = COALESCE(EXCLUDED.scope, strava_token.scope),
             updated_at = now()""",
        (athlete_id, data["access_token"], data["refresh_token"],
         data["expires_at"], data.get("scope")),
    )
    conn.commit()


def next_quarter(now=None):
    now = now or datetime.now(timezone.utc)
    minute = (now.minute // 15 + 1) * 15
    base = now.replace(minute=0, second=0, microsecond=0)
    return base + timedelta(minutes=minute)


def next_utc_midnight(now=None):
    now = now or datetime.now(timezone.utc)
    return (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)


def sleep_until(target, reason):
    target = target + timedelta(seconds=20)  # petite marge
    secs = (target - datetime.now(timezone.utc)).total_seconds()
    if secs <= 0:
        return
    local = target.astimezone().strftime("%H:%M:%S")
    print(f"  ⏸  {reason} : pause jusqu'à {local} ({int(secs // 60)} min {int(secs % 60)} s)")
    time.sleep(secs)


class StravaClient:
    def __init__(self, wait_daily=False):
        self.wait_daily = wait_daily
        self.session = requests.Session()
        self.conn = connect()
        self.usage_15 = self.usage_day = 0
        self.limit_15, self.limit_day = 100, 1000
        self.calls = 0
        tok = self.conn.execute("SELECT * FROM strava_token LIMIT 1").fetchone()
        if not tok:
            raise StravaError("Aucun jeton Strava en base. Lance d'abord : python auth_strava.py")
        self.token = tok
        self._restore_usage()

    # ---------- jetons ----------
    def _ensure_token(self):
        if self.token["expires_at"] - 120 > time.time():
            return
        try:
            r = requests.post(TOKEN_URL, data={
                "client_id": STRAVA_CLIENT_ID,
                "client_secret": STRAVA_CLIENT_SECRET,
                "grant_type": "refresh_token",
                "refresh_token": self.token["refresh_token"],
            }, timeout=30)
        except requests.RequestException as e:
            raise StravaUnavailable(f"Réseau : {e}")
        if r.status_code != 200:
            raise StravaUnavailable(f"Rafraîchissement du jeton refusé ({r.status_code}) : {r.text}\n"
                              "Relance python auth_strava.py")
        save_token(self.conn, r.json(), athlete_id=self.token["athlete_id"])
        self.token = self.conn.execute("SELECT * FROM strava_token LIMIT 1").fetchone()

    # ---------- quotas ----------
    def _restore_usage(self):
        """Reprend l'usage connu du dernier appel s'il est dans la même fenêtre,
        pour ne pas dépasser si on relance le script juste après un arrêt."""
        last = self.conn.execute(
            "SELECT * FROM api_calls WHERE usage_15 IS NOT NULL ORDER BY id DESC LIMIT 1"
        ).fetchone()
        if not last:
            return
        now = datetime.now(timezone.utc)
        t = last["called_at"]
        self.limit_15 = last["limit_15"] or self.limit_15
        self.limit_day = last["limit_day"] or self.limit_day
        if t.date() == now.date():
            self.usage_day = last["usage_day"] or 0
            if next_quarter(t) > now:
                self.usage_15 = last["usage_15"] or 0

    def _read_headers(self, r):
        lim = r.headers.get("X-ReadRateLimit-Limit") or r.headers.get("X-RateLimit-Limit")
        use = r.headers.get("X-ReadRateLimit-Usage") or r.headers.get("X-RateLimit-Usage")
        try:
            if lim:
                l15, lday = (int(x) for x in lim.split(","))
                if l15 > 0 and lday > 0:
                    self.limit_15, self.limit_day = l15, lday
            if use:
                self.usage_15, self.usage_day = (int(x) for x in use.split(","))
        except ValueError:
            pass

    def _wait_if_needed(self):
        if self.calls == 0:
            return  # le 1er appel sert à lire l'usage réel dans les en-têtes
        if self.usage_day >= self.limit_day - MARGE:
            if not self.wait_daily:
                raise DailyLimitReached()
            sleep_until(next_utc_midnight(), "quota journalier atteint")
            self.usage_day = self.usage_15 = 0
        if self.usage_15 >= self.limit_15 - MARGE:
            sleep_until(next_quarter(), f"quota 15 min atteint ({self.usage_15}/{self.limit_15})")
            self.usage_15 = 0

    def quota_str(self):
        return f"{self.usage_15}/{self.limit_15} (15 min) · {self.usage_day}/{self.limit_day} (jour)"

    # ---------- appel générique ----------
    def get(self, path, params=None, retries=3):
        for attempt in range(retries + 1):
            self._wait_if_needed()
            self._ensure_token()
            try:
                r = self.session.get(
                    API + path, params=params, timeout=60,
                    headers={"Authorization": f"Bearer {self.token['access_token']}"},
                )
            except requests.RequestException as e:
                if attempt == retries:
                    raise StravaUnavailable(f"Réseau : {e}")
                time.sleep(10 * (attempt + 1))
                continue
            self.calls += 1
            self._read_headers(r)
            self.conn.execute(
                "INSERT INTO api_calls (endpoint, status, usage_15, usage_day, limit_15, limit_day) "
                "VALUES (%s,%s,%s,%s,%s,%s)",
                (path.split("?")[0], r.status_code, self.usage_15, self.usage_day,
                 self.limit_15, self.limit_day),
            )
            self.conn.commit()

            if r.status_code == 200:
                return r.json()
            if r.status_code == 429:
                # Trop de requêtes : on considère la fenêtre pleine et on attend
                if self.usage_day >= self.limit_day - MARGE:
                    self.usage_day = self.limit_day
                else:
                    self.usage_15 = self.limit_15
                continue
            if r.status_code == 401:
                self.token["expires_at"] = 0  # force un rafraîchissement
                if attempt < retries:
                    continue
                raise StravaUnavailable("Accès refusé par Strava (401). Relance python auth_strava.py")
            if r.status_code == 404:
                return None
            if r.status_code >= 500 and attempt < retries:
                time.sleep(15 * (attempt + 1))
                continue
            raise StravaError(f"GET {path} -> {r.status_code} : {r.text[:300]}")
        raise StravaError(f"GET {path} : abandon après {retries} essais")
