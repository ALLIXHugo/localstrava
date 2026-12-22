-- =====================================================================
--  Schéma de la base Strava
--  Rejouable sans risque : tout est en IF NOT EXISTS, aucune donnée effacée.
-- =====================================================================

-- Athlète connecté
CREATE TABLE IF NOT EXISTS athlete (
    id           BIGINT PRIMARY KEY,
    firstname    TEXT,
    lastname     TEXT,
    city         TEXT,
    country      TEXT,
    sex          TEXT,
    weight       REAL,
    ftp          INT,
    profile_url  TEXT,
    raw          JSONB,
    updated_at   TIMESTAMPTZ DEFAULT now()
);

-- Jetons OAuth (rafraîchis automatiquement par la synchro)
CREATE TABLE IF NOT EXISTS strava_token (
    athlete_id    BIGINT PRIMARY KEY,
    access_token  TEXT NOT NULL,
    refresh_token TEXT NOT NULL,
    expires_at    BIGINT NOT NULL,
    scope         TEXT,
    updated_at    TIMESTAMPTZ DEFAULT now()
);

-- Zones cardio définies dans Strava
CREATE TABLE IF NOT EXISTS hr_zones (
    zone     SMALLINT PRIMARY KEY,
    min_bpm  INT NOT NULL,
    max_bpm  INT            -- NULL = pas de borne haute
);

-- Équipement (vélos, chaussures)
CREATE TABLE IF NOT EXISTS gear (
    id           TEXT PRIMARY KEY,
    name         TEXT,
    brand_name   TEXT,
    model_name   TEXT,
    gear_type    TEXT,      -- 'bike' ou 'shoe'
    distance     REAL,      -- mètres, total Strava
    retired      BOOLEAN,
    primary_gear BOOLEAN,
    raw          JSONB,
    updated_at   TIMESTAMPTZ DEFAULT now()
);

-- Activités
CREATE TABLE IF NOT EXISTS activities (
    id                     BIGINT PRIMARY KEY,
    athlete_id             BIGINT,
    name                   TEXT,
    description            TEXT,
    sport_type             TEXT,
    type                   TEXT,
    sport_group            TEXT,          -- velo / course / natation / rando / ski / autre
    workout_type           INT,
    start_date             TIMESTAMPTZ,
    start_date_local       TIMESTAMP,
    timezone               TEXT,
    distance               REAL,          -- m
    moving_time            INT,           -- s
    elapsed_time           INT,           -- s
    total_elevation_gain   REAL,          -- m
    elev_high              REAL,
    elev_low               REAL,
    average_speed          REAL,          -- m/s
    max_speed              REAL,          -- m/s
    has_heartrate          BOOLEAN,
    average_heartrate      REAL,
    max_heartrate          REAL,
    average_watts          REAL,
    max_watts              INT,
    weighted_average_watts INT,
    kilojoules             REAL,
    device_watts           BOOLEAN,
    average_cadence        REAL,
    average_temp           REAL,
    calories               REAL,
    suffer_score           REAL,
    kudos_count            INT,
    comment_count          INT,
    achievement_count      INT,
    pr_count               INT,
    athlete_count          INT,
    photo_count            INT,
    trainer                BOOLEAN,
    commute                BOOLEAN,
    manual                 BOOLEAN,
    private                BOOLEAN,
    visibility             TEXT,
    gear_id                TEXT,
    device_name            TEXT,
    start_lat              DOUBLE PRECISION,
    start_lng              DOUBLE PRECISION,
    end_lat                DOUBLE PRECISION,
    end_lng                DOUBLE PRECISION,
    summary_polyline       TEXT,
    polyline               TEXT,          -- tracé détaillé (après détail)
    training_load          REAL,          -- calculé (Relative Effort ou TRIMP)
    raw_summary            JSONB,
    raw_detail             JSONB,
    detail_status          TEXT NOT NULL DEFAULT 'todo',   -- todo / ok / error
    detail_fetched_at      TIMESTAMPTZ,
    streams_status         TEXT NOT NULL DEFAULT 'todo',   -- todo / ok / none / error
    streams_fetched_at     TIMESTAMPTZ,
    derived_at             TIMESTAMPTZ,
    created_at             TIMESTAMPTZ DEFAULT now(),
    updated_at             TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_act_group_date ON activities (sport_group, start_date_local);
CREATE INDEX IF NOT EXISTS idx_act_date ON activities (start_date_local);
CREATE INDEX IF NOT EXISTS idx_act_detail ON activities (detail_status);
CREATE INDEX IF NOT EXISTS idx_act_streams ON activities (streams_status);

-- Tours (laps)
CREATE TABLE IF NOT EXISTS laps (
    activity_id          BIGINT REFERENCES activities(id) ON DELETE CASCADE,
    lap_index            INT,
    name                 TEXT,
    elapsed_time         INT,
    moving_time          INT,
    distance             REAL,
    total_elevation_gain REAL,
    average_speed        REAL,
    max_speed            REAL,
    average_heartrate    REAL,
    max_heartrate        REAL,
    average_watts        REAL,
    average_cadence      REAL,
    PRIMARY KEY (activity_id, lap_index)
);

-- Splits au kilomètre
CREATE TABLE IF NOT EXISTS splits (
    activity_id                  BIGINT REFERENCES activities(id) ON DELETE CASCADE,
    split                        INT,
    distance                     REAL,
    elapsed_time                 INT,
    moving_time                  INT,
    elevation_difference         REAL,
    average_speed                REAL,
    average_grade_adjusted_speed REAL,
    average_heartrate            REAL,
    PRIMARY KEY (activity_id, split)
);

-- Meilleurs efforts calculés par Strava (course : 400 m, 1 km, 5 km, ...)
CREATE TABLE IF NOT EXISTS best_efforts (
    activity_id       BIGINT REFERENCES activities(id) ON DELETE CASCADE,
    name              TEXT,
    distance          REAL,
    elapsed_time      INT,
    moving_time       INT,
    start_date_local  TIMESTAMP,
    pr_rank           INT,
    PRIMARY KEY (activity_id, name)
);

-- Segments
CREATE TABLE IF NOT EXISTS segment_efforts (
    id                BIGINT PRIMARY KEY,
    activity_id       BIGINT REFERENCES activities(id) ON DELETE CASCADE,
    segment_id        BIGINT,
    segment_name      TEXT,
    elapsed_time      INT,
    moving_time       INT,
    distance          REAL,
    average_grade     REAL,
    climb_category    INT,
    average_watts     REAL,
    average_heartrate REAL,
    kom_rank          INT,
    pr_rank           INT,
    start_date_local  TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_seg_activity ON segment_efforts (activity_id);
CREATE INDEX IF NOT EXISTS idx_seg_segment ON segment_efforts (segment_id);

-- Flux seconde par seconde (un tableau par mesure)
CREATE TABLE IF NOT EXISTS streams (
    activity_id      BIGINT PRIMARY KEY REFERENCES activities(id) ON DELETE CASCADE,
    time             INT[],
    distance         REAL[],
    lat              DOUBLE PRECISION[],
    lng              DOUBLE PRECISION[],
    altitude         REAL[],
    heartrate        INT[],
    cadence          INT[],
    watts            INT[],
    velocity_smooth  REAL[],
    grade_smooth     REAL[],
    temp             INT[],
    moving           BOOLEAN[]
);

-- ---------- Données calculées à partir des streams ----------

-- Temps passé dans chaque zone cardio
CREATE TABLE IF NOT EXISTS hr_zone_time (
    activity_id  BIGINT REFERENCES activities(id) ON DELETE CASCADE,
    zone         SMALLINT,
    seconds      INT,
    PRIMARY KEY (activity_id, zone)
);

-- Courbe de puissance : meilleure moyenne sur chaque durée
CREATE TABLE IF NOT EXISTS power_curve (
    activity_id  BIGINT REFERENCES activities(id) ON DELETE CASCADE,
    duration_s   INT,
    watts        REAL,
    PRIMARY KEY (activity_id, duration_s)
);

-- Temps le plus court pour parcourir une distance donnée
CREATE TABLE IF NOT EXISTS distance_efforts (
    activity_id  BIGINT REFERENCES activities(id) ON DELETE CASCADE,
    distance_m   INT,
    seconds      INT,
    PRIMARY KEY (activity_id, distance_m)
);

-- Meilleur dénivelé positif cumulé sur une durée (montées)
CREATE TABLE IF NOT EXISTS climb_efforts (
    activity_id  BIGINT REFERENCES activities(id) ON DELETE CASCADE,
    duration_s   INT,
    gain_m       REAL,
    PRIMARY KEY (activity_id, duration_s)
);

-- ---------- Suivi de la synchro ----------
CREATE TABLE IF NOT EXISTS api_calls (
    id          BIGSERIAL PRIMARY KEY,
    called_at   TIMESTAMPTZ DEFAULT now(),
    endpoint    TEXT,
    status      INT,
    usage_15    INT,
    usage_day   INT,
    limit_15    INT,
    limit_day   INT
);

CREATE TABLE IF NOT EXISTS sync_runs (
    id              BIGSERIAL PRIMARY KEY,
    started_at      TIMESTAMPTZ DEFAULT now(),
    finished_at     TIMESTAMPTZ,
    new_activities  INT DEFAULT 0,
    details         INT DEFAULT 0,
    streams         INT DEFAULT 0,
    message         TEXT
);

-- ---------- Ajouts (rejoués automatiquement au lancement du site) ----------
-- hidden   : sortie supprimée du site (reste en base pour que la synchro ne la remette pas)
-- excluded : sortie gardée mais exclue des records et classements (ex. bug GPS)
ALTER TABLE activities ADD COLUMN IF NOT EXISTS hidden   BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE activities ADD COLUMN IF NOT EXISTS excluded BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_act_gear ON activities (gear_id);
-- ville et departement de depart (located : deja cherche, meme si rien n'a ete trouve)
ALTER TABLE activities ADD COLUMN IF NOT EXISTS city       TEXT;
ALTER TABLE activities ADD COLUMN IF NOT EXISTS department TEXT;
ALTER TABLE activities ADD COLUMN IF NOT EXISTS located    BOOLEAN NOT NULL DEFAULT false;
