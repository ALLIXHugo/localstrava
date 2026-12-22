"""Ville et département de départ de chaque sortie, à partir de ses coordonnées GPS.

France : API publique geo.api.gouv.fr. Ailleurs : OpenStreetMap (Nominatim, 1 appel par seconde).
Seul le point de départ, arrondi à ~100 m, est envoyé : ni nom, ni date, ni tracé.
"""
import time
from concurrent.futures import ThreadPoolExecutor

import requests

GOUV = "https://geo.api.gouv.fr/communes"
OSM = "https://nominatim.openstreetmap.org/reverse"
AGENT = {"User-Agent": "mes-stats-site/1.0"}
PAR_LOT = 40


def _france(point):
    r = requests.get(GOUV, params={"lat": point[0], "lon": point[1], "fields": "nom,departement"},
                     headers=AGENT, timeout=15)
    r.raise_for_status()
    found = r.json()
    return (found[0]["nom"], (found[0].get("departement") or {}).get("nom")) if found else None


def _ailleurs(point):
    time.sleep(1.1)  # règle d'usage de Nominatim
    r = requests.get(OSM, params={"lat": point[0], "lon": point[1], "zoom": 10, "format": "jsonv2",
                                  "accept-language": "fr"}, headers=AGENT, timeout=15)
    r.raise_for_status()
    a = r.json().get("address") or {}
    city = next((a[k] for k in ("city", "town", "village", "municipality", "county") if a.get(k)), None)
    return city, a.get("country")


def locate(conn):
    """Complète les sorties sans lieu. Sans réseau, on réessaiera à la prochaine synchro."""
    rows = conn.execute("""SELECT round(start_lat::numeric, 3)::float8 la, round(start_lng::numeric, 3)::float8 lo,
            array_agg(id) ids FROM activities
        WHERE NOT located AND start_lat IS NOT NULL AND start_lng IS NOT NULL
        GROUP BY 1, 2 ORDER BY max(start_date) DESC""").fetchall()
    if not rows:
        return 0
    print(f"Villes de départ à trouver : {len(rows)} lieu(x)…")
    done = 0
    try:
        with ThreadPoolExecutor(5) as pool:
            for i in range(0, len(rows), PAR_LOT):
                lot = rows[i:i + PAR_LOT]
                for r, place in zip(lot, pool.map(_france, [(r["la"], r["lo"]) for r in lot])):
                    city, dep = place or _ailleurs((r["la"], r["lo"]))
                    done += conn.execute("UPDATE activities SET city=%s, department=%s, located=true, updated_at=now() "
                                         "WHERE id = ANY(%s)", (city, dep, r["ids"])).rowcount
                conn.commit()
                print(f"  {min(i + PAR_LOT, len(rows))}/{len(rows)} lieux")
    except (requests.RequestException, ValueError) as e:
        conn.commit()
        print("  service indisponible, la suite à la prochaine synchro :", str(e)[:100])
    return done
