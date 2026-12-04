---
name: greenskill-analyser
description: Détecte et corrige le code qui gaspille la mémoire, le CPU ou les entrées/sorties (requêtes en série, boucles d'animation jamais arrêtées, vidéos préchargées, sous-requêtes SQL par ligne…). À utiliser quand on demande de réduire la consommation, d'alléger, d'optimiser l'empreinte, de rendre le code plus sobre / green, « reduce memory / CPU / energy usage », ou via /greenskill-analyser.
---

# GreenSkill — analyseur de sobriété

Objectif : trouver dans le code du projet ce qui consomme pour rien (mémoire, CPU, disque, réseau),
le corriger **sans changer le comportement**, et prouver le gain par une mesure avant/après.

## Quand se déclencher

- L'utilisateur demande de « réduire la consommation », « alléger », « optimiser la mémoire / le CPU »,
  « rendre le site plus sobre », « reduce memory/CPU/I/O », « make it greener ».
- L'utilisateur tape `/greenskill-analyser` (avec éventuellement un dossier ou un fichier en argument).

## Démarche (toujours dans cet ordre)

1. **Périmètre.** Prendre le dossier ou fichier donné en argument, sinon la racine du projet.
2. **Scanner.** Lancer l'analyseur sans dépendance :

   ```bash
   node .claude/skills/greenskill-analyser/scripts/scan.mjs <cible> --min=warn
   node .claude/skills/greenskill-analyser/scripts/scan.mjs <cible> --json > greenskill-avant.json
   ```

   Chaque constat donne une règle (G = JavaScript/SQL, H = HTML, C = CSS, M = médias),
   un niveau (🔴 élevé, 🟠 moyen, 🔵 mineur), la ressource gaspillée, la ligne et la correction type.
   Le détail de chaque règle (pourquoi, comment corriger, faux positifs connus) est dans
   [references/patterns.md](references/patterns.md) — le lire avant de corriger.
3. **Confirmer dans le contexte.** Ouvrir chaque ligne signalée. Un scanner par motifs se trompe parfois :
   - l'ordre est-il obligatoire (rejeu d'un journal, migrations dépendantes) ?
   - le code ne tourne-t-il qu'une fois (script de mise en place) ?
   - la requête ne renvoie-t-elle qu'une ligne ?
   Si le constat est justifié, ne pas « corriger » : ajouter juste au-dessus de la ligne
   `// greenskill-ignore G05 : raison` (ou `-- greenskill-ignore G09 : raison` en SQL).
   Le scanner compte alors une exception justifiée au lieu d'un constat.
4. **Mesurer avant.** Pour chaque vrai constat, choisir une mesure simple et reproductible :
   nombre d'allers-retours (requêtes, appels réseau), temps d'exécution (`performance.now()`, `EXPLAIN ANALYZE`),
   mémoire (`performance.memory`, mémoire privée de l'onglet), octets transférés.
5. **Corriger au plus petit.** Une correction par constat, sans refonte ni nouvelle dépendance,
   en conservant les mêmes entrées/sorties. Exemples : `Promise.allSettled` au lieu d'un `await` par tour,
   `INSERT` multi-lignes, `LEFT JOIN LATERAL` agrégé au lieu de sous-requêtes par ligne, `preload="none"`,
   pause d'une boucle `requestAnimationFrame` quand la page est cachée.
6. **Vérifier.** Relancer le scanner, puis les tests / parcours existants : rien ne doit avoir changé pour l'utilisateur.
7. **Mesurer après et rendre compte.** Écrire ou compléter `GREENSKILL-RAPPORT.md` avec un tableau :

   | Constat | Fichier | Avant | Après | Gain | Correction |
   |---|---|---|---|---|---|

   puis la liste des exceptions justifiées et des constats mineurs laissés tels quels, avec la raison.

## Règles

- Ne jamais dégrader une fonctionnalité pour gagner des octets ; en cas de doute, demander.
- Ne pas toucher aux fichiers générés, aux dépendances (`node_modules`) ni aux données.
- Toujours chiffrer : un gain non mesuré est signalé comme « estimé ».
- Garder les corrections lisibles : un commentaire court en français explique l'intention quand elle n'est pas évidente.
