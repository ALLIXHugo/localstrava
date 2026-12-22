"""Étape 3 : récupère tes activités Strava dans PostgreSQL.

    python sync.py              synchro normale (nouvelles activités + détails manquants)
    python sync.py --attendre   ne s'arrête pas au quota journalier : attend minuit UTC
                                et continue (pratique pour laisser tourner la nuit)
    python sync.py --complet    relit toute la liste (noms modifiés, activités supprimées)
    python sync.py --sans-streams   ne récupère pas les données seconde par seconde

Le script est relançable à tout moment : il reprend là où il s'était arrêté.
Ordre de récupération : la liste (1 appel / 200 activités), puis pour chaque
activité, de la plus récente à la plus ancienne : le détail (1 appel) et les
streams (1 appel).
"""
import argparse
import json
import math
import sys
from datetime import datetime, timedelta, timezone

from config import sport_group
from db import ensure_schema
from strava.client import DailyLimitReached, StravaClient, StravaError, StravaUnavailable
from strava.lieux import locate
from strava.derive import (derive_activity, derive_all, load_zones, refresh_summary_loads,
                           regroup, trimp_k)

STREAM_KEYS = "time,distance,latlng,altitude,heartrate,cadence,watts,velocity_smooth,grade_smooth,temp,moving"

SUMMARY_FIELDS = [
    "name", "sport_type", "type", "workout_type", "start_date", "start_date_local", "timezone",
    "distance", "moving_time", "elapsed_time", "total_elevation_gain", "elev_high", "elev_low",
    "average_speed", "max_speed", "has_heartrate", "average_heartrate", "max_heartrate",
    "average_watts", "max_watts", "weighted_average_watts", "kilojoules", "device_watts",
    "average_cadence", "average_temp", "suffer_score", "kudos_count", "comment_count",
    "achievement_count", "pr_count", "athlete_count", "photo_count", "trainer", "commute",
    "manual", "private", "visibility", "gear_id",
]


def _latlng(v):
    return (v[0], v[1]) if v and len(v) == 2 else (None, None)


# ------------------------------------------------------------------ enregistrement
def upsert_summary(conn, a):
    row = {f: a.get(f) for f in SUMMARY_FIELDS}
    if isinstance(row["max_watts"], float):
        row["max_watts"] = int(row["max_watts"])
    row["sport_type"] = row["sport_type"] or row["type"]
    row["start_date_local"] = (row["start_date_local"] or "").replace("Z", "") or None
    row["id"] = a["id"]
    row["athlete_id"] = (a.get("athlete") or {}).get("id")
    row["sport_group"] = sport_group(row["sport_type"])
    row["start_lat"], row["start_lng"] = _latlng(a.get("start_latlng"))
    row["end_lat"], row["end_lng"] = _latlng(a.get("end_latlng"))
    row["summary_polyline"] = (a.get("map") or {}).get("summary_polyline")
    row["raw_summary"] = json.dumps(a)
    cols = list(row)
    # COALESCE : une valeur déjà connue (ex. venant du détail) n'est pas effacée par un NULL de la liste
    updates = ", ".join(f"{c}=COALESCE(EXCLUDED.{c}, activities.{c})" for c in cols if c != "id")
    res = conn.execute(
        f"INSERT INTO activities ({', '.join(cols)}) VALUES ({', '.join('%(' + c + ')s' for c in cols)}) "
        f"ON CONFLICT (id) DO UPDATE SET {updates}, updated_at=now() RETURNING (xmax = 0) AS inserted",
        row,
    ).fetchone()
    return res["inserted"]


def save_detail(conn, d):
    aid = d["id"]
    upsert_summary(conn, d)
    conn.execute(
        """UPDATE activities SET description=%s, calories=%s, device_name=%s, polyline=%s,
           raw_detail=%s, detail_status='ok', detail_fetched_at=now() WHERE id=%s""",
        (d.get("description"), d.get("calories"), d.get("device_name"),
         (d.get("map") or {}).get("polyline"), json.dumps(d), aid),
    )
    for t in ("laps", "splits", "best_efforts", "segment_efforts"):
        conn.execute(f"DELETE FROM {t} WHERE activity_id=%s", (aid,))
    for i, l in enumerate(d.get("laps") or []):
        conn.execute(
            "INSERT INTO laps VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
            (aid, l.get("lap_index", i + 1), l.get("name"), l.get("elapsed_time"), l.get("moving_time"),
             l.get("distance"), l.get("total_elevation_gain"), l.get("average_speed"), l.get("max_speed"),
             l.get("average_heartrate"), l.get("max_heartrate"), l.get("average_watts"),
             l.get("average_cadence")))
    for s in d.get("splits_metric") or []:
        conn.execute(
            "INSERT INTO splits VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)",
            (aid, s.get("split"), s.get("distance"), s.get("elapsed_time"), s.get("moving_time"),
             s.get("elevation_difference"), s.get("average_speed"),
             s.get("average_grade_adjusted_speed"), s.get("average_heartrate")))
    for b in d.get("best_efforts") or []:
        conn.execute(
            "INSERT INTO best_efforts VALUES (%s,%s,%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING",
            (aid, b.get("name"), b.get("distance"), b.get("elapsed_time"), b.get("moving_time"),
             (b.get("start_date_local") or "").replace("Z", "") or None, b.get("pr_rank")))
    for e in d.get("segment_efforts") or []:
        seg = e.get("segment") or {}
        conn.execute(
            "INSERT INTO segment_efforts VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) "
            "ON CONFLICT (id) DO NOTHING",
            (e["id"], aid, seg.get("id"), e.get("name") or seg.get("name"), e.get("elapsed_time"),
             e.get("moving_time"), e.get("distance"), seg.get("average_grade"),
             seg.get("climb_category"), e.get("average_watts"), e.get("average_heartrate"),
             e.get("kom_rank"), e.get("pr_rank"),
             (e.get("start_date_local") or "").replace("Z", "") or None))


def save_streams(conn, aid, s):
    def data(key):
        v = s.get(key)
        return v.get("data") if isinstance(v, dict) else None

    latlng = data("latlng") or []
    lat = [p[0] for p in latlng] or None
    lng = [p[1] for p in latlng] or None

    def ints(key):
        v = data(key)
        return [None if x is None else int(round(x)) for x in v] if v else None

    conn.execute(
        """INSERT INTO streams VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
           ON CONFLICT (activity_id) DO UPDATE SET time=EXCLUDED.time, distance=EXCLUDED.distance,
             lat=EXCLUDED.lat, lng=EXCLUDED.lng, altitude=EXCLUDED.altitude,
             heartrate=EXCLUDED.heartrate, cadence=EXCLUDED.cadence, watts=EXCLUDED.watts,
             velocity_smooth=EXCLUDED.velocity_smooth, grade_smooth=EXCLUDED.grade_smooth,
             temp=EXCLUDED.temp, moving=EXCLUDED.moving""",
        (aid, ints("time"), data("distance"), lat, lng, data("altitude"), ints("heartrate"),
         ints("cadence"), ints("watts"), data("velocity_smooth"), data("grade_smooth"),
         ints("temp"), data("moving")),
    )
    conn.execute("UPDATE activities SET streams_status='ok', streams_fetched_at=now() WHERE id=%s", (aid,))


# ------------------------------------------------------------------ étapes
def sync_athlete(cli, conn):
    a = cli.get("/athlete")
    if a:
        conn.execute(
            """INSERT INTO athlete (id, firstname, lastname, city, country, sex, weight, ftp, profile_url, raw)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
               ON CONFLICT (id) DO UPDATE SET firstname=EXCLUDED.firstname, lastname=EXCLUDED.lastname,
                 city=EXCLUDED.city, country=EXCLUDED.country, sex=EXCLUDED.sex, weight=EXCLUDED.weight,
                 ftp=EXCLUDED.ftp, profile_url=EXCLUDED.profile_url, raw=EXCLUDED.raw, updated_at=now()""",
            (a["id"], a.get("firstname"), a.get("lastname"), a.get("city"), a.get("country"),
             a.get("sex"), a.get("weight"), a.get("ftp"), a.get("profile"), json.dumps(a)))
        conn.commit()
        print(f"Athlète : {a.get('firstname')} {a.get('lastname')}")
    try:
        z = cli.get("/athlete/zones")
        zones = ((z or {}).get("heart_rate") or {}).get("zones") or []
        if zones:
            conn.execute("DELETE FROM hr_zones")
            for i, zz in enumerate(zones, 1):
                conn.execute("INSERT INTO hr_zones VALUES (%s,%s,%s)",
                             (i, zz["min"], None if zz["max"] in (-1, None) else zz["max"]))
            conn.commit()
            print("Zones cardio :", " | ".join(f"Z{i} ≥{zz['min']}" for i, zz in enumerate(zones, 1)))
    except StravaUnavailable:
        raise
    except StravaError as e:
        print("Zones cardio non lues (FC_MAX du .env utilisée) :", str(e)[:120])


def sync_list(cli, conn, full):
    after = None
    if not full:
        last = conn.execute("SELECT max(start_date) AS m FROM activities").fetchone()["m"]
        if last:
            after = int((last - timedelta(days=7)).timestamp())
    print("Liste des activités" + (" (complète)" if after is None else " (depuis la dernière synchro)") + "…")
    page, new, seen = 1, 0, set()
    while True:
        params = {"per_page": 200, "page": page}
        if after:
            params["after"] = after
        acts = cli.get("/athlete/activities", params)
        if acts is None:  # ne pas confondre avec la fin de liste (sinon --complet supprimerait des sorties)
            raise StravaError("liste des activités illisible")
        if not acts:
            break
        for a in acts:
            seen.add(a["id"])
            if upsert_summary(conn, a):
                new += 1
        conn.commit()
        print(f"  page {page} : {len(acts)} activités (total vu : {len(seen)})")
        page += 1
    if full and seen:
        gone = conn.execute("DELETE FROM activities WHERE NOT (id = ANY(%s)) RETURNING id",
                            (list(seen),)).fetchall()
        if gone:
            print(f"  {len(gone)} activité(s) supprimée(s) de Strava retirée(s) de la base")
        conn.commit()
    print(f"  {new} nouvelle(s) activité(s)")
    return new


def sync_gear(cli, conn, full):
    ids = [r["gear_id"] for r in conn.execute(
        "SELECT DISTINCT gear_id FROM activities WHERE gear_id IS NOT NULL").fetchall()]
    known = {r["id"] for r in conn.execute("SELECT id FROM gear").fetchall()}
    todo = ids if full else [g for g in ids if g not in known]
    for gid in todo:
        g = cli.get(f"/gear/{gid}")
        if not g:
            continue
        conn.execute(
            """INSERT INTO gear VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,now())
               ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, brand_name=EXCLUDED.brand_name,
                 model_name=EXCLUDED.model_name, distance=EXCLUDED.distance, retired=EXCLUDED.retired,
                 primary_gear=EXCLUDED.primary_gear, raw=EXCLUDED.raw, updated_at=now()""",
            (gid, g.get("name") or g.get("nickname"), g.get("brand_name"), g.get("model_name"),
             "bike" if gid.startswith("b") else "shoe", g.get("distance"), g.get("retired"),
             g.get("primary"), json.dumps(g)))
        conn.commit()
    if todo:
        print(f"Équipement : {len(todo)} mis à jour")


def remaining(conn, streams):
    r = conn.execute(
        """SELECT count(*) FILTER (WHERE detail_status='todo' AND NOT hidden) AS d,
                  count(*) FILTER (WHERE streams_status='todo' AND NOT coalesce(manual,false) AND NOT hidden) AS s,
                  count(*) AS n FROM activities""").fetchone()
    return r["d"], (r["s"] if streams else 0), r["n"]


def sync_details(cli, conn, streams, stats):
    q = "(detail_status='todo'" + (" OR streams_status='todo'" if streams else "") + ") AND NOT hidden"
    rows = conn.execute(
        f"SELECT id, name, start_date_local, manual, detail_status, streams_status "
        f"FROM activities WHERE {q} ORDER BY start_date DESC").fetchall()
    if not rows:
        print("Toutes les activités ont déjà leur détail ✅")
        return
    print(f"Détails / streams à récupérer pour {len(rows)} activité(s)…")
    zone_mins, k = load_zones(conn), trimp_k(conn)
    for n, a in enumerate(rows, 1):
        aid = a["id"]
        if a["detail_status"] == "todo":
            try:
                d = cli.get(f"/activities/{aid}", {"include_all_efforts": "true"})
                if d:
                    save_detail(conn, d)
                    stats["details"] += 1
                else:
                    conn.execute("UPDATE activities SET detail_status='error' WHERE id=%s", (aid,))
            except StravaUnavailable:
                raise  # l'activité reste « à faire » pour la prochaine synchro
            except StravaError as e:
                print(f"    détail {aid} en erreur : {str(e)[:120]}")
                conn.execute("UPDATE activities SET detail_status='error' WHERE id=%s", (aid,))
            conn.commit()
        if streams and a["streams_status"] == "todo":
            if a["manual"]:
                conn.execute("UPDATE activities SET streams_status='none' WHERE id=%s", (aid,))
            else:
                try:
                    s = cli.get(f"/activities/{aid}/streams", {"keys": STREAM_KEYS, "key_by_type": "true"})
                    if s and isinstance(s, dict) and s.get("time"):
                        save_streams(conn, aid, s)
                        stats["streams"] += 1
                    else:
                        conn.execute("UPDATE activities SET streams_status='none' WHERE id=%s", (aid,))
                except StravaUnavailable:
                    raise
                except StravaError as e:
                    print(f"    streams {aid} en erreur : {str(e)[:120]}")
                    conn.execute("UPDATE activities SET streams_status='error' WHERE id=%s", (aid,))
            conn.commit()
            derive_activity(conn, aid, zone_mins, k)
            conn.commit()
        date = a["start_date_local"].strftime("%d/%m/%Y") if a["start_date_local"] else "?"
        print(f"  [{n}/{len(rows)}] {date} {(a['name'] or '')[:40]:<40} · quota {cli.quota_str()}")


# ------------------------------------------------------------------ main
def main():
    p = argparse.ArgumentParser(description="Synchro Strava -> PostgreSQL")
    p.add_argument("--complet", action="store_true", help="relit toute la liste d'activités")
    p.add_argument("--attendre", action="store_true", help="attend minuit UTC au lieu de s'arrêter au quota journalier")
    p.add_argument("--sans-streams", action="store_true", help="ne récupère pas les streams")
    args = p.parse_args()
    streams = not args.sans_streams

    try:
        cli = StravaClient(wait_daily=args.attendre)
    except StravaError as e:
        print(e)
        sys.exit(1)
    conn = cli.conn
    ensure_schema(conn)
    full = args.complet or conn.execute("SELECT count(*) AS n FROM activities").fetchone()["n"] == 0
    if args.complet:  # on retente les activités tombées en erreur
        conn.execute("UPDATE activities SET detail_status='todo' WHERE detail_status='error'")
        conn.execute("UPDATE activities SET streams_status='todo' WHERE streams_status='error'")
    run_id = conn.execute("INSERT INTO sync_runs DEFAULT VALUES RETURNING id").fetchone()["id"]
    conn.commit()
    stats = {"new": 0, "details": 0, "streams": 0}
    message = "terminée"
    try:
        sync_athlete(cli, conn)
        stats["new"] = sync_list(cli, conn, full)
        regroup(conn)
        refresh_summary_loads(conn)
        sync_gear(cli, conn, full)
        locate(conn)
        sync_details(cli, conn, streams, stats)
        n = derive_all(conn)
        if n:
            print(f"Calculs dérivés mis à jour pour {n} activité(s)")
    except DailyLimitReached:
        d, s, total = remaining(conn, streams)
        per_day = max(cli.limit_day - 5, 1)
        days = math.ceil((d + s) / per_day)
        reset = (datetime.now(timezone.utc) + timedelta(days=1)).replace(
            hour=0, minute=0, second=0).astimezone().strftime("%d/%m à %H:%M")
        message = f"quota journalier atteint ({d} détails et {s} streams restants)"
        print(f"\n⏹  Quota journalier Strava atteint ({cli.quota_str()}).")
        print(f"   Reste : {d} détails + {s} streams ≈ {days} jour(s) de synchro.")
        print(f"   Le quota repart le {reset}. Relance « python sync.py » à ce moment-là,")
        print("   ou lance « python sync.py --attendre » pour que ça continue tout seul.")
    except KeyboardInterrupt:
        message = "interrompue"
        print("\nInterrompu. Relance quand tu veux, ça reprendra là où ça s'est arrêté.")
    except StravaError as e:
        message = f"erreur : {e}"
        print("Erreur :", e)
    finally:
        conn.rollback()
        conn.execute(
            "UPDATE sync_runs SET finished_at=now(), new_activities=%s, details=%s, streams=%s, message=%s WHERE id=%s",
            (stats["new"], stats["details"], stats["streams"], message, run_id))
        conn.commit()
    d, s, total = remaining(conn, streams)
    print(f"\nBilan : {total} activités en base · {stats['new']} nouvelles · "
          f"{stats['details']} détails et {stats['streams']} streams récupérés · {cli.calls} appels API")
    if d or s:
        print(f"Encore à récupérer : {d} détails, {s} streams.")


if __name__ == "__main__":
    main()
