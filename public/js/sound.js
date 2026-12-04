// Sons du casino générés à la volée (Web Audio) : aucun fichier audio téléchargé.
// Coupés par défaut ; le choix reste sur l'appareil.
import { store } from './app.js';

const KEY = 'sj_sound';
let ctx = null;

export const sound = {
  get on() { return store.get(KEY, false) === true; },
  set on(v) { store.set(KEY, Boolean(v)); if (!v && ctx) { ctx.close(); ctx = null; } },
  play(kind) {
    if (!this.on) return;
    try {
      ctx ||= new AudioContext();
      const t = ctx.currentTime;
      const notes = {
        tick: [[1200, 0, 0.03]],
        chip: [[1800, 0, 0.05], [2400, 0.05, 0.05]],
        win: [[523, 0, 0.12], [659, 0.12, 0.12], [784, 0.24, 0.12], [1047, 0.36, 0.3]],
        lose: [[330, 0, 0.18], [247, 0.18, 0.3]]
      }[kind] || [];
      for (const [f, start, len] of notes) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = kind === 'tick' ? 'square' : 'triangle';
        o.frequency.value = f;
        g.gain.setValueAtTime(0.12, t + start);
        g.gain.exponentialRampToValueAtTime(0.001, t + start + len);
        o.connect(g).connect(ctx.destination);
        o.start(t + start);
        o.stop(t + start + len + 0.02);
      }
    } catch { /* pas de son disponible */ }
  }
};
