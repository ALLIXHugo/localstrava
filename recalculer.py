"""Recalcule les données dérivées sans appeler Strava.

    python recalculer.py

À lancer si tu modifies FC_MAX / FC_REPOS dans .env, ou SPORT_GROUPS dans config.py.
"""
from db import connect
from strava.derive import derive_all, refresh_summary_loads, regroup

if __name__ == "__main__":
    with connect() as conn:
        regroup(conn)
        conn.execute("UPDATE activities SET training_load=NULL WHERE streams_status <> 'ok'")
        refresh_summary_loads(conn)
        n = derive_all(conn, only_missing=False)
        print(f"Recalcul terminé ({n} activités avec streams).")
