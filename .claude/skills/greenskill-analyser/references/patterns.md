# Catalogue des motifs GreenSkill

Chaque règle : ce qui est détecté, pourquoi ça consomme, la correction type, les faux positifs connus.
Niveaux : élevé, moyen ou mineur.

## JavaScript / SQL (G)

| Règle | Niveau | Ressource | Détecté | Pourquoi | Correction | Faux positifs |
|---|---|---|---|---|---|---|
| G01 | élevé | mémoire + CPU | `setInterval` sans `clearInterval` dans le fichier | le minuteur tourne même onglet caché et retient ses fermetures | garder l'identifiant, `clearInterval` au démontage / `visibilitychange` | minuteur volontairement permanent côté serveur |
| G02 | moyen | mémoire | `URL.createObjectURL` sans `revokeObjectURL` | le Blob reste en mémoire jusqu'à la fermeture de la page | `revokeObjectURL` dès que l'image/vidéo est chargée ou remplacée | URL révoquée dans un autre fichier |
| G03 | élevé | CPU + batterie | fonction qui se replanifie avec `requestAnimationFrame` sans `cancelAnimationFrame` ni test `document.hidden` | 60 calculs/s même quand rien ne bouge | arrêter quand la page est cachée ou l'élément hors écran (IntersectionObserver) | rAF ponctuel (une seule image) : non signalé |
| G04 | moyen | mémoire (GC) | `new`, `[]`, `{}` dans une boucle d'animation | une allocation par image ⇒ pauses du ramasse-miettes | pré-allouer (`Float32Array`) et réutiliser | objets très petits hors chemin chaud |
| G05 | élevé | E/S + latence | `await` dans une boucle `for`/`while` | N allers-retours en série (N+1) | requête groupée (`ANY($1)`, `INSERT` multi-lignes) ou `Promise.all(Settled)` | ordre obligatoire (journal), script lancé une fois |
| G06 | élevé | E/S bloquante | `readFileSync`/`writeFileSync` côté serveur hors scripts | bloque toutes les requêtes du processus | version `fs/promises`, ou lecture unique au démarrage | lecture au chargement du module |
| G07 | moyen | E/S + mémoire | `SELECT *` | colonnes inutiles transférées et désérialisées | lister les colonnes utiles | tables de 2 à 3 colonnes |
| G08 | mineur | E/S + mémoire | `ORDER BY` sans `LIMIT` | toute la table triée et renvoyée | paginer / limiter | listes bornées par construction |
| G09 | moyen | CPU base | sous-requête corrélée (`alias.colonne`) dans le `SELECT` | exécutée une fois par ligne retournée | `LEFT JOIN` sur un agrégat ou `LEFT JOIN LATERAL` unique | requête d'une seule ligne |
| G10 | moyen | CPU | `querySelector(All)` dans une boucle | parcours du DOM à chaque tour | chercher une fois avant / délégation d'événements | appel dans un gestionnaire de clic |
| G11 | élevé | CPU (mise en page) | `offsetWidth`, `getBoundingClientRect`… dans une boucle | mise en page forcée à chaque lecture | lire toutes les mesures puis écrire | boucle sans écriture DOM |
| G12 | moyen | CPU | `innerHTML +=` dans une boucle | le DOM est reconstruit à chaque tour | construire une chaîne / `DocumentFragment` puis insérer une fois | aucun |
| G13 | mineur | CPU | `console.log` dans le code navigateur | formatage et rétention d'objets dans la console | supprimer ou garder derrière un drapeau | outils de débogage |
| G14 | mineur | mémoire | écouteur `window`/`document` ajouté dans une fonction, jamais retiré | fuite si la fonction est rappelée | `removeEventListener` ou `{ once: true }` / `AbortController` | fonction appelée une seule fois |
| G15 | moyen | mémoire GPU | canvas créé sans être libéré | la texture reste allouée | `width = height = 0` à la fin | canvas permanent |
| G16 | mineur | CPU | `JSON.parse(JSON.stringify(...))` | copie complète à chaque appel | `structuredClone` ou copie ciblée | petits objets |
| G17 | moyen | E/S + latence | plusieurs `await` d'appels réseau/requêtes indépendants à la suite | les latences s'additionnent | `Promise.all` | le 2ᵉ appel dépend du 1ᵉʳ |

## HTML (H)

| Règle | Niveau | Détecté | Correction |
|---|---|---|---|
| H01 | moyen | `<img>` sans `loading="lazy"` ni `width/height` | `loading="lazy"`, dimensions pour éviter le recalcul de mise en page |
| H02 | élevé | `<video>` sans `preload="none"` (ou `auto`) | `preload="none"` + affiche (`poster`) ; charger au moment de lire |
| H03 | moyen | ressource depuis un domaine externe | auto-héberger (moins de connexions, pas de tiers) |
| H04 | moyen | `<script>` bloquant dans `<head>` | `type="module"` ou `defer` (sauf mini-script anti-flash de thème) |

## CSS (C)

| Règle | Niveau | Détecté | Correction |
|---|---|---|---|
| C01 | moyen | animation de `width`, `height`, `top`, `left`, `margin`… | animer `transform` / `opacity` (composition GPU, pas de mise en page) |
| C02 | mineur | animation infinie sans `prefers-reduced-motion` | désactiver l'animation dans `@media (prefers-reduced-motion: reduce)` |

## Médias (M)

| Règle | Niveau | Détecté | Correction |
|---|---|---|---|
| M01 | moyen | image > 300 Ko ou vidéo > 5 Mo | recompresser (WebP/AVIF, H.264 CRF), redimensionner à la taille affichée |

## Exceptions justifiées

Quand un constat est voulu, l'écrire dans le code plutôt que de l'ignorer en silence :

```js
// greenskill-ignore G05 : rejeu du journal, l'ordre des écritures doit être conservé.
for (const [text, params] of pending) await db.query(text, params);
```

```sql
-- greenskill-ignore G09 : requête d'une seule ligne, chaque sous-requête s'exécute une fois.
```

Le commentaire doit être sur la ligne signalée ou juste au-dessus, et donner la raison.
