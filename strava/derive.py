"""Calculs dérivés des streams (aucun appel à l'API Strava).

- temps passé dans chaque zone cardio
- courbe de puissance (meilleure moyenne sur 5 s, 1 min, 20 min, ...)
- temps le plus court sur une distance (meilleur 5 km, 40 km, ...)
- meilleur dénivelé sur une durée (montée la plus forte en 10 min, 1 h, ...)
- charge d'entraînement (TRIMP) pour la courbe forme / fatigue
"""
import math

import numpy as np

from config import FC_MAX, FC_REPOS, sport_group

POWER_DURATIONS = [1, 5, 10, 15, 30, 60, 120, 180, 300, 600, 1200, 1800, 2700, 3600, 5400, 7200]
CLIMB_DURATIONS = [300, 600, 1200, 1800, 3600, 7200]
DIST_EFFORTS = {
    "velo": [1000, 5000, 10000, 20000, 30000, 40000, 50000, 80000, 100000, 150000, 200000],
    "course": [400, 1000, 1609, 3000, 5000, 10000, 15000, 21097, 30000, 42195],
    "natation": [100, 200, 400, 1000, 1500, 2000, 3000],
    "rando": [1000, 5000, 10000, 15000, 20000, 30000],
    "ski": [1000, 5000, 10000, 20000, 30000],
    "autre": [1000, 5000, 10000],
}


# ---------------------------------------------------------------- zones FC
def load_zones(conn):
    """Bornes basses des zones. Zones Strava si dispo, sinon % de FC_MAX."""
    rows = conn.execute("SELECT zone, min_bpm FROM hr_zones ORDER BY zone").fetchall()
    if len(rows) >= 3:
        return [r["min_bpm"] for r in rows]
    return [0] + [round(FC_MAX * p) for p in (0.60, 0.70, 0.80, 0.90)]


def zone_times(t, hr, zone_mins):
    dt = np.diff(t, append=t[-1] + 1).clip(0, 10)  # trous > 10 s plafonnés
    z = np.searchsorted(np.array(zone_mins[1:]), hr, side="right")
    out = {}
    for i in range(len(zone_mins)):
        s = int(dt[z == i].sum())
        if s:
            out[i + 1] = s
    return out


# ---------------------------------------------------------------- puissance
def to_1hz(t, values, max_hold=5):
    """Ré-échantillonne à 1 Hz. Les trous > max_hold s sont remplis de zéros."""
    t = t - t[0]
    dt = np.diff(t, append=t[-1] + 1).clip(min=1).astype(int)
    vals = np.repeat(values.astype(float), dt)
    starts = np.repeat(np.cumsum(dt) - dt, dt)
    offs = np.arange(len(vals)) - starts
    vals[offs >= max_hold] = 0
    return vals


def best_rolling(vals, durations):
    c = np.concatenate([[0.0], np.cumsum(vals)])
    out = {}
    for d in durations:
        if d <= len(vals):
            out[d] = float((c[d:] - c[:-d]).max() / d)
    return out


# ---------------------------------------------------------------- distance
def distance_efforts(t, dist, distances):
    out = {}
    for D in distances:
        if dist[-1] - dist[0] < D:
            continue
        i = np.searchsorted(dist, dist - D, side="right") - 1
        ok = i >= 0
        if not ok.any():
            continue
        secs = t[ok] - t[i[ok]]
        secs = secs[secs > 0]
        if len(secs):
            out[D] = int(secs.min())
    return out


def swim_efforts(t, dist, distances):
    """Comme distance_efforts, mais pour la natation : en bassin la distance avance par
    paliers (une longueur d'un coup), donc on interpole entre deux longueurs."""
    keep = np.concatenate([[True], np.diff(dist) > 0])
    t, dist = t[keep], dist[keep]
    out = {}
    for D in distances:
        ok = dist - dist[0] >= D
        if ok.any():
            secs = t[ok] - np.interp(dist[ok] - D, dist, t)
            out[D] = max(1, int(round(secs.min())))
    return out


# ---------------------------------------------------------------- montées
def climb_efforts(t, alt, durations):
    if len(alt) < 10:
        return {}
    k = 5
    smooth = np.convolve(alt, np.ones(k) / k, mode="same")
    smooth[: k // 2] = alt[: k // 2]
    smooth[-(k // 2):] = alt[-(k // 2):]
    gain = np.concatenate([[0.0], np.cumsum(np.clip(np.diff(smooth), 0, None))])
    tt = t - t[0]
    grid = np.arange(0, tt[-1] + 1)
    g = np.interp(grid, tt, gain)
    out = {}
    for d in durations:
        if d < len(g):
            out[d] = float((g[d:] - g[:-d]).max())
    return out


# ---------------------------------------------------------------- charge
def trimp(minutes_hr_pairs, k):
    tot = 0.0
    for minutes, hr in minutes_hr_pairs:
        hrr = (hr - FC_REPOS) / max(FC_MAX - FC_REPOS, 1)
        hrr = min(max(hrr, 0), 1)
        tot += minutes * hrr * 0.64 * math.exp(k * hrr)
    return tot


def summary_load(a, k):
    """Charge sans streams : FC moyenne > Relative Effort > estimation sur la durée."""
    mins = (a["moving_time"] or 0) / 60
    if a.get("average_heartrate"):
        return trimp([(mins, a["average_heartrate"])], k)
    if a.get("suffer_score"):
        return float(a["suffer_score"])
    return mins * 1.0


def trimp_k(conn):
    row = conn.execute("SELECT sex FROM athlete LIMIT 1").fetchone()
    return 1.67 if row and row["sex"] == "F" else 1.92


def refresh_summary_loads(conn):
    """Charge pour les activités qui n'en ont pas encore (sans streams)."""
    k = trimp_k(conn)
    rows = conn.execute(
        "SELECT id, moving_time, average_heartrate, suffer_score FROM activities "
        "WHERE training_load IS NULL").fetchall()
    for a in rows:
        conn.execute("UPDATE activities SET training_load=%s WHERE id=%s",
                     (round(summary_load(a, k), 1), a["id"]))
    conn.commit()


# ---------------------------------------------------------------- principal
def derive_activity(conn, activity_id, zone_mins=None, k=None):
    zone_mins = zone_mins or load_zones(conn)
    k = k or trimp_k(conn)
    s = conn.execute("SELECT * FROM streams WHERE activity_id=%s", (activity_id,)).fetchone()
    a = conn.execute("SELECT sport_group, moving_time, average_heartrate, suffer_score "
                     "FROM activities WHERE id=%s", (activity_id,)).fetchone()
    for table in ("hr_zone_time", "power_curve", "distance_efforts", "climb_efforts"):
        conn.execute(f"DELETE FROM {table} WHERE activity_id=%s", (activity_id,))
    load = summary_load(a, k)

    if s and s["time"] and len(s["time"]) > 2:
        t = np.array(s["time"], dtype=float)

        hr = s["heartrate"]
        if hr and len(hr) == len(t) and all(v is not None for v in hr[:50]):
            hr = np.array([v or 0 for v in hr], dtype=float)
            for zone, secs in zone_times(t, hr, zone_mins).items():
                conn.execute("INSERT INTO hr_zone_time VALUES (%s,%s,%s)", (activity_id, zone, secs))
            dt = np.diff(t, append=t[-1] + 1).clip(0, 10) / 60
            load = trimp(zip(dt, hr), k)

        w = s["watts"]
        if w and len(w) == len(t) and any(w):
            w = np.array([v or 0 for v in w], dtype=float)
            for d, val in best_rolling(to_1hz(t, w), POWER_DURATIONS).items():
                conn.execute("INSERT INTO power_curve VALUES (%s,%s,%s)", (activity_id, d, round(val, 1)))

        dist = s["distance"]
        if dist and len(dist) == len(t):
            dist = np.array([v or 0 for v in dist], dtype=float)
            dist = np.maximum.accumulate(dist)
            best = swim_efforts if a["sport_group"] == "natation" else distance_efforts
            for D, secs in best(t, dist, DIST_EFFORTS.get(a["sport_group"], [])).items():
                conn.execute("INSERT INTO distance_efforts VALUES (%s,%s,%s)", (activity_id, D, secs))

        alt = s["altitude"]
        if alt and len(alt) == len(t) and all(v is not None for v in alt):
            for d, g in climb_efforts(t, np.array(alt, dtype=float), CLIMB_DURATIONS).items():
                conn.execute("INSERT INTO climb_efforts VALUES (%s,%s,%s)", (activity_id, d, round(g, 1)))

    conn.execute("UPDATE activities SET training_load=%s, derived_at=now() WHERE id=%s",
                 (round(load, 1), activity_id))


def regroup(conn):
    """Range chaque activité dans sa page d'après SPORT_GROUPS. Les activités déplacées
    sont marquées à recalculer (les distances de référence dépendent du sport)."""
    moved = 0
    for r in conn.execute("SELECT DISTINCT sport_type FROM activities").fetchall():
        moved += conn.execute(
            "UPDATE activities SET sport_group=%s, derived_at=NULL WHERE sport_type=%s AND sport_group IS DISTINCT FROM %s",
            (sport_group(r["sport_type"]), r["sport_type"], sport_group(r["sport_type"]))).rowcount
    conn.commit()
    return moved


def derive_all(conn, only_missing=True):
    zone_mins, k = load_zones(conn), trimp_k(conn)
    where = "AND derived_at IS NULL" if only_missing else ""
    ids = [r["id"] for r in conn.execute(
        f"SELECT id FROM activities WHERE streams_status='ok' {where}").fetchall()]
    for n, aid in enumerate(ids, 1):
        derive_activity(conn, aid, zone_mins, k)
        if n % 50 == 0:
            conn.commit()
            print(f"  calculs : {n}/{len(ids)}")
    conn.commit()
    return len(ids)
