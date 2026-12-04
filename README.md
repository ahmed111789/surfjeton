# SurfJeton

Carnet de sessions de surf pour la Nuit de l'Info 2026, sujet « Suivre l'activité des surfeurs et l'exposition à leur milieu » (Surfrider Foundation Europe).

Le surfeur note sa session en quelques secondes (spot, horaires, fréquentation, produits utilisés, pollution visible). Surfrider consulte les données agrégées et les exporte en CSV.

## Pages

| URL | Contenu |
| --- | --- |
| `/` | Accueil |
| `/spots` | Carte des spots, fiche publique (note, pollution, symptômes, délai de retour à la normale), favoris |
| `/surftok` | Fil vertical de clips, caméra, j'aime, partage, signalement |
| `/compte` | Compte (pseudo + mot de passe), surfriends, mes clips |
| `/optimisations` | Techniques et mesures mémoire (défi « Prends tes ailes ! ») |
| `/log` | Noter une session (fonctionne hors ligne) |
| `/sessions` | Carnet personnel, export JSON, suppression |
| `/surfrider` | Tableau de bord Surfrider (mot de passe) |
| `/statistiques` | Mesure d'audience publique, sans cookie |
| `/mentions-legales`, `/confidentialite` | Pages légales |

## Stack

- HTML, CSS et JavaScript sans framework, installable en PWA.
- Une seule fonction Node.js (`api/router.js`, région Paris) qui sert toutes les routes de `routes/`.
- PostgreSQL : Neon si `DATABASE_URL` est défini ; sinon PGlite (PostgreSQL embarqué) dont la sauvegarde est chiffrée en AES-256-GCM dans Vercel Blob (Paris). En local : PGlite en mémoire.
- Aucune ressource externe : police, images et scripts sont servis par le site (CSP `default-src 'self'`).

## Mémoire (défi « Prends tes ailes ! »)

Toutes les pages restent sous 100 Mo (onglet entier). Mesures et astuces : [REDBULL-MEMOIRE.md](REDBULL-MEMOIRE.md).

## Le Line-up (défi « All in sur l'expérience utilisateur »)

Blackjack des vagues : les vagues d'une série, générées à partir de la houle réelle du spot, arrivent une à une ;
on prend celle-ci ou on attend la suivante. L'adversaire (le local) et le coach utilisent un réseau de neurones
6 → 8 → 1 de 622 octets, écrit sans bibliothèque.

```bash
node scripts/train-lineup.mjs   # entraîne le réseau (< 1 s) et écrit public/js/lineup-model.js
node scripts/bench-lineup.mjs   # compare le réseau à des stratégies simples sur 20 000 séries
```

## GreenSkill (analyse de sobriété)

Skill dans `.claude/skills/greenskill-analyser` : se déclenche quand on demande de réduire la consommation
ou via `/greenskill-analyser`. L'analyseur tourne aussi seul :

```bash
node .claude/skills/greenskill-analyser/scripts/scan.mjs . --min=warn
```

Résultats et mesures avant/après : [GREENSKILL-RAPPORT.md](GREENSKILL-RAPPORT.md).

## Lancer en local (jury)

Le plus simple : le site est en ligne sur **https://surfjeton.vercel.app**.

Pour le lancer sur votre machine, il suffit de **Node.js 22** (Windows, macOS ou Linux) :

```bash
npm install
npm start          # puis ouvrir http://localhost:3000
```

- **Aucune base de données à installer** : SurfJeton embarque PostgreSQL (PGlite). La base est créée
  automatiquement dans le dossier `.data/` et **conservée entre deux lancements**.
- **Données de démonstration** (fictives) ajoutées automatiquement au premier lancement, pour que les
  spots, alertes et statistiques soient déjà remplis.
- Repartir de zéro : `npm run reset` puis `npm start`.
- Espace Surfrider en local : mot de passe `surfrider`.
- Sans connexion internet, la météo passe en valeurs simulées ; tout le reste fonctionne.

Autres commandes : `npm run bench` (résultats du réseau du Line-up), `npm run train` (le réentraîner),
`npm run greenskill` (analyse de sobriété).

Pour remplir une base de production avec les mêmes données fictives : `DATABASE_URL=... node scripts/seed.js`.

## Variables d'environnement (production)

| Variable | Rôle |
| --- | --- |
| `DATABASE_URL` | Chaîne de connexion Postgres |
| `SURFRIDER_PASSWORD` | Mot de passe de l'espace Surfrider |
| `SESSION_SECRET` | Clé de signature des cookies de connexion |
| `BLOB_READ_WRITE_TOKEN` | Stockage des clips et de la sauvegarde chiffrée de la base (Vercel Blob) |
| `DEMO_SEED` | `1` pour charger les données de démonstration fictives dans une base vide |
