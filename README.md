# Mes stats Strava

![Page d'accueil du site, avec des données fictives](docs/apercu.png)

*Capture réalisée avec des données fictives.*

Récupère toutes tes activités Strava dans une base PostgreSQL locale, puis les affiche sur un site
local plein de graphes : une vue d'ensemble, une page Vélo (vélo + vélo virtuel + gravel + VTT),
une page Course (course + trail), une page Natation, une page Rando (rando + marche), une page Ski (alpin, rando, fond,
snowboard, raquettes), une page Activités filtrable, un récap « Mon année » et une page détaillée par activité.

```
Strava API  ──►  sync.py  ──►  PostgreSQL (base "strava")  ──►  FastAPI + Chart.js  ──►  http://localhost:8000
```

---

## 1. Installation (une seule fois)

Il faut **Python 3.10 ou plus** et **PostgreSQL** (déjà installé chez toi).

Ouvre un terminal dans ce dossier (`site_strava`) puis :

```bat
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```

Copie `.env.example` en `.env` et mets au moins ton mot de passe PostgreSQL (`PGPASSWORD`).
Ajuste aussi `FC_MAX` et `FC_REPOS` (fréquence cardiaque max et au repos) pour que la charge
d'entraînement soit juste.

## 2. Créer l'application API sur Strava

1. Va sur **https://www.strava.com/settings/api** (connecté à ton compte).
2. Remplis le formulaire :
   - **Application Name** : ce que tu veux, par ex. `Stats perso Hugo`
   - **Category** : `Visualizer`
   - **Club** : laisser vide
   - **Website** : `http://localhost`
   - **Application Description** : `Site local de statistiques personnelles`
   - **Authorization Callback Domain** : `localhost` (important, sans `http://` ni port)
3. Accepte les conditions, valide, puis ajoute une image (Strava demande une icône, n'importe laquelle).
4. Sur la page de ton application, copie **Client ID** et **Client Secret** dans le `.env` :
   ```
   STRAVA_CLIENT_ID=123456
   STRAVA_CLIENT_SECRET=abcdef0123456789...
   ```

## 3. Créer la base

```bat
python init_db.py
```

Crée la base `strava` et toutes les tables (rejouable, ne supprime jamais rien).

## 4. Autoriser l'accès à ton compte

```bat
python auth_strava.py
```

Le navigateur s'ouvre sur Strava : clique sur **Autoriser** en laissant **toutes les cases cochées**
(activités privées et profil complet pour les zones cardio). Les jetons sont stockés en base et
rafraîchis automatiquement ensuite : à faire une seule fois.

## 5. Récupérer les activités

```bat
python sync.py
```

Ce que fait la synchro, dans l'ordre :

| Étape | Coût en appels API |
|---|---|
| Profil + zones cardio | 2 |
| Liste de toutes les activités | 1 appel pour 200 activités |
| Équipement (vélos, chaussures) | 1 par équipement |
| Ville et département de départ (geo.api.gouv.fr, OpenStreetMap à l'étranger) | 0 |
| Détail de chaque activité (tours, splits, segments, tracé précis) | 1 par activité |
| Streams de chaque activité (seconde par seconde : GPS, FC, puissance, altitude…) | 1 par activité |

**Quota Strava** : 100 appels par tranche de 15 min et 1000 par jour (remis à zéro à minuit UTC,
soit 1 h du matin en hiver). Le script lit le quota réel dans chaque réponse de Strava :

- quand la tranche de 15 min est pleine, il **attend tout seul** la tranche suivante ;
- quand le quota du jour est atteint, il **s'arrête proprement** et te dit combien il reste.
  Relance-le le lendemain, il reprend exactement là où il s'était arrêté.

Il faut 2 appels par activité, donc environ **490 activités complètes par jour**. Les activités sont
traitées de la plus récente à la plus ancienne : le site est utilisable dès le premier jour.

Options utiles :

```bat
python sync.py --attendre       :: ne s'arrête pas au quota du jour, attend minuit UTC et continue (laisser tourner la nuit)
python sync.py --complet        :: relit toute la liste (noms modifiés, activités supprimées) et retente les erreurs
python sync.py --sans-streams   :: plus rapide, mais sans zones cardio, courbe de puissance ni records calculés
```

Ensuite, pour récupérer tes nouvelles sorties, clique sur **Synchroniser** en haut du site (ou relance
`python sync.py`, ou double-clic sur `synchro.bat`) : quelques appels suffisent.

## 6. Lancer le site

```bat
python run_site.py
```

ou double-clic sur `lancer_site.bat`. Le site s'ouvre sur **http://localhost:8000**.
Il fonctionne hors ligne, sauf le fond des cartes (tuiles OpenStreetMap) et le relief de la vue 3D
(tuiles d'altitude Terrarium d'AWS, gratuites et sans clé), qui demandent internet.

---

## 7. Le mettre en ligne, pour toi seul (facultatif)

Le site tourne sur **Render** (gratuit) et la base sur **Neon** (PostgreSQL gratuit, 1 Go). Un mot de passe
est obligatoire en ligne : sans lui, le site refuse de démarrer.

1. **GitHub** : pousse ce dossier dans un dépôt. Le `.env` est ignoré, vérifie qu'il n'apparaît pas.
2. **Neon** : crée un projet (région Frankfurt) et copie l'adresse de connexion **directe** (option
   « Connection pooling » désactivée).
3. **Copie de la base** : `python envoyer_base.py`, puis colle l'adresse.
4. **Render** : New > Blueprint > ton dépôt. Render lit `render.yaml` et demande `DATABASE_URL`,
   `SITE_PASSWORD`, l'identifiant et le secret Strava, `FC_MAX` et `FC_REPOS`.
5. **En local** : mets la même adresse dans `DATABASE_URL` du `.env`, pour que les deux sites partagent la
   même base (sinon les jetons Strava et les données divergent).

Le site s'endort après 15 min sans visite : la première ouverture prend alors environ une minute. Sur
téléphone, « Ajouter à l'écran d'accueil » l'installe comme une application.

---

## Ce qu'il y a sur le site

Chaque page a un filtre **par année** (ou « Tout »).

**Vue d'ensemble** : totaux, équivalences (tour de la Terre, Everest, croissants brûlés…), part de
chaque sport, heures par semaine / mois / année empilées par sport, matrice année × mois,
**forme / fatigue / fraîcheur** (CTL, ATL, TSB), calendrier de l'année, carte jour × heure,
plus longue période sans aucun sport, séries, journée la plus chargée, jours multisports, carte de
toutes les traces, dernières activités.

**Pages Vélo / Course / Natation / Rando / Ski** (allure en min/100 m pour la natation) :
- chiffres clés + comparaison avec l'an dernier à la même date ;
- **régularité** : plus grande pause entre 2 sorties (avec les deux sorties), pause actuelle, plus
  longue série de jours et de semaines, écart moyen, meilleure semaine / mois / année / journée,
  nombre d'Eddington, histogramme des pauses, top 5 des pauses ;
- **records** : plus longue, plus gros D+, plus rapide, altitude max, FC max, vitesse max,
  puissance normalisée max, départ le plus matinal / tardif, plus chaude / froide, plus longue pause
  pendant une sortie… ;
- volume par mois (empilé par type), par semaine, D+, heures, répartition par type ;
- **comparaison des années** : distance cumulée jour par jour, bilan annuel, matrice km ;
- calendrier façon GitHub, jour de la semaine, heure de départ, distributions distance et durée ;
- performance : vitesse ou allure selon la distance, évolution, FC, **efficacité cardio**,
  allure selon le numéro du km (fatigue), cadence, vitesse ascensionnelle, altitude max ;
- **zones cardio** (total et par mois) ;
- vélo : **courbe de puissance** (record, année, année précédente) et records de puissance ;
- **meilleurs efforts** recalculés seconde par seconde (meilleur 5 km, 10 km, semi, 40 km, 100 km…),
  progression dans le temps, meilleures montées (D+ en 5 min, 10 min, 1 h…) ;
- kilomètres par vélo / paire de chaussures, segments les plus parcourus ;
- **heatmap** de toutes les traces, top 10, liste complète triable avec recherche.

**Page activité** (clic sur n'importe quelle sortie) :
- **vue 3D** : la trace posée sur le vrai relief (fond de carte drapé, sombre ou clair), couleur selon
  l'altitude, la vitesse / l'allure, la FC, la puissance ou la pente, relief exagérable, lecture animée
  de la sortie avec la position, l'altitude, la vitesse et la FC en direct, mode « suivre » et rotation
  auto. Sans relief disponible (home trainer, pas de réseau), la trace est affichée en « rideau » ;
- carte, zones cardio, altitude / vitesse / FC / puissance / cadence / pente, splits au km, tours,
  meilleurs temps de la sortie avec leur rang, courbe de puissance comparée à ton record, segments.

**Activités** (`/activites`) : toutes tes sorties, chargées 50 par 50 au fil du défilement, avec des
filtres combinables : période (ou raccourcis 2026, 12 derniers mois…), distance min / max, D+ min / max,
durée min / max, sports, type de sortie (compétition, sortie longue, séance, normale), dehors ou home
trainer, **équipement** (toutes les sorties faites avec telle paire de chaussures ou tel vélo), recherche
par nom, tri par colonne. Les totaux de la sélection (km, heures, D+) s'affichent en haut. Les filtres sont
dans l'adresse de la page : tu peux la mettre en favori. Un clic sur une barre de « Kilomètres par vélo /
paire » ouvre directement cette liste filtrée.

**Supprimer ou exclure une sortie** (boutons sur la page de l'activité, ou icônes 🚫 / 🗑 dans la liste) :
- *Exclure des classements* : la sortie reste dans les totaux, le volume et le calendrier, mais ne compte
  plus dans les records, tops, meilleurs efforts, courbe de puissance, vitesse ascensionnelle… (bug GPS).
- *Supprimer du site* : la sortie disparaît de toutes les pages. Elle reste marquée en base pour que la
  synchro ne la remette pas, et se restaure depuis la page Activités (« Supprimées du site »).
- Rien n'est jamais modifié sur ton compte Strava.

**Mon année** (`/annee`) : un récap à faire défiler façon Wrapped, année par année : heures, km et D+
qui défilent, comparaison avec l'année d'avant, sport de l'année, plus gros mois, séries et pauses,
sorties marquantes, habitudes, carte de toutes les traces qui se dessinent dans l'ordre chronologique.

Chaque page a un bandeau avec tes propres traces en fond et un sommaire collant pour sauter d'une
section à l'autre.

---

## Personnaliser

- **Regroupement des sports** : `SPORT_GROUPS` dans `config.py` (par ex. sortir le vélo électrique de
  la page vélo, ou mettre les raquettes avec la rando). Pris en compte au prochain lancement du site.
- **FC max / repos** modifiées dans `.env` : `python recalculer.py` (aucun appel à Strava).

## Organisation du code

```
site_strava/
├── .env.example        modèle de configuration (à copier en .env)
├── requirements.txt
├── config.py           lecture du .env, regroupement des sports
├── db.py               connexion PostgreSQL
├── init_db.py          étape 1 : création de la base
├── auth_strava.py      étape 2 : autorisation OAuth
├── sync.py             étape 3 : synchro Strava -> base
├── envoyer_base.py     copie de la base locale vers la base en ligne
├── render.yaml         configuration de l'hébergement
├── recalculer.py       recalcul des données dérivées sans Strava (et du rangement par page)
├── run_site.py         étape 4 : lance le site
├── synchro.bat / lancer_site.bat   raccourcis double-clic
├── sql/schema.sql      toutes les tables
├── strava/
│   ├── lieux.py        ville et département de départ
│   ├── client.py       appels API + gestion du quota + jetons
│   └── derive.py       zones cardio, courbe de puissance, meilleurs efforts, montées, TRIMP
└── app/
    ├── main.py         routes FastAPI (pages + API JSON)
    ├── auth.py         connexion par mot de passe
    ├── stats.py        tous les calculs statistiques
    ├── syncer.py       lance sync.py depuis le bouton « Synchroniser »
    ├── templates/      pages HTML
    └── static/
        ├── js/app.js       fonctions communes (formats, graphes, tableaux, carte, bandeau)
        ├── js/view3d.js    vue 3D d'une activité (Three.js)
        ├── js/wrap.js      page « Mon année »
        ├── js/list.js      page Activités filtrable
        └── vendor/         Chart.js, Leaflet et Three.js en local
```

## Tables principales

`activities` (une ligne par sortie, avec le JSON brut de Strava et les marqueurs `hidden` / `excluded`), `streams` (tableaux seconde par
seconde), `laps`, `splits`, `best_efforts`, `segment_efforts`, `gear`, `hr_zones`, et les tables
calculées `hr_zone_time`, `power_curve`, `distance_efforts`, `climb_efforts`. Les tables
`api_calls` et `sync_runs` gardent l'historique des appels et des synchros.

Exemple de requête SQL directe :

```sql
SELECT EXTRACT(YEAR FROM start_date_local) AS annee, sport_group,
       round(sum(distance)/1000) AS km, count(*) AS sorties
FROM activities GROUP BY 1, 2 ORDER BY 1, 2;
```

## En cas de souci

- *Connexion à PostgreSQL impossible* : vérifie `PGPASSWORD` / `PGPORT` dans `.env` et que le service
  PostgreSQL tourne.
- *Le navigateur affiche une erreur Strava « redirect_uri invalid »* : le champ « Authorization Callback
  Domain » de ton appli Strava doit être exactement `localhost`.
- *Rafraîchissement du jeton refusé* : relance `python auth_strava.py`.
- *Une activité en erreur* : `python sync.py --complet` la retente.
