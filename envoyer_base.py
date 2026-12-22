"""Copie la base locale vers une base en ligne (Neon…), en une seule fois.

    python envoyer_base.py               refuse si la base en ligne contient déjà des activités
    python envoyer_base.py --remplacer   vide la base en ligne puis recopie tout

La base locale est seulement lue. Tout ou rien : en cas de coupure, rien n'est enregistré en ligne.
"""
import argparse
import getpass
import sys

import psycopg

from config import BASE_DIR, DATABASE_URL
from db import connect, ensure_schema

# les tables référencées d'abord
TABLES = ["athlete", "strava_token", "hr_zones", "gear", "activities", "laps", "splits", "best_efforts",
          "segment_efforts", "streams", "hr_zone_time", "power_curve", "distance_efforts", "climb_efforts",
          "api_calls", "sync_runs"]
LIMITE_MO = 900  # offre gratuite Neon : 1 Go


def columns(conn, table):
    return [r[0] for r in conn.execute(
        "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=%s "
        "ORDER BY ordinal_position", (table,)).fetchall()]


def copy_all(src, dst, replace=False):
    dst.execute((BASE_DIR / "sql" / "schema.sql").read_text(encoding="utf-8"))
    if dst.execute("SELECT count(*) FROM activities").fetchone()[0]:
        if not replace:
            raise SystemExit("La base en ligne contient déjà des activités. Ajoute --remplacer pour l'écraser.")
    dst.execute("TRUNCATE " + ", ".join(TABLES))
    for t in TABLES:
        cols = ", ".join(columns(src, t))
        with src.cursor() as a, dst.cursor() as b:
            with a.copy(f"COPY {t} ({cols}) TO STDOUT") as out, b.copy(f"COPY {t} ({cols}) FROM STDIN") as into:
                for block in out:
                    into.write(block)
        n, m = (c.execute(f"SELECT count(*) FROM {t}").fetchone()[0] for c in (src, dst))
        if n != m:
            raise SystemExit(f"{t} : {n} lignes en local, {m} en ligne. Rien n'a été enregistré.")
        print(f"  {t:<18}{n} lignes")
    for t in ("api_calls", "sync_runs"):  # compteurs automatiques
        dst.execute(f"SELECT setval(pg_get_serial_sequence('{t}', 'id'), greatest((SELECT max(id) FROM {t}), 1))")
    dst.commit()


def main():
    p = argparse.ArgumentParser(description="Base locale -> base en ligne")
    p.add_argument("--remplacer", action="store_true", help="écrase le contenu de la base en ligne")
    args = p.parse_args()
    if DATABASE_URL:
        sys.exit("DATABASE_URL est déjà rempli dans .env : le site utilise déjà la base en ligne.")
    with connect() as c:
        ensure_schema(c)
        mo = c.execute("SELECT pg_database_size(current_database()) / 1e6 AS mo").fetchone()["mo"]
        params = c.info.get_parameters() | {"password": c.info.password}
    print(f"Taille de la base locale : {mo:.0f} Mo")
    if mo > LIMITE_MO:
        sys.exit(f"Plus de {LIMITE_MO} Mo : trop gros pour l'offre gratuite de Neon.")
    url = getpass.getpass("Colle l'adresse de la base en ligne (postgresql://…, rien ne s'affiche) : ").strip()
    with psycopg.connect(**params) as src, psycopg.connect(url) as dst:
        src.read_only = True
        copy_all(src, dst, args.remplacer)
    print("Terminé. La base en ligne est prête.")


if __name__ == "__main__":
    try:
        main()
    except psycopg.Error as e:
        sys.exit(f"Copie impossible, rien n'a été enregistré en ligne : {e}")
