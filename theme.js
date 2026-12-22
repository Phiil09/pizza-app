// Farbschema: automatisch nach dem Gerät oder fest hell/dunkel. Läuft vor dem ersten Zeichnen, damit nichts aufblitzt.
(function () {
  'use strict';
  var KEY = 'impasto.theme';
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;

  function get() {
    try {
      var v = JSON.parse(localStorage.getItem(KEY));
      return v === 'light' || v === 'dark' ? v : 'auto';
    } catch (e) { return 'auto'; }
  }
  function apply() {
    var pref = get();
    var light = pref === 'light' || (pref === 'auto' && !!mq && mq.matches);
    document.documentElement.setAttribute('data-theme', light ? 'light' : 'dark');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', light ? '#f7f0e6' : '#15100d');
  }
  function set(v) {
    try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* Speicher voll oder privater Modus */ }
    apply();
  }
  apply();
  if (mq && mq.addEventListener) mq.addEventListener('change', apply);
  window.impastoTheme = { get: get, set: set };
})();
