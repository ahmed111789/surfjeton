// Petits secrets du casino. Chargé après l'affichage de la page, quand le navigateur est libre.
import { store } from './app.js';
import { sound } from './sound.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

// 1. « All in ! » : taper « all in » n'importe où (ou le bouton de la Roue) fait pleuvoir des jetons.
function chipRain() {
  sound.play('win');
  if (reduced) return;
  const layer = document.createElement('div');
  layer.className = 'chip-rain';
  layer.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 28; i++) {
    const c = document.createElement('span');
    c.style.left = `${Math.random() * 100}%`;
    c.style.animationDelay = `${Math.random() * 0.8}s`;
    c.style.setProperty('--r', `${Math.random() * 720 - 360}deg`);
    layer.append(c);
  }
  document.body.append(layer);
  setTimeout(() => layer.remove(), 3000); // le calque disparaît : rien ne reste en mémoire
}
document.addEventListener('sj:allin', chipRain);

// 2. Code Konami : mode « high roller » (thème doré), mémorisé sur l'appareil.
const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
const applyRoller = (on) => document.documentElement.classList.toggle('high-roller', on);
applyRoller(store.get('sj_high_roller', false) === true);

let typed = '';
let k = 0;
document.addEventListener('keydown', (e) => {
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  k = key === KONAMI[k] ? k + 1 : key === KONAMI[0] ? 1 : 0;
  if (k === KONAMI.length) {
    k = 0;
    const on = !document.documentElement.classList.contains('high-roller');
    store.set('sj_high_roller', on);
    applyRoller(on);
    sound.play(on ? 'win' : 'lose');
  }
  if (e.key.length === 1) {
    typed = (typed + key).slice(-6);
    if (typed === 'all in') { typed = ''; chipRain(); }
  }
});

// 3. Soleil disco : 7 clics sur le soleil (ou la lune) du ciel.
let clicks = 0;
let reset = 0;
document.querySelector('header')?.addEventListener('click', (e) => {
  const sun = document.querySelector('.sky .sun, .sky .moon');
  const body = document.querySelectorAll('.sky .sun, .sky .moon');
  const hit = [...body].some((b) => {
    const r = b.getBoundingClientRect();
    return r.width && e.clientX >= r.left - 8 && e.clientX <= r.right + 8 && e.clientY >= r.top - 8 && e.clientY <= r.bottom + 8;
  });
  if (!hit || !sun) return;
  clearTimeout(reset);
  reset = setTimeout(() => { clicks = 0; }, 2500);
  if (++clicks >= 7) {
    clicks = 0;
    document.documentElement.classList.add('disco');
    sound.play('win');
    setTimeout(() => document.documentElement.classList.remove('disco'), 8000);
  }
});

// 4 et 5. Page 404 : une machine à sous. Trois 🌊 = jackpot.
const spin = document.getElementById('slot-spin');
if (spin) {
  const SYMBOLS = ['🌊', '🏄', '🐚', '☀️', '🦈', '4', '0'];
  const reels = [...document.querySelectorAll('#slot .reel span')];
  const status = document.getElementById('slot-status');
  spin.addEventListener('click', () => {
    spin.disabled = true;
    // Une chance sur quatre de jackpot, pour que le secret se trouve.
    const result = Math.random() < 0.25 ? ['🌊', '🌊', '🌊'] : Math.random() < 0.3 ? ['4', '0', '4'] : reels.map(() => SYMBOLS[Math.floor(Math.random() * SYMBOLS.length)]);
    reels.forEach((r, i) => {
      r.parentElement.classList.add('spinning');
      let n = 0;
      const t = setInterval(() => {
        r.textContent = SYMBOLS[n++ % SYMBOLS.length];
        sound.play('tick');
      }, 80);
      setTimeout(() => {
        clearInterval(t);
        r.textContent = result[i];
        r.parentElement.classList.remove('spinning');
        if (i === reels.length - 1) {
          spin.disabled = false;
          if (result.every((s) => s === '🌊')) {
            status.textContent = 'JACKPOT ! Trois vagues : la page n’existe toujours pas, mais toi tu as gagné une pluie de jetons.';
            chipRain();
          } else if (result.join('') === '404') {
            status.textContent = '4-0-4 : la maison gagne toujours. Cette page n’existe pas.';
            sound.play('lose');
          } else {
            status.textContent = 'Perdu. Retente ta chance ou retourne à l’accueil.';
          }
        }
      }, reduced ? 50 : 700 + i * 450);
    });
  });
}

// 6. Pour les curieux qui ouvrent la console.
console.info('%c🎰 SurfJeton', 'font-size:16px;font-weight:bold;color:#be185d', '— essaie de taper « all in », le code Konami, ou clique 7 fois sur le soleil.');
