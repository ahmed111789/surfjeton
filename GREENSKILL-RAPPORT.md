# GreenSkill — rapport d'analyse de SurfJeton

Skill : [`.claude/skills/greenskill-analyser`](.claude/skills/greenskill-analyser/SKILL.md)
(déclenchement : « réduire la consommation », « alléger », « optimiser la mémoire », ou `/greenskill-analyser`).

Analyseur : `node .claude/skills/greenskill-analyser/scripts/scan.mjs . --min=warn` (aucune dépendance, 24 règles).

## Résultat du scanner

| | Élevés 🔴 | Moyens 🟠 | Mineurs 🔵 | Exceptions justifiées |
|---|---|---|---|---|
| Avant | 6 | 3 | 7 | 0 |
| Après | 0 | 0 | 7 | 7 |

## Corrections et mesures

Mesures reproductibles avec PGlite (même moteur que la base de démonstration), moyenne de plusieurs passages.

| Constat | Fichier | Avant | Après | Gain | Correction |
|---|---|---|---|---|---|
| G05 migrations instruction par instruction | `lib/db.js` | 19 allers-retours | 1 aller-retour | −95 % d'appels (sur Neon : 19 requêtes HTTP → 1 transaction) | `batch()` : tout le schéma envoyé d'un coup (`exec` PGlite, `sql.transaction` Neon) |
| G05 données de démo ligne par ligne | `scripts/seed.js` | 280 requêtes, 121 ms | 5 requêtes, 19 ms | −98 % de requêtes, ×6 plus rapide | `INSERT` multi-lignes par paquets de 60 |
| G09 « j'aime » comptés par sous-requêtes | `routes/clips.js` | 1,8 ms / requête du fil (2 000 clips, 30 000 j'aime) | 0,4–0,6 ms | ×3 à ×4 moins de CPU base | un seul `LEFT JOIN LATERAL` qui calcule le compte et « aimé par moi » |
| G05 envoi des sessions hors ligne une par une | `public/js/app.js` | N × latence réseau | 1 × latence réseau | 5 sessions en attente : ~5 RTT → ~1 RTT (estimé) | `Promise.allSettled`, même gestion des refus (422 abandonnée, le reste gardé) |
| H02 vidéo de la caméra préchargée | `surftok.html` | `preload` par défaut | `preload="none"` | aucun tampon vidéo tant que la caméra n'est pas ouverte | attribut ajouté |

Parcours vérifiés après correction : SurfTok (connexion, publication, fil), noter une session,
carte + calques, Data Detective — aucune erreur console, tas JS entre 2,6 et 3,5 Mo.

## Exceptions justifiées (laissées volontairement)

| Règle | Fichier | Raison |
|---|---|---|
| G05 | `lib/blobdb.js` (×3) | rejeu des journaux des autres instances dans l'ordre d'écriture (les téléchargements, eux, sont parallèles) ; nouvelle tentative d'un envoi échoué |
| G05 | `lib/db.js` | repli pour un pilote sans envoi groupé, jamais utilisé par les pilotes actuels |
| G05 | `scripts/seed.js` | 5 paquets au total, en série pour ne pas saturer la connexion |
| G10 | `public/js/surftok.js` | une recherche par clic sur le bouton son, pas dans une boucle |
| G09 | `routes/account.js` | profil d'une seule ligne : chaque sous-requête ne s'exécute qu'une fois |

## Constats mineurs laissés tels quels

- G08 (liste triée sans `LIMIT`) : `lib/detective.js`, `routes/friends.js`, `routes/stats.js` — listes bornées par construction
  (un appareil, une liste d'amis, 25 mois de statistiques) ; `routes/surfrider/export.js` — l'export CSV doit être complet.
- G14 (écouteur jamais retiré) : `public/js/app.js`, `public/js/theme.js` — fonctions appelées une seule fois au chargement.

## Sobriété déjà en place (avant GreenSkill)

Voir la page « Optimisations » du site : une seule balise `<video>` partagée pour tout le fil SurfTok,
carte en SVG sans tuiles, carte de chaleur 48×38 agrandie par le GPU, particules de vent en `Float32Array`,
pause des animations quand la page est cachée, modules chargés à la demande. Mémoire mesurée de l'onglet :
52 Mo (accueil) à 84 Mo (SurfTok en lecture).
