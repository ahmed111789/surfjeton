# Le Line-up : une IA en 622 octets

Le Line-up est le jeu casino de SurfJeton (https://surfjeton.vercel.app/casino) : un blackjack de vagues.
Les vagues d'une série arrivent une à une ; le joueur prend celle-ci ou attend une plus grosse,
au risque que la série se termine avant (l'équivalent de « dépasser 21 »).

L'adversaire (le local) et le coach reposent sur un **réseau de neurones de 65 poids, soit 622 octets**,
écrit et entraîné par l'équipe Buffet Warriors, sans bibliothèque d'IA ni service extérieur.

Ce document explique comment le réseau est construit, comment nous l'avons mesuré et ce qu'il donne.
Toutes les mesures se reproduisent avec deux commandes (voir la fin du document).

---

## 1. Ce que fait le réseau

Après chaque vague, il répond à une seule question :
**« Quelle est la probabilité qu'une vague plus grosse que celle-ci arrive encore dans la série ? »**

| Entrée | Signification |
|---|---|
| `hs / 3` | Hauteur de la houle du jour au spot (Open-Meteo), en mètres |
| `période / 16` | Période de la houle, en secondes (plus elle est longue, plus les séries sont marquées) |
| `rang / 6` | Position de la vague dans la série (1ʳᵉ, 2ᵉ, …) |
| `vague / hs` | Taille de la vague actuelle, rapportée à la houle |
| `max / hs` | Plus grosse vague déjà passée |
| `précédente / hs` | Vague juste avant |

Architecture : **6 entrées → 8 neurones cachés (tanh) → 1 sortie (sigmoïde)**.
Nombre de poids : 6 × 8 + 8 (biais) + 8 + 1 (biais) = **65**.

La sortie sert trois fois dans le jeu :

- **le coach IA** (tuyau à 2 jetons) affiche la probabilité exacte ;
- **le local** joue en attendant tant que la probabilité dépasse 50 % ;
- **le bluff** : quand il parle, le local dit l'inverse de ce que pense son réseau une fois sur trois.

## 2. Les données d'entraînement

Open-Meteo fournit la houle moyenne heure par heure (hauteur significative, période), pas chaque vague.
Les séries sont donc **simulées à partir de la houle réelle** avec deux modèles classiques d'océanographie :

- **loi de Rayleigh** pour la hauteur de chaque vague autour de la houle moyenne ;
- **effet de groupe** : une enveloppe qui fait monter puis redescendre les vagues d'une série,
  plus marquée quand la période est longue.

Une série compte 5 à 7 vagues ; le joueur ne connaît pas sa longueur.

Pour l'entraînement (`scripts/train-lineup.mjs`) :

- houle tirée entre 0,4 et 3 m, période entre 6 et 18 s ;
- **60 006 vagues** d'entraînement, **15 001 vagues de test** générées à part ;
- étiquette : 1 si une vague plus grosse arrive ensuite dans la série, 0 sinon ;
- descente de gradient stochastique, entropie croisée, 25 passages, taux d'apprentissage décroissant ;
- poids arrondis à 3 décimales puis écrits dans `public/js/lineup-model.js`.

Durée d'entraînement : **moins d'1 seconde** sur un ordinateur portable.

## 3. Comment nous mesurons (`scripts/bench-lineup.mjs`)

1. On génère **20 000 nouvelles séries** avec une graine aléatoire différente de l'entraînement :
   le réseau ne les a jamais vues.
2. On fait jouer chaque stratégie sur exactement les mêmes séries.
3. Pour chaque stratégie, on mesure :
   - **la vague surfée**, rapportée à la houle du jour (1,00 = une vague de la taille de la houle) ;
   - **le taux de plus grosse vague** : combien de fois elle a pris la plus grosse de la série ;
   - **le taux de série ratée** : combien de fois elle a attendu jusqu'au bout sans rien prendre.
4. On mesure aussi la précision du réseau, le temps d'une prédiction (moyenne sur 1 million d'appels)
   et la taille des fichiers.

Stratégies comparées :

| Stratégie | Règle |
|---|---|
| Prendre la première vague | prudence maximale |
| Au hasard | une vague au hasard dans la série |
| Toujours la 3ᵉ vague | règle « de comptoir » |
| Attendre une vague plus grosse que la houle | la meilleure règle simple que nous ayons trouvée |
| **Réseau de neurones** | attend tant que la probabilité dépasse 50 % |
| Joueur parfait | connaît toute la série à l'avance (plafond théorique) |

## 4. Résultats

Mesurés le 4 décembre 2026 sur 20 000 séries jamais vues.

| Stratégie | Vague surfée (× houle) | A pris la plus grosse | Série ratée |
|---|---:|---:|---:|
| Prendre la première vague | 0,55 | 10,4 % | 0 % |
| Au hasard | 0,67 | 19,3 % | 0 % |
| Toujours la 3ᵉ vague | 0,71 | 21,6 % | 0 % |
| Attendre une vague > houle du jour | 0,92 | 56,2 % | 28,8 % |
| **Réseau de neurones (622 octets)** | **1,07** | **60,8 %** | **3,5 %** |
| Joueur parfait (connaît l'avenir) | 1,21 | 100 % | 0 % |

**Ce que ça veut dire :**

- Le réseau atteint **88 % du score d'un joueur qui connaîtrait l'avenir** (1,07 / 1,21).
- Il fait **mieux de 16 %** que la meilleure règle simple (1,07 contre 0,92)…
- … tout en ratant **8 fois moins de séries** (3,5 % contre 28,8 %).
- Il prend la plus grosse vague de la série **6 fois plus souvent** que « prendre la première ».

**Précision** sur la question « une plus grosse va-t-elle arriver ? » : **83,4 %** de bonnes réponses,
contre 56,1 % en répondant toujours la même chose.

## 5. Coût : mémoire, taille, vitesse

| Mesure | Valeur |
|---|---|
| Poids du réseau (`lineup-model.js`) | **622 octets** |
| Moteur : simulation + réseau (`lineup-core.js`) | 2 496 octets |
| Temps d'une prédiction | **0,18 µs** (environ 60 multiplications) |
| Bibliothèque d'IA | aucune (pas de TensorFlow.js, WebGL ni WebAssembly) |
| Tas JavaScript de la page du jeu | 1,9 Mo |
| Onglet entier, page au repos | 62,5 Mo |
| Onglet entier, après 10 séries jouées | 78,8 Mo |
| JavaScript téléchargé par la page | 23 Ko |

Mémoire mesurée dans Chromium (mémoire privée du processus de rendu, après ramasse-miettes),
écran de téléphone 390 × 844 px. Environ 45 à 50 Mo correspondent à un onglet vide.
Pour comparaison, TensorFlow.js seul pèse plus de 1 Mo à télécharger avant même de charger un modèle.

**Pourquoi c'est si léger :**

1. Le réseau est entraîné une seule fois, hors du site ; seuls les poids sont publiés.
2. Les poids sont arrondis à 3 décimales : la précision ne change pas, le fichier est 3 fois plus petit.
3. Le calcul est écrit à la main en 10 lignes, sans dépendance.
4. Le réseau tourne sur le serveur, qui joue la partie : la page du jeu ne le télécharge même pas.
5. Aucun appel à un service d'IA extérieur : pas de réseau, pas de clé, aucune donnée de surfeur transmise.

## 6. Limites (assumées)

- Les séries sont **simulées** à partir de la houle réelle, faute de mesure vague par vague en accès libre.
  Le réseau apprend donc la physique des séries, pas les particularités de chaque vague d'un spot.
- Le seuil de 50 % est fixe. Un joueur qui accepte plus de risque pourrait gagner un peu plus.
- La simulation suppose des séries de 5 à 7 vagues ; un vrai spot peut s'en écarter.

## 7. Reproduire les mesures

```bash
git clone https://github.com/ahmed111789/surfjeton && cd surfjeton
node scripts/train-lineup.mjs   # entraîne le réseau et affiche sa précision
node scripts/bench-lineup.mjs   # rejoue les 20 000 séries et affiche le tableau de résultats
```

Node 22, aucune dépendance à installer pour ces deux scripts.
Les graines aléatoires sont fixes : les résultats sont identiques à chaque exécution.

## Fichiers

| Fichier | Rôle |
|---|---|
| `public/js/lineup-core.js` | Simulation des séries, calcul du réseau, stratégie du local (utilisé par le serveur et les scripts) |
| `public/js/lineup-model.js` | Poids du réseau (généré) |
| `scripts/train-lineup.mjs` | Entraînement |
| `scripts/bench-lineup.mjs` | Mesures de ce document |
| `routes/casino.js` | Partie côté serveur (le navigateur ne voit jamais les vagues à venir) |
| `public/js/casino.js` | Interface du jeu |
