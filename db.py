"""Connexion PostgreSQL (psycopg 3)."""
import select
import time
from contextlib import contextmanager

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


_idle = []        # connexions prêtes à resservir : (dernière utilisation, connexion)
MAX_IDLE_S = 200  # une base en ligne gratuite s'endort après 5 min : on ne garde rien au-delà


@contextmanager
def pooled():
    """Connexion réutilisée d'une requête à l'autre (en ouvrir une en ligne est lent)."""
    conn = None
    while _idle and conn is None:
        try:
            used, c = _idle.pop()
        except IndexError:  # prise entre-temps par une autre requête
            break
        # données en attente sur une connexion au repos = le serveur l'a fermée
        if c.closed or time.monotonic() - used > MAX_IDLE_S or select.select([c.fileno()], [], [], 0)[0]:
            c.close()
        else:
            conn = c
    conn = conn or connect(autocommit=True)
    try:
        yield conn
    except BaseException:
        conn.close()
        raise
    if len(_idle) < 4:
        _idle.append((time.monotonic(), conn))
    else:
        conn.close()


def ensure_schema(conn):
    """Rejoue schema.sql (sans risque : tout est en IF NOT EXISTS) pour ajouter
    les nouvelles colonnes / tables après une mise à jour du code."""
    conn.execute((BASE_DIR / "sql" / "schema.sql").read_text(encoding="utf-8"))
    conn.commit()
