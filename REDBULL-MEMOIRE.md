# « Prends tes ailes ! » — SurfJeton tient sous 100 Mo

**Équipe Buffet Warriors** · Nuit de l'Info 2026 · site : https://surfjeton.vercel.app

Le défi demande de rester sous **300 Mo** de mémoire pendant la visite. Nous nous sommes fixé
**100 Mo pour l'onglet entier**, sur chaque page, y compris la vidéo, la carte animée et le jeu.
Ce document montre les mesures, puis chaque astuce utilisée pour y arriver.

La page **Optimisations** du site (https://surfjeton.vercel.app/optimisations) affiche en direct la
mémoire de la page ouverte (Chrome) et reprend ces explications.

---

## 1. Les mesures

**Méthode :** Chromium, écran de téléphone 390 × 844 px, mémoire privée totale du processus de
l'onglet (USS), mesurée après un passage du ramasse-miettes. Données de démonstration chargées.
Mesures du 4 décembre 2026 (SurfTok : 3 décembre). Un onglet vide pèse déjà **26 Mo**, et un onglet
qui affiche une page simple sans JavaScript environ 45 à 50 Mo : c'est le coût du navigateur.

| Page | Onglet entier | Tas JavaScript | JavaScript de la page |
|---|---:|---:|---:|
| Accueil (vagues animées) | **54,5 Mo** | 0,74 Mo | 19 Ko |
| Mes sessions | **56,2 Mo** | 0,80 Mo | 28 Ko |
| Optimisations | **57,1 Mo** | 0,77 Mo | 20 Ko |
| Statistiques (graphique) | **60,1 Mo** | 0,83 Mo | 23 Ko |
| Noter une session | **62,6 Mo** | 0,86 Mo | 35 Ko |
| Spots : la Terre entière à l'écran | **63,9 Mo** | 1,80 Mo | 43 Ko |
| Line-up : après 10 séries jouées | **80,2 Mo** | 1,95 Mo | 27 Ko |
| SurfTok : vidéo en lecture, 3 clips défilés | **84,3 Mo** | 1,0 Mo | 27 Ko |
| Spots : carte + vent animé | **85,4 Mo** | 2,08 Mo | 53 Ko |
| Spots : tour complet — 5 calques × (monde, Tunisie, côte basque) puis 10 déplacements/zooms | **95,1 Mo** (pic) | 2,75 Mo | 54 Ko |

**Même après le tour complet de la carte avec tous les calques, l'onglet reste sous 96 Mo : plus de 3 fois sous la limite du défi.** Sans forcer le ramasse-miettes, des déchets temporaires peuvent faire monter brièvement l'onglet jusqu'à ~106 Mo, avant que le navigateur ne les libère de lui-même.

### Avant / après, mesuré

| Cas | Approche naïve | SurfJeton | Gain |
|---|---:|---:|---:|
| Fil SurfTok, 8 clips | 141,3 Mo (un lecteur vidéo par clip) | 84,3 Mo (un seul lecteur) | −40 % |
| IA du Line-up | > 1 Mo de bibliothèque (TensorFlow.js) avant tout modèle | 622 octets de poids, 0 bibliothèque | ÷ 1 600 |
| Carte du monde | tuiles d'images : ~20 images décodées par vue, ~5 Mo | un tracé SVG de 65 Ko pour tous les zooms | 0 image |
| Carte de chaleur | canvas plein écran en densité 3 : ~4,8 Mo | 48 × 38 pixels agrandis : 7,3 Ko | ÷ 650 |

---

## 2. Comment nous avons fait

### Vidéo (SurfTok)

1. **Un seul lecteur vidéo pour tout le fil.** Le même `<video>` est déplacé dans le clip visible :
   un seul décodeur et un seul tampon d'images, quel que soit le nombre de clips.
2. **Vidéo déchargée hors écran** : pause, source retirée puis `load()`, le décodeur est libéré tout de suite.
3. **Vignette au lieu de la vidéo** pour les clips non visibles : un JPEG de 270 px (≈ 10 Ko), chargé en
   différé. Toutes les vidéos ont `preload="none"`, y compris celle de la caméra.
4. **Compression dès l'enregistrement** : 480 p, 24 images/s, 0,9 Mbit/s, 15 s maximum (< 2 Mo par clip).
5. **Caméra et micro coupés** dès la fin de l'enregistrement, et chaque URL temporaire révoquée.
6. **Fil paginé par 8 clips**, et lecture en pause quand l'onglet passe en arrière-plan.

### Carte et météo

7. **Carte vectorielle dessinée sur place**, sans tuiles ni bibliothèque de carte.
8. **La Terre entière en 65 Ko** : les contours Natural Earth 1:110m sont projetés une seule fois
   (`scripts/build-world.mjs`) en un tracé SVG en nombres entiers, chargé après la carte locale
   (31 Ko compressés). Du monde à la plage, tous les zooms réutilisent ce tracé.
8 bis. **Météo du monde entier sans tuiles** : pour la zone affichée, le serveur renvoie 7 × 7 points (quelques Ko),
   en cache pour tous ; chaleur en 48 pixels de large, vent avec les mêmes 260 particules, masque des mers fait du
   même tracé des terres, rasterisé une fois dans un canvas de 48 pixels (pas de masque SVG). Mesuré : 95,1 Mo au pire,
   après les 5 calques sur la Terre entière, la Tunisie et la côte basque puis 10 déplacements.
9. **Zoom et déplacement sans rien redessiner** : seul l'attribut `viewBox` change, une fois par image.
10. **Un seul écouteur d'événements** pour tous les repères (délégation).
11. **Carte de chaleur de 48 × 38 pixels**, agrandie et lissée par le navigateur.
12. **Vent : 260 particules dans un seul `Float32Array`** (3 Ko) réutilisé à chaque image : aucun objet
    créé, rien pour le ramasse-miettes. Les particules ne naissent que sur la zone où le vent est connu.
13. **Traînées sans second tampon** : l'image précédente est estompée sur place (`destination-in`).
14. **Densité du canvas du vent plafonnée à 1,5 puis réduite à 75 %** : sa mémoire croît avec le carré de
    la densité, soit environ 7 fois moins qu'en densité 3.
15. **Animations en pause** quand la carte sort de l'écran (`IntersectionObserver`) ou que l'onglet est caché.
16. **Modules chargés à la demande** (`import()`) : calques météo et panneau Data Detective.

### Le Line-up : une IA en 622 octets

17. **Notre propre réseau de neurones**, 6 → 8 → 1, soit 65 poids, entraîné une seule fois hors du site
    (moins d'1 seconde). Les poids, arrondis à 3 décimales, pèsent **622 octets**.
18. **Aucune bibliothèque d'IA** : le calcul tient en 10 lignes (≈ 60 multiplications, 0,18 µs).
19. **L'IA tourne sur le serveur** : la page du jeu ne télécharge même pas le réseau (27 Ko d'interface).
20. **Partie sans état côté navigateur** : l'état d'une série voyage dans un ticket chiffré de quelques
    centaines d'octets.
21. **Sons générés à la volée** (Web Audio), coupés par défaut : 0 fichier audio téléchargé.
22. **Pluie de jetons** : 28 éléments animés en `transform`, retirés au bout de 3 s ; tous les jetons
    réutilisent l'image du logo (une seule image en cache).

Résultats et méthode du réseau : `BENCHMARK-LINEUP.md` (il atteint 88 % du score d'un joueur parfait).

### Partout sur le site

23. **Aucun framework, aucune bibliothèque dans le navigateur** : 19 à 53 Ko de JavaScript par page.
24. **Météo mise en commun côté serveur** : 36 points récupérés une fois, en cache pour tous les visiteurs.
25. **Police auto-hébergée réduite aux caractères latins** (29 Ko) ; icônes en emoji et en SVG.
26. **Animations sur `transform` et `opacity` uniquement** : traitées par le processeur graphique, sans
    recalcul de la page. Vagues de la bannière en SVG animé, pas en vidéo ni en GIF.
27. **Rendu différé** des sections hors écran (`content-visibility: auto`).
28. **Service worker** : les fichiers statiques ne sont pas retéléchargés.
29. **Réponses d'API réduites au nécessaire** et listes paginées.

### Côté serveur (GreenSkill)

Notre skill **GreenSkill** (`.claude/skills/greenskill-analyser`) a analysé tout le code et corrigé les
gaspillages restants, mesures à l'appui : migrations de la base en 1 aller-retour au lieu de 19, données
de démonstration en 5 requêtes au lieu de 280, fil SurfTok 3 à 4 fois moins coûteux pour la base.
Détails : `GREENSKILL-RAPPORT.md`.

---

## 3. Vérifier vous-même

- **Sur le site** : ouvrez https://surfjeton.vercel.app/optimisations dans Chrome ; le panneau « En direct »
  affiche la mémoire de la page.
- **Gestionnaire de tâches de Chrome** (Maj + Échap) : colonne « Mémoire » de l'onglet SurfJeton,
  sur n'importe quelle page.
- **En local** : `npm install` puis `npm start`, et les mêmes outils sur http://localhost:3000.
- **Réseau de neurones** : `npm run bench` rejoue les 20 000 séries de test.
