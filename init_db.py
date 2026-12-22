"""Étape 1 : crée la base PostgreSQL (si besoin) et ses tables.

    python init_db.py

Rejouable : ne supprime jamais de données.
"""
import sys

import psycopg

from config import BASE_DIR, DATABASE_URL, PG
from db import connect


def create_database():
    """Crée la base PGDATABASE en se connectant à la base système 'postgres'."""
    with connect(dbname="postgres", autocommit=True) as conn:
        exists = conn.execute(
            "SELECT 1 FROM pg_database WHERE datname = %s", (PG["dbname"],)
        ).fetchone()
        if exists:
            print(f"La base « {PG['dbname']} » existe déjà.")
        else:
            conn.execute(f'CREATE DATABASE "{PG["dbname"]}" ENCODING \'UTF8\'')
            print(f"Base « {PG['dbname']} » créée.")


def create_tables():
    sql = (BASE_DIR / "sql" / "schema.sql").read_text(encoding="utf-8")
    with connect() as conn:
        conn.execute(sql)
        conn.commit()
    print("Tables créées / vérifiées.")


if __name__ == "__main__":
    try:
        if not DATABASE_URL:  # une base en ligne existe déjà
            create_database()
        create_tables()
    except psycopg.OperationalError as e:
        print("Connexion à PostgreSQL impossible. Vérifie PGHOST, PGPORT, PGUSER "
              "et PGPASSWORD dans le fichier .env.\n", e)
        sys.exit(1)
    print("C'est bon. Étape suivante : python auth_strava.py")
