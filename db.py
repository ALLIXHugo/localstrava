"""Connexion PostgreSQL (psycopg 3)."""
import psycopg
from psycopg.rows import dict_row

from config import BASE_DIR, DATABASE_URL, PG


def connect(dbname=None, autocommit=False):
    if DATABASE_URL and not dbname:
        return psycopg.connect(DATABASE_URL, autocommit=autocommit, row_factory=dict_row)
    params = dict(PG)
    if dbname:
        params["dbname"] = dbname
    return psycopg.connect(**params, autocommit=autocommit, row_factory=dict_row)


def ensure_schema(conn):
    """Rejoue schema.sql (sans risque : tout est en IF NOT EXISTS) pour ajouter
    les nouvelles colonnes / tables après une mise à jour du code."""
    conn.execute((BASE_DIR / "sql" / "schema.sql").read_text(encoding="utf-8"))
    conn.commit()
