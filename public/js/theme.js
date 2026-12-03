// Thème jour / nuit. Chargé tôt (script classique dans <head>) pour éviter un flash de couleur.
(function () {
  var root = document.documentElement;
  var saved = null;
  try { saved = localStorage.getItem('sj_theme'); } catch (e) { /* stockage indisponible */ }
  var dark = saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  root.dataset.theme = dark ? 'dark' : 'light';

  function label(btn) {
    var night = root.dataset.theme === 'dark';
    btn.setAttribute('aria-pressed', String(night));
    btn.setAttribute('aria-label', night ? 'Passer en mode jour' : 'Passer en mode nuit');
    btn.title = night ? 'Mode jour' : 'Mode nuit';
  }

  document.addEventListener('DOMContentLoaded', function () {
    var btn = document.getElementById('theme-toggle');
    if (!btn) return;
    label(btn);
    btn.addEventListener('click', function () {
      root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem('sj_theme', root.dataset.theme); } catch (e) { /* rien */ }
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.content = root.dataset.theme === 'dark' ? '#020c16' : '#0b3d5c';
      label(btn);
    });
  });
})();
