#!/usr/bin/env node
// GreenSkill : détecteur de structures de code gourmandes (mémoire, CPU, entrées/sorties).
// Aucune dépendance. Usage : node scan.mjs <dossier|fichier> [--json] [--min=info|warn|high]

import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const target = args.find((a) => !a.startsWith('--')) || '.';
const asJson = args.includes('--json');
const minArg = (args.find((a) => a.startsWith('--min=')) || '--min=info').slice(6);
const LEVELS = { info: 0, warn: 1, high: 2 };

const IGNORE_DIRS = new Set(['node_modules', '.git', '.vercel', '.data', 'dist', 'build', 'coverage', '.claude']);
const TEXT_EXT = new Set(['.js', '.mjs', '.cjs', '.ts', '.jsx', '.tsx', '.html', '.css', '.sql']);
const MEDIA_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.mp4', '.webm', '.woff', '.woff2', '.ttf']);
const SERVER_HINT = /(^|[\\/])(api|routes|lib|server|scripts)[\\/]/;

const findings = [];
const add = (rule, file, line, snippet, extra = {}) =>
  findings.push({ id: rule.id, level: rule.level, resource: rule.resource, title: rule.title, fix: rule.fix, file, line, snippet: snippet.trim().slice(0, 140), ...extra });

// ---------- Règles ----------

const R = {
  G01: { id: 'G01', level: 'high', resource: 'mémoire + CPU', title: 'setInterval sans clearInterval dans le fichier', fix: 'Garder la référence et appeler clearInterval quand le composant disparaît ou que la page est cachée (visibilitychange).' },
  G02: { id: 'G02', level: 'warn', resource: 'mémoire', title: 'URL.createObjectURL sans URL.revokeObjectURL', fix: 'Révoquer chaque URL blob dès qu’elle n’est plus affichée : sinon le fichier reste en mémoire jusqu’à la fermeture de la page.' },
  G03: { id: 'G03', level: 'high', resource: 'CPU + batterie', title: 'Boucle requestAnimationFrame jamais mise en pause', fix: 'Arrêter la boucle quand l’élément est hors écran (IntersectionObserver) ou l’onglet caché (visibilitychange), et respecter prefers-reduced-motion.' },
  G04: { id: 'G04', level: 'warn', resource: 'mémoire (ramasse-miettes)', title: 'Allocation dans une boucle d’animation', fix: 'Pré-allouer (Float32Array, objets réutilisés) hors de la boucle : chaque image ne doit rien créer.' },
  G05: { id: 'G05', level: 'high', resource: 'E/S + latence', title: 'await dans une boucle (requêtes en série / N+1)', fix: 'Regrouper en une seule requête (WHERE id = ANY($1), INSERT multi-lignes) ou lancer en parallèle avec Promise.all si les appels sont indépendants.' },
  G06: { id: 'G06', level: 'high', resource: 'E/S (bloquant)', title: 'Lecture/écriture disque synchrone côté serveur', fix: 'Utiliser fs/promises (readFile, writeFile) ou mettre le résultat en cache au démarrage.' },
  G07: { id: 'G07', level: 'warn', resource: 'E/S + mémoire', title: 'SELECT * : colonnes inutiles transférées', fix: 'Lister uniquement les colonnes utilisées.' },
  G08: { id: 'G08', level: 'info', resource: 'E/S + mémoire', title: 'Liste SQL triée sans LIMIT', fix: 'Paginer (LIMIT/OFFSET ou curseur) dès que la table peut grandir.' },
  G09: { id: 'G09', level: 'warn', resource: 'CPU base de données', title: 'Sous-requête corrélée dans le SELECT (exécutée pour chaque ligne)', fix: 'Remplacer par un LEFT JOIN sur un agrégat (GROUP BY) calculé une seule fois.' },
  G10: { id: 'G10', level: 'warn', resource: 'CPU', title: 'Recherche DOM (querySelector) dans une boucle', fix: 'Faire la recherche une fois avant la boucle, ou utiliser la délégation d’événements.' },
  G11: { id: 'G11', level: 'high', resource: 'CPU (mise en page forcée)', title: 'Lecture de géométrie dans une boucle (layout thrashing)', fix: 'Lire toutes les mesures d’abord, écrire ensuite, ou regrouper dans requestAnimationFrame.' },
  G12: { id: 'G12', level: 'warn', resource: 'CPU', title: 'innerHTML += dans une boucle (DOM reconstruit à chaque tour)', fix: 'Construire un DocumentFragment ou une seule chaîne, puis l’insérer une fois.' },
  G13: { id: 'G13', level: 'info', resource: 'CPU', title: 'console.log laissé dans le code du navigateur', fix: 'Supprimer les traces de débogage en production.' },
  G14: { id: 'G14', level: 'info', resource: 'mémoire', title: 'Écouteur ajouté sur window/document dans une fonction, jamais retiré', fix: 'Retirer l’écouteur (removeEventListener ou AbortController) quand la vue est détruite, sinon il s’accumule à chaque appel.' },
  G15: { id: 'G15', level: 'warn', resource: 'mémoire GPU', title: 'Canvas jamais libéré', fix: 'Remettre width/height à 0 quand le canvas n’est plus utilisé ; plafonner devicePixelRatio (mémoire = largeur × hauteur × 4 × dpr²).' },
  G16: { id: 'G16', level: 'info', resource: 'CPU', title: 'JSON.parse/stringify d’un gros objet à chaque appel', fix: 'Garder la valeur décodée en mémoire et ne resérialiser qu’en cas de modification.' },
  G17: { id: 'G17', level: 'warn', resource: 'E/S + latence', title: 'Plusieurs await indépendants en série', fix: 'Lancer les appels indépendants ensemble avec Promise.all.' },
  H01: { id: 'H01', level: 'warn', resource: 'réseau + mémoire', title: 'Image sans loading="lazy" ni dimensions', fix: 'Ajouter loading="lazy" decoding="async" et width/height (évite aussi les décalages de mise en page).' },
  H02: { id: 'H02', level: 'high', resource: 'réseau + mémoire', title: 'Vidéo préchargée (preload absent ou "auto")', fix: 'preload="none" + image d’aperçu (poster) ; charger la vidéo seulement à l’affichage.' },
  H03: { id: 'H03', level: 'warn', resource: 'réseau (+ tiers)', title: 'Ressource chargée depuis un domaine externe (CDN, police)', fix: 'Héberger le fichier soi-même (une connexion en moins, pas de tiers à déclarer).' },
  H04: { id: 'H04', level: 'warn', resource: 'CPU (rendu bloqué)', title: 'Script bloquant dans <head>', fix: 'Ajouter defer ou type="module", ou déplacer en fin de <body>.' },
  C01: { id: 'C01', level: 'warn', resource: 'CPU (mise en page à chaque image)', title: 'Animation/transition sur une propriété de mise en page', fix: 'Animer transform et opacity, qui passent par le compositeur GPU sans recalcul de la page.' },
  C02: { id: 'C02', level: 'info', resource: 'CPU', title: 'Animation infinie sans prefers-reduced-motion dans le fichier', fix: 'Couper les animations décoratives dans @media (prefers-reduced-motion: reduce).' },
  M01: { id: 'M01', level: 'warn', resource: 'réseau + mémoire', title: 'Fichier média lourd', fix: 'Compresser (WebP/AVIF, vidéo 480p), redimensionner à la taille affichée.' }
};

// Corps d'une fonction déclarée « function nom(...) { ... } », par appariement d'accolades.
function bodyOf(src, name) {
  const m = new RegExp(`function\\s+${name}\\s*\\([^)]*\\)\\s*\\{`).exec(src);
  if (!m) return '';
  let depth = 0;
  for (let i = m.index + m[0].length - 1; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(m.index, i + 1);
  }
  return '';
}

// ---------- Analyse des fichiers JavaScript ----------

function scanJs(file, src) {
  const lines = src.split('\n');
  const server = SERVER_HINT.test(file);
  const has = (re) => re.test(src);

  if (has(/\bsetInterval\s*\(/) && !has(/\bclearInterval\s*\(/)) {
    lines.forEach((l, i) => { if (/\bsetInterval\s*\(/.test(l)) add(R.G01, file, i + 1, l); });
  }
  if (has(/URL\.createObjectURL\s*\(/) && !has(/URL\.revokeObjectURL\s*\(/)) {
    lines.forEach((l, i) => { if (/URL\.createObjectURL\s*\(/.test(l)) add(R.G02, file, i + 1, l); });
  }
  // Boucle d'animation = une fonction qui se reprogramme elle-même via requestAnimationFrame.
  const selfLoops = [...src.matchAll(/requestAnimationFrame\(\s*([A-Za-z_$][\w$]*)\s*\)/g)].map((m) => m[1])
    .filter((name) => new RegExp(`requestAnimationFrame\\(\\s*${name}\\s*\\)`).test(bodyOf(src, name)));
  if (selfLoops.length && !has(/visibilitychange|IntersectionObserver/)) {
    lines.forEach((l, i) => { if (/requestAnimationFrame\s*\(/.test(l)) add(R.G03, file, i + 1, l); });
  }
  if (has(/getContext\(\s*['"]2d['"]/) && !has(/\.width\s*=\s*0\b/)) {
    lines.forEach((l, i) => { if (/getContext\(\s*['"]2d['"]/.test(l)) add(R.G15, file, i + 1, l); });
  }

  // Suivi des boucles par profondeur d'accolades.
  const loopStack = [];
  let depth = 0;
  let rafFn = null; // corps de fonction qui se reprogramme via requestAnimationFrame
  const rafNames = new Set([...src.matchAll(/requestAnimationFrame\(\s*([A-Za-z_$][\w$]*)\s*\)/g)].map((m) => m[1]));
  let consecutiveAwaits = [];

  lines.forEach((raw, i) => {
    const l = raw.replace(/\/\/.*$/, '');
    const fnMatch = l.match(/function\s+([A-Za-z_$][\w$]*)\s*\(/);
    if (fnMatch && rafNames.has(fnMatch[1])) rafFn = { depth };
    // Une boucle sur une seule ligne (sans accolade ouvrante restée ouverte) ne contient rien d'autre.
    const opensBlock = (l.match(/\{/g) || []).length > (l.match(/\}/g) || []).length;
    const isLoop = /\b(for|while)\s*\(|\.forEach\s*\(|\bfor\s+await\b/.test(l);
    if (isLoop && opensBlock) loopStack.push(depth);
    const inLoop = loopStack.length > 0 || (isLoop && !opensBlock);

    if (inLoop && /\bawait\b/.test(l) && /\b(query|fetch|get|put|readFile|writeFile|sql)\b|\bapi\(/.test(l) && !/for\s+await/.test(l)) add(R.G05, file, i + 1, raw);
    if (inLoop && /\.querySelector(All)?\s*\(/.test(l) && !/^\s*for\s*\(/.test(l)) add(R.G10, file, i + 1, raw);
    if (inLoop && /\b(offsetWidth|offsetHeight|getBoundingClientRect|clientWidth|clientHeight|scrollTop)\b/.test(l)) add(R.G11, file, i + 1, raw);
    if (inLoop && /\.innerHTML\s*\+=/.test(l)) add(R.G12, file, i + 1, raw);
    if (rafFn && /\bnew\s+(Array|Object|Map|Set|Float32Array|Uint8Array)\b|\.(map|filter|slice|concat)\(|=\s*\[[^\]]|=\s*\{\s*\w/.test(l)) add(R.G04, file, i + 1, raw);
    if (server && /\b(readFileSync|writeFileSync|existsSync|readdirSync)\s*\(/.test(l) && !/scripts[\\/]/.test(file)) add(R.G06, file, i + 1, raw);
    if (!server && /\bconsole\.log\s*\(/.test(l)) add(R.G13, file, i + 1, raw);
    if (/^\s{2,}(window|document)\.addEventListener\(/.test(l) && !has(/removeEventListener|AbortController|\{\s*once:\s*true/)) add(R.G14, file, i + 1, raw);
    if (/JSON\.parse\(\s*(localStorage|sessionStorage)\.getItem/.test(l) && inLoop) add(R.G16, file, i + 1, raw);

    // await indépendants consécutifs (const a = await x(); const b = await y(); sans utiliser a)
    const aw = l.match(/^\s*(?:const|let)\s+(?:\[[^\]]*\]|\{[^}]*\}|([A-Za-z_$][\w$]*))\s*=\s*await\s+(.*)$/);
    if (aw && !/\b(query|fetch|api)\(/.test(aw[2])) {
      consecutiveAwaits = [];
    } else if (aw) {
      const prev = consecutiveAwaits[consecutiveAwaits.length - 1];
      const usesPrev = prev && prev.name && new RegExp(`\\b${prev.name}\\b`).test(aw[2]);
      if (prev && prev.line === i && !usesPrev && !inLoop) add(R.G17, file, i + 1, raw);
      consecutiveAwaits.push({ name: aw[1], line: i + 1 });
    }

    for (const ch of l) {
      if (ch === '{') depth++;
      if (ch === '}') {
        depth--;
        while (loopStack.length && depth <= loopStack[loopStack.length - 1]) loopStack.pop();
        if (rafFn && depth <= rafFn.depth) rafFn = null;
      }
    }
  });
  scanSql(file, src);
}

// ---------- SQL (fichiers .sql ou chaînes SQL dans le code) ----------

function scanSql(file, src) {
  const lines = src.split('\n');
  lines.forEach((l, i) => {
    if (/\bSELECT\s+\*\s+FROM\b/i.test(l)) add(R.G07, file, i + 1, l);
    // Corrélée = la sous-requête référence une colonne de la requête englobante (alias.colonne), pas un paramètre.
    if (/\(\s*SELECT\s+COUNT\(/i.test(l) && /=\s*[a-z]\w*\.\w+/i.test(l)) add(R.G09, file, i + 1, l);
  });
  // ORDER BY sans LIMIT dans le même littéral SQL
  for (const m of src.matchAll(/`([^`]*\bSELECT\b[^`]*)`/gi)) {
    const sql = m[1];
    if (/\bORDER\s+BY\b/i.test(sql) && !/\bLIMIT\b/i.test(sql) && !/GROUP\s+BY/i.test(sql)) {
      const line = src.slice(0, m.index).split('\n').length;
      add(R.G08, file, line, sql.replace(/\s+/g, ' '));
    }
  }
}

// ---------- HTML ----------

function scanHtml(file, src) {
  const lines = src.split('\n');
  let inHead = false;
  lines.forEach((l, i) => {
    if (/<head\b/i.test(l)) inHead = true;
    if (/<\/head>/i.test(l)) inHead = false;
    if (/<img\b/i.test(l) && !/loading=["']lazy/i.test(l) && !(/width=/.test(l) && /height=/.test(l))) add(R.H01, file, i + 1, l);
    if (/<video\b/i.test(l) && !/preload=["'](none|metadata)/i.test(l)) add(R.H02, file, i + 1, l);
    if (/<(script|link)\b[^>]*(src|href)=["']https?:\/\//i.test(l) && !/rel=["']canonical/i.test(l)) add(R.H03, file, i + 1, l);
    if (inHead && /<script\b(?![^>]*\b(defer|async|type=["']module))[^>]*\bsrc=/i.test(l) && !/theme\.js/.test(l)) add(R.H04, file, i + 1, l);
  });
}

// ---------- CSS ----------

function scanCss(file, src) {
  const lines = src.split('\n');
  lines.forEach((l, i) => {
    if (/transition\s*:[^;]*\b(top|left|right|bottom|width|height|margin|padding)\b/i.test(l)) add(R.C01, file, i + 1, l);
    const kf = l.match(/@keyframes\s+([\w-]+)/);
    if (kf) {
      const body = src.slice(src.indexOf(l), src.indexOf('}', src.indexOf('}', src.indexOf(l)) + 1));
      if (/\b(top|left|width|height|margin)\s*:/.test(body)) add(R.C01, file, i + 1, l);
    }
    if (/@import\s+url\(\s*["']?https?:/i.test(l)) add(R.H03, file, i + 1, l);
  });
  if (/animation\s*:[^;]*infinite/.test(src) && !/prefers-reduced-motion/.test(src)) {
    lines.forEach((l, i) => { if (/animation\s*:[^;]*infinite/.test(l)) add(R.C02, file, i + 1, l); });
  }
}

// ---------- Parcours ----------

function walk(p) {
  const st = statSync(p);
  if (st.isDirectory()) {
    if (IGNORE_DIRS.has(path.basename(p))) return;
    for (const name of readdirSync(p)) walk(path.join(p, name));
    return;
  }
  const ext = path.extname(p).toLowerCase();
  const rel = path.relative(process.cwd(), p) || p;
  if (MEDIA_EXT.has(ext)) {
    const limit = /\.(mp4|webm)$/.test(ext) ? 5_000_000 : 300_000;
    if (st.size > limit) add(R.M01, rel, 0, `${(st.size / 1024).toFixed(0)} Ko`);
    return;
  }
  if (!TEXT_EXT.has(ext) || st.size > 1_000_000) return;
  const src = readFileSync(p, 'utf8');
  if (/\.(m|c)?[jt]sx?$/.test(ext)) scanJs(rel, src);
  else if (ext === '.html') scanHtml(rel, src);
  else if (ext === '.css') scanCss(rel, src);
  else if (ext === '.sql') scanSql(rel, src);
}

walk(path.resolve(target));
// Exception assumée : « greenskill-ignore G05 : raison » sur la ligne ou juste au-dessus.
const sources = new Map();
const justified = (f) => {
  if (!sources.has(f.file)) sources.set(f.file, readFileSync(path.resolve(f.file), 'utf8').split('\n'));
  const lines = sources.get(f.file);
  return [lines[f.line - 1], lines[f.line - 2]].some((l) => l && new RegExp(`greenskill-ignore\\s+${f.id}\\b`).test(l));
};
const ignored = findings.filter(justified);
const kept = findings.filter((f) => !justified(f) && LEVELS[f.level] >= LEVELS[minArg]);
const order = { high: 0, warn: 1, info: 2 };
kept.sort((a, b) => order[a.level] - order[b.level] || a.file.localeCompare(b.file) || a.line - b.line);

if (asJson) {
  console.log(JSON.stringify({ target, count: kept.length, ignored: ignored.length, findings: kept }, null, 2));
} else {
  const icon = { high: '[ÉLEVÉ]', warn: '[MOYEN]', info: '[MINEUR]' };
  for (const f of kept) {
    console.log(`${icon[f.level]} ${f.id} ${f.file}:${f.line} : ${f.title} [${f.resource}]\n    ${f.snippet}\n    → ${f.fix}`);
  }
  const by = (lvl) => kept.filter((f) => f.level === lvl).length;
  console.log(`\n${kept.length} constat(s) : ${by('high')} élevé(s), ${by('warn')} moyen(s), ${by('info')} mineur(s).${ignored.length ? ` ${ignored.length} exception(s) justifiée(s) dans le code.` : ''}`);
}
