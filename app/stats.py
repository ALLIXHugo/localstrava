"""Tous les calculs statistiques du site.

Les activités d'une page sont chargées en mémoire (quelques milliers de lignes
au maximum) puis les stats sont calculées en Python : c'est plus lisible qu'en
SQL pour les séries, les pauses, le nombre d'Eddington, etc.
"""
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta

from config import GROUP_LABELS
from strava.derive import DIST_EFFORTS, POWER_DURATIONS

ACT_COLS = """id, name, sport_type, sport_group, start_date_local, distance, moving_time,
    elapsed_time, total_elevation_gain, elev_high, average_speed, max_speed, average_heartrate,
    max_heartrate, average_watts, weighted_average_watts, max_watts, kilojoules, calories,
    average_cadence, average_temp, kudos_count, achievement_count, pr_count, trainer, commute,
    gear_id, training_load, suffer_score, device_watts, workout_type, excluded, city, department"""

# vitesse affichée en km/h, en allure (min/km) ou en allure de nage (min/100 m)
UNIT = {"velo": "speed", "course": "pace", "natation": "swim", "rando": "speed", "ski": "speed", "autre": "speed"}
# distance minimale pour le record « plus rapide »
FAST_MIN_KM = {"velo": 20, "course": 5, "natation": 0.5, "rando": 5, "ski": 5, "autre": 5}
DIST_LABELS = {100: "100 m", 200: "200 m", 400: "400 m", 1000: "1 km", 1500: "1,5 km", 1609: "1 mile", 2000: "2 km", 3000: "3 km", 5000: "5 km",
               10000: "10 km", 15000: "15 km", 20000: "20 km", 21097: "Semi", 30000: "30 km",
               40000: "40 km", 42195: "Marathon", 50000: "50 km", 80000: "80 km",
               100000: "100 km", 150000: "150 km", 200000: "200 km"}
KEY_DISTANCES = {"velo": [20000, 40000], "course": [5000, 10000], "natation": [400, 1000], "rando": [5000, 10000], "ski": [5000, 10000], "autre": [5000]}
WEEKDAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"]
MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]


# ------------------------------------------------------------------ utilitaires
def r1(x, n=1):
    return None if x is None else round(float(x), n)


def km(a):
    return (a["distance"] or 0) / 1000


def hours(a):
    return (a["moving_time"] or 0) / 3600


def d(a):
    return a["start_date_local"].date()


def ref(a):
    """Référence courte vers une activité (pour lier depuis le site)."""
    return {"id": a["id"], "name": a["name"], "date": a["start_date_local"].strftime("%Y-%m-%d"),
            "sport_type": a["sport_type"]}


def place(a):
    """« Annecy (Haute-Savoie) », ou rien si le lieu est inconnu."""
    if a["city"] and a["department"] and a["city"] != a["department"]:
        return f"{a['city']} ({a['department']})"
    return a["city"] or a["department"]


def monday(x: date):
    return x - timedelta(days=x.weekday())


def load_activities(conn, group=None, year=None):
    where, params = ["NOT hidden"], []
    if group and group != "all":
        where.append("sport_group = %s")
        params.append(group)
    if year:
        where.append("EXTRACT(YEAR FROM start_date_local) = %s")
        params.append(year)
    sql = f"SELECT {ACT_COLS} FROM activities"
    if where:
        sql += " WHERE " + " AND ".join(where)
    return conn.execute(sql + " ORDER BY start_date_local", params).fetchall()


def available_years(conn, group=None):
    sql = "SELECT DISTINCT EXTRACT(YEAR FROM start_date_local)::int AS y FROM activities WHERE NOT hidden"
    params = []
    if group and group != "all":
        sql += " AND sport_group=%s"
        params.append(group)
    return [r["y"] for r in conn.execute(sql + " ORDER BY y DESC", params).fetchall()]


def rolling(values, n=10):
    out, acc = [], []
    for v in values:
        acc.append(v)
        if len(acc) > n:
            acc.pop(0)
        out.append(round(sum(acc) / len(acc), 3))
    return out


def histogram(values, edges, fmt):
    counts = [0] * (len(edges))
    for v in values:
        for i in range(len(edges) - 1, -1, -1):
            if v >= edges[i]:
                counts[i] += 1
                break
    labels = [fmt(edges[i], edges[i + 1] if i + 1 < len(edges) else None) for i in range(len(edges))]
    return {"labels": labels, "data": counts}


def nice_edges(values, target=12, steps=(1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000)):
    if not values:
        return [0]
    hi = sorted(values)[int(len(values) * 0.98) - 1 if len(values) > 2 else -1]
    step = next((s for s in steps if hi / s <= target), steps[-1])
    n = int(hi // step) + 1
    return [round(i * step, 2) for i in range(n + 1)]


# ------------------------------------------------------------------ régularité
def regularity(acts, today=None):
    today = today or date.today()
    if not acts:
        return {}
    days = sorted({d(a) for a in acts})
    first_by_day = {}
    last_by_day = {}
    for a in acts:
        first_by_day.setdefault(d(a), a)
        last_by_day[d(a)] = a
    out = {"active_days": len(days)}

    # plus grande pause entre deux sorties
    gaps = [((b - a).days, a, b) for a, b in zip(days, days[1:])]
    if gaps:
        g, a, b = max(gaps, key=lambda x: x[0])
        out["longest_gap"] = {"days": g, "off_days": g - 1, "from": a.isoformat(), "to": b.isoformat(),
                              "from_act": ref(last_by_day[a]), "to_act": ref(first_by_day[b])}
        out["avg_gap"] = round(sum(x[0] for x in gaps) / len(gaps), 1)
        top = sorted(gaps, key=lambda x: -x[0])[:5]
        out["top_gaps"] = [{"days": x[0], "from": x[1].isoformat(), "to": x[2].isoformat()} for x in top]
        out["gap_values"] = [x[0] for x in gaps]
    out["current_gap"] = {"days": (today - days[-1]).days, "since": days[-1].isoformat(),
                          "act": ref(last_by_day[days[-1]])}

    # séries de jours consécutifs
    best, cur, start, best_rng = 1, 1, days[0], (days[0], days[0])
    for a, b in zip(days, days[1:]):
        if (b - a).days == 1:
            cur += 1
        else:
            cur, start = 1, b
        if cur > best:
            best, best_rng = cur, (start, b)
    out["longest_streak"] = {"days": best, "from": best_rng[0].isoformat(), "to": best_rng[1].isoformat()}

    # séries de semaines consécutives
    weeks = sorted({monday(x) for x in days})
    best, cur, start, best_rng = 1, 1, weeks[0], (weeks[0], weeks[0])
    for a, b in zip(weeks, weeks[1:]):
        if (b - a).days == 7:
            cur += 1
        else:
            cur, start = 1, b
        if cur > best:
            best, best_rng = cur, (start, b)
    out["longest_week_streak"] = {"weeks": best, "from": best_rng[0].isoformat(),
                                  "to": (best_rng[1] + timedelta(days=6)).isoformat()}
    # série de semaines en cours
    cur_w, w = 0, monday(today)
    wk = set(weeks)
    if w not in wk:
        w -= timedelta(days=7)
    while w in wk:
        cur_w += 1
        w -= timedelta(days=7)
    out["current_week_streak"] = cur_w

    # maximum de sorties dans une journée
    per_day = Counter(d(a) for a in acts)
    day_max, n_max = max(per_day.items(), key=lambda x: (x[1], x[0]))
    out["max_per_day"] = {"count": n_max, "date": day_max.isoformat()}

    # meilleurs semaine / mois / année en km
    wk_km, mo_km, yr_km, day_km = defaultdict(float), defaultdict(float), defaultdict(float), defaultdict(float)
    wk_h = defaultdict(float)
    for a in acts:
        wk_km[monday(d(a))] += km(a)
        wk_h[monday(d(a))] += hours(a)
        mo_km[d(a).strftime("%Y-%m")] += km(a)
        yr_km[d(a).year] += km(a)
        day_km[d(a)] += km(a)
    w, v = max(wk_km.items(), key=lambda x: x[1])
    out["best_week"] = {"km": r1(v), "from": w.isoformat(), "to": (w + timedelta(days=6)).isoformat()}
    w, v = max(wk_h.items(), key=lambda x: x[1])
    out["best_week_hours"] = {"hours": r1(v), "from": w.isoformat()}
    m, v = max(mo_km.items(), key=lambda x: x[1])
    out["best_month"] = {"km": r1(v), "month": m}
    y, v = max(yr_km.items(), key=lambda x: x[1])
    out["best_year"] = {"km": r1(v), "year": y}
    dd, v = max(day_km.items(), key=lambda x: x[1])
    out["best_day"] = {"km": r1(v), "date": dd.isoformat()}

    # nombre d'Eddington : E jours avec au moins E km
    vals = sorted(day_km.values(), reverse=True)
    e = 0
    for i, v in enumerate(vals, 1):
        if v >= i:
            e = i
        else:
            break
    have_next = sum(1 for v in vals if v >= e + 1)
    out["eddington"] = {"e": e, "missing": (e + 1) - have_next}

    span = (days[-1] - days[0]).days + 1
    out["active_ratio"] = round(100 * len(days) / span, 1)
    wd = Counter(d(a).weekday() for a in acts)
    out["fav_weekday"] = WEEKDAYS[wd.most_common(1)[0][0]]
    hr = Counter(a["start_date_local"].hour for a in acts)
    out["fav_hour"] = hr.most_common(1)[0][0]
    return out


# ------------------------------------------------------------------ records
def records(acts, group):
    out = []

    def add(label, key, fn, fmt, filt=None, reverse=True):
        cand = [a for a in acts if (filt is None or filt(a))]
        cand = [a for a in cand if fn(a) is not None]
        if not cand:
            return
        a = max(cand, key=fn) if reverse else min(cand, key=fn)
        out.append({"key": key, "label": label, "value": fn(a), "fmt": fmt, "act": ref(a)})

    add("Plus longue sortie", "distance", lambda a: r1(km(a), 2), "km")
    add("Plus longue durée", "duration", lambda a: a["moving_time"], "duration")
    add("Plus gros dénivelé", "elevation", lambda a: r1(a["total_elevation_gain"], 0) or None, "m")
    unit = UNIT[group] if group in UNIT else "speed"
    fast_km = FAST_MIN_KM.get(group, 5)
    add(f"Plus rapide (≥ {f'{fast_km} km' if fast_km >= 1 else f'{fast_km * 1000:.0f} m'})", "fastest",
        lambda a: a["average_speed"], unit, lambda a: km(a) >= fast_km and not a["trainer"])
    add("Altitude la plus haute", "elev_high", lambda a: r1(a["elev_high"], 0), "m")
    add("FC max", "max_hr", lambda a: r1(a["max_heartrate"], 0), "bpm")
    add("FC moyenne la plus haute (≥ 20 min)", "avg_hr", lambda a: r1(a["average_heartrate"], 0), "bpm",
        lambda a: (a["moving_time"] or 0) >= 1200)
    if group in ("velo", "ski"):
        add("Vitesse max", "max_speed", lambda a: a["max_speed"], "speed", lambda a: not a["trainer"])
        add("Puissance normalisée max (≥ 20 min)", "np", lambda a: a["weighted_average_watts"], "W",
            lambda a: (a["moving_time"] or 0) >= 1200 and a["device_watts"])
        add("Plus de travail (kJ)", "kj", lambda a: r1(a["kilojoules"], 0), "kJ")
    add("Plus de calories", "calories", lambda a: r1(a["calories"], 0), "kcal")
    add("Plus longue pause pendant une sortie", "pause",
        lambda a: (a["elapsed_time"] or 0) - (a["moving_time"] or 0) or None, "duration")
    add("Plus de kudos", "kudos", lambda a: a["kudos_count"] or None, "")
    add("Départ le plus matinal", "earliest",
        lambda a: a["start_date_local"].hour * 60 + a["start_date_local"].minute, "clock", reverse=False)
    add("Départ le plus tardif", "latest",
        lambda a: a["start_date_local"].hour * 60 + a["start_date_local"].minute, "clock")
    add("Sortie la plus chaude", "hot", lambda a: r1(a["average_temp"], 0), "°C")
    add("Sortie la plus froide", "cold", lambda a: r1(a["average_temp"], 0), "°C", reverse=False)
    add("Plus gros D+ par km", "climb_ratio",
        lambda a: r1((a["total_elevation_gain"] or 0) / km(a), 1) or None if km(a) >= 3 else None, "m/km")
    return out


def vam_records(conn, group, year, acts):
    """Meilleure vitesse ascensionnelle (VAM = mètres de D+ par heure)."""
    out = []
    g, params = _filter(group, year, ranked=True)
    r = conn.execute(f"""SELECT c.gain_m, a.id, a.name, a.start_date_local, a.sport_type
        FROM climb_efforts c JOIN activities a ON a.id=c.activity_id
        WHERE c.duration_s = 1200 {g} ORDER BY c.gain_m DESC LIMIT 1""", params).fetchone()
    if r:
        out.append({"key": "vam20", "label": "Meilleure vitesse ascensionnelle (montée de 20 min)",
                    "value": round(r["gain_m"] * 3), "fmt": "m/h", "act": ref(r),
                    "extra": f"{round(r['gain_m'])} m de D+ en 20 min"})
    cand = [a for a in acts if (a["total_elevation_gain"] or 0) >= 300 and hours(a) > 0]
    if cand:
        a = max(cand, key=lambda a: a["total_elevation_gain"] / hours(a))
        out.append({"key": "vam_sortie", "label": "Meilleure vitesse ascensionnelle sur une sortie (≥ 300 m D+)",
                    "value": round(a["total_elevation_gain"] / hours(a)), "fmt": "m/h", "act": ref(a),
                    "extra": f"{round(a['total_elevation_gain'])} m de D+ en {_hm(a['moving_time'] / 60)}"})
    return out


def top_lists(acts, group, n=10):
    def row(a):
        return {**ref(a), "km": r1(km(a), 2), "moving_time": a["moving_time"],
                "elev": r1(a["total_elevation_gain"], 0), "speed": a["average_speed"],
                "kudos": a["kudos_count"]}
    fast = [a for a in acts if km(a) >= FAST_MIN_KM.get(group, 5) and not a["trainer"]]
    tops = {
        "Les plus longues": [row(a) for a in sorted(acts, key=lambda a: -km(a))[:n]],
        "Le plus de dénivelé": [row(a) for a in sorted(acts, key=lambda a: -(a["total_elevation_gain"] or 0))[:n]],
        "Les plus rapides": [row(a) for a in sorted(fast, key=lambda a: -(a["average_speed"] or 0))[:n]],
        "Les plus de kudos": [row(a) for a in sorted(acts, key=lambda a: -(a["kudos_count"] or 0))[:n]],
    }
    if not any(a["total_elevation_gain"] for a in acts):  # natation
        del tops["Le plus de dénivelé"]
    return tops


# ------------------------------------------------------------------ séries temporelles
def month_range(first: date, last: date):
    y, m = first.year, first.month
    while (y, m) <= (last.year, last.month):
        yield f"{y}-{m:02d}"
        m += 1
        if m == 13:
            y, m = y + 1, 1


def monthly_by(acts, key_fn, value_fn, year=None):
    if not acts:
        return {"labels": [], "series": []}
    if year:
        labels = [f"{year}-{m:02d}" for m in range(1, 13)]
    else:
        labels = list(month_range(d(acts[0]), d(acts[-1])))
    idx = {lab: i for i, lab in enumerate(labels)}
    keys = []
    data = defaultdict(lambda: [0.0] * len(labels))
    for a in acts:
        k = key_fn(a)
        if k not in keys:
            keys.append(k)
        data[k][idx[d(a).strftime("%Y-%m")]] += value_fn(a)
    order = sorted(keys, key=lambda k: -sum(data[k]))
    return {"labels": labels, "series": [{"name": k, "data": [round(v, 1) for v in data[k]]} for k in order]}


def weekly(acts, value_fn, year=None, today=None):
    today = today or date.today()
    if year:
        start = monday(date(year, 1, 1))
        end = min(date(year, 12, 31), today) if year == today.year else date(year, 12, 31)
    else:
        end = today
        start = monday(today) - timedelta(weeks=51)
    weeks = []
    w = start
    while w <= end:
        weeks.append(w)
        w += timedelta(days=7)
    idx = {w: i for i, w in enumerate(weeks)}
    vals = [0.0] * len(weeks)
    for a in acts:
        i = idx.get(monday(d(a)))
        if i is not None:
            vals[i] += value_fn(a)
    avg = []
    for i in range(len(vals)):
        win = vals[max(0, i - 3): i + 1]
        avg.append(round(sum(win) / len(win), 1))
    return {"labels": [w.isoformat() for w in weeks], "data": [round(v, 1) for v in vals], "avg4": avg}


def cumulative_years(acts, value_fn):
    per_year = defaultdict(lambda: [0.0] * 366)
    for a in acts:
        per_year[d(a).year][d(a).timetuple().tm_yday - 1] += value_fn(a)
    today = date.today()
    out = []
    for y in sorted(per_year):
        acc, pts = 0.0, []
        last = 366 if y < today.year else today.timetuple().tm_yday
        for i in range(last):
            acc += per_year[y][i]
            pts.append(round(acc, 1))
        out.append({"year": y, "data": pts})
    return out


def year_month_matrix(acts, value_fn):
    m = defaultdict(lambda: [0.0] * 12)
    for a in acts:
        m[d(a).year][d(a).month - 1] += value_fn(a)
    years = sorted(m)
    return {"years": years, "values": [[round(v, 1) for v in m[y]] for y in years]}


def yearly(acts):
    out = defaultdict(lambda: {"km": 0.0, "hours": 0.0, "count": 0, "elev": 0.0, "days": set()})
    for a in acts:
        o = out[d(a).year]
        o["km"] += km(a)
        o["hours"] += hours(a)
        o["count"] += 1
        o["elev"] += a["total_elevation_gain"] or 0
        o["days"].add(d(a))
    return [{"year": y, "km": r1(o["km"]), "hours": r1(o["hours"]), "count": o["count"],
             "elev": r1(o["elev"], 0), "days": len(o["days"]),
             "avg_km": r1(o["km"] / o["count"])} for y, o in sorted(out.items())]


def calendar(acts, value_fn, year=None, today=None):
    today = today or date.today()
    if year:
        start, end = date(year, 1, 1), date(year, 12, 31)
    else:
        end, start = today, today - timedelta(days=364)
    vals = defaultdict(float)
    for a in acts:
        if start <= d(a) <= end:
            vals[d(a).isoformat()] += value_fn(a)
    return {"start": start.isoformat(), "end": end.isoformat(),
            "values": {k: round(v, 1) for k, v in vals.items()}}


def ytd_compare(conn, group):
    """Cumul au même jour de l'année : cette année vs l'année dernière."""
    today = date.today()
    sql = """SELECT EXTRACT(YEAR FROM start_date_local)::int y, sum(distance)/1000 km,
                    sum(moving_time)/3600.0 h, count(*) n, sum(total_elevation_gain) elev
             FROM activities WHERE NOT hidden AND to_char(start_date_local, 'MMDD') <= %s
               AND EXTRACT(YEAR FROM start_date_local) IN (%s, %s) {g} GROUP BY 1"""
    params = [today.strftime("%m%d"), today.year, today.year - 1]
    g = ""
    if group != "all":
        g = "AND sport_group = %s"
        params.append(group)
    rows = {r["y"]: r for r in conn.execute(sql.format(g=g), params).fetchall()}

    def pack(y):
        r = rows.get(y)
        return {"year": y, "km": r1(r["km"]) if r else 0, "hours": r1(r["h"]) if r else 0,
                "count": r["n"] if r else 0, "elev": r1(r["elev"], 0) if r else 0}
    return {"this": pack(today.year), "last": pack(today.year - 1)}


# ------------------------------------------------------------------ données issues des streams
def hr_zones(conn, group, year):
    g, params = _filter(group, year)
    rows = conn.execute(f"""SELECT z.zone, sum(z.seconds) s FROM hr_zone_time z
        JOIN activities a ON a.id=z.activity_id WHERE true {g} GROUP BY 1 ORDER BY 1""", params).fetchall()
    bounds = conn.execute("SELECT zone, min_bpm, max_bpm FROM hr_zones ORDER BY zone").fetchall()
    monthly = conn.execute(f"""SELECT to_char(a.start_date_local,'YYYY-MM') m, z.zone, sum(z.seconds) s
        FROM hr_zone_time z JOIN activities a ON a.id=z.activity_id WHERE true {g}
        GROUP BY 1,2 ORDER BY 1""", params).fetchall()
    months = sorted({r["m"] for r in monthly})
    mi = {m: i for i, m in enumerate(months)}
    series = {z: [0.0] * len(months) for z in range(1, 6)}
    for r in monthly:
        if r["zone"] in series:
            series[r["zone"]][mi[r["m"]]] += r["s"] / 3600
    return {"total": [{"zone": r["zone"], "seconds": r["s"]} for r in rows],
            "bounds": [dict(b) for b in bounds],
            "monthly": {"labels": months, "series": [{"name": f"Z{z}", "data": [round(v, 2) for v in series[z]]}
                                                     for z in range(1, 6)]}}


def _filter(group, year, alias="a", ranked=False):
    """Clause WHERE commune. ranked=True : sans les sorties exclues des classements."""
    g, params = f" AND NOT {alias}.hidden", []
    if ranked:
        g += f" AND NOT {alias}.excluded"
    if group and group != "all":
        g += f" AND {alias}.sport_group=%s"
        params.append(group)
    if year:
        g += f" AND EXTRACT(YEAR FROM {alias}.start_date_local)=%s"
        params.append(year)
    return g, params


def power_curve(conn, group, year):
    def best(y):
        g, params = _filter(group, y, ranked=True)
        rows = conn.execute(f"""SELECT DISTINCT ON (p.duration_s) p.duration_s, p.watts, a.id, a.name,
                   a.start_date_local, a.sport_type
            FROM power_curve p JOIN activities a ON a.id=p.activity_id WHERE true {g}
            ORDER BY p.duration_s, p.watts DESC""", params).fetchall()
        return {r["duration_s"]: {"watts": r["watts"], "act": ref(r)} for r in rows}
    alltime = best(None)
    if not alltime:
        return None
    this_year = date.today().year
    cmp_year = year or this_year
    yr = best(cmp_year)
    prev = best(cmp_year - 1)
    durs = [x for x in POWER_DURATIONS if x in alltime]
    return {"durations": durs,
            "alltime": [alltime[x]["watts"] for x in durs],
            "alltime_acts": [alltime[x]["act"] for x in durs],
            "year": cmp_year, "year_values": [yr.get(x, {}).get("watts") for x in durs],
            "prev_values": [prev.get(x, {}).get("watts") for x in durs]}


def power_trend(acts):
    pts = [{"x": a["start_date_local"].strftime("%Y-%m-%d"), "avg": r1(a["average_watts"], 0),
            "np": a["weighted_average_watts"], "id": a["id"], "name": a["name"]}
           for a in acts if a["average_watts"] and a["device_watts"]]
    return pts


def distance_records(conn, group, year):
    g, params = _filter(group, year, ranked=True)
    dists = DIST_EFFORTS.get(group, [])
    best = conn.execute(f"""SELECT DISTINCT ON (e.distance_m) e.distance_m, e.seconds, a.id, a.name,
               a.start_date_local, a.sport_type
        FROM distance_efforts e JOIN activities a ON a.id=e.activity_id WHERE true {g}
        ORDER BY e.distance_m, e.seconds""", params).fetchall()
    counts = {r["distance_m"]: r["n"] for r in conn.execute(f"""SELECT e.distance_m, count(*) n
        FROM distance_efforts e JOIN activities a ON a.id=e.activity_id WHERE true {g} GROUP BY 1""", params)}
    best = [{**r, "n": counts.get(r["distance_m"], 0)} for r in best]
    table = [{"distance_m": r["distance_m"], "label": DIST_LABELS.get(r["distance_m"], f"{r['distance_m']} m"),
              "seconds": r["seconds"], "n": r["n"], "act": ref(r)} for r in best if r["distance_m"] in dists]
    progression = []
    for D in KEY_DISTANCES.get(group, []):
        rows = conn.execute(f"""SELECT e.seconds, a.id, a.name, a.start_date_local FROM distance_efforts e
            JOIN activities a ON a.id=e.activity_id WHERE e.distance_m=%s {g}
            ORDER BY a.start_date_local""", [D] + params).fetchall()
        if rows:
            progression.append({"distance_m": D, "label": DIST_LABELS.get(D, str(D)),
                                "points": [{"x": r["start_date_local"].strftime("%Y-%m-%d"), "y": r["seconds"],
                                            "id": r["id"], "name": r["name"]} for r in rows]})
    return {"table": table, "progression": progression}


def climb_records(conn, group, year):
    g, params = _filter(group, year, ranked=True)
    rows = conn.execute(f"""SELECT DISTINCT ON (c.duration_s) c.duration_s, c.gain_m, a.id, a.name,
               a.start_date_local, a.sport_type
        FROM climb_efforts c JOIN activities a ON a.id=c.activity_id WHERE true {g}
        ORDER BY c.duration_s, c.gain_m DESC""", params).fetchall()
    return [{"duration_s": r["duration_s"], "gain_m": r1(r["gain_m"], 0),
             "vam": round(r["gain_m"] / r["duration_s"] * 3600), "act": ref(r)} for r in rows]


def splits_profile(conn, group, year):
    """Allure / vitesse moyenne selon le numéro du kilomètre (fatigue)."""
    g, params = _filter(group, year, ranked=True)
    rows = conn.execute(f"""SELECT s.split, avg(s.average_speed) v, avg(s.average_heartrate) hr, count(*) n
        FROM splits s JOIN activities a ON a.id=s.activity_id
        WHERE s.distance > 950 AND s.average_speed > 0 {g}
        GROUP BY 1 HAVING count(*) >= 3 ORDER BY 1""", params).fetchall()
    return [{"split": r["split"], "speed": r1(r["v"], 3), "hr": r1(r["hr"], 0), "n": r["n"]} for r in rows]


def gear_usage(conn, group, year):
    g, params = _filter(group, year)
    rows = conn.execute(f"""SELECT a.gear_id gid, coalesce(ge.name, a.gear_id) name, ge.retired, count(*) n,
               sum(a.distance)/1000 km, sum(a.moving_time)/3600.0 h, ge.distance/1000 total_km
        FROM activities a LEFT JOIN gear ge ON ge.id=a.gear_id
        WHERE a.gear_id IS NOT NULL {g} GROUP BY 1,2,3,7 ORDER BY 5 DESC""", params).fetchall()
    return [{"id": r["gid"], "name": r["name"], "retired": r["retired"], "count": r["n"], "km": r1(r["km"]),
             "hours": r1(r["h"]), "total_km": r1(r["total_km"])} for r in rows]


def top_segments(conn, group, year, n=10):
    g, params = _filter(group, year, ranked=True)
    rows = conn.execute(f"""SELECT s.segment_id, s.segment_name, count(*) n, min(s.elapsed_time) best,
               max(s.distance) dist, max(s.average_grade) grade
        FROM segment_efforts s JOIN activities a ON a.id=s.activity_id WHERE true {g}
        GROUP BY 1,2 ORDER BY 3 DESC, 4 LIMIT %s""", params + [n]).fetchall()
    return [dict(r) for r in rows]


# ------------------------------------------------------------------ assemblage page sport
def sport_payload(conn, group, year=None):
    acts = load_activities(conn, group, year)
    all_acts = load_activities(conn, group) if year else acts
    unit = UNIT.get(group, "speed")
    p = {"group": group, "label": GROUP_LABELS.get(group, group), "unit": unit, "year": year,
         "years": available_years(conn, group), "empty": not acts}
    if not acts:
        return p

    n = len(acts)
    tot_km = sum(km(a) for a in acts)
    tot_s = sum(a["moving_time"] or 0 for a in acts)
    hr = [a for a in acts if a["average_heartrate"]]
    p["kpis"] = {
        "count": n, "km": r1(tot_km), "seconds": tot_s,
        "elev": r1(sum(a["total_elevation_gain"] or 0 for a in acts), 0),
        "avg_speed": tot_km * 1000 / tot_s if tot_s else None,
        "avg_hr": r1(sum(a["average_heartrate"] * a["moving_time"] for a in hr) /
                     max(sum(a["moving_time"] for a in hr), 1), 0) if hr else None,
        "kj": r1(sum(a["kilojoules"] or 0 for a in acts), 0),
        "calories": r1(sum(a["calories"] or 0 for a in acts), 0),
        "avg_km": r1(tot_km / n), "avg_seconds": tot_s // n,
        "elev_per_km": r1(sum(a["total_elevation_gain"] or 0 for a in acts) / tot_km, 1) if tot_km else None,
        "first": ref(acts[0]), "last": ref(acts[-1]),
        "kudos": sum(a["kudos_count"] or 0 for a in acts),
        "prs": sum(a["pr_count"] or 0 for a in acts),
    }
    p["ytd"] = ytd_compare(conn, group)
    p["regularity"] = regularity(acts)
    ranked = [a for a in acts if not a["excluded"]]
    p["excluded_count"] = len(acts) - len(ranked)
    p["records"] = records(ranked, group) if ranked else []
    if group in ("velo", "course") and ranked:
        p["records"] += vam_records(conn, group, year, ranked)
    p["top"] = top_lists(ranked, group)

    by_type = Counter()
    t_km, t_h = defaultdict(float), defaultdict(float)
    for a in acts:
        by_type[a["sport_type"]] += 1
        t_km[a["sport_type"]] += km(a)
        t_h[a["sport_type"]] += hours(a)
    types_sorted = [t for t, _ in by_type.most_common()]
    p["sport_types"] = [{"type": t, "count": by_type[t], "km": r1(t_km[t]), "hours": r1(t_h[t])}
                        for t in types_sorted]

    c = {}
    c["monthly_km"] = monthly_by(acts, lambda a: a["sport_type"], km, year)
    c["monthly_elev"] = monthly_by(acts, lambda a: "D+", lambda a: a["total_elevation_gain"] or 0, year)
    c["monthly_count"] = monthly_by(acts, lambda a: "Sorties", lambda a: 1, year)
    c["monthly_hours"] = monthly_by(acts, lambda a: "Heures", hours, year)
    c["weekly_km"] = weekly(acts, km, year)
    c["weekly_hours"] = weekly(acts, hours, year)
    c["cumulative"] = cumulative_years(all_acts, km)
    c["matrix"] = year_month_matrix(all_acts, km)
    c["yearly"] = yearly(all_acts)
    c["calendar"] = calendar(acts, km, year)

    wd_n, wd_km = [0] * 7, [0.0] * 7
    hr_n = [0] * 24
    for a in acts:
        wd_n[d(a).weekday()] += 1
        wd_km[d(a).weekday()] += km(a)
        hr_n[a["start_date_local"].hour] += 1
    c["weekday"] = {"labels": WEEKDAYS, "count": wd_n, "km": [round(x) for x in wd_km]}
    c["hour"] = {"labels": [f"{h}h" for h in range(24)], "count": hr_n}

    dists = [km(a) for a in acts]
    edges = nice_edges(dists, steps=(0.1, 0.25, 0.5, 1)) if group == "natation" else nice_edges(dists)
    c["hist_distance"] = histogram(dists, edges,
                                   lambda a, b: (f"{a:g}–{b:g} km" if b is not None else f"{a:g} km +").replace(".", ","))
    mins = [(a["moving_time"] or 0) / 60 for a in acts]
    edges = nice_edges(mins, steps=(10, 15, 20, 30, 60, 120))
    c["hist_duration"] = histogram(mins, edges, lambda a, b: (f"{_hm(a)}–{_hm(b)}" if b is not None else f"{_hm(a)} +"))
    gaps = p["regularity"].get("gap_values", [])
    if gaps:
        g_edges = [1, 2, 3, 4, 5, 7, 10, 14, 21, 30, 60]
        c["hist_gaps"] = histogram(gaps, g_edges, lambda a, b: (f"{a} j" if b == a + 1 else
                                                               f"{a}–{b - 1} j" if b is not None else f"{a} j +"))

    moving = [a for a in acts if a["average_speed"] and km(a) >= (0.2 if group == "natation" else 1)]
    c["scatter"] = [{"x": r1(km(a), 2), "y": a["average_speed"], "year": d(a).year, "id": a["id"],
                     "name": a["name"], "date": d(a).isoformat(), "trainer": bool(a["trainer"])} for a in moving]
    sp = [a["average_speed"] for a in moving]
    c["trend_speed"] = {"points": [{"x": d(a).isoformat(), "y": a["average_speed"], "id": a["id"],
                                    "name": a["name"]} for a in moving],
                        "rolling": rolling(sp)}
    hr_acts = [a for a in acts if a["average_heartrate"] and (a["moving_time"] or 0) >= 600]
    c["trend_hr"] = {"points": [{"x": d(a).isoformat(), "y": r1(a["average_heartrate"], 0), "id": a["id"],
                                 "name": a["name"]} for a in hr_acts],
                     "rolling": rolling([a["average_heartrate"] for a in hr_acts])}
    eff = [a for a in hr_acts if a["average_speed"] and not a["trainer"]]
    c["efficiency"] = {"points": [{"x": d(a).isoformat(), "y": round(a["average_speed"] * 60 / a["average_heartrate"], 3),
                                   "id": a["id"], "name": a["name"]} for a in eff],
                       "rolling": rolling([a["average_speed"] * 60 / a["average_heartrate"] for a in eff], 15)}
    cad = [a["average_cadence"] * (2 if group == "course" else 1) for a in acts if a["average_cadence"]]
    if cad:
        c["hist_cadence"] = histogram(cad, list(range(int(min(cad) // 5 * 5), int(max(cad)) + 5, 5)),
                                      lambda a, b: f"{a}–{b}" if b else f"{a}+")
    if group in ("rando", "course"):
        c["elev_high"] = [{"x": d(a).isoformat(), "y": r1(a["elev_high"], 0), "id": a["id"], "name": a["name"]}
                          for a in acts if a["elev_high"]]
    vam = [(a["total_elevation_gain"] or 0) / hours(a) for a in acts if hours(a) > 0.25 and (a["total_elevation_gain"] or 0) > 50]
    if vam:
        c["hist_vam"] = histogram(vam, nice_edges(vam, steps=(25, 50, 100, 200)),
                                  lambda a, b: f"{a:g}–{b:g}" if b is not None else f"{a:g}+")

    c["hr_zones"] = hr_zones(conn, group, year)
    c["power_curve"] = power_curve(conn, group, year) if group == "velo" else None
    c["power_trend"] = power_trend(acts) if group == "velo" else []
    c["distance_records"] = distance_records(conn, group, year)
    c["climb_records"] = climb_records(conn, group, year)
    c["splits_profile"] = splits_profile(conn, group, year) if group in ("course", "rando") else []
    c["gear"] = gear_usage(conn, group, year)
    c["segments"] = top_segments(conn, group, year)
    p["charts"] = c

    p["activities"] = [{**ref(a), "place": place(a), "km": r1(km(a), 2), "moving_time": a["moving_time"],
                        "elev": r1(a["total_elevation_gain"], 0), "speed": a["average_speed"],
                        "hr": r1(a["average_heartrate"], 0), "watts": a["weighted_average_watts"] or r1(a["average_watts"], 0),
                        "kudos": a["kudos_count"]} for a in reversed(acts)]
    return p


def _hm(m):
    m = int(m)
    return f"{m // 60}h{m % 60:02d}" if m >= 60 else f"{m} min"


# ------------------------------------------------------------------ vue d'ensemble
def training_load(conn, year=None):
    rows = conn.execute("""SELECT start_date_local::date d, sum(coalesce(training_load,0)) l
        FROM activities WHERE NOT hidden GROUP BY 1 ORDER BY 1""").fetchall()
    if not rows:
        return None
    loads = {r["d"]: r["l"] for r in rows}
    day, end = rows[0]["d"], date.today()
    ctl = atl = 0.0
    out = []
    if year:
        show_from, show_to = date(year, 1, 1), min(date(year, 12, 31), end)
    else:
        show_from, show_to = end - timedelta(days=365), end
    while day <= show_to:
        l = loads.get(day, 0.0)
        ctl += (l - ctl) / 42
        atl += (l - atl) / 7
        if day >= show_from:
            out.append({"d": day.isoformat(), "ctl": round(ctl, 1), "atl": round(atl, 1),
                        "tsb": round(ctl - atl, 1), "load": round(l, 1)})
        day += timedelta(days=1)
    return out


def overview_payload(conn, year=None):
    acts = load_activities(conn, None, year)
    all_acts = load_activities(conn) if year else acts
    p = {"year": year, "years": available_years(conn), "empty": not acts}
    athlete = conn.execute("SELECT firstname, lastname, city FROM athlete LIMIT 1").fetchone()
    p["athlete"] = dict(athlete) if athlete else None
    if not acts:
        return p
    tot_km = sum(km(a) for a in acts)
    tot_s = sum(a["moving_time"] or 0 for a in acts)
    elev = sum(a["total_elevation_gain"] or 0 for a in acts)
    cal = sum(a["calories"] or 0 for a in acts)
    p["kpis"] = {"count": len(acts), "km": r1(tot_km), "seconds": tot_s, "elev": r1(elev, 0),
                 "calories": r1(cal, 0), "kudos": sum(a["kudos_count"] or 0 for a in acts),
                 "sports": len({a["sport_type"] for a in acts}), "first": ref(acts[0]), "last": ref(acts[-1])}
    p["fun"] = {
        "earth": round(tot_km / 40075 * 100, 1),
        "moon": round(tot_km / 384400 * 100, 2),
        "everest": round(elev / 8849, 1),
        "mont_blanc": round(elev / 4806, 1),
        "days": round(tot_s / 86400, 1),
        "croissants": round(cal / 230) if cal else None,
        "paris_annecy": round(tot_km / 540, 1),
    }
    groups = ["velo", "course", "natation", "rando", "ski", "autre"]
    by = {g: {"group": g, "label": GROUP_LABELS[g], "count": 0, "km": 0.0, "hours": 0.0, "elev": 0.0} for g in groups}
    for a in acts:
        o = by[a["sport_group"] if a["sport_group"] in by else "autre"]
        o["count"] += 1
        o["km"] += km(a)
        o["hours"] += hours(a)
        o["elev"] += a["total_elevation_gain"] or 0
    p["by_group"] = [{**o, "km": r1(o["km"]), "hours": r1(o["hours"]), "elev": r1(o["elev"], 0)}
                     for o in by.values() if o["count"]]
    p["regularity"] = regularity(acts)
    gl = lambda a: a["sport_group"]
    c = {}
    c["monthly_hours"] = monthly_by(acts, gl, hours, year)
    c["monthly_count"] = monthly_by(acts, gl, lambda a: 1, year)
    wk = {}
    for g in groups:
        sub = [a for a in acts if a["sport_group"] == g]
        if sub:
            wk[g] = weekly(sub, hours, year)
    c["weekly_hours"] = wk
    yh = defaultdict(lambda: defaultdict(float))
    for a in all_acts:
        yh[a["sport_group"]][d(a).year] += hours(a)
    years = sorted({d(a).year for a in all_acts})
    c["yearly_hours"] = {"labels": years, "series": [{"name": g, "data": [round(yh[g][y], 1) for y in years]}
                                                     for g in groups if g in yh]}
    c["calendar"] = calendar(acts, lambda a: (a["moving_time"] or 0) / 60, year)
    punch = [[0] * 24 for _ in range(7)]
    for a in acts:
        punch[d(a).weekday()][a["start_date_local"].hour] += 1
    c["punchcard"] = {"weekdays": WEEKDAYS, "values": punch}
    c["load"] = training_load(conn, year)
    grp_of = {a["sport_type"]: a["sport_group"] for a in acts}
    c["sport_types"] = [{"type": t, "group": grp_of.get(t), "count": n, "hours": r1(sum(hours(a) for a in acts if a["sport_type"] == t))}
                        for t, n in Counter(a["sport_type"] for a in acts).most_common()]
    c["sport_types"].sort(key=lambda x: -x["hours"])
    c["matrix_hours"] = year_month_matrix(all_acts, hours)
    p["charts"] = c

    # jours multisports et journée la plus chargée
    per_day = defaultdict(list)
    for a in acts:
        per_day[d(a)].append(a)
    multi = [dd for dd, lst in per_day.items() if len({x["sport_group"] for x in lst}) > 1]
    busiest = max(per_day.items(), key=lambda x: sum(a["moving_time"] or 0 for a in x[1]))
    p["extra"] = {"multi_sport_days": len(multi),
                  "busiest_day": {"date": busiest[0].isoformat(),
                                  "seconds": sum(a["moving_time"] or 0 for a in busiest[1]),
                                  "acts": [ref(a) for a in busiest[1]]}}
    p["group_records"] = {}
    for g in groups[:-1]:
        sub = [a for a in acts if a["sport_group"] == g and not a["excluded"]]
        if sub:
            longest = max(sub, key=km)
            elev_a = max(sub, key=lambda a: a["total_elevation_gain"] or 0)
            p["group_records"][g] = {"label": GROUP_LABELS[g], "count": len(sub),
                                     "longest": {"km": r1(km(longest), 1), "act": ref(longest)},
                                     "elev": {"m": r1(elev_a["total_elevation_gain"], 0), "act": ref(elev_a)},
                                     "gap": regularity(sub).get("longest_gap")}
    p["recent"] = [{**ref(a), "place": place(a), "group": a["sport_group"], "km": r1(km(a), 1), "moving_time": a["moving_time"],
                    "elev": r1(a["total_elevation_gain"], 0)} for a in list(reversed(acts))[:12]]
    return p


# ------------------------------------------------------------------ carte
def map_tracks(conn, group, year):
    # tracé simplifié de Strava : bien plus léger, suffisant pour des centaines de traces à la fois
    g, params = _filter(group, year)
    rows = conn.execute(f"""SELECT a.id, a.name, a.sport_type, a.sport_group, a.start_date_local,
               coalesce(nullif(a.summary_polyline, ''), a.polyline) pl
        FROM activities a WHERE coalesce(a.polyline, a.summary_polyline) <> '' {g}
        ORDER BY a.start_date_local""", params).fetchall()
    return [{"id": r["id"], "name": r["name"], "group": r["sport_group"], "type": r["sport_type"],
             "date": r["start_date_local"].strftime("%Y-%m-%d"), "pl": r["pl"]} for r in rows]


# ------------------------------------------------------------------ statut synchro
def data_version(conn):
    """Empreinte des données : change après une synchro, un recalcul, une exclusion ou un changement de jour."""
    r = conn.execute("""SELECT count(*) n, max(updated_at) u, max(derived_at) d,
        sum(id) FILTER (WHERE hidden) h, sum(id) FILTER (WHERE excluded) e,
        (SELECT max(finished_at) FROM sync_runs) s FROM activities""").fetchone()
    return "|".join(str(v) for v in (date.today(), *r.values()))


def sync_status(conn):
    r = conn.execute("""SELECT count(*) n,
        count(*) FILTER (WHERE detail_status='ok') det,
        count(*) FILTER (WHERE streams_status IN ('ok','none')) st,
        max(start_date_local) last_act FROM activities WHERE NOT hidden""").fetchone()
    run = conn.execute("SELECT * FROM sync_runs ORDER BY id DESC LIMIT 1").fetchone()
    return {"activities": r["n"], "details": r["det"], "streams": r["st"],
            "last_activity": r["last_act"].strftime("%Y-%m-%d") if r["last_act"] else None,
            "last_sync": run["started_at"].strftime("%d/%m/%Y %H:%M") if run else None,
            "last_message": run["message"] if run else None}


# ------------------------------------------------------------------ activité
def activity_payload(conn, aid):
    a = conn.execute("SELECT * FROM activities WHERE id=%s", (aid,)).fetchone()
    if not a:
        return None
    out = {k: v for k, v in a.items() if k not in ("raw_summary", "raw_detail")}
    out["start_date_local"] = a["start_date_local"].strftime("%Y-%m-%d %H:%M")
    for k in ("start_date", "detail_fetched_at", "streams_fetched_at", "derived_at", "created_at", "updated_at"):
        out[k] = None
    out["unit"] = UNIT.get(a["sport_group"], "speed")
    out["place"] = place(a)
    out["laps"] = [dict(r) for r in conn.execute("SELECT * FROM laps WHERE activity_id=%s ORDER BY lap_index", (aid,))]
    out["splits"] = [dict(r) for r in conn.execute("SELECT * FROM splits WHERE activity_id=%s ORDER BY split", (aid,))]
    out["zones"] = [dict(r) for r in conn.execute("SELECT zone, seconds FROM hr_zone_time WHERE activity_id=%s ORDER BY zone", (aid,))]
    out["segments"] = [dict(r) for r in conn.execute(
        "SELECT segment_name, elapsed_time, distance, average_grade, pr_rank, kom_rank FROM segment_efforts WHERE activity_id=%s ORDER BY start_date_local", (aid,))]
    for s in out["segments"]:
        s.pop("start_date_local", None)
    eff = conn.execute("SELECT distance_m, seconds FROM distance_efforts WHERE activity_id=%s ORDER BY distance_m", (aid,)).fetchall()
    out["efforts"] = []
    for e in eff:
        rank = conn.execute("""SELECT count(*)+1 r FROM distance_efforts e JOIN activities x ON x.id=e.activity_id
            WHERE e.distance_m=%s AND x.sport_group=%s AND e.seconds < %s AND NOT x.excluded AND NOT x.hidden""",
                            (e["distance_m"], a["sport_group"], e["seconds"])).fetchone()["r"]
        out["efforts"].append({"label": DIST_LABELS.get(e["distance_m"], str(e["distance_m"])),
                               "distance_m": e["distance_m"], "seconds": e["seconds"], "rank": rank})
    pc = conn.execute("SELECT duration_s, watts FROM power_curve WHERE activity_id=%s ORDER BY duration_s", (aid,)).fetchall()
    if pc:
        best = {r["duration_s"]: r["w"] for r in conn.execute(
            "SELECT p.duration_s, max(p.watts) w FROM power_curve p JOIN activities x ON x.id=p.activity_id "
            "WHERE NOT x.excluded AND NOT x.hidden GROUP BY 1")}
        out["power_curve"] = {"durations": [r["duration_s"] for r in pc], "watts": [r["watts"] for r in pc],
                              "best": [best.get(r["duration_s"]) for r in pc]}
    s = conn.execute("SELECT * FROM streams WHERE activity_id=%s", (aid,)).fetchone()
    if s and s["time"]:
        n = len(s["time"])
        step = max(1, n // 1500)
        idx = list(range(0, n, step))
        if idx[-1] != n - 1:
            idx.append(n - 1)  # garde le point d'arrivée

        def pick(key):
            v = s[key]
            return [v[i] for i in idx] if v and len(v) == n else None
        out["streams"] = {k: pick(k) for k in ("time", "distance", "altitude", "heartrate", "watts",
                                               "cadence", "velocity_smooth", "grade_smooth", "temp")}
        if s["lat"]:
            out["streams"]["latlng"] = [[s["lat"][i], s["lng"][i]] for i in idx]
    gear = conn.execute("SELECT name FROM gear WHERE id=%s", (a["gear_id"],)).fetchone() if a["gear_id"] else None
    out["gear_name"] = gear["name"] if gear else None
    return out


# ------------------------------------------------------------------ récap de l'année
def wrap_payload(conn, year=None):
    years = available_years(conn)
    if not years:
        return {"empty": True, "years": []}
    if not year:
        # année en cours si elle a de l'activité, sinon la dernière année complète
        year = years[0]
    acts = load_activities(conn, None, year)
    prev = load_activities(conn, None, year - 1)
    athlete = conn.execute("SELECT firstname FROM athlete LIMIT 1").fetchone()
    p = {"year": year, "years": years, "empty": not acts, "name": athlete["firstname"] if athlete else None}
    if not acts:
        return p

    def tot(lst):
        return {"count": len(lst), "km": r1(sum(km(a) for a in lst)), "hours": r1(sum(hours(a) for a in lst)),
                "elev": r1(sum(a["total_elevation_gain"] or 0 for a in lst), 0),
                "days": len({d(a) for a in lst})}
    p["totals"] = tot(acts)
    p["totals"].update(kudos=sum(a["kudos_count"] or 0 for a in acts), prs=sum(a["pr_count"] or 0 for a in acts),
                       calories=r1(sum(a["calories"] or 0 for a in acts), 0))
    p["prev"] = tot(prev) if prev else None

    groups = defaultdict(lambda: {"count": 0, "km": 0.0, "hours": 0.0})
    for a in acts:
        g = groups[a["sport_group"] or "autre"]
        g["count"] += 1
        g["km"] += km(a)
        g["hours"] += hours(a)
    p["groups"] = sorted([{"group": k, "label": GROUP_LABELS.get(k, k), "count": v["count"], "km": r1(v["km"]),
                           "hours": r1(v["hours"])} for k, v in groups.items()], key=lambda x: -x["hours"])

    mh = [0.0] * 12
    for a in acts:
        mh[d(a).month - 1] += hours(a)
    p["months"] = [round(x, 1) for x in mh]
    p["best_month"] = max(range(12), key=lambda i: mh[i])

    reg = regularity(acts, today=min(date.today(), date(year, 12, 31)))
    p["regularity"] = {k: reg.get(k) for k in ("longest_streak", "longest_gap", "longest_week_streak",
                                               "best_week", "best_day", "fav_weekday", "fav_hour")}
    # part des jours de l'année (jusqu'à aujourd'hui pour l'année en cours)
    elapsed = (min(date.today(), date(year, 12, 31)) - date(year, 1, 1)).days + 1
    p["regularity"]["active_ratio"] = round(100 * p["totals"]["days"] / max(elapsed, 1), 1)
    hours_list = [a["start_date_local"].hour for a in acts]
    p["early"] = sum(1 for h in hours_list if h < 8)
    p["late"] = sum(1 for h in hours_list if h >= 20)

    def card(a, value):
        row = conn.execute("SELECT coalesce(polyline, summary_polyline) pl FROM activities WHERE id=%s", (a["id"],)).fetchone()
        return {**ref(a), "group": a["sport_group"], "km": r1(km(a), 1), "elev": r1(a["total_elevation_gain"], 0),
                "moving_time": a["moving_time"], "value": value, "pl": row["pl"] if row else None}
    rk = [a for a in acts if not a["excluded"]] or acts
    longest = max(rk, key=km)
    climb = max(rk, key=lambda a: a["total_elevation_gain"] or 0)
    long_t = max(rk, key=lambda a: a["moving_time"] or 0)
    fr = lambda x, n=0: f"{x:,.{n}f}".replace(",", "\u202f").replace(".", ",")
    p["tops"] = [{"title": "La plus longue", **card(longest, f"{fr(km(longest), 1)} km")},
                 {"title": "Le plus de dénivelé", **card(climb, f"{fr(climb['total_elevation_gain'] or 0)} m D+")},
                 {"title": "La plus longue en temps", **card(long_t, _hm((long_t['moving_time'] or 0) / 60))}]
    p["first"] = ref(acts[0])
    p["last"] = ref(acts[-1])
    return p


# ------------------------------------------------------------------ liste filtrable des activités
WORKOUTS = {  # type de sortie Strava (champ workout_type)
    "race": ("Compétition", [1, 11]),
    "long": ("Sortie longue", [2]),
    "workout": ("Séance / fractionné", [3, 12]),
    "normal": ("Sortie normale", [0, 10]),
}
SORTS = {
    "date": "start_date_local", "distance": "distance", "elev": "total_elevation_gain",
    "duration": "moving_time", "speed": "average_speed", "hr": "average_heartrate", "kudos": "kudos_count",
}


def filter_options(conn):
    types = conn.execute("""SELECT sport_type, sport_group, count(*) n FROM activities WHERE NOT hidden
        GROUP BY 1,2 ORDER BY 3 DESC""").fetchall()
    gear = conn.execute("""SELECT a.gear_id id, coalesce(g.name, a.gear_id) name, g.gear_type, g.retired, count(*) n,
               sum(a.distance)/1000 km
        FROM activities a LEFT JOIN gear g ON g.id=a.gear_id
        WHERE a.gear_id IS NOT NULL AND NOT a.hidden GROUP BY 1,2,3,4 ORDER BY 5 DESC""").fetchall()
    span = conn.execute("SELECT min(start_date_local)::date lo, max(start_date_local)::date hi FROM activities").fetchone()
    flags = conn.execute("SELECT count(*) FILTER (WHERE hidden) h, count(*) FILTER (WHERE excluded) e FROM activities").fetchone()
    return {"types": [dict(t) for t in types], "gear": [{**dict(g), "km": r1(g["km"])} for g in gear],
            "workouts": [{"key": k, "label": v[0]} for k, v in WORKOUTS.items()],
            "date_min": span["lo"], "date_max": span["hi"], "hidden": flags["h"], "excluded": flags["e"]}


def _num(v):
    try:
        return float(str(v).replace(",", ".")) if v not in (None, "") else None
    except ValueError:
        return None


def activities_list(conn, q):
    """q : dict des paramètres d'URL (listes pour types / gear / workout)."""
    where, params = [], []
    status = q.get("status") or "visible"
    if status == "visible":
        where.append("NOT a.hidden")
    elif status == "hidden":
        where.append("a.hidden")
    elif status == "excluded":
        where.append("a.excluded AND NOT a.hidden")
    if q.get("q"):
        where.append("(a.name ILIKE %s OR a.city ILIKE %s OR a.department ILIKE %s)")
        params += [f"%{q['q']}%"] * 3
    if q.get("types"):
        where.append("a.sport_type = ANY(%s)")
        params.append(q["types"])
    if q.get("groups"):
        where.append("a.sport_group = ANY(%s)")
        params.append(q["groups"])
    if q.get("from"):
        where.append("a.start_date_local >= %s::date")
        params.append(q["from"])
    if q.get("to"):
        where.append("a.start_date_local < %s::date + 1")
        params.append(q["to"])
    for key, col, mult in (("dmin", "a.distance", 1000), ("dmax", "a.distance", 1000),
                           ("emin", "a.total_elevation_gain", 1), ("emax", "a.total_elevation_gain", 1),
                           ("tmin", "a.moving_time", 60), ("tmax", "a.moving_time", 60)):
        v = _num(q.get(key))
        if v is not None:
            where.append(f"{col} {'>=' if key.endswith('min') else '<='} %s")
            params.append(v * mult)
    if q.get("gear"):
        g = q["gear"]
        cond = []
        ids = [x for x in g if x != "none"]
        if ids:
            cond.append("a.gear_id = ANY(%s)")
            params.append(ids)
        if "none" in g:
            cond.append("a.gear_id IS NULL")
        where.append("(" + " OR ".join(cond) + ")")
    if q.get("workout"):
        codes, normal = [], False
        for w in q["workout"]:
            if w in WORKOUTS:
                codes += WORKOUTS[w][1]
                normal |= w == "normal"
        cond = ["a.workout_type = ANY(%s)"]
        params.append(codes)
        if normal:
            cond.append("a.workout_type IS NULL")
        where.append("(" + " OR ".join(cond) + ")")
    if q.get("trainer") in ("0", "1"):
        where.append("coalesce(a.trainer, false) = %s")
        params.append(q["trainer"] == "1")
    w = ("WHERE " + " AND ".join(where)) if where else ""

    agg = conn.execute(f"""SELECT count(*) n, coalesce(sum(a.distance),0)/1000 km, coalesce(sum(a.moving_time),0) s,
               coalesce(sum(a.total_elevation_gain),0) elev, coalesce(sum(a.kudos_count),0) kudos
        FROM activities a {w}""", params).fetchone()
    sort = SORTS.get(q.get("sort"), "start_date_local")
    order = "ASC" if q.get("order") == "asc" else "DESC"
    limit, offset = q["limit"], q["offset"]
    rows = conn.execute(f"""SELECT a.id, a.name, a.sport_type, a.sport_group, a.start_date_local, a.distance,
               a.moving_time, a.total_elevation_gain, a.average_speed, a.average_heartrate, a.kudos_count,
               a.workout_type, a.hidden, a.excluded, a.trainer, a.city, a.department, coalesce(g.name, a.gear_id) gear
        FROM activities a LEFT JOIN gear g ON g.id=a.gear_id {w}
        ORDER BY a.{sort} {order} NULLS LAST, a.id DESC LIMIT %s OFFSET %s""", params + [limit, offset]).fetchall()
    wl = {c: lab for lab, codes in WORKOUTS.values() for c in codes}
    return {
        "total": agg["n"], "km": r1(agg["km"]), "seconds": agg["s"], "elev": r1(agg["elev"], 0), "kudos": agg["kudos"],
        "offset": offset, "limit": limit,
        "rows": [{"id": r["id"], "name": r["name"], "place": place(r), "sport_type": r["sport_type"], "group": r["sport_group"],
                  "date": r["start_date_local"].strftime("%Y-%m-%d"), "time": r["start_date_local"].strftime("%H:%M"),
                  "km": r1((r["distance"] or 0) / 1000, 2), "moving_time": r["moving_time"],
                  "elev": r1(r["total_elevation_gain"], 0), "speed": r["average_speed"],
                  "hr": r1(r["average_heartrate"], 0), "kudos": r["kudos_count"], "gear": r["gear"],
                  "workout": wl.get(r["workout_type"]) if r["workout_type"] not in (0, 10, None) else None,
                  "hidden": r["hidden"], "excluded": r["excluded"], "trainer": r["trainer"]} for r in rows],
    }


def set_flags(conn, aid, hidden=None, excluded=None):
    sets, params = [], []
    if hidden is not None:
        sets.append("hidden=%s")
        params.append(bool(hidden))
    if excluded is not None:
        sets.append("excluded=%s")
        params.append(bool(excluded))
    if not sets:
        return None
    r = conn.execute(f"UPDATE activities SET {', '.join(sets)} WHERE id=%s RETURNING id, hidden, excluded",
                     params + [aid]).fetchone()
    conn.commit()
    return dict(r) if r else None
