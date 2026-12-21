// Impasto – Oberfläche. Rechnet live über calc.js und baut daraus Ergebnis, Backplan und Anleitung.
'use strict';

// ============================================================
// Zustand & Speicher
// ============================================================
const STORE_KEY = 'impasto.state.v1';
const RECIPES_KEY = 'impasto.recipes.v1';
const DIARY_KEY = 'impasto.diary.v1';
const ORDERS_KEY = 'impasto.orders.v1';
const INTRO_KEY = 'impasto.intro.seen';
const TIME_STEPS = [1.5, 2, 3, 4, 5, 6, 8, 10, 12, 14, 16, 18, 20, 24, 30, 36, 42, 48, 60, 72, 84, 96];

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function load(key, fallback) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; /* Speicher voll oder privater Modus */ }
}

function styleById(id) { return STYLES.find((s) => s.id === id) || STYLES[0]; }

function styleDefaults(style, keep = {}) {
  const s = {
    styleId: style.id,
    count: keep.count ?? (style.shape === 'round' ? 4 : 1),
    diameter: style.diameter ?? 30,
    panL: style.pan ? style.pan[1] : 40,
    panW: style.pan ? style.pan[0] : 30,
    ballAuto: true,
    ballWeight: 250,
    hydration: style.hydration,
    salt: style.salt,
    oil: style.oil,
    sugar: style.sugar,
    waste: keep.waste ?? 2,
    yeast: keep.yeast ?? 'frisch',
    method: style.method,
    totalHours: style.total,
    fridgeHours: style.fridge,
    roomTemp: keep.roomTemp ?? 21,
    fridgeTemp: keep.fridgeTemp ?? 4,
    ovenId: keep.ovenId ?? 'stone',
    ovenTemp: keep.ovenTemp ?? 280,
    kneading: keep.kneading ?? 'hand',
    temperHours: keep.temperHours ?? 2,
    autolyse: keep.autolyse ?? false,
    ballsLate: false,
    prefShare: style.method === 'biga' ? 50 : 30,
    prefHours: 16,
    prefTemp: style.method === 'biga' ? 18 : 20,
    bakeAt: keep.bakeAt ?? null,
    bakeAtAuto: keep.bakeAtAuto ?? false,
    done: {}
  };
  if (s.yeast === 'sauerteig') s.method = 'direkt';
  return s;
}

let state = load(STORE_KEY, null);
if (!state || !state.styleId) state = styleDefaults(STYLES[0]);
state = Object.assign(styleDefaults(styleById(state.styleId)), state);

let kbTab = 'mehl';
let currentView = 'rechner';
let timers = {}; // stepId -> { end, total }
let wakeLock = null;
let cookMode = false;

function persist() { save(STORE_KEY, state); }

// ============================================================
// Formatierung
// ============================================================
function fmt(n, d = 0) {
  return Number(n).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
}
function grams(g) {
  if (g >= 30) return fmt(g, 0);
  if (g >= 1) return fmt(g, 1);
  return fmt(g, 2);
}
function hoursText(h) {
  if (h < 1) return Math.round(h * 60) + ' min';
  const whole = Number.isInteger(h) ? fmt(h) : fmt(h, 1);
  return whole + ' h';
}
function hoursLong(h) {
  if (h >= 48 && h % 24 === 0) return h + ' h · ' + h / 24 + ' Tage';
  if (h >= 30) return hoursText(h) + ' · ' + fmt(h / 24, 1) + ' Tage';
  return hoursText(h);
}
function secondsText(sec) {
  if (sec < 120) return Math.round(sec / 5) * 5 + ' s';
  const m = sec / 60;
  return (m < 10 ? fmt(m, 1) : fmt(m)) + ' min';
}
function bakeRange(b) {
  if (b.max < 120) return Math.round(b.min / 5) * 5 + '–' + Math.round(b.max / 5) * 5 + ' Sek.';
  const a = b.min / 60, z = b.max / 60;
  return fmt(Math.floor(a * 2) / 2, a < 10 ? 1 : 0).replace(',0', '') + '–' + fmt(Math.ceil(z * 2) / 2, z < 10 ? 1 : 0).replace(',0', '') + ' Min.';
}
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const WD_LONG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
function clock(d) { return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
function dayLabel(d, ref = new Date()) {
  const a = new Date(d); a.setHours(0, 0, 0, 0);
  const b = new Date(ref); b.setHours(0, 0, 0, 0);
  const diff = Math.round((a - b) / 86400000);
  if (diff === 0) return 'Heute';
  if (diff === 1) return 'Morgen';
  if (diff === -1) return 'Gestern';
  return WD[d.getDay()] + ' ' + d.getDate() + '.' + (d.getMonth() + 1) + '.';
}
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// ============================================================
// Rechnen
// ============================================================
function currentStyle() { return styleById(state.styleId); }

function sizeObj(st = state) {
  const style = styleById(st.styleId);
  return style.shape === 'rect' ? { length: st.panL, width: st.panW } : { diameter: st.diameter };
}

function effectiveBallWeight(st = state) {
  const style = styleById(st.styleId);
  return st.ballAuto ? suggestedBallWeight(style, sizeObj(st)) : st.ballWeight;
}

function compute(st = state) {
  const style = styleById(st.styleId);
  return calculate({
    style, count: st.count, ballWeight: effectiveBallWeight(st),
    hydration: st.hydration, salt: st.salt, oil: st.oil, sugar: st.sugar, waste: st.waste,
    yeast: st.yeast, method: st.method, totalHours: st.totalHours, fridgeHours: st.fridgeHours,
    roomTemp: st.roomTemp, fridgeTemp: st.fridgeTemp, ovenTemp: st.ovenTemp, kneading: st.kneading,
    ovenMax: (OVENS.find((o) => o.id === st.ovenId) || {}).temp,
    prefShare: st.prefShare, prefHours: st.prefHours, prefTemp: st.prefTemp
  });
}

// ============================================================
// Illustrationen
// ============================================================
function styleArt(id) {
  // Gemeinsame Bausteine: Verläufe (je Stil eigene IDs), Mozzarella-Flecken, Basilikum, Leopardenflecken.
  const g = (n, c0, c1) => `<radialGradient id="${id}-${n}" cx="42%" cy="38%" r="75%"><stop offset="0" stop-color="${c0}"/><stop offset="1" stop-color="${c1}"/></radialGradient>`;
  const cheese = (x, y, r) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * 0.82}" fill="#f6dc93"/><ellipse cx="${x - r * 0.25}" cy="${y - r * 0.3}" rx="${r * 0.55}" ry="${r * 0.4}" fill="#fff4cf" opacity=".9"/>`;
  const leaf = (x, y, rot) => `<g transform="translate(${x} ${y}) rotate(${rot})"><path d="M0 -4.6 C3.4 -2.4 3.4 2.6 0 4.6 C-3.4 2.6 -3.4 -2.4 0 -4.6Z" fill="#4f9f4c"/><path d="M0 -3.6 V3.8" stroke="#2f7a34" stroke-width=".7"/></g>`;
  const spot = (x, y, r = 1.4) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#4a2a17" opacity=".85"/>`;
  const shadow = '<ellipse cx="30" cy="55.5" rx="21" ry="2.6" fill="#000" opacity=".22"/>';
  switch (id) {
    case 'napoletana':
      return `<svg viewBox="0 0 60 60"><defs>${g('c', '#f3c785', '#c9833f')}${g('s', '#f0583a', '#c4321c')}</defs>${shadow}<circle cx="30" cy="29" r="27" fill="url(#napoletana-c)"/><circle cx="30" cy="29" r="19.5" fill="url(#napoletana-s)"/>${cheese(23, 24, 5.4)}${cheese(37, 33, 5.8)}${cheese(31, 20, 3.2)}${cheese(24, 37, 3.4)}${leaf(36, 22, 35)}${leaf(22, 31, -50)}${leaf(31, 40, 80)}${spot(10, 28)}${spot(49, 21)}${spot(41, 50)}${spot(17, 46, 1.1)}${spot(13, 38, 1)}${spot(50, 36, 1.1)}</svg>`;
    case 'canotto':
      return `<svg viewBox="0 0 60 60"><defs>${g('c', '#f6cd8e', '#c9833f')}${g('s', '#f0583a', '#c4321c')}</defs>${shadow}<circle cx="30" cy="29" r="28" fill="url(#canotto-c)"/><circle cx="30" cy="29" r="28" fill="none" stroke="#e8a35a" stroke-width="1.2" stroke-dasharray="1 4.5" stroke-linecap="round"/><circle cx="30" cy="29" r="16" fill="url(#canotto-s)"/>${cheese(25, 25, 4.6)}${cheese(35, 33, 4.8)}${cheese(33, 22, 2.8)}${leaf(36, 26, 30)}${leaf(24, 34, -40)}${spot(8, 26)}${spot(52, 24)}${spot(47, 46, 1.2)}${spot(14, 45, 1.1)}${spot(30, 5.5, 1.1)}</svg>`;
    case 'newyork':
      return `<svg viewBox="0 0 60 60"><defs><linearGradient id="newyork-a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7d487"/><stop offset="1" stop-color="#e9b557"/></linearGradient></defs><ellipse cx="30" cy="56" rx="14" ry="2" fill="#000" opacity=".2"/><path d="M30 55 L4.5 11 Q30 -0.5 55.5 11 Z" fill="url(#newyork-a)"/><path d="M4.5 11 Q30 -0.5 55.5 11 L52.5 16.5 Q30 6 7.5 16.5 Z" fill="#d9964f"/><path d="M4.5 11 Q30 -0.5 55.5 11" fill="none" stroke="#f0b873" stroke-width="1" opacity=".7"/><circle cx="23" cy="23" r="4.4" fill="#c2412a"/><circle cx="23" cy="23" r="2.6" fill="#a8321f"/><circle cx="37" cy="24.5" r="4.4" fill="#c2412a"/><circle cx="37" cy="24.5" r="2.6" fill="#a8321f"/><circle cx="30" cy="38" r="4.2" fill="#c2412a"/><circle cx="30" cy="38" r="2.5" fill="#a8321f"/><circle cx="29" cy="15" r="3.4" fill="#c2412a"/><path d="M18 30c3 2 5 0 8 1M33 17c3 1 5 0 6-1M26 44c2 1 3 0 4 0" stroke="#fff1c4" stroke-width="1.6" stroke-linecap="round" opacity=".8"/></svg>`;
    case 'romana':
      return `<svg viewBox="0 0 60 60"><defs>${g('c', '#ecb26f', '#bd7a38')}${g('s', '#ee5636', '#c4321c')}</defs>${shadow}<circle cx="30" cy="29" r="27" fill="url(#romana-c)"/><circle cx="30" cy="29" r="24.5" fill="url(#romana-s)"/>${cheese(21, 23, 4.8)}${cheese(39, 21, 5.2)}${cheese(35, 38, 4.6)}${cheese(20, 38, 4)}${leaf(29, 30, 20)}${leaf(44, 31, -60)}${leaf(28, 14, 100)}<circle cx="30" cy="29" r="26" fill="none" stroke="#7a4420" stroke-width=".6" opacity=".4"/></svg>`;
    case 'teglia':
      return `<svg viewBox="0 0 60 60"><defs><linearGradient id="teglia-m" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5a4338"/><stop offset="1" stop-color="#2d211b"/></linearGradient></defs><rect x="3" y="12" width="54" height="38" rx="4.5" fill="url(#teglia-m)"/><rect x="6" y="15" width="48" height="32" rx="3" fill="#e8b26e"/><rect x="9" y="18" width="42" height="26" rx="2.2" fill="#e8472b"/>${cheese(18, 25, 4.2)}${cheese(33, 34, 4.8)}${cheese(44, 24, 3.8)}${cheese(23, 38, 3)}${leaf(27, 23, 30)}${leaf(41, 36, -40)}${leaf(14, 38, 70)}<path d="M30 15.5v31" stroke="#c98545" stroke-width=".9" opacity=".5"/></svg>`;
    case 'detroit':
      return `<svg viewBox="0 0 60 60"><defs><linearGradient id="detroit-m" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5a4338"/><stop offset="1" stop-color="#2d211b"/></linearGradient></defs><rect x="4" y="9" width="52" height="43" rx="4.5" fill="url(#detroit-m)"/><rect x="7" y="12" width="46" height="37" rx="3" fill="#8a4b23"/><rect x="9.5" y="14.5" width="41" height="32" rx="2.2" fill="#f4d27c"/><path d="M9.5 18h41M9.5 22h41" stroke="#b5671f" stroke-width="2.4" opacity=".55"/><path d="M14 24.5h32M14 32h32M14 39.5h32" stroke="#cf3b24" stroke-width="3.6" stroke-linecap="round"/><path d="M14 24.5h32M14 32h32M14 39.5h32" stroke="#e8573a" stroke-width="1.3" stroke-linecap="round"/><circle cx="21" cy="28" r="2" fill="#9a2e1b"/><circle cx="39" cy="35.5" r="2" fill="#9a2e1b"/></svg>`;
    case 'pfanne':
      return `<svg viewBox="0 0 60 60"><defs>${g('c', '#e8aa66', '#b97433')}${g('s', '#ee5636', '#c4321c')}</defs><rect x="46" y="26" width="14" height="6.5" rx="3.2" fill="#241812"/><ellipse cx="26" cy="55" rx="19" ry="2.2" fill="#000" opacity=".2"/><circle cx="26" cy="29" r="25" fill="#2a1d17"/><circle cx="26" cy="29" r="22" fill="#3d2d25"/><circle cx="26" cy="29" r="20" fill="url(#pfanne-c)"/><circle cx="26" cy="29" r="16" fill="url(#pfanne-s)"/>${cheese(21, 25, 4.4)}${cheese(31, 33, 4.6)}${cheese(30, 22, 2.6)}${leaf(32, 27, 30)}${leaf(20, 34, -50)}</svg>`;
    case 'lahmacun':
      return `<svg viewBox="0 0 60 60"><defs>${g('c', '#e2a35e', '#b9742f')}<radialGradient id="lahmacun-m" cx="45%" cy="40%" r="70%"><stop offset="0" stop-color="#d8512a"/><stop offset="1" stop-color="#a8321a"/></radialGradient></defs>${shadow}<ellipse cx="30" cy="29" rx="28" ry="25.5" fill="url(#lahmacun-c)"/><ellipse cx="30" cy="29" rx="25" ry="22.5" fill="url(#lahmacun-m)"/><g fill="#6e2314" opacity=".55"><circle cx="18" cy="22" r="1.6"/><circle cx="26" cy="17" r="1.3"/><circle cx="35" cy="21" r="1.7"/><circle cx="43" cy="27" r="1.4"/><circle cx="21" cy="31" r="1.5"/><circle cx="31" cy="30" r="1.8"/><circle cx="39" cy="36" r="1.5"/><circle cx="25" cy="39" r="1.4"/><circle cx="34" cy="43" r="1.3"/><circle cx="15" cy="37" r="1.2"/></g><g fill="#5fae62"><circle cx="22" cy="26" r="1.3"/><circle cx="33" cy="25" r="1.1"/><circle cx="28" cy="35" r="1.4"/><circle cx="40" cy="31" r="1.1"/><circle cx="19" cy="35" r="1"/><circle cx="36" cy="40" r="1.2"/></g><g fill="#f3a04b" opacity=".8"><circle cx="24" cy="21" r=".9"/><circle cx="38" cy="26" r=".9"/><circle cx="30" cy="41" r=".9"/></g><path d="M48 44 q6 -2 8 4 q-5 5 -10 0z" fill="#f4d94e"/><path d="M49 45 q4 -1 5 3" stroke="#fff3a8" stroke-width=".8" fill="none"/></svg>`;
    default:
      return `<svg viewBox="0 0 60 60"><circle cx="30" cy="30" r="27" fill="#e3a868"/><circle cx="30" cy="30" r="19" fill="#e0482c"/></svg>`;
  }
}

const ICONS = {
  water: '<svg viewBox="0 0 24 24"><path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/></svg>',
  flour: '<svg viewBox="0 0 24 24"><path d="M7 4h10l1 4v11a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8z"/><path d="M6 8h12M10 13h4"/></svg>',
  fire: '<svg viewBox="0 0 24 24"><path d="M12 3c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-3.5 2-5 1 1.5 1.5 2 2.5 2C12 7.5 11 6 12 3z"/></svg>',
  tip: '<svg viewBox="0 0 24 24"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/></svg>',
  warn: '<svg viewBox="0 0 24 24"><path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17v.5"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/></svg>',
  stop: '<svg viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" stroke="none"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  plan: '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="16" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>',
  share: '<svg viewBox="0 0 24 24"><path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>',
  cal: '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="16" rx="2"/><path d="M4 10h16M9 3v4M15 3v4M12 13v5M9.5 15.5h5"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  open: '<svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  reset: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 2.5-5.8"/><path d="M4 4v4h4"/></svg>'
};

// ============================================================
// Regler-Bausteine
// ============================================================
// Definitionen der Schieberegler: Grenzen hängen teils vom Stil ab.
function fieldDef(key) {
  const style = currentStyle();
  switch (key) {
    case 'ovenTemp': return { min: 200, max: 500, step: 10, unit: '°C' };
    case 'diameter': return { min: style.sizeRange ? style.sizeRange[0] : 22, max: style.sizeRange ? style.sizeRange[1] : 40, step: 1, unit: 'cm' };
    case 'panL': return { min: style.panRange ? style.panRange[0] : 20, max: style.panRange ? style.panRange[1] : 60, step: 1, unit: 'cm' };
    case 'panW': return { min: style.panRange ? style.panRange[0] : 20, max: style.panRange ? style.panRange[1] : 60, step: 1, unit: 'cm' };
    case 'ballWeight': return style.shape === 'round' ? { min: 60, max: 520, step: 5, unit: 'g' } : { min: 150, max: 2200, step: 10, unit: 'g' };
    case 'hydration': return { min: 40, max: 90, step: 1, unit: '%' };
    case 'salt': return { min: 0, max: 4, step: 0.1, unit: '%', dec: 1 };
    case 'oil': return { min: 0, max: 8, step: 0.5, unit: '%', dec: 1 };
    case 'sugar': return { min: 0, max: 5, step: 0.5, unit: '%', dec: 1 };
    case 'waste': return { min: 0, max: 6, step: 1, unit: '%' };
    case 'totalHours': return { steps: TIME_STEPS, unit: '' };
    // Im Haus bleibt mindestens so viel Zeit übrig, wie vor dem Backen akklimatisiert wird (mindestens 1 h).
    case 'fridgeHours': return { min: 0, max: Math.max(0, Math.floor(state.totalHours - Math.max(1, temperFor()))), step: 1, unit: 'h' };
    case 'roomTemp': return { min: 15, max: 32, step: 1, unit: '°C' };
    case 'fridgeTemp': return { min: 2, max: 10, step: 1, unit: '°C' };
    // Poolish besteht zur Hälfte aus Wasser: Er kann nie mehr Mehl enthalten, als das Gesamtwasser hergibt (Anteil höchstens = Hydration).
    case 'prefShare': return { min: 10, max: state.method === 'poolish' ? Math.max(10, Math.floor(state.hydration / 5) * 5) : 100, step: 5, unit: '%' };
    case 'prefHours': return { min: 6, max: 48, step: 1, unit: 'h' };
    case 'prefTemp': return { min: 4, max: 26, step: 1, unit: '°C' };
  }
  return { min: 0, max: 100, step: 1, unit: '' };
}

function displayValue(key, v) {
  const def = fieldDef(key);
  if (key === 'totalHours') return `${fmt(v, v % 1 ? 1 : 0)}<span class="u">h${v >= 30 ? ' · ' + fmt(v / 24, v % 24 ? 1 : 0) + ' Tage' : ''}</span>`;
  if (key === 'fridgeHours') return v === 0 ? 'keine' : `${fmt(v)}<span class="u">h</span>`;
  if (key === 'ballWeight') return `${fmt(v)}<span class="u">g</span>`;
  return `${fmt(v, def.dec || 0)}<span class="u">${def.unit}</span>`;
}

function sliderPos(key, v) {
  const def = fieldDef(key);
  if (def.steps) return nearestStepIndex(def.steps, v);
  return v;
}
function nearestStepIndex(steps, v) {
  let best = 0;
  steps.forEach((s, i) => { if (Math.abs(s - v) < Math.abs(steps[best] - v)) best = i; });
  return best;
}
function pct(key, pos) {
  const def = fieldDef(key);
  const min = def.steps ? 0 : def.min, max = def.steps ? def.steps.length - 1 : def.max;
  if (max === min) return '0%';
  return ((pos - min) / (max - min) * 100).toFixed(1) + '%';
}

// "Empfohlen: 60–65 %" unter dem Regler; wird hervorgehoben, wenn der Wert außerhalb liegt.
const REC_KEYS = { hydration: ['hydration', '%'], salt: ['salt', '%'], oil: ['oil', '%'], sugar: ['sugar', '%'], ovenTemp: ['oven', '°C'], totalHours: ['hours', 'h'] };
function recHtml(key, v) {
  const m = REC_KEYS[key];
  const rec = m && RECOMMENDED[state.styleId] && RECOMMENDED[state.styleId][m[0]];
  if (!rec) return '';
  const [a, b] = rec;
  const f = (n) => fmt(n, Number.isInteger(n) ? 0 : 1);
  const text = a === b ? (a === 0 ? 'keins' : f(a) + ' ' + m[1]) : f(a) + '–' + f(b) + ' ' + m[1];
  const outside = v < a - 1e-9 || v > b + 1e-9;
  return `<span class="${outside ? 'out' : 'in'}">Empfohlen: ${text}${outside ? ' · dein Wert weicht ab' : ''}</span>`;
}

function rangeField(key, label, sub = '', extra = '') {
  const def = fieldDef(key);
  const v = key === 'ballWeight' ? effectiveBallWeight() : state[key];
  const pos = sliderPos(key, v);
  const min = def.steps ? 0 : def.min, max = def.steps ? def.steps.length - 1 : def.max, step = def.steps ? 1 : def.step;
  return `
    <div class="field" data-field="${key}">
      <div class="field-top">
        <label class="field-label" for="r-${key}">${label}${sub ? `<small>${sub}</small>` : ''}</label>
        <div class="field-value" data-out="${key}">${displayValue(key, v)}</div>
      </div>
      <input type="range" id="r-${key}" data-key="${key}" min="${min}" max="${max}" step="${step}" value="${pos}" style="--p:${pct(key, pos)}">
      <div class="rec" data-rec="${key}">${recHtml(key, v)}</div>
      ${extra}
    </div>`;
}

const SEG_LABELS = { yeast: 'Triebmittel', method: 'Methode', kneading: 'Kneten', temperHours: 'Vor dem Backen aus dem Kühlschrank', ballsLate: 'Wann werden die Kugeln geformt', autolyse: 'Autolyse' };

function seg(key, options, value) {
  return `<div class="seg" role="radiogroup" aria-label="${SEG_LABELS[key] || key}">${options.map((o) => `
    <button type="button" role="radio" aria-checked="${o.value === value}" class="${o.value === value ? 'active' : ''}" data-set="${key}" data-value="${o.value}" ${o.disabled ? 'disabled' : ''}>
      ${o.label}${o.sub ? `<small>${o.sub}</small>` : ''}
    </button>`).join('')}</div>`;
}

// ============================================================
// Ansicht: Rechner
// ============================================================
// Einmaliger Einstieg für neue Nutzer. Der Merker liegt nur auf diesem Gerät.
function introHtml() {
  if (load(INTRO_KEY, false)) return '';
  return `
    <div class="card" style="margin-top:14px">
      <div class="info">
        <div class="info-icon ic-tip">${ICONS.tip}</div>
        <div>
          <h3>So funktioniert’s</h3>
          <p>Stil wählen, Ofen einstellen, Teig und Gare anpassen – das Ergebnis rechnet sich live. Danach unten auf „Backplan“ tippen für die Schritt-für-Schritt-Anleitung mit Uhrzeiten.</p>
          <div class="tip-apply"><button class="btn small tint" data-action="intro-hide">Verstanden</button></div>
        </div>
      </div>
    </div>`;
}

function renderRechner() {
  const style = currentStyle();
  const isRect = style.shape === 'rect';
  const isPan = style.shape !== 'round';
  const usesPref = state.method !== 'direkt' && state.yeast !== 'sauerteig';

  const sizeFields = isRect
    ? rangeField('panL', 'Blech-Länge') + rangeField('panW', 'Blech-Breite')
    : rangeField('diameter', isPan ? 'Pfannen-Durchmesser' : 'Pizza-Durchmesser');

  const html = `
    <section class="hero">
      <h1>Heute wird <em>Teig</em> gemacht.</h1>
      <p>Stell deine Pizza ein – Mengen, Hefe, Wassertemperatur und Backplan rechnen sich live.</p>
    </section>

    ${introHtml()}
    <section class="section">
      <div class="section-head"><span class="section-num">1</span><h2 class="section-title">Pizzastil</h2></div>
      <div class="styles" id="styles">
        ${STYLES.map((s) => `
          <button class="style-card ${s.id === style.id ? 'active' : ''}" data-style="${s.id}" aria-pressed="${s.id === style.id}">
            <div class="art">${styleArt(s.id)}</div>
            <div class="name">${s.name}</div>
            <div class="tag">${s.tag}</div>
          </button>`).join('')}
      </div>
      <p class="style-desc">${style.desc}</p>
    </section>

    <section class="section">
      <div class="section-head"><span class="section-num">2</span><h2 class="section-title">Dein Ofen</h2></div>
      <div class="card">
        <div class="ovens">
          ${OVENS.map((o) => `
            <button class="oven ${o.id === state.ovenId ? 'active' : ''}" data-oven="${o.id}" aria-pressed="${o.id === state.ovenId}">
              <div class="t">${o.name}</div><div class="s">${o.sub}</div><div class="deg">bis ${o.temp} °C</div>
            </button>`).join('')}
        </div>
        ${rangeField('ovenTemp', 'Temperatur', 'Was dein Ofen wirklich schafft',
          `<div class="ideal-band">Standard für ${style.name}: <b>${style.oven} °C</b></div>`)}
      </div>
    </section>

    <section class="section">
      <div class="section-head"><span class="section-num">3</span><h2 class="section-title">Wie viel?</h2></div>
      <div class="card">
        <div class="row">
          <div class="field-label">${isPan ? (isRect ? 'Anzahl Bleche' : 'Anzahl Pfannen') : 'Anzahl Pizzen'}<small>${isPan ? 'je ein Teigling' : 'eine Teigkugel pro Pizza'}</small></div>
          <div class="stepper">
            <button data-action="count-" aria-label="weniger">−</button>
            <div class="num" data-out="count">${state.count}</div>
            <button data-action="count+" aria-label="mehr">+</button>
          </div>
        </div>
        <div class="divider"></div>
        ${sizeFields}
        ${rangeField('ballWeight', isPan ? 'Teiggewicht' : style.id === 'lahmacun' ? 'Gewicht pro Fladen' : 'Gewicht pro Teigkugel', '',
          `<div class="ideal-band" data-out="ballHint"></div>`)}
      </div>
    </section>

    <section class="section">
      <div class="section-head"><span class="section-num">4</span><h2 class="section-title">Teig</h2></div>
      <div class="card">
        ${rangeField('hydration', 'Hydration', 'Wasser im Verhältnis zum Mehl',
          `<div class="ideal-band">Standard für ${style.name}: <b>${style.hydration} %</b></div>`)}
        <div class="divider"></div>
        <div class="field">
          <div class="field-top"><div class="field-label">Triebmittel</div></div>
          ${seg('yeast', [
            { value: 'frisch', label: 'Frischhefe', sub: 'Würfel' },
            { value: 'trocken', label: 'Trockenhefe', sub: 'Päckchen' },
            { value: 'sauerteig', label: 'Sauerteig', sub: 'Anstellgut' }
          ], state.yeast)}
        </div>
        <div class="field">
          <div class="field-top"><div class="field-label">Methode</div></div>
          ${seg('method', [
            { value: 'direkt', label: 'Direkt', sub: 'alles auf einmal' },
            { value: 'poolish', label: 'Poolish', sub: 'flüssiger Vorteig', disabled: state.yeast === 'sauerteig' },
            { value: 'biga', label: 'Biga', sub: 'fester Vorteig', disabled: state.yeast === 'sauerteig' }
          ], state.yeast === 'sauerteig' ? 'direkt' : state.method)}
          ${state.yeast === 'sauerteig' ? '<div class="ideal-band">Mit Sauerteig ist das Anstellgut selbst der Vorteig.</div>' : ''}
        </div>
        ${usesPref ? `
          <div class="divider"></div>
          ${rangeField('prefShare', state.method === 'poolish' ? 'Poolish-Anteil' : 'Biga-Anteil', 'Anteil vom Gesamtmehl',
            `<div class="ideal-band">Üblich: <b>${state.method === 'poolish' ? '20–50 %' : '30–100 %'}</b></div>`)}
          ${rangeField('prefHours', 'Reifezeit Vorteig')}
          ${rangeField('prefTemp', 'Temperatur Vorteig', state.method === 'biga' ? 'klassisch 16–18 °C (kühler Raum)' : 'Raumtemperatur, oder 4 °C im Kühlschrank')}
        ` : ''}
        <details class="adv" ${state._advOpen ? 'open' : ''} data-adv>
          <summary>Salz, Öl, Zucker & mehr</summary>
          <div class="adv-body">
            ${rangeField('salt', 'Salz')}
            ${rangeField('oil', 'Olivenöl')}
            ${rangeField('sugar', 'Zucker / Honig', 'für Bräunung im Backofen')}
            ${rangeField('waste', 'Zugabe für Teigreste', 'was in Schüssel & an Händen hängen bleibt')}
            <div class="field">
              <div class="field-top"><div class="field-label">Kneten</div></div>
              ${seg('kneading', [{ value: 'hand', label: 'Von Hand' }, { value: 'maschine', label: 'Maschine', sub: 'Küchenmaschine' }, { value: 'spirale', label: 'Spiralkneter', sub: 'Ooni, Profi' }], state.kneading)}
            </div>
            <div class="field">
              <div class="field-top"><div class="field-label">Autolyse<small>Mehl und Wasser vorab mischen, 30 Minuten ruhen lassen. Das Kneten wird danach leichter.</small></div></div>
              ${seg('autolyse', [{ value: '0', label: 'Aus' }, { value: '1', label: '30 Minuten', sub: 'nur Direktteig' }], state.autolyse ? '1' : '0')}
            </div>
            <div class="note">${style.note}</div>
          </div>
        </details>
      </div>
    </section>

    <section class="section">
      <div class="section-head"><span class="section-num">5</span><h2 class="section-title">Gare</h2><span class="section-hint">wie lange ruht der Teig?</span></div>
      <div class="card">
        ${rangeField('totalHours', 'Gesamte Gehzeit', 'vom Kneten bis zum Backen')}
        ${rangeField('fridgeHours', 'Davon im Kühlschrank', 'kalte Gare = mehr Aroma, leichter verdaulich')}
        <div class="field" id="temperField">
          <div class="field-top"><div class="field-label">Vor dem Backen aus dem Kühlschrank<small>Ooni, Gozney und Baking Steel empfehlen 2–5 Stunden im Haus. Manche Profis backen direkt kalt (nur Rundpizza).</small></div></div>
          ${seg('temperHours', [{ value: '0', label: 'Direkt kalt', sub: 'sofort', disabled: style.shape !== 'round' }, { value: '2', label: '2 Std.', sub: 'im Haus' }, { value: '3', label: '3 Std.', sub: 'im Haus' }, { value: '5', label: '5 Std.', sub: 'im Haus' }], String(temperFor()))}
        </div>
        <div class="field" id="ballsField">
          <div class="field-top"><div class="field-label">Wann werden die Kugeln geformt?<small>Bei langer Kaltgare formen manche den Teig erst nach der Hälfte (max. 24 h) zu Kugeln</small></div></div>
          ${seg('ballsLate', [{ value: '0', label: 'Gleich', sub: 'Kugeln gehen kalt' }, { value: '1', label: 'Nach der Hälfte', sub: 'erst ganzer Teig kalt' }], state.ballsLate ? '1' : '0')}
        </div>
        ${rangeField('roomTemp', 'Raumtemperatur', 'deine Küche')}
        <div class="ferment-bar" data-out="fermentBar"></div>
        <div class="ferment-legend">
          ${usesPref ? '<span><i style="background:#d9b56a"></i>Vorteig</span>' : ''}
          <span><i style="background:#f47a45"></i>Im Haus (Raumtemperatur)</span>
          <span><i style="background:#5a9bd8"></i>Im Kühlschrank</span>
        </div>
        <div class="rest-list" data-out="restList"></div>
        <details class="adv">
          <summary>Kühlschrank-Temperatur</summary>
          <div class="adv-body">${rangeField('fridgeTemp', 'Kühlschrank', 'meist 4–6 °C')}</div>
        </details>
      </div>
    </section>

    <div id="result-area"></div>
    <div class="section" id="converter-section">
      <div class="card" id="converter">
        <div class="info">
          <div class="info-icon ic-flour">${ICONS.flour}</div>
          <div style="flex:1;min-width:0">
            <h3>Mengenumrechner</h3>
            <p>Du hast nur eine bestimmte Menge Mehl? Dann zeige ich, wie viele Pizzen sich daraus machen lassen.</p>
          </div>
        </div>
        <label class="field-label" for="conv-flour" style="display:block;margin-top:12px">Mehl, das du hast (in Gramm)</label>
        <input class="text-input" id="conv-flour" type="number" inputmode="numeric" min="50" max="20000" step="10" placeholder="z. B. 600" value="${convFlour || ''}">
        <div class="conv-out" data-out="convOut" aria-live="polite"></div>
        <label class="field-label" for="conv-guests" style="display:block;margin-top:16px">Oder: Wie viele Personen essen mit?</label>
        <input class="text-input" id="conv-guests" type="number" inputmode="numeric" min="1" max="40" step="1" placeholder="z. B. 4" value="${convGuests || ''}">
        <div class="conv-out" data-out="guestOut" aria-live="polite"></div>
        <button class="btn block ghost" style="margin-top:14px" data-action="open-orders">Bestell-Menü für deine Gäste</button>
      </div>
    </div>
    <div class="section"><button class="btn block ghost" data-action="reset-all">${ICONS.reset}Alle Einstellungen zurücksetzen</button></div>
    <p class="foot">Impasto · dein Pizzateig-Rechner · alle Angaben sind Richtwerte – vertrau am Ende dem Fingertest.<br>Empfehlungen unter den Reglern stammen aus Quellen und Rezepten und sind nicht alle mehrfach belegt.<br><a href="rechtliches.html" class="foot-link">Info & Rechtliches · Datenschutz</a></p>
  `;
  $('#view-rechner').innerHTML = html;
  refreshDynamic();
  // aktiven Stil sichtbar scrollen
  const active = $('#styles .style-card.active');
  if (active) active.scrollIntoView({ block: 'nearest', inline: 'center' });
}

// ---- Mengenumrechner: aus vorhandenem Mehl die Anzahl der Pizzen ableiten ----
let convFlour = '';
let convGuests = '';
// Bezeichnung der Portion je Stil: Pizza, Fladen (Lahmacun), Pfanne oder Blech.
function unitsFor(st) {
  if (st.id === 'lahmacun') return ['Fladen', 'Fladen'];
  if (st.shape === 'round') return ['Pizza', 'Pizzen'];
  if (st.shape === 'pan-round') return ['Pfanne', 'Pfannen'];
  return ['Blech', 'Bleche'];
}

function updateConverter(r) {
  const out = $('[data-out="convOut"]');
  if (!out) return;
  const F = Number(convFlour);
  if (!F || F < 50) { out.innerHTML = ''; return; }
  const perBall = r.flour / state.count; // Mehl pro Teigling (inkl. Reste-Zugabe)
  const n = Math.min(40, Math.floor(F / perBall + 0.05)); // kleine Toleranz gegen Rundungsfehler, höchstens 40 Stück
  const st = currentStyle();
  const isRound = st.shape === 'round';
  const [u1, uN] = unitsFor(st);
  const lab = (k) => `${k} ${k === 1 ? u1 : uN}`;
  if (n < 1) {
    out.innerHTML = `<p class="step-text">Das reicht noch nicht für ${st.id === 'lahmacun' ? 'einen Fladen' : 'eine Portion'}: Eine braucht etwa <b>${grams(perBall)} g</b> Mehl. Wähle oben eine kleinere Größe oder ein geringeres Gewicht.</p>`;
    return;
  }
  const used = perBall * n;
  const left = Math.max(0, F - used);
  const fullW = Math.round((F * (r.doughTotal / r.flour) / n / (1 + (state.waste || 0) / 100)) / 5) * 5; // Teigling-Gewicht, wenn das ganze Mehl aufgebraucht wird
  out.innerHTML = `
    <p class="step-text">Mit <b>${grams(F)} g</b> Mehl reicht es für <b>${lab(n)}</b> zu je ${grams(effectiveBallWeight())} g Teig. Du brauchst dafür <b>${grams(used)} g</b> Mehl${left >= 5 ? `, ${grams(left)} g bleiben übrig` : ''}.</p>
    ${n !== state.count ? `<button class="btn small tint" data-action="conv-apply" data-n="${n}">Auf ${lab(n)} umstellen</button>` : '<p class="step-text" style="color:var(--text-3)">Das ist schon eingestellt.</p>'}
    ${isRound && st.id !== 'lahmacun' && left >= 20 && fullW <= 480 && fullW > effectiveBallWeight() ? `<p class="step-text" style="margin-top:10px">Oder das ganze Mehl verbrauchen: ${lab(n)} zu je <b>${fullW} g</b> Teig (etwas größer oder dicker).</p><button class="btn small" data-action="conv-full" data-n="${n}" data-w="${fullW}">${n} × ${fullW} g einstellen</button>` : ''}`;
}

// Gäste: wie viele Pizzen (bzw. Bleche) für eine Runde? Faustregel: 1 Pizza pro Person, bei großem Hunger 1,5.
function updateGuests() {
  const out = $('[data-out="guestOut"]');
  if (!out) return;
  const g = Math.floor(Number(convGuests));
  if (!g || g < 1) { out.innerHTML = ''; return; }
  const st = currentStyle();
  let normal, big, unit1, unitN;
  if (st.shape === 'round') {
    const per = st.id === 'lahmacun' ? 2 : 1; // Lahmacun: 2 dünne Fladen pro Person
    normal = Math.ceil(g * per); big = Math.ceil(g * per * 1.5);
  } else {
    normal = Math.max(1, Math.ceil(g / 3)); big = Math.max(1, Math.ceil(g / 2));
  }
  normal = Math.min(40, normal); big = Math.min(40, big);
  [unit1, unitN] = unitsFor(st);
  const lab = (n) => `${n} ${n === 1 ? unit1 : unitN}`;
  const mk = (n, text) => (n === state.count ? '' : `<button class="btn small tint" data-action="conv-apply" data-n="${n}">${text}</button>`);
  out.innerHTML = `
    <p class="step-text">Für <b>${g} ${g === 1 ? 'Person' : 'Personen'}</b>: <b>${lab(normal)}</b> bei normalem Hunger, <b>${lab(big)}</b> bei großem Hunger.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap">${mk(normal, lab(normal) + ' einstellen')}${big !== normal ? mk(big, lab(big) + ' einstellen') : ''}</div>`;
}

// Aktualisiert alles, was sich beim Schieben ändert, ohne die Regler neu aufzubauen.
function refreshDynamic(skipKey) {
  const style = currentStyle();
  state.fridgeHours = Math.max(0, Math.min(state.fridgeHours, fieldDef('fridgeHours').max));
  if (state.prefShare > fieldDef('prefShare').max) state.prefShare = fieldDef('prefShare').max;
  // Regler synchronisieren
  $$('input[type=range][data-key]').forEach((el) => {
    const key = el.dataset.key;
    const def = fieldDef(key);
    if (!def.steps) { el.min = def.min; el.max = def.max; }
    const v = key === 'ballWeight' ? effectiveBallWeight() : state[key];
    if (key !== skipKey) el.value = sliderPos(key, v);
    el.style.setProperty('--p', pct(key, Number(el.value)));
    const out = $(`[data-out="${key}"]`);
    if (out) out.innerHTML = displayValue(key, v);
    const rc = $(`[data-rec="${key}"]`);
    if (rc) rc.innerHTML = recHtml(key, v);
  });
  const c = $('[data-out="count"]'); if (c) c.textContent = state.count;

  const hint = $('[data-out="ballHint"]');
  if (hint) {
    const sugg = suggestedBallWeight(style, sizeObj());
    hint.innerHTML = state.ballAuto
      ? `<b>Automatisch</b> passend zur Größe berechnet`
      : `Eigene Angabe · passend zur Größe wären ${sugg} g · <button class="link-btn" data-action="ball-auto">Auto</button>`;
  }

  const tf = $('#temperField');
  if (tf) tf.style.display = state.fridgeHours > 0 ? '' : 'none';
  const bf = $('#ballsField');
  if (bf) bf.style.display = (style.shape === 'round' && state.fridgeHours >= 30) ? '' : 'none';

  const r = compute();
  renderFermentBar(r);
  renderResult(r);
  updateConverter(r);
  updateGuests();
  persist();
}

// Wie lange nach dem Kühlschrank im Haus akklimatisiert wird. Blech- und Pfannenpizza
// brauchen immer mindestens 2 Stunden, weil der Teig erst in die Form muss und dort aufgeht.
// Kugeln erst nach der ersten Kaltphase formen (nur Rundpizza, ab 30 h Kühlschrank). Die erste Kaltphase dauert höchstens 24 h.
function lateBalls(r) {
  return !!state.ballsLate && currentStyle().shape === 'round' && r.fridgeHours >= 30;
}
function bulkColdHours(r) {
  return Math.min(24, Math.round(r.fridgeHours / 2));
}

// Passt die gewählte Ofen-Kachel an die Temperatur an (z. B. nach dem Regler oder einem Tipp).
function syncOvenId(v) {
  if (v >= 380 && (state.ovenId === 'home' || state.ovenId === 'stone')) state.ovenId = v >= 430 ? 'pizza' : 'electric';
  if (v < 350 && (state.ovenId === 'pizza' || state.ovenId === 'electric')) state.ovenId = 'stone';
  $$('.oven').forEach((o) => {
    const on = o.dataset.oven === state.ovenId;
    o.classList.toggle('active', on);
    o.setAttribute('aria-pressed', on);
  });
}

// Aufteilung der Zeit im Haus. Lahmacun: Teig geht bis er sich verdoppelt, danach ruhen die Kugeln nur 20 Minuten.
function splitFor(r) {
  if (currentStyle().topping === 'lahmacun' && r.fridgeHours <= 0) {
    const after = Math.min(1 / 3, r.roomHours / 2);
    return { before: r.roomHours - after, after, ballBeforeFridge: false };
  }
  return splitRoomTime(r.roomHours, r.fridgeHours, temperFor());
}

function temperFor() {
  return currentStyle().shape === 'round' ? Number(state.temperHours) : Math.max(Number(state.temperHours), 2);
}

const REST_ICONS = {
  haus: '<svg viewBox="0 0 24 24"><path d="M3.5 11.5 12 4l8.5 7.5"/><path d="M6 10v9.5h12V10"/><path d="M10 19.5v-5h4v5"/></svg>',
  kalt: '<svg viewBox="0 0 24 24"><path d="M12 3v18M4.5 7.5l15 9M19.5 7.5l-15 9"/><path d="M9.5 4.5 12 6.5l2.5-2M9.5 19.5 12 17.5l2.5 2"/></svg>',
  ofen: '<svg viewBox="0 0 24 24"><path d="M12 3c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-3.5 2-5 1 1.5 1.5 2 2.5 2C12 7.5 11 6 12 3z"/></svg>'
};

// Alle Ruhephasen in der richtigen Reihenfolge, jeweils mit Ort (Haus oder Kühlschrank) und Dauer.
function restPhases(r) {
  const split = splitFor(r);
  const isRound = currentStyle().shape === 'round';
  const out = [];
  if (r.pref) {
    const cold = state.prefTemp <= 8;
    out.push({ where: cold ? 'kalt' : 'haus', title: (r.pref.type === 'poolish' ? 'Poolish' : 'Biga') + ' reift', sub: cold ? 'im Kühlschrank' : `im Haus bei ${state.prefTemp} °C`, hours: state.prefHours });
  }
  if (r.fridgeHours > 0) {
    if (split.before > 0) {
      out.push({ where: 'haus', title: split.before <= 1 ? 'Teig entspannen' : 'Stockgare', sub: `im Haus bei ${state.roomTemp} °C, abgedeckt in der Schüssel`, hours: split.before });
    }
    if (lateBalls(r)) {
      const bulk = bulkColdHours(r);
      out.push({ where: 'kalt', title: 'Ganzer Teig im Kühlschrank', sub: `bei ${state.fridgeTemp} °C, in geölter Schüssel, luftdicht`, hours: bulk });
      out.push({ where: 'kalt', title: 'Kugeln im Kühlschrank', sub: `bei ${state.fridgeTemp} °C, in der Ballenbox`, hours: r.fridgeHours - bulk });
    } else {
      out.push({ where: 'kalt', title: isRound ? 'Kugeln im Kühlschrank' : 'Teig im Kühlschrank', sub: `bei ${state.fridgeTemp} °C, luftdicht abgedeckt`, hours: r.fridgeHours });
    }
    if (split.after > 0) {
      out.push({ where: 'haus', title: isRound ? 'Akklimatisieren' : 'Im Blech aufgehen', sub: `im Haus bei ${state.roomTemp} °C, abgedeckt`, hours: split.after });
    } else {
      out.push({ where: 'ofen', title: 'Kalt backen', sub: 'direkt aus dem Kühlschrank in den Ofen', hours: 0 });
    }
  } else {
    out.push({ where: 'haus', title: 'Stockgare', sub: `im Haus bei ${state.roomTemp} °C, abgedeckt in der Schüssel`, hours: split.before });
    out.push({ where: 'haus', title: isRound ? 'Teigkugeln gehen' : 'Im Blech aufgehen', sub: `im Haus bei ${state.roomTemp} °C, abgedeckt`, hours: split.after });
  }
  return out;
}

function restListHtml(r) {
  return restPhases(r).map((p) => `
    <div class="rest-row">
      <div class="rest-ic ${p.where}">${REST_ICONS[p.where]}</div>
      <div class="rest-main"><b>${p.title}</b><span>${p.sub}</span></div>
      <div class="rest-time">${p.hours > 0 ? hoursText(p.hours) : 'direkt'}</div>
    </div>`).join('');
}

function renderFermentBar(r) {
  const bar = $('[data-out="fermentBar"]');
  if (!bar) return;
  const split = splitFor(r);
  const rl = $('[data-out="restList"]');
  if (rl) rl.innerHTML = restListHtml(r);
  const parts = [];
  if (r.pref) parts.push(['fb-pref', r.pref.hours, (r.pref.type === 'poolish' ? 'Poolish ' : 'Biga ') + hoursText(r.pref.hours)]);
  if (r.fridgeHours > 0) {
    if (split.before > 0) parts.push(['fb-room', split.before, hoursText(split.before)]);
    parts.push(['fb-fridge', r.fridgeHours, 'Kühlschrank ' + hoursText(r.fridgeHours)]);
    if (split.after > 0) parts.push(['fb-room', split.after, hoursText(split.after)]);
  } else {
    parts.push(['fb-room', split.before, 'Stockgare ' + hoursText(split.before)]);
    parts.push(['fb-room', split.after, 'Kugeln ' + hoursText(split.after)]);
  }
  bar.innerHTML = parts.map(([cls, h, label]) => `<div class="${cls}" style="flex-grow:${Math.max(h, 0.0001)}" title="${label}">${h >= 2.5 ? label : ''}</div>`).join('');
  // Trenner zwischen gleichfarbigen Abschnitten
  $$('.fb-room + .fb-room', bar).forEach((el) => { el.style.boxShadow = 'inset 2px 0 0 rgba(0,0,0,.18)'; });
}

function yeastHint(r) {
  if (r.yeastType === 'frisch') {
    const cube = r.yeast / 42;
    if (r.yeast < 1.5) return 'ca. ' + (r.yeast < 0.6 ? 'linsengroß' : 'erbsengroß');
    if (cube < 0.9) return '≈ ' + fmt(cube * 100) + ' % eines Würfels (42 g)';
    return '≈ ' + fmt(cube, 1) + ' Würfel à 42 g';
  }
  if (r.yeastType === 'trocken') {
    const p = r.yeast / 7;
    if (p < 0.9) return '≈ ' + fmt(p * 100) + ' % eines Päckchens (7 g)';
    return '≈ ' + fmt(p, 1) + ' Päckchen à 7 g';
  }
  return '';
}

function ingRow(name, amount, color, meta = '', cls = '') {
  return `<div class="ing ${cls}">
    <div class="ing-name"><span class="ing-dot" style="background:${color}"></span>${name}</div>
    <div class="ing-amount">${grams(amount)}<span class="u">g</span></div>
    ${meta ? `<div class="ing-meta">${meta}</div>` : ''}
  </div>`;
}

const COLORS = { flour: '#f2e4c8', water: '#6fb6e8', salt: '#cfd6dc', yeast: '#e8b75a', oil: '#b7c34a', sugar: '#f0a6b8', starter: '#d9b56a' };

function renderResult(r) {
  const style = currentStyle();
  const yName = YEASTS[state.yeast].name;
  const bw = effectiveBallWeight();
  const sizeText = style.shape === 'rect' ? `${state.panL} × ${state.panW} cm` : `${state.diameter} cm`;
  const label = style.shape === 'round' ? (state.count === 1 ? 'Pizza' : 'Pizzen') : style.shape === 'rect' ? (state.count === 1 ? 'Blech' : 'Bleche') : (state.count === 1 ? 'Pfanne' : 'Pfannen');

  let ingredients = '';
  if (r.pref) {
    const pname = r.pref.type === 'poolish' ? 'Poolish' : 'Biga';
    ingredients = `
      <div class="ing-group">
        <div class="ing-group-title">${pname} · ${hoursText(r.pref.hours)} vorher ansetzen</div>
        ${ingRow('Mehl', r.pref.flour, COLORS.flour)}
        ${ingRow('Wasser', r.pref.water, COLORS.water)}
        ${ingRow(yName, r.pref.yeast, COLORS.yeast, fmt(r.pref.yeastPct * (state.yeast === 'trocken' ? 1 / 3 : 1), 2) + ' % vom Vorteig-Mehl · ' + yeastHint({ yeastType: state.yeast, yeast: r.pref.yeast }))}
      </div>
      <div class="ing-group">
        <div class="ing-group-title">Hauptteig</div>
        ${ingRow(pname, r.pref.flour + r.pref.water + r.pref.yeast, COLORS.starter, 'der komplette, gereifte Vorteig')}
        ${r.mainFlour >= 0.5 ? ingRow('Mehl', r.mainFlour, COLORS.flour) : ''}
        ${r.mainWater >= 0.5 ? ingRow('Wasser', r.mainWater, COLORS.water, `${r.waterTemp} °C`) : ''}
        ${ingRow('Salz', r.salt, COLORS.salt, fmt(state.salt, 1) + ' %')}
        ${r.mainYeast > 0 ? ingRow(yName, r.mainYeast, COLORS.yeast, 'zusätzlich, damit die Hauptgare klappt') : ''}
        ${r.oil > 0 ? ingRow('Olivenöl', r.oil, COLORS.oil, fmt(state.oil, 1) + ' %') : ''}
        ${r.sugar > 0 ? ingRow('Zucker / Honig', r.sugar, COLORS.sugar, fmt(state.sugar, 1) + ' %') : ''}
      </div>`;
  } else if (r.yeastType === 'sauerteig') {
    ingredients = `
      ${ingRow('Anstellgut', r.starter, COLORS.starter, fmt(r.starterPct, 0) + ' % · aktiv & aufgefrischt, 100 % Hydration')}
      ${ingRow('Mehl', r.addFlour, COLORS.flour, 'gesamt mit Anstellgut: ' + grams(r.flour) + ' g')}
      ${ingRow('Wasser', r.addWater, COLORS.water, `${r.waterTemp} °C · gesamt mit Anstellgut: ${grams(r.water)} g`)}
      ${ingRow('Salz', r.salt, COLORS.salt, fmt(state.salt, 1) + ' %')}
      ${r.oil > 0 ? ingRow('Olivenöl', r.oil, COLORS.oil, fmt(state.oil, 1) + ' %') : ''}
      ${r.sugar > 0 ? ingRow('Zucker / Honig', r.sugar, COLORS.sugar, fmt(state.sugar, 1) + ' %') : ''}`;
  } else {
    ingredients = `
      ${ingRow('Mehl', r.flour, COLORS.flour, '100 %')}
      ${ingRow('Wasser', r.water, COLORS.water, `${fmt(state.hydration)} % · ${r.waterTemp} °C`)}
      ${ingRow('Salz', r.salt, COLORS.salt, fmt(state.salt, 1) + ' %')}
      ${ingRow(yName, r.yeast, COLORS.yeast, fmt(r.yeastPct, r.yeastPct < 0.1 ? 3 : 2) + ' % · ' + yeastHint(r))}
      ${r.oil > 0 ? ingRow('Olivenöl', r.oil, COLORS.oil, fmt(state.oil, 1) + ' %') : ''}
      ${r.sugar > 0 ? ingRow('Zucker / Honig', r.sugar, COLORS.sugar, fmt(state.sugar, 1) + ' %') : ''}`;
  }

  const solution = r.yeastSolution && !r.pref ? `
    <div class="note" style="margin-top:12px"><b>Keine Feinwaage?</b> Löse 1 g ${yName} in 100 g Wasser und gib davon <b>${grams(r.yeastSolution.take)} g</b> in den Teig. Das Wasser daraus zählt zur Wassermenge, gib also entsprechend weniger Wasser zu.</div>` : '';

  const rec = r.flourRec;
  const wMid = (rec.w[0] + rec.w[1]) / 2;
  const meterOn = wMid < 220 ? 1 : wMid < 260 ? 2 : wMid < 300 ? 3 : wMid < 340 ? 4 : 5;

  const tipsHtml = r.tips.map((t) => `
    <div class="card tip-card">
      <div class="info">
        <div class="info-icon ic-tip">${ICONS.tip}</div>
        <div>
          <h3>${t.title}</h3><p>${t.text}</p>
          ${t.apply ? `<div class="tip-apply"><button class="btn small tint" data-apply='${JSON.stringify(t.apply)}'>Übernehmen: ${t.applyLabel}</button></div>` : ''}
        </div>
      </div>
    </div>`).join('');
  const warnHtml = r.warnings.map((w) => `
    <div class="card warn-card"><div class="info"><div class="info-icon ic-warn">${ICONS.warn}</div><div><h3>Achtung</h3><p>${w}</p></div></div></div>`).join('');

  const bakeTxt = bakeRange(r.bake);
  const ovenObj = OVENS.find((o) => o.id === state.ovenId);

  $('#result-area').innerHTML = `
    <section class="result" aria-live="polite">
      <div class="result-art">${styleArt(style.id)}</div>
      <div class="result-eyebrow">Dein Rezept</div>
      <div class="result-title">${state.count} × ${style.name}</div>
      <div class="result-sub">${grams(bw)} g pro ${style.shape === 'round' ? 'Kugel' : 'Teigling'} · ${sizeText} · ${hoursLong(state.totalHours)} Gare</div>
      <div class="ingredients">${ingredients}</div>
      ${solution}
      <div class="stats">
        <div class="stat"><div class="v">${fmt(state.hydration)} %</div><div class="l">Hydration</div></div>
        <div class="stat"><div class="v">${fmt(r.doughTotal)} g</div><div class="l">Teig gesamt</div></div>
        <div class="stat"><div class="v">${r.ddt} °C</div><div class="l">Ziel-Teigtemp.</div></div>
      </div>
      <div class="result-actions">
        <button class="btn primary" data-action="goto-plan">${ICONS.plan}Backplan</button>
        <button class="btn ghost" data-action="share">${ICONS.share}Teilen</button>
      </div>
    </section>
    ${style.topping === 'lahmacun' ? lahmacunMassHtml() : ''}

    <div class="section">
      <div class="card">
        <div class="info">
          <div class="info-icon ic-water">${ICONS.water}</div>
          <div>
            <h3>Wassertemperatur</h3>
            <div class="big">${r.waterTemp} °C</div>
            <p>${waterText(r)}</p>
          </div>
        </div>
      </div>
      <div class="card">
        <div class="info">
          <div class="info-icon ic-flour">${ICONS.flour}</div>
          <div style="flex:1">
            <h3>Welches Mehl?</h3>
            <p style="color:var(--text);font-weight:600;margin-bottom:4px">${rec.best}</p>
            <p>${rec.supermarket}</p>
            <div class="meter">${[1, 2, 3, 4, 5].map((i) => `<span class="${i <= meterOn ? 'on' : ''}"></span>`).join('')}</div>
            <div class="meter-labels"><span>schwach</span><span>benötigt ca. W ${rec.w[0]}–${rec.w[1]}</span><span>stark</span></div>
          </div>
        </div>
      </div>
      <div class="card">
        <div class="info">
          <div class="info-icon ic-fire">${ICONS.fire}</div>
          <div>
            <h3>Backen</h3>
            <div class="big">${bakeTxt}</div>
            <p>bei ${state.ovenTemp} °C · ${ovenObj ? ovenObj.name : ''} · ${r.preheat} min vorheizen${state.ovenTemp >= 380 ? ' (Stein mit IR-Thermometer prüfen)' : ' auf höchster Stufe'}</p>
          </div>
        </div>
      </div>
      ${tipsHtml}
      ${warnHtml}
    </div>`;
}

function waterText(r) {
  const knead = state.kneading === 'spirale' ? 'Spiralkneter (erwärmt den Teig am stärksten)' : state.kneading === 'maschine' ? 'Küchenmaschine (erwärmt den Teig stärker)' : 'Kneten von Hand';
  let t = `Damit der Teig nach dem Kneten ca. ${r.ddt} °C hat – bei ${state.roomTemp} °C Raumtemperatur und ${knead}. Profi-Rezepte nennen etwa 24 °C als Obergrenze, damit das Gluten stark bleibt.`;
  if (r.waterTemp <= 8) t += ' Also: Wasser direkt aus dem Kühlschrank.';
  else if (r.waterTemp <= 16) t += ' Kühles Leitungswasser.';
  else if (r.waterTemp >= 28) t += ' Lauwarm – aber nie über 40 °C, sonst leidet die Hefe.';
  return t;
}

// ============================================================
// Backplan: Schritte erzeugen
// ============================================================
function defaultBakeAt() {
  const earliest = new Date(Date.now() + (planLeadHours() + 0.25) * 3600000);
  const d = new Date(earliest);
  d.setHours(19, 0, 0, 0);
  while (d < earliest) d.setDate(d.getDate() + 1);
  return d;
}
function planLeadHours() {
  let h = state.totalHours + 0.5; // Kneten
  if (state.autolyse && state.yeast !== 'sauerteig' && state.method === 'direkt') h += 0.5; // Autolyse
  if (state.yeast === 'sauerteig') h += 6;
  else if (state.method !== 'direkt') h += state.prefHours;
  return h;
}
function bakeAtDate() {
  return state.bakeAt ? new Date(state.bakeAt) : defaultBakeAt();
}

function buildSteps(r) {
  const style = currentStyle();
  const T = bakeAtDate().getTime();
  const H = 3600000, M = 60000;
  const isPan = style.shape !== 'round';
  const bw = effectiveBallWeight();
  const split = splitFor(r);
  const yName = YEASTS[state.yeast].name;
  const mixMin = 30;
  const fermentStart = T - state.totalHours * H;
  const mixStart = fermentStart - mixMin * M;
  // Stretch & Folds nur, wenn sehr viel Wasser im Teig ist oder von Hand geknetet wird.
  const highHydration = state.hydration >= 75 || (state.kneading === 'hand' && state.hydration >= 68);
  const autoOn = !!state.autolyse && !r.pref && state.yeast !== 'sauerteig';
  // Bei der Autolyse bleibt ein Teil des Wassers für die Hefe zurück (mindestens so viel, wie die Hefe-Lösung braucht).
  const holdW = !autoOn ? 0 : r.yeastSolution ? Math.min(r.water * 0.3, Math.max(r.water * 0.1, r.yeastSolution.take)) : r.water * 0.1;
  // Bei sehr kleinen Hefemengen: Hefe-Lösung statt Feinwaage.
  const solTxt = r.yeastSolution
    ? ` Für so wenig Hefe geht auch eine Lösung: 1 g ${yName} in 100 g Wasser auflösen und davon <b>${grams(r.yeastSolution.take)} g</b> nehmen. Das Wasser darin zählt zur Wassermenge, gib also entsprechend weniger Wasser zu.`
    : '';
  const steps = [];
  const add = (at, phase, title, body, extra = {}) => steps.push(Object.assign({ at: new Date(at), phase, title, body }, extra));

  // ---- Vorbereitung: Vorteig / Sauerteig ----
  if (r.pref) {
    const P = mixStart - state.prefHours * H;
    const isPoolish = r.pref.type === 'poolish';
    const cold = state.prefTemp <= 8;
    add(P, 'Vorteig', isPoolish ? 'Poolish ansetzen' : 'Biga ansetzen', isPoolish
      ? `<ul class="step-list">
          <li><b>${grams(r.pref.yeast)} g ${yName}</b> in <b>${grams(r.pref.water)} g Wasser</b> (ca. ${cold ? 20 : 18} °C) auflösen.</li>
          <li><b>${grams(r.pref.flour)} g Mehl</b> dazugeben und mit einem Löffel glatt rühren – ein dickflüssiger Brei, kein Kneten nötig.</li>
          <li>Abdecken und ${cold ? '<b>1 h bei Raumtemperatur</b> anspringen lassen, dann in den Kühlschrank' : `bei ca. <b>${state.prefTemp} °C</b> reifen lassen`}.</li>
          <li>Fertig, wenn die Oberfläche voller Blasen ist und die Mitte leicht einzusinken beginnt.</li>
        </ul>`
      : `<ul class="step-list">
          <li><b>${grams(r.pref.yeast)} g ${yName}</b> in <b>${grams(r.pref.water)} g Wasser</b> auflösen.</li>
          <li>Über <b>${grams(r.pref.flour)} g Mehl</b> gießen und nur kurz (1–2 min) mit den Fingern zu groben, krümeligen Stücken vermengen – <b>nicht kneten</b>, es soll kein glatter Teig entstehen.</li>
          <li>Locker abgedeckt bei ca. <b>${state.prefTemp} °C</b> reifen lassen${cold ? ' (Kühlschrank: vorher 1 h bei Raumtemperatur)' : ''}.</li>
          <li>Fertig, wenn sie deutlich aufgegangen ist und angenehm säuerlich-alkoholisch riecht.</li>
        </ul>`,
      { dur: hoursText(state.prefHours) + ' reifen' });
  }
  if (state.yeast === 'sauerteig') {
    const feed = mixStart - 6 * H;
    add(feed, 'Vorbereitung', 'Anstellgut auffrischen', `
      <ul class="step-list">
        <li>Starter 1 : 1 : 1 füttern (z. B. 40 g Anstellgut + 40 g Mehl + 40 g Wasser) – du brauchst später <b>${grams(r.starter)} g</b>, nimm also etwas mehr.</li>
        <li>Warm stellen (24–26 °C), bis er sich etwa verdoppelt hat: 4–8 h.</li>
        <li>Schwimmtest: Ein Teelöffel davon schwimmt im Wasser = startklar.</li>
      </ul>`, { dur: '4–8 h' });
  }

  // ---- Teig machen ----
  const lines = [];
  if (r.pref) {
    const isBiga = r.pref.type === 'biga';
    const prefWhere = isBiga ? 'in der Biga' : 'im Poolish';
    lines.push(r.mainWater >= 0.5
      ? `<b>${grams(r.mainWater)} g Wasser</b> (${r.waterTemp} °C) in die Schüssel geben, ${isBiga ? 'die Biga in kleine Stücke reißen und darin einweichen' : 'den Poolish dazugeben und verrühren'}.`
      : `${isBiga ? 'Die Biga in kleine Stücke reißen' : 'Den Poolish'} in die Schüssel geben – das gesamte Wasser steckt schon darin.`);
    if (r.mainYeast > 0) lines.push(`<b>${grams(r.mainYeast)} g ${yName}</b> darin auflösen.`);
    if (r.mainFlour >= 0.5) lines.push(`<b>${grams(r.mainFlour)} g Mehl</b> nach und nach einarbeiten.`);
    lines.push(`Nach 2–3 Minuten <b>${grams(r.salt)} g Salz</b> einkneten – erst jetzt, damit es die Hefe ${prefWhere} nicht bremst.`);
  } else if (state.yeast === 'sauerteig') {
    lines.push(`<b>${grams(r.addWater)} g Wasser</b> (${r.waterTemp} °C) in die Schüssel, <b>${grams(r.starter)} g Anstellgut</b> darin auflösen.`);
    lines.push(`<b>${grams(r.addFlour)} g Mehl</b> dazugeben und grob vermengen.`);
    lines.push(`Nach 2–3 Minuten <b>${grams(r.salt)} g Salz</b> einarbeiten.`);
  } else if (autoOn) {
    // Nach der Autolyse: Hefe im zurückgehaltenen Wasser lösen und einarbeiten, Salz erst danach.
    const yeastTxt = `<b>${grams(r.yeast)} g ${yName}</b> in den zurückgehaltenen <b>${grams(holdW)} g Wasser</b> auflösen`;
    if (state.kneading === 'hand') {
      lines.push(`${yeastTxt} und in den Autolyse-Teig einarbeiten: drücken, falten, bis die Hefe gleichmäßig verteilt ist.${solTxt}`);
      lines.push(`Erst jetzt <b>${grams(r.salt)} g Salz</b> zugeben und einkneten. Salz bremst die Hefe, deshalb nicht früher.`);
    } else {
      lines.push(`Den Autolyse-Teig in die Maschine geben. ${yeastTxt} und bei <b>niedriger Stufe</b> einarbeiten.${solTxt}`);
    }
  } else if (state.kneading === 'hand') {
    // Von Hand: Wasser und Hefe zuerst, dann das Mehl in Portionen – so entstehen keine Klumpen.
    lines.push(`<b>${grams(r.water)} g Wasser</b> (${r.waterTemp} °C) in eine große Schüssel geben und <b>${grams(r.yeast)} g ${yName}</b> darin auflösen.${solTxt}`);
    lines.push(`Die Hälfte vom Mehl (<b>${grams(r.flour * 0.5)} g</b>) einrühren, bis keine Klumpen mehr da sind. Dann <b>${grams(r.salt)} g Salz</b> und das restliche Mehl (insgesamt <b>${grams(r.flour)} g</b>) portionsweise einarbeiten.`);
  } else {
    // Maschine: Mehl und Hefe vorlegen, das Wasser in Etappen zugeben.
    lines.push(`<b>${grams(r.flour)} g Mehl</b> und <b>${grams(r.yeast)} g ${yName}</b> in die Schüssel geben. Frischhefe zerbröseln, Trockenhefe einfach untermischen.${solTxt}`);
    lines.push(`Etwa die Hälfte vom Wasser (<b>${grams(r.water * 0.5)} g</b>, ${r.waterTemp} °C) zugeben und bei <b>niedriger Stufe</b> laufen lassen, bis das Wasser gebunden ist.`);
  }
  // Zucker kommt mit dem Mehl (bei der Autolyse schon in den Autolyse-Schritt), Öl erst, wenn der Teig zusammenhält.
  if (r.sugar > 0 && !autoOn) lines.push(`<b>${grams(r.sugar)} g Zucker oder Honig</b> mit dem Mehl zugeben.`);
  const oilLine = r.oil > 0 ? `<b>${grams(r.oil)} g Olivenöl</b> erst jetzt zugeben, wenn der Teig schon zusammenhält, und gut einarbeiten.` : '';
  const isDirect = !r.pref && state.yeast !== 'sauerteig';
  if (state.kneading === 'hand') {
    lines.push(`Teig auf die Arbeitsfläche stürzen und <b>etwa 10 Minuten kneten</b>: dehnen, falten, aufschlagen („Slap & Fold“). ${state.hydration >= 66 ? 'Klebt am Anfang – nicht nachmehlen, sondern mit nassen Händen arbeiten.' : 'Nicht nachmehlen.'}`);
    if (oilLine) lines.push(`Nach 2–3 Minuten Kneten: ${oilLine}`);
    lines.push(`Dann <b>15 Minuten</b> abgedeckt im Haus ruhen lassen, damit sich der Kleber entspannt, und anschließend den Fenstertest machen.`);
  } else {
    const spiral = state.kneading === 'spirale';
    if (isDirect && !autoOn) lines.push(`Das restliche Wasser <b>schluckweise</b> zugeben – immer erst, wenn das letzte aufgenommen ist. Gibst du alles auf einmal dazu, entstehen Klumpen oder der Teig wird eine klebrige Pampe. Dabei das Tempo langsam steigern.`);
    if (isDirect) lines.push(`${autoOn ? 'Sobald die Hefe verteilt ist' : 'Wenn alles Wasser drin ist'}: <b>${grams(r.salt)} g Salz</b> zugeben, Tempo erhöhen und <b>3–4 Minuten</b> weiterkneten.`);
    if (oilLine) lines.push(`Danach: ${oilLine}`);
    lines.push(`Insgesamt <b>${spiral ? '12–15' : '8–12'} Minuten</b>. Der Teig löst sich vom Rand, beginnt zu „schnalzen“ und macht Plopp-Geräusche: Dann ist Luft eingearbeitet. Ziel-Teigtemperatur: <b>${r.ddt} °C</b> (nicht über ca. 24 °C).`);
  }
  lines.push(`Fertig ist er, wenn er glatt ist und sich ein Stück hauchdünn ausziehen lässt, ohne zu reißen (Fenstertest). ${state.kneading === 'hand' ? 'Dann noch einmal kurz falten und zu einer Kugel auf Spannung ziehen.' : 'Danach auf der Arbeitsfläche kurz „Slap & Fold“ und zu einer Kugel auf Spannung schleifen.'}`);
  if (autoOn) {
    add(mixStart - 30 * M, 'Teig', 'Autolyse – Mehl und Wasser vorab mischen', `
      <ul class="step-list">
        <li><b>${grams(r.flour)} g Mehl</b>${r.sugar > 0 ? ` mit <b>${grams(r.sugar)} g Zucker oder Honig</b>` : ''} und etwa ${Math.round((1 - holdW / r.water) * 100)} % vom Wasser (<b>${grams(r.water - holdW)} g</b>, ${r.waterTemp} °C) grob mit einem Löffel vermengen, nur bis kein trockenes Mehl mehr zu sehen ist.</li>
        <li>Trockene Stellen vom Schüsselrand abkratzen, damit sie nicht austrocknen.</li>
        <li><b>Wo?</b> Im Haus bei Raumtemperatur, abgedeckt, <b>30 Minuten</b>. Das Mehl quillt auf und der Kleber baut sich von selbst auf. Das Kneten geht danach leichter.</li>
        <li>Die restlichen <b>${grams(holdW)} g Wasser</b> für die Hefe zurückstellen.</li>
      </ul>`, { dur: '30 min im Haus', timer: 30 });
  }
  add(mixStart, 'Teig', 'Teig kneten', `<ul class="step-list">${lines.map((l) => `<li>${l}</li>`).join('')}</ul>`, { timer: 10, dur: 'ca. 30 min' });

  // Die Falt-Runden gehören zur Zeit im Haus vor dem Kühlschrank bzw. vor dem Kugelformen. Sie dürfen sie nicht überschneiden:
  // foldH ist ihr Anteil, der Rest (stockH) ist die ruhige Stockgare.
  const foldH = highHydration && split.before >= 0.75 ? Math.min(1.5, split.before) : 0;
  const stockH = split.before - foldH;
  if (foldH > 0) {
    add(fermentStart, 'Teig', 'Stretch & Folds – im Haus', `<p class="step-text">Bei ${state.hydration} % Wasser baust du Kraft durch Falten statt Kneten auf: Mit nassen Händen eine Seite des Teigs hochziehen und zur Mitte falten, Schüssel drehen, 4× wiederholen. <b>${foldH >= 1.25 ? '3–4 Runden' : '2 Runden'} im Abstand von 20–30 Minuten.</b> Dazwischen abgedeckt im Haus ruhen lassen.</p>`, { timer: 30, dur: hoursText(foldH) + ' im Haus' });
  }

  // ---- Stockgare / Kugeln / Kühlschrank ----
  const isLahmacun = style.topping === 'lahmacun';
  const shapeName = isPan ? (style.shape === 'rect' ? 'ins Blech' : 'in die Pfanne') : 'Kugeln formen';
  const divideText = isPan
    ? `<p class="step-text">${state.count > 1 ? `Teig in <b>${state.count} Stücke à ${grams(bw)} g</b> teilen. ` : ''}Zu einer lockeren Kugel formen und in eine leicht geölte, verschließbare Dose legen.</p>`
    : `<ul class="step-list">
        <li>Teig in <b>${state.count} Stücke à ${grams(bw)} g</b> teilen (Waage!).</li>
        <li>Zu straffen Kugeln formen: Ränder nach unten einschlagen, Kugel über die Arbeitsfläche zu dir ziehen, bis die Oberfläche gespannt ist. Unten zusammenkneifen.</li>
        <li>In eine leicht geölte Gärbox oder einzelne Dosen legen, mit Abstand, luftdicht abdecken.</li>
      </ul>`;

  if (r.fridgeHours > 0) {
    const intoFridge = fermentStart + split.before * H;
    if (stockH >= 0.5) {
      const short = stockH <= 1;
      add(fermentStart + foldH * H, 'Gare', short ? 'Teig entspannen – im Haus' : 'Stockgare – im Haus', `<p class="step-text"><b>Wo?</b> Im Haus bei Raumtemperatur (ca. ${state.roomTemp} °C), abgedeckt in der Schüssel.${short ? ' Kurz ruhen lassen, damit sich der Kleber entspannt und die Hefe anspringt. Danach lässt sich der Teig leichter zu Kugeln formen.' : ''}</p>`, { dur: hoursText(stockH) + ' im Haus' });
    }
    if (lateBalls(r)) {
      // Variante: erst der ganze Teig kalt (höchstens 24 h), dann Kugeln formen und weiter kalt stellen.
      const bulk = bulkColdHours(r);
      add(intoFridge, 'Gare', 'Ganzen Teig in den Kühlschrank', `<p class="step-text">Den Teig zu einer Kugel schleifen, in eine leicht geölte Schüssel oder Dose legen und luftdicht verschließen. <b>Wo?</b> Im Kühlschrank (${state.fridgeTemp} °C), <b>${hoursText(bulk)}</b>. Die Kugeln werden erst danach geformt.</p>`, { dur: hoursText(bulk) + ' im Kühlschrank' });
      add(intoFridge + bulk * H, 'Gare', 'Kugeln formen & wieder in den Kühlschrank', divideText + `<p class="step-text"><b>Wo?</b> Im Kühlschrank (${state.fridgeTemp} °C), luftdicht abgedeckt, weitere <b>${hoursText(r.fridgeHours - bulk)}</b>.</p>`, { dur: hoursText(r.fridgeHours - bulk) + ' im Kühlschrank' });
    } else {
      add(intoFridge, 'Gare', isPan ? 'Portionieren & in den Kühlschrank' : 'Kugeln formen & in den Kühlschrank', divideText + `<p class="step-text"><b>Wo?</b> Im Kühlschrank (${state.fridgeTemp} °C), luftdicht abgedeckt, <b>${hoursText(r.fridgeHours)}</b>.</p>`, { dur: hoursText(r.fridgeHours) + ' im Kühlschrank' });
    }
    if (split.after > 0) {
      add(T - split.after * H, 'Gare', isPan ? 'Aus dem Kühlschrank – ' + shapeName : 'Aus dem Kühlschrank – im Haus akklimatisieren', isPan
        ? `<p class="step-text">${style.shape === 'rect' ? 'Blech' : 'Pfanne'} mit 1–2 EL Olivenöl einfetten, Teig hineinlegen und mit geölten Fingern Richtung Rand drücken. Zieht er sich zurück: 15 min ruhen lassen, nochmal. <b>Wo?</b> Im Haus, abgedeckt, <b>${hoursText(split.after)}</b> – er soll den Boden locker füllen und sichtbar aufgehen.</p>`
        : `<p class="step-text"><b>Wo?</b> Im Haus bei Raumtemperatur, abgedeckt in der Box, <b>${hoursText(split.after)}</b>. Kalter Teig reißt leichter beim Ausziehen, 2–5 Stunden im Haus sind üblich. Mach vor dem Backen den Fingertest.</p>`,
        { dur: hoursText(split.after) + ' im Haus' });
    } else {
      add(T - 10 * M, 'Gare', 'Kalt backen – direkt aus dem Kühlschrank', `<p class="step-text">Die Kugeln <b>ohne Wartezeit</b> aus dem Kühlschrank nehmen und sofort verarbeiten, wie es manche Profis machen. Kalter Teig ist fester und springt beim Ausziehen eher zurück. Ooni, Gozney und Baking Steel empfehlen deshalb 2–5 Stunden im Haus. Reißt der Teig oder zieht er sich zusammen: 15–20 Minuten abgedeckt ruhen lassen.</p>`, {});
    }
  } else {
    if (stockH >= 0.5) {
      add(fermentStart + foldH * H, 'Gare', 'Stockgare – im Haus', `<p class="step-text"><b>Wo?</b> Im Haus bei Raumtemperatur (ca. ${state.roomTemp} °C), abgedeckt in einer leicht geölten Schüssel.${isLahmacun ? ' Der Teig soll sich ungefähr <b>verdoppeln</b>.' : ' Luftdicht abdecken.'}</p>`, { dur: hoursText(stockH) + ' im Haus' });
    }
    add(T - split.after * H, 'Gare', isPan ? 'Teig ' + shapeName : 'Kugeln formen', isPan
      ? `<p class="step-text">${style.shape === 'rect' ? 'Blech' : 'Pfanne'} mit 1–2 EL Olivenöl einfetten${state.count > 1 ? `, Teig in ${state.count} Stücke à ${grams(bw)} g teilen` : ''}, Teig hineinlegen und mit geölten Fingern zum Rand drücken. Abgedeckt <b>${hoursText(split.after)}</b> gehen lassen.</p>`
      : isLahmacun
        ? `<ul class="step-list">
            <li>Den aufgegangenen Teig mit der Faust entgasen und auf die Arbeitsfläche stürzen.</li>
            <li>In <b>${state.count} gleich große Stücke à ${grams(bw)} g</b> teilen und zu Kugeln auf Spannung schleifen (mit der Hand auf der Arbeitsfläche kreisen).</li>
            <li><b>Wo?</b> Im Haus, abgedeckt, <b>15–20 Minuten</b> ruhen lassen. Das Gluten entspannt sich, und die Fladen lassen sich viel besser ausrollen.</li>
          </ul>`
        : divideText + `<p class="step-text"><b>Wo?</b> Im Haus bei Raumtemperatur, abgedeckt in der Box, <b>${hoursText(split.after)}</b> gehen lassen.</p>`,
      { dur: hoursText(split.after) + ' im Haus' });
  }

  // ---- Ofen & Belag ----
  const isLahm = style.topping === 'lahmacun';
  const preheat = state.ovenTemp >= 380 ? 30 : 60;
  const ovenText = ovenPreheatText(style);
  add(T - preheat * M, 'Backen', 'Ofen vorheizen', ovenText, { dur: preheat + ' min' });
  if (isLahm) {
    // Die Masse wird zubereitet, während der Teig geht; die Zeit dafür liegt vor dem Teilen des Teigs.
    add(Math.max(fermentStart + 10 * M, T - 90 * M), 'Belag', 'Hackfleischmasse zubereiten', lahmacunMassSteps(), { dur: 'ca. 20 min' });
  }
  if (!isLahm) add(T - Math.min(45, preheat - 10) * M, 'Backen', 'Belag vorbereiten', `
    <ul class="step-list">
      <li>Tomaten: passierte Tomaten oder San Marzano mit der Hand zerdrücken, mit einer Prise Salz würzen – nicht kochen.</li>
      <li>Mozzarella zupfen und in einem Sieb abtropfen lassen (Fior di Latte ist trockener als Büffel).</li>
      <li>Basilikum, gutes Olivenöl und ${isPan ? 'Käse für den Rand' : 'Grieß (Semola) für Arbeitsfläche und Schieber'} bereitstellen.</li>
      <li>Alle Zutaten auf <b>Raumtemperatur</b>. Warme Soße lässt den Teig „schwitzen“, dann klebt er fest.</li>
    </ul>`);
  add(T - 5 * M, 'Backen', isPan ? 'Belegen' : isLahm ? 'Ausrollen & belegen' : 'Ausziehen & belegen', shapingText(style), {});
  const r2 = r.bake;
  add(T, 'Backen', 'Backen!', bakeText(style, r2), { timer: Math.max(1, Math.round(((r2.min + r2.max) / 2) / 60)), timerSec: Math.round((r2.min + r2.max) / 2), dur: bakeRange(r2) });
  add(T + 2 * M, 'Servieren', isLahm ? 'Servieren' : 'Abkühlen & schneiden', isLahm ? `
    <ul class="step-list">
      <li>Knusprig essen, direkt nach dem Backen.</li>
      <li>Oder weicher: den Lahmacun kurz abdecken. Dabei bildet sich Kondenswasser, und der Fladen wird weicher und lässt sich aufrollen. Der Rand bleibt trotzdem knusprig.</li>
      <li>Nach Belieben mit einem Spritzer Zitronensaft und Salat zusammenrollen.</li>
    </ul>` : `
    <ul class="step-list">
      <li>Die Pizza auf ein <b>Abkühlgitter</b> legen, nicht auf einen Teller. So kann der Dampf unten entweichen und der Boden wird nicht matschig.</li>
      <li>Frisches Basilikum kurz zwischen den Händen klatschen – das setzt die Aromen frei – und mit etwas gutem Olivenöl auf die Pizza geben.</li>
      <li>Mit einer <b>Schere</b> schneiden statt mit dem Pizzaschneider. Der luftige Rand wird nicht zusammengedrückt.</li>
    </ul>`, {});

  steps.sort((a, b) => a.at - b.at);
  // Die ID hängt nur am Titel (nicht an der Reihenfolge), damit Häkchen erhalten bleiben, wenn Optionen Schritte verschieben.
  const usedIds = {};
  steps.forEach((s) => {
    const base = 's-' + s.title.replace(/\W+/g, '').slice(0, 24);
    usedIds[base] = (usedIds[base] || 0) + 1;
    s.id = usedIds[base] > 1 ? base + '-' + usedIds[base] : base;
  });
  return steps;
}

function ovenPreheatText(style) {
  const t = state.ovenTemp;
  if (state.ovenId === 'pizza' || state.ovenId === 'electric' || t >= 380) {
    return `<p class="step-text">Pizzaofen auf <b>${t} °C</b> bringen. Die Temperatur des <b>Steins</b> zählt – mit dem Infrarot-Thermometer in der Mitte messen. Nach jeder Pizza 1–2 min nachheizen lassen.</p>`;
  }
  if (style.shape !== 'round') {
    return `<p class="step-text">Backofen auf <b>${t} °C</b> Ober-/Unterhitze vorheizen. Rost auf die <b>unterste Schiene</b> – so bekommt der Boden die meiste Hitze.</p>`;
  }
  if (state.ovenId === 'stone') {
    return `<p class="step-text">Pizzastein oder -stahl auf die <b>zweitoberste Schiene</b>, Ofen auf Maximum (<b>${t} °C</b>) und mindestens <b>45–60 Minuten</b> vorheizen. Stahl speichert mehr Hitze als Stein. Die letzten 5 Minuten den Grill einschalten.</p>`;
  }
  return `<p class="step-text">Ofen auf <b>${t} °C</b> (höchste Stufe, Ober-/Unterhitze) vorheizen und ein umgedrehtes Backblech mit aufheizen – darauf wird die Pizza wie auf einem Stein gebacken.</p>`;
}

function shapingText(style) {
  if (style.topping === 'lahmacun') {
    return `<ul class="step-list">
      <li>Die Arbeitsfläche leicht bemehlen. Immer nur einen Teigling herausnehmen, die anderen bleiben abgedeckt, sonst bildet sich eine Kruste.</li>
      <li>Den Teigling flach drücken und mit dem <b>Nudelholz gleichmäßig hauchdünn</b> auf etwa ${state.diameter} cm ausrollen. Bei Bedarf etwas Mehl nachnehmen.</li>
      <li>Zieht sich der Fladen wieder zusammen, kurz zur Seite legen, den nächsten ausrollen und dann tauschen. Du kannst alle Fladen vorab ausrollen und danach in einem Rutsch belegen.</li>
      <li><b>2 Esslöffel Hackfleischmasse</b> pro Fladen auftragen und bis ganz an den Rand verteilen, aber nicht darüber hinaus, sonst klebt sie am Schieber. Authentisch macht man das mit den Fingern.</li>
      <li>Den Schieber mit etwas Mehl bestäuben (ein gelochter lässt überschüssiges Mehl durchfallen) und den Fladen in den Ofen schieben.</li>
    </ul>`;
  }
  if (style.stretch === 'roll') {
    return `<ul class="step-list"><li>Kugel auf der bemehlten Fläche flach drücken und mit dem <b>Nudelholz hauchdünn</b> (2–3 mm) ausrollen – bei der Romana ausdrücklich erlaubt.</li><li>Auf den bemehlten Schieber legen, dünn belegen.</li></ul>`;
  }
  if (style.stretch === 'pan') {
    return `<ul class="step-list"><li>Teig mit geölten Fingern einmal sanft bis in die Ecken nachdrücken – Luftblasen bleiben drin.</li><li>${style.id === 'detroit' ? 'Käse (am besten gewürfelt) bis ganz an den Rand verteilen, Tomatensoße in Streifen <b>oben drauf</b>.' : 'Soße dünn verstreichen, Käse und Belag verteilen.'}</li></ul>`;
  }
  return `<ul class="step-list">
    <li>Teigball mit reichlich <b>Grieß (Semola)</b> bestäuben. Klebt er noch an der Box, erst mit Grieß lösen – nicht gewaltsam herausziehen, sonst zieht er sich später immer wieder zusammen.</li>
    <li>Mit den Fingerspitzen Luft von der Mitte nach außen in den Rand schieben – <b>1,5–2 cm Rand</b> frei lassen, den Rand nicht plattdrücken.</li>
    <li>Über die Handrücken drehen und durch die Schwerkraft auf ${state.diameter} cm dehnen. <b>Kein Nudelholz</b> – es drückt die Luft aus dem Rand. Die letzten Zentimeter gehen leichter auf dem Schieber.</li>
    <li>Reißt ein Loch, das Stück einfach überlappen und leicht andrücken. Große Luftblasen vor dem Belegen zerdrücken, sonst verbrennen sie.</li>
    <li>Auf den bemehlten Schieber (am besten gelocht), zügig und sparsam belegen, keine Soße auf den Rand. Vor dem Einschießen immer den <b>Rütteltest</b>: Rutscht die Pizza?</li>
  </ul>`;
}

function bakeText(style, bake) {
  const t = state.ovenTemp;
  const time = bakeRange(bake);
  if (style.topping === 'lahmacun') {
    return `<p class="step-text">Bei <b>${t} °C</b> etwa <b>${time}</b> backen. Als Anhalt aus dem Rezept: Im Haushaltsofen bei höchster Stufe (ca. 250 °C) rund 8 Minuten, in einem Ofen mit Pizza-Funktion bei 340 °C etwa 2,5 Minuten.</p>
    <ul class="step-list">
      <li>Fertig ist der Fladen, wenn der Rand goldbraun und der Boden knusprig geröstet ist. Je kürzer er backt, desto saftiger bleibt das Hackfleisch.</li>
      <li>Immer nur einen Fladen auf einmal backen, am besten auf einem vorgeheizten Stein, Stahl oder umgedrehten Blech.</li>
    </ul>`;
  }
  if (t >= 380) {
    return `<p class="step-text">Einschießen und nach ca. 20–30 Sekunden mit dem Drehschieber drehen, dann alle 15–20 Sekunden. Gesamt <b>${time}</b>. Zum Schluss für ein paar Sekunden anheben, damit die Oberseite Farbe bekommt.</p>
    <ul class="step-list">
      <li>Pizza erst drehen, wenn der Boden angebacken und fest ist.</li>
      <li>Beim Drehen immer genau auf <b>dieselbe Stelle</b> zurücklegen. Auf einer frischen, heißen Stelle verbrennt der Boden.</li>
      <li>Ist der Stein zu heiß, hilft ein Pizzagitter (Screen) oder kurzes Anheben zur Oberhitze.</li>
      <li>Zum Herausholen den Drehschieber nehmen, nicht den bemehlten Schieber – sonst brennt der Grieß darauf an und die nächste Pizza klebt.</li>
    </ul>`;
  }
  if (style.shape !== 'round') {
    return `<p class="step-text">${time} backen, bis der Rand dunkel karamellisiert ist. Mit einem Spatel unter den Boden schauen – goldbraun und knusprig? Dann 2–3 min im Blech ruhen lassen und mit dem Spatel herausheben.</p>`;
  }
  return `<p class="step-text">Pizza auf den Stein/das Blech schießen und <b>${time}</b> backen${state.ovenId === 'stone' ? ' – die letzte Minute mit Grill für die Oberseite' : ''}. Fertig, wenn der Rand goldbraun ist und der Käse blubbert.</p>`;
}

// ============================================================
// Ansicht: Backplan
// ============================================================
function toLocalInput(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function renderPlan() {
  // Ohne gewählten Zeitpunkt den Vorschlag festhalten, sonst ändern sich Uhrzeiten und Häkchen bei jedem Reglerzug.
  // Ein automatisch gesetzter Zeitpunkt wird neu vorgeschlagen, sobald er nicht mehr zur Vorlaufzeit passt (z. B. am nächsten Tag).
  if (!state.bakeAt || (state.bakeAtAuto && new Date(state.bakeAt) < new Date(Date.now() + planLeadHours() * 3600000))) {
    state.bakeAt = defaultBakeAt().toISOString(); state.bakeAtAuto = true; persist();
  }
  const r = compute();
  const style = currentStyle();
  const steps = buildSteps(r);
  const bake = bakeAtDate();
  const first = steps[0].at;
  const now = new Date();
  const late = first < now;
  const earliest = new Date(now.getTime() + planLeadHours() * 3600000);

  // nächste Termine für Schnellauswahl
  const quick = [];
  for (let i = 0; i < 6 && quick.length < 4; i++) {
    const d = new Date(); d.setDate(d.getDate() + i); d.setHours(19, 0, 0, 0);
    if (d > earliest) quick.push(d);
  }

  const nowIdx = steps.findIndex((s, i) => s.at <= now && (!steps[i + 1] || steps[i + 1].at > now));

  $('#view-plan').innerHTML = `
    <section class="hero">
      <h1>Dein <em>Backplan</em></h1>
      <p>${state.count} × ${style.name} · ${hoursLong(state.totalHours)} Gare${r.pref ? ' + ' + (r.pref.type === 'poolish' ? 'Poolish' : 'Biga') : ''}${state.yeast === 'sauerteig' ? ' · Sauerteig' : ''}</p>
    </section>

    <div class="card when-card">
      <label class="field-label" for="bakeAt">Wann soll die erste Pizza in den Ofen?</label>
      <input class="when-input" type="datetime-local" id="bakeAt" value="${toLocalInput(bake)}">
      <div class="quick-when">${quick.map((d) => `<button data-when="${d.toISOString()}">${dayLabel(d)} · 19:00</button>`).join('')}</div>
      <div class="start-banner ${late ? 'late' : ''}">
        <div class="info-icon ${late ? 'ic-warn' : 'ic-fire'}">${late ? ICONS.warn : ICONS.clock}</div>
        <div>
          <div class="lbl">${late ? 'Zu knapp – du hättest schon anfangen müssen:' : 'Du startest:'}</div>
          <div class="big">${WD_LONG[first.getDay()]}, ${clock(first)} Uhr</div>
          <div class="lbl">${late ? `Frühester Backtermin: ${dayLabel(earliest)} ${clock(earliest)} – oder kürzere Gare wählen.` : relTime(first)}</div>
        </div>
      </div>
    </div>

    <div class="card" style="margin-top:12px">
      <h3 style="margin:0 0 2px;font-size:16px">Wo ruht der Teig?</h3>
      <p style="margin:0;color:var(--text-2);font-size:13.5px">Alle Ruhephasen der Reihe nach – im Haus oder im Kühlschrank.</p>
      <div class="rest-list">${restListHtml(r)}</div>
    </div>

    <div class="plan-tools">
      <button class="btn" data-action="ics">${ICONS.cal}In Kalender</button>
      <button class="btn" data-action="reset-done">${ICONS.reset}Zurücksetzen</button>
    </div>

    <div class="card" style="margin-top:12px">
      <div class="cook-toggle">
        <div><div class="field-label">Koch-Modus<small>Bildschirm bleibt an. Timer brauchen die offene App – also nicht wegwischen.</small></div></div>
        <button class="switch ${cookMode ? 'on' : ''}" data-action="cookmode" role="switch" aria-checked="${cookMode}" aria-label="Koch-Modus"></button>
      </div>
    </div>

    <div class="section">
      <div class="section-head"><h2 class="section-title">Schritt für Schritt</h2></div>
      <div class="timeline">
        ${steps.map((s, i) => {
          const done = !!state.done[planKey() + s.id];
          return `
          <div class="step ${done ? 'done' : ''} ${i === nowIdx && !done ? 'now' : ''}" data-step="${s.id}">
            <div class="step-time"><div class="d">${dayLabel(s.at)}</div><div class="t">${clock(s.at)}</div></div>
            <div class="step-body">
              <div class="step-head">
                <div style="flex:1"><div class="step-phase">${s.phase}</div><h4>${s.title}</h4></div>
                <button class="check" data-action="toggle-done" data-id="${s.id}" aria-label="Schritt erledigt" aria-pressed="${done}">${ICONS.check}</button>
              </div>
              ${s.body}
              ${s.dur ? `<div class="step-dur">${ICONS.clock}${s.dur}</div>` : ''}
              ${s.timer ? `<div><button class="timer-btn" data-action="timer" data-id="${s.id}" data-sec="${s.timerSec || s.timer * 60}">${ICONS.play}<span>Timer ${secondsText(s.timerSec || s.timer * 60)}</span></button></div>` : ''}
            </div>
          </div>`;
        }).join('')}
      </div>
    </div>

    ${shoppingHtml(r)}
  `;
  updateTimerButtons();
}

function relTime(d) {
  const diff = d - new Date();
  const h = diff / 3600000;
  if (h < 1) return 'in ' + Math.max(1, Math.round(h * 60)) + ' Minuten';
  if (h < 48) return 'in ' + fmt(Math.round(h)) + ' Stunden';
  return 'in ' + fmt(Math.round(h / 24)) + ' Tagen';
}

// Häkchen gelten für genau einen Backtermin (auf die Minute), auch wenn er automatisch vorgeschlagen wird.
function planKey() { return bakeAtDate().toISOString().slice(0, 16) + '|'; }

// ---- Lahmacun: Hackfleischmasse (Rezept für 8 Fladen, skaliert auf die gewählte Anzahl) ----
function lahmacunMass() {
  const f = state.count / 8;
  const n = (v) => { const x = Math.round(v * f * 2) / 2; return fmt(x, x % 1 ? 1 : 0); }; // Stückzahlen auf halbe genau
  const g = (v) => fmt(Math.max(1, Math.round(v * f))) + ' g';
  return {
    items: [
      ['Rinderhack (Mett)', g(400)],
      ['Zwiebeln, mittelgroß', n(2) + ' Stück'],
      ['Tomaten, mittelgroß', n(3) + ' Stück'],
      ['Spitzpaprika, grün und rot', n(2) + ' Stück'],
      ['Knoblauchzehen', n(2) + ' Stück'],
      ['Tomatenmark', g(20)],
      ['Paprikamark', g(20)],
      ['Olivenöl', g(20)],
      ['Feines Salz', g(10)],
      ['Chiliflocken (Pul Biber)', g(5)],
      ['Oregano', g(5)],
      ['Glatte Petersilie', f === 1 ? '⅓ Bund' : 'ca. ' + fmt(Math.max(0.1, Math.round(f / 3 * 10) / 10), 1) + ' Bund'],
      ['Schwarzer Pfeffer', 'etwas']
    ],
    perFlat: 50
  };
}

function lahmacunMassHtml() {
  const m = lahmacunMass();
  return `
    <div class="section">
      <div class="section-head"><h2 class="section-title">Hackfleischmasse</h2><span class="section-hint">für ${state.count} Lahmacun</span></div>
      <div class="card shopping"><ul>${m.items.map(([a, b]) => `<li><span>${a}</span><span class="amt">${b}</span></li>`).join('')}</ul>
        <p class="step-text" style="margin-top:10px">Pro Fladen kommen etwa <b>2 Esslöffel</b> Masse drauf (ca. ${m.perFlat} g). Die Zubereitung steht im Backplan.</p>
        <p class="step-text"><b>Geschmack:</b> Das sind die Mengen aus dem Rezept von Teichners Pizza Palace. Andere Rezepte nehmen weniger Salz (rund die Hälfte, 5–7 g auf 400 g Fleisch) und weniger Chiliflocken (2–3 g). Oregano kommt dort selten vor, Kreuzkümmel dafür öfter. Lamm ist die klassische Fleischwahl, Rind funktioniert genauso. Beim ersten Mal lieber etwas vorsichtiger würzen und eine kleine Probe braten.</p>
      </div>
    </div>`;
}

function lahmacunMassSteps() {
  return `<ul class="step-list">
    <li>Zwiebeln vierteln, Knoblauch grob schneiden, Tomaten vierteln (den Strunk entfernen), Spitzpaprika und Petersilie grob schneiden.</li>
    <li>Alles zusammen mit Tomatenmark, Paprikamark, Olivenöl, Salz, Chiliflocken, Oregano und Pfeffer in den Mixer geben und <b>nur kurz, grob</b> mixen. Die Masse soll sämig sein, aber nicht zu fein oder breiig.</li>
    <li>Das Hackfleisch in eine Schüssel geben, die Gemüsemasse dazu und beides mit den Händen gut durchkneten.</li>
    <li>Rohes Hackfleisch bis zum Belegen <b>im Kühlschrank</b> lassen.</li>
    <li>Wer will, macht die Masse schon am Vortag und lässt sie im Kühlschrank durchziehen. Das bringt nur wenig, es geht auch am selben Tag.</li>
  </ul>`;
}

function shoppingHtml(r) {
  const style = currentStyle();
  if (style.topping === 'lahmacun') {
    const m = lahmacunMass();
    const items = [
      ['Mehl (Tipo 00 oder Type 405)', grams(r.flour) + ' g'],
      [YEASTS[state.yeast].name, state.yeast === 'sauerteig' ? grams(r.starter) + ' g' : grams(r.yeast) + ' g'],
      ['Olivenöl für den Teig', grams(r.oil) + ' g'],
      ...m.items,
      ['Mehl zum Ausrollen', 'etwas']
    ];
    return `
    <div class="section">
      <div class="section-head"><h2 class="section-title">Einkaufsliste</h2><span class="section-hint">für Lahmacun</span></div>
      <div class="card shopping"><ul>${items.map(([a, b]) => `<li><span>${a}</span><span class="amt">${b}</span></li>`).join('')}</ul>
        <button class="btn block ghost" style="margin-top:12px" data-action="share-shopping">${ICONS.share}Liste teilen</button>
      </div>
    </div>`;
  }
  const area = pizzaArea(style.shape === 'rect' ? 'rect' : 'round', sizeObj()) * state.count;
  const sauce = area * (style.shape === 'round' ? 0.11 : 0.14);
  const cheese = area * (style.id === 'detroit' ? 0.24 : style.shape === 'round' ? 0.12 : 0.16);
  const flourBuy = r.flour;
  const items = [
    ['Mehl', grams(flourBuy) + ' g'],
    [YEASTS[state.yeast].name, state.yeast === 'sauerteig' ? grams(r.starter) + ' g' : grams(r.yeast) + ' g'],
    ['Tomaten (passiert / San Marzano)', fmt(Math.ceil(sauce / 10) * 10) + ' g'],
    [style.id === 'detroit' ? 'Käse (Mozzarella + Cheddar, gewürfelt)' : 'Mozzarella / Fior di Latte', fmt(Math.ceil(cheese / 10) * 10) + ' g'],
    ['Basilikum', '1 Bund'],
    ['Olivenöl extra vergine', 'zum Beträufeln' + (style.shape !== 'round' ? ' + Blech' : '')]
  ];
  if (style.shape === 'round') items.push(['Hartweizengrieß', 'für den Schieber']);
  return `
    <div class="section">
      <div class="section-head"><h2 class="section-title">Einkaufsliste</h2><span class="section-hint">für ${style.name}</span></div>
      <div class="card shopping"><ul>${items.map(([a, b]) => `<li><span>${a}</span><span class="amt">${b}</span></li>`).join('')}</ul>
        <button class="btn block ghost" style="margin-top:12px" data-action="share-shopping">${ICONS.share}Liste teilen</button>
      </div>
    </div>`;
}

// ============================================================
// Timer, Koch-Modus, Kalender, Teilen
// ============================================================
let audioCtx = null;
function beep() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const t0 = audioCtx.currentTime;
    [0, 0.35, 0.7].forEach((off) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = 'sine'; o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, t0 + off);
      g.gain.exponentialRampToValueAtTime(0.4, t0 + off + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + off + 0.28);
      o.connect(g).connect(audioCtx.destination);
      o.start(t0 + off); o.stop(t0 + off + 0.3);
    });
  } catch (e) { /* kein Audio */ }
  if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 200]);
}

function toggleTimer(id, sec) {
  if (timers[id] && !timers[id].finished) { delete timers[id]; updateTimerButtons(); return; }
  if (timers[id] && timers[id].finished) { delete timers[id]; updateTimerButtons(); return; }
  try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume(); } catch (e) { /* */ }
  timers[id] = { end: Date.now() + sec * 1000, total: sec };
  updateTimerButtons();
  toast('Timer läuft – App bitte offen lassen');
}

function updateTimerButtons() {
  $$('.timer-btn').forEach((btn) => {
    const t = timers[btn.dataset.id];
    const span = $('span', btn);
    const sec = Number(btn.dataset.sec);
    if (!t) {
      btn.className = 'timer-btn';
      btn.innerHTML = ICONS.play + `<span>Timer ${secondsText(sec)}</span>`;
      return;
    }
    const left = Math.max(0, Math.round((t.end - Date.now()) / 1000));
    if (left === 0) {
      btn.className = 'timer-btn finished';
      btn.innerHTML = ICONS.check + '<span>Fertig!</span>';
    } else {
      btn.className = 'timer-btn running';
      btn.innerHTML = ICONS.stop + `<span>${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}</span>`;
    }
    void span;
  });
}

// Läuft der Browser im Hintergrund, pausiert iOS die App. Die Endzeit steht fest,
// deshalb wird beim Zurückkehren sofort geprüft und nachgeholt.
function checkTimers() {
  let any = false;
  Object.entries(timers).forEach(([id, t]) => {
    any = true;
    if (!t.finished && Date.now() >= t.end) {
      t.finished = true;
      beep();
      toast('⏰ Timer abgelaufen!');
    }
  });
  if (any && currentView === 'plan') updateTimerButtons();
}
setInterval(checkTimers, 1000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') checkTimers();
});

async function setCookMode(on) {
  cookMode = on;
  if (on) {
    try {
      if ('wakeLock' in navigator) {
        wakeLock = await navigator.wakeLock.request('screen');
        toast('Bildschirm bleibt an');
      } else {
        toast('Dein Browser unterstützt das leider nicht');
        cookMode = false;
      }
    } catch (e) { toast('Konnte Bildschirm nicht wach halten'); cookMode = false; }
  } else if (wakeLock) {
    try { await wakeLock.release(); } catch (e) { /* */ }
    wakeLock = null;
  }
  const sw = $('[data-action="cookmode"]');
  if (sw) { sw.classList.toggle('on', cookMode); sw.setAttribute('aria-checked', cookMode); }
}
document.addEventListener('visibilitychange', () => {
  if (cookMode && document.visibilityState === 'visible' && 'wakeLock' in navigator) {
    navigator.wakeLock.request('screen').then((l) => { wakeLock = l; }).catch(() => {});
  }
});

function icsDate(d) {
  return d.getUTCFullYear() + String(d.getUTCMonth() + 1).padStart(2, '0') + String(d.getUTCDate()).padStart(2, '0') + 'T' +
    String(d.getUTCHours()).padStart(2, '0') + String(d.getUTCMinutes()).padStart(2, '0') + '00Z';
}
function stripHtml(h) {
  const div = document.createElement('div');
  div.innerHTML = h.replace(/<li>/g, '\n• ').replace(/<\/p>/g, '\n');
  return div.textContent.replace(/\n{2,}/g, '\n').trim();
}
function icsEscape(s) { return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n'); }

// Zeilen länger als 75 Byte werden nach RFC 5545 umgebrochen (Folgezeilen beginnen mit einem Leerzeichen).
function foldIcsLine(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out = [];
  let cur = '';
  for (const ch of line) {
    const limit = out.length === 0 ? 75 : 74; // Folgezeilen haben ein Leerzeichen vorweg
    if (enc.encode(cur + ch).length > limit) { out.push(cur); cur = ''; }
    cur += ch;
  }
  out.push(cur);
  return out.join('\r\n ');
}

async function exportIcs() {
  const r = compute();
  const now = Date.now();
  // Vergangene Schritte brauchen keinen Kalendereintrag. Die UID bleibt je Backtermin und Schritt gleich,
  // damit ein erneuter Import den Eintrag aktualisiert statt zu verdoppeln.
  const steps = buildSteps(r).filter((s) => s.at.getTime() > now);
  if (!steps.length) { toast('Alle Schritte liegen schon in der Vergangenheit'); return; }
  const style = currentStyle();
  const stamp = icsDate(new Date());
  const bakeKey = bakeAtDate().toISOString().replace(/\W/g, '');
  const ev = steps.map((s) => [
    'BEGIN:VEVENT',
    `UID:impasto-${bakeKey}-${s.id}@impasto`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${icsDate(s.at)}`,
    `DTEND:${icsDate(new Date(s.at.getTime() + 15 * 60000))}`,
    `SUMMARY:${icsEscape('🍕 ' + s.title)}`,
    `DESCRIPTION:${icsEscape(stripHtml(s.body))}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(s.title)}`, 'TRIGGER:PT0M', 'END:VALARM',
    'END:VEVENT'
  ].map(foldIcsLine).join('\r\n'));
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Impasto//Pizza//DE', 'CALSCALE:GREGORIAN', ...ev, 'END:VCALENDAR'].join('\r\n');
  const name = `pizza-${style.id}.ics`;
  const file = new File([ics], name, { type: 'text/calendar' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Pizza-Backplan' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast('Kalender-Datei erstellt');
}

function recipeText() {
  const r = compute();
  const style = currentStyle();
  const y = YEASTS[state.yeast].name;
  const L = [];
  L.push(`🍕 ${state.count} × ${style.name} à ${grams(effectiveBallWeight())} g`);
  L.push(`${fmt(state.hydration)} % Hydration · ${hoursLong(state.totalHours)} Gare${r.fridgeHours ? ` (${hoursText(r.fridgeHours)} Kühlschrank)` : ''} · ${state.ovenTemp} °C`);
  L.push('');
  if (r.pref) {
    L.push(`${r.pref.type === 'poolish' ? 'Poolish' : 'Biga'} (${hoursText(r.pref.hours)} vorher):`);
    L.push(`• ${grams(r.pref.flour)} g Mehl`, `• ${grams(r.pref.water)} g Wasser`, `• ${grams(r.pref.yeast)} g ${y}`, '');
    L.push('Hauptteig:');
    L.push(`• ${grams(r.mainFlour)} g Mehl`, `• ${grams(r.mainWater)} g Wasser (${r.waterTemp} °C)`, `• ${grams(r.salt)} g Salz`);
    if (r.mainYeast > 0) L.push(`• ${grams(r.mainYeast)} g ${y}`);
  } else if (r.yeastType === 'sauerteig') {
    L.push(`• ${grams(r.starter)} g Anstellgut`, `• ${grams(r.addFlour)} g Mehl`, `• ${grams(r.addWater)} g Wasser (${r.waterTemp} °C)`, `• ${grams(r.salt)} g Salz`);
  } else {
    L.push(`• ${grams(r.flour)} g Mehl`, `• ${grams(r.water)} g Wasser (${r.waterTemp} °C)`, `• ${grams(r.salt)} g Salz`, `• ${grams(r.yeast)} g ${y}`);
  }
  if (r.oil > 0) L.push(`• ${grams(r.oil)} g Olivenöl`);
  if (r.sugar > 0) L.push(`• ${grams(r.sugar)} g Zucker/Honig`);
  L.push('', `Mehl: ${r.flourRec.best}`, `Backen: ${bakeRange(r.bake)} bei ${state.ovenTemp} °C`);
  if (style.topping === 'lahmacun') {
    L.push('', `Hackfleischmasse (für ${state.count} Lahmacun, pro Fladen ca. 2 EL):`);
    lahmacunMass().items.forEach(([a, b]) => L.push(`• ${a}: ${b}`));
  }
  return L.join('\n');
}

async function shareText(text, title) {
  if (navigator.share) {
    try { await navigator.share({ title, text }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(text); toast('In die Zwischenablage kopiert'); }
  catch (e) { toast('Teilen nicht möglich'); }
}

// ============================================================
// Ansicht: Wissen
// ============================================================
function renderWissen() {
  const tabs = [['mehl', 'Mehl'], ['hefe', 'Hefe'], ['gare', 'Gare'], ['technik', 'Technik'], ['hilfe', 'Hilfe']];
  let body = '';
  if (kbTab === 'mehl') {
    body = `
      <div class="card kb-text">
        <h3>Was bedeutet der W-Wert?</h3>
        <p>Der <b>W-Wert</b> beschreibt die Backkraft eines Mehls – wie viel Wasser es binden und wie lange der Kleber eine Gare durchhält. Je länger der Teig gehen soll und je mehr Wasser drin ist, desto stärker muss das Mehl sein.</p>
        <p>Deutsche Mehltypen (405, 550, 1050) sagen nur, wie viel Mineralstoffe drin sind – <b>nicht</b> wie stark das Mehl ist. Darum lieber auf den Eiweißgehalt (Protein) auf der Packung achten: ab ca. 12 % wird es pizzatauglich für lange Gare.</p>
        <table class="mini">
          <tr><th>Gare</th><th>Empfohlen</th></tr>
          <tr><td>bis 10 h</td><td>W 180–240</td></tr>
          <tr><td>10–24 h</td><td>W 240–290</td></tr>
          <tr><td>24–48 h</td><td>W 280–320</td></tr>
          <tr><td>über 48 h</td><td>W 310–360</td></tr>
        </table>
        <p style="margin-top:10px">Ab 70 % Hydration kommen nochmal ca. 20–40 W dazu.</p>
      </div>
      <div class="section-head" style="margin-top:22px"><h2 class="section-title">Mehlsorten</h2></div>
      ${FLOURS.map((f) => `
        <div class="card flour-item">
          <h3>${f.name}</h3>
          <div class="specs"><span>Protein ${f.protein}</span>${f.w !== '—' ? `<span>${f.w}</span>` : ''}${f.supermarket ? '<span class="sm">Supermarkt</span>' : ''}</div>
          <p>${f.use}</p>
        </div>`).join('')}`;
  } else if (kbTab === 'hefe') {
    const rows = [[4, 0], [8, 0], [12, 0], [24, 0], [24, 20], [48, 44], [72, 68]].map(([t, f]) => {
      const room = t - f;
      const eff = effectiveHours(room, f, 21, 4);
      const fresh = freshYeastPct(eff) * (f > 0 ? 0.8 : 1);
      return `<tr><td>${t} h${f ? ` <span style="color:var(--text-3)">(${f} h kalt)</span>` : ''}</td><td>${fmt(fresh, 2)} %</td><td>${fmt(fresh / 3, 3)} %</td></tr>`;
    }).join('');
    body = `
      <div class="card kb-text">
        <h3>Hefe-Umrechner</h3>
        <p>Trag eine Menge ein – die anderen rechnen sich mit.</p>
        <div class="conv-grid">
          <div><label for="cv-fresh">Frischhefe</label><input id="cv-fresh" inputmode="decimal" data-conv="fresh" value="1"></div>
          <div><label for="cv-instant">Trockenhefe</label><input id="cv-instant" inputmode="decimal" data-conv="instant" value="0,33"></div>
          <div><label for="cv-active">Aktive Tr.-Hefe</label><input id="cv-active" inputmode="decimal" data-conv="active" value="0,4"></div>
        </div>
        <p style="margin-top:12px">1 Würfel Frischhefe (42 g) ≈ 2 Päckchen Trockenhefe (je 7 g). In Deutschland ist Trockenhefe fast immer <b>Instant</b>-Hefe – sie kommt direkt ins Mehl oder Wasser.</p>
      </div>
      <div class="card kb-text">
        <h3>Wie viel Hefe für welche Zeit?</h3>
        <p>Richtwerte bei 21 °C Raumtemperatur, in % vom Mehl. Der Rechner passt das automatisch an deine Temperatur an.</p>
        <table class="mini"><tr><th>Gare</th><th>Frisch</th><th>Trocken</th></tr>${rows}</table>
        <p style="margin-top:10px">Faustregel: Pro 7–8 °C wärmer arbeitet die Hefe etwa doppelt so schnell. Im Kühlschrank (4 °C) nur noch mit ca. einem Fünftel.</p>
      </div>
      <div class="card kb-text">
        <h3>Sauerteig (Lievito Madre)</h3>
        <p>Statt Hefe nimmst du aktives Anstellgut (100 % Hydration, 4–8 h vorher aufgefrischt). Bei 8–12 h im Haus ca. <b>8–12 %</b> vom Mehl, bei 24–72 h mit Kühlschrank ca. <b>6–12 %</b>. Je länger und kälter die Gare, desto weniger. Das Anstellgut zählt zur Mehl- und Wassermenge – das rechnet Impasto automatisch heraus.</p>
      </div>`;
  } else if (kbTab === 'gare') {
    body = `
      <div class="card kb-text">
        <h3>Wo ruht der Teig? Fünf Wege</h3>
        <p>Fünf erprobte Neapolitaner-Rezepte aus Video-Anleitungen, jeweils mit 1 kg Mehl. Die Hefemenge sinkt, je länger und kälter der Teig ruht.</p>
        <table class="mini">
          <tr><th>Weg</th><th>Wo & wie lange</th></tr>
          <tr><td><b>24 h im Haus</b><br><span style="color:var(--text-3)">63 % Wasser, 0,1 % Frischhefe</span></td><td>18 h Stockgare im Haus, Kugeln formen, 6 h im Haus. Kein Kühlschrank.</td></tr>
          <tr><td><b>48 h kalt</b><br><span style="color:var(--text-3)">70 % Wasser, 0,25 % Frischhefe</span></td><td>30 min im Haus, Kugeln formen, ca. 46 h Kühlschrank, 2 h im Haus.</td></tr>
          <tr><td><b>72 h kalt</b><br><span style="color:var(--text-3)">70 % Wasser, 0,15 % Frischhefe</span></td><td>30 min im Haus, 24 h Kühlschrank als ganzer Teig, Kugeln formen, 48 h Kühlschrank, <b>direkt kalt backen</b>.</td></tr>
          <tr><td><b>44–48 h kalt mit Autolyse</b><br><span style="color:var(--text-3)">ca. 0,3 % Frischhefe</span></td><td>30 min Autolyse im Haus (Mehl + 90 % Wasser), Hefe und Salz einkneten, 15 min ruhen, 24 h ganzer Teig im Kühlschrank, Kugeln formen, 20 h Kühlschrank.</td></tr>
          <tr><td><b>Biga (100 % vom Mehl)</b><br><span style="color:var(--text-3)">68 % Wasser gesamt, 0,3 % + 0,1 % Hefe</span></td><td>Biga: 1 h im Haus, dann 16–48 h Kühlschrank. Hauptteig: kaltes Wasser schluckweise, Salz nach ca. 9 min, 12–16 min kneten, 15 min ruhen, Kugeln, dann 4–5 h im Haus oder bis 48 h Kühlschrank.</td></tr>
        </table>
        <p style="margin-top:10px">Manche Profi-Rezepte backen die Kugeln direkt kalt. Ooni, Gozney, Baking Steel und Modernist Cuisine empfehlen dagegen <b>2–5 Stunden im Haus</b>, weil sich warmer Teig leichter ausziehen lässt. Dass kalte Teiglinge besser backen, ist nirgends belegt. Im Rechner wählst du es unter „Gare“, die Vorgabe sind 2 Stunden.</p>
        <p>Zu den Hefemengen: Die Video-Rezepte nehmen etwas mehr Hefe (z. B. 0,25 % bei 48 h kalt) als die unabhängige Fachtabelle (0,10–0,15 %). Der Rechner liegt bewusst dazwischen, weil zu viel Hefe bei langer Gare zu Übergare führt.</p>
      </div>
      <div class="card kb-text">
        <h3>Stockgare & Stückgare</h3>
        <p><b>Stockgare</b> = der ganze Teig geht am Stück in der Schüssel. <b>Stückgare</b> = nach dem Portionieren gehen die einzelnen Kugeln. Ohne Kühlschrank ist eine Aufteilung von etwa 75 : 25 bewährt, z. B. 18 h Stockgare und 6 h Kugeln.</p>
        <h3>Kalte Gare</h3>
        <p>Im Kühlschrank arbeitet die Hefe kaum, aber Enzyme bauen weiter Stärke zu Zucker ab. Ergebnis: <b>mehr Aroma, bessere Bräunung, leichter verdaulich</b>. 24–72 h sind ideal – danach baut der Teig langsam ab.</p>
        <ul>
          <li>Kugeln vor dem Kühlschrank formen, in luftdichte Dosen.</li>
          <li>Vor dem Backen <b>2–3 h</b> im Haus akklimatisieren lassen, in einer kalten Küche bis zu <b>5 h</b> (Ooni). Im Rechner wählst du „2, 3 oder 5 Std.“ oder „Direkt kalt“.</li>
        </ul>
        <h3>Der Fingertest</h3>
        <p>Finger ca. 1 cm hineindrücken: springt sofort zurück = noch nicht bereit. <b>Langsam zurück, kleine Delle bleibt = perfekt.</b> Loch bleibt = übergangen, sofort backen.</p>
      </div>
      <div class="card kb-text">
        <h3>Poolish</h3>
        <p>Flüssiger Vorteig aus gleich viel Mehl und Wasser mit wenig Hefe, 12–24 h. Macht den Teig <b>dehnbar und aromatisch</b>, Rand besonders luftig. Typisch 20–50 % vom Mehl.</p>
        <h3>Biga</h3>
        <p>Fester, krümeliger Vorteig mit ca. 45–50 % Wasser und etwa 0,3–0,5 % Frischhefe (vom Biga-Mehl), klassisch 16–18 h bei 18 °C oder 1 h im Haus und dann 16–48 h im Kühlschrank. Gibt <b>Kraft und ein komplexes, leicht nussiges Aroma</b>. Typisch 30–100 % vom Mehl.</p>
      </div>`;
  } else if (kbTab === 'technik') {
    body = `
      <div class="card kb-text">
        <h3>Kneten</h3>
        <ul>
          <li>Salz erst nach Hefe und Mehl zugeben (oder nach den ersten Minuten Kneten). Salz bremst die Hefe, deshalb nicht direkt zusammen.</li>
          <li>Von Hand 8–10 min, Maschine Stufe 1–2 für 8–10 min.</li>
          <li><b>Fenstertest:</b> Ein Stück Teig lässt sich so dünn ziehen, dass Licht durchscheint.</li>
          <li>Von Hand ab ca. 68 % Wasser (mit Maschine ab ca. 75 %): weniger kneten, dafür 3–4 Runden <b>Stretch & Folds</b> alle 20–30 min.</li>
          <li>Öl erst nach 2–3 min Kneten dazu – sonst behindert es den Kleber.</li>
          <li><b>Autolyse:</b> Mehl und etwa 90 % des Wassers grob mischen und 30 min im Haus ruhen lassen. Hefe (im Restwasser) und Salz kommen danach. Das Mehl quillt, der Kleber baut sich von selbst auf, und das Kneten wird leichter.</li>
          <li><b>Teigtemperatur:</b> Beim Kneten entsteht Wärme. Mehrere Video-Rezepte nennen etwa 24 °C als Obergrenze. Mit langer Knetzeit deshalb kaltes Wasser nehmen.</li>
        </ul>
      </div>
      <div class="card kb-text">
        <h3>Kugeln formen</h3>
        <p>Ränder unter die Kugel schlagen und sie mit der hohlen Hand über die Arbeitsfläche ziehen, bis die Oberfläche gespannt ist. Gute Spannung = runde Pizza und luftiger Rand.</p>
      </div>
      <div class="card kb-text">
        <h3>Ausziehen</h3>
        <p>In Grieß oder Mehl legen, von der Mitte nach außen drücken und den Rand frei lassen. Über die Handrücken drehen oder „Slap“-Technik. <b>Kein Nudelholz</b> – außer bei der dünnen Romana.</p>
      </div>
      <div class="card kb-text">
        <h3>Backofen-Tuning</h3>
        <ul>
          <li><b>Pizzastahl</b> (6–10 mm) leitet Hitze besser als Stein – die beste Investition für den Backofen.</li>
          <li>45–60 min auf Maximum vorheizen, Stahl auf die zweitoberste Schiene.</li>
          <li>Letzte Minuten mit Grill – so bekommt die Oberseite Farbe.</li>
          <li>Im Backofen 2 % Öl und 1 % Zucker/Honig in den Teig – bessere Bräunung bei niedriger Hitze.</li>
        </ul>
      </div>
      <div class="card kb-text">
        <h3>Pizzaofen</h3>
        <ul>
          <li>Steintemperatur zählt: 400–450 °C, mit IR-Thermometer messen.</li>
          <li>Nach 20–30 s das erste Mal drehen, danach alle 15–20 s.</li>
          <li>Kein Zucker, wenig oder kein Öl – verbrennt bei der Hitze.</li>
        </ul>
      </div>`;
  } else {
    body = `<div class="card faq">${TROUBLESHOOTING.map((t) => `<details><summary>${t.q}</summary><p>${t.a}</p></details>`).join('')}</div>`;
  }
  $('#view-wissen').innerHTML = `
    <section class="hero"><h1>Pizza-<em>Wissen</em></h1><p>Alles, was du für einen besseren Teig wissen musst.</p></section>
    <div class="kb-tabs">${tabs.map(([id, n]) => `<button class="${id === kbTab ? 'active' : ''}" data-kb="${id}">${n}</button>`).join('')}</div>
    ${body}`;
}

// ============================================================
// Ansicht: Rezepte
// ============================================================
function renderRezepte() {
  const recipes = load(RECIPES_KEY, []);
  const el = $('#view-rezepte');
  if (!recipes.length) {
    el.innerHTML = `
      <section class="hero"><h1>Meine <em>Rezepte</em></h1><p>Deine Lieblingseinstellungen auf einen Tipp.</p></section>
      <div class="card empty">
        ${styleArt('napoletana')}
        <h3>Noch nichts gespeichert</h3>
        <p>Stell im Rechner deinen Teig ein und tippe oben rechts auf das Lesezeichen.</p>
        <button class="btn primary" style="margin-top:14px" data-action="save">Aktuellen Teig speichern</button>
      </div>
      ${orderEntryCard()}
      ${backupHtml()}`;
    return;
  }
  el.innerHTML = `
    <section class="hero"><h1>Meine <em>Rezepte</em></h1><p>${recipes.length} gespeichert · tippen zum Laden</p></section>
    ${recipes.map((rc) => {
      const st = styleById(rc.state.styleId);
      return `
      <div class="card recipe">
        <div class="art">${styleArt(st.id)}</div>
        <button class="recipe-main" data-load="${rc.id}" style="text-align:left">
          <h3>${esc(rc.name)}</h3>
          <p>${rc.state.count} × ${st.name} · ${rc.state.hydration} % · ${hoursText(rc.state.totalHours)} · ${YEASTS[rc.state.yeast].name}</p>
        </button>
        <div class="recipe-actions">
          <button data-del="${rc.id}" aria-label="Löschen">${ICONS.trash}</button>
          <button data-load="${rc.id}" aria-label="Laden">${ICONS.open}</button>
        </div>
      </div>`;
    }).join('')}
    <button class="btn block" style="margin-top:14px" data-action="save">Aktuellen Teig speichern</button>
    ${orderEntryCard()}
    ${backupHtml()}`;
}


// ============================================================
// Ansicht: Backtagebuch (alles bleibt lokal auf dem Gerät)
// ============================================================
let diaryDraft = null;

function diaryDateText(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}
function starsText(n) { return '★'.repeat(n) + '☆'.repeat(5 - n); }

function saveDiary(list) {
  try { localStorage.setItem(DIARY_KEY, JSON.stringify(list)); return true; } catch (e) { return false; }
}

function renderTagebuch() {
  const list = load(DIARY_KEY, []);
  const el = $('#view-tagebuch');
  const addBtn = `<button class="btn primary block" style="margin-top:14px" data-action="diary-new">${ICONS.plan}Neuer Eintrag</button>`;
  if (!list.length) {
    el.innerHTML = `
      <section class="hero"><h1>Mein <em>Backtagebuch</em></h1><p>Halte fest, wie dein Teig geworden ist.</p></section>
      <div class="card empty">
        ${styleArt('napoletana')}
        <h3>Noch kein Eintrag</h3>
        <p>Nach dem Backen: Foto, Sterne und kurze Notizen. So wird die nächste Pizza besser. Die Einstellungen aus dem Rechner werden gleich mitgespeichert.</p>
        ${addBtn}
      </div>
      ${backupHtml()}`;
    return;
  }
  const avg = list.filter((e) => e.rating).reduce((a, e, _, arr) => a + e.rating / arr.length, 0);
  el.innerHTML = `
    <section class="hero"><h1>Mein <em>Backtagebuch</em></h1><p>${list.length} ${list.length === 1 ? 'Eintrag' : 'Einträge'}${avg ? ` · Ø ${fmt(avg, 1)} von 5 Sternen` : ''}</p></section>
    ${list.map((e) => {
      const st = styleById(e.styleId);
      const s = e.state || {};
      const sum = s.count ? `${s.count} × ${st.name} · ${s.hydration} % Wasser · ${hoursText(s.totalHours)} Gare · ${s.ovenTemp} °C` : st.name;
      return `
      <article class="card diary-entry">
        ${e.photo ? `<img class="diary-photo" src="${e.photo}" alt="Foto vom Backergebnis">` : ''}
        <div class="diary-head">
          <div class="art">${styleArt(st.id)}</div>
          <div style="flex:1;min-width:0">
            <h3>${esc(st.name)} · ${diaryDateText(e.date)}</h3>
            <div class="diary-stars" aria-label="${e.rating} von 5 Sternen">${starsText(e.rating || 0)}</div>
          </div>
        </div>
        <p class="diary-sum">${esc(sum)}</p>
        ${e.notes ? `<p class="diary-notes">${esc(e.notes).replace(/\n/g, '<br>')}</p>` : ''}
        ${e.next ? `<p class="diary-next"><b>Nächstes Mal:</b> ${esc(e.next).replace(/\n/g, '<br>')}</p>` : ''}
        <div class="diary-actions">
          ${e.state ? `<button class="btn small" data-dload="${e.id}">Nochmal so backen</button>` : ''}
          <button class="btn small ghost" data-ddel="${e.id}">${ICONS.trash}Löschen</button>
        </div>
      </article>`;
    }).join('')}
    ${addBtn}
    ${backupHtml()}`;
}

function openDiarySheet() {
  const style = currentStyle();
  const today = new Date();
  const iso = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
  const draft = { rating: 0, photo: '', busy: false, token: 0 };
  diaryDraft = draft;
  const sheet = $('#sheet');
  sheet.innerHTML = `
    <form class="sheet-inner" method="dialog">
      <div class="sheet-grab"></div>
      <h2>Neuer Tagebuch-Eintrag</h2>
      <p>${state.count} × ${style.name} · ${state.hydration} % Wasser · ${hoursText(state.totalHours)} Gare · ${state.ovenTemp} °C. Diese Einstellungen werden mitgespeichert.</p>
      <label class="field-label" for="diary-date">Datum</label>
      <input class="text-input" type="date" id="diary-date" value="${iso}">
      <div class="field-label" style="margin-top:12px">Wie ist die Pizza geworden?</div>
      <div class="rate" role="radiogroup" aria-label="Bewertung">
        ${[1, 2, 3, 4, 5].map((n) => `<button type="button" role="radio" aria-checked="false" class="rate-star" data-action="diary-rate" data-n="${n}" aria-label="${n} von 5 Sternen">★</button>`).join('')}
      </div>
      <label class="field-label" for="diary-notes" style="margin-top:12px">Notizen</label>
      <textarea class="text-input" id="diary-notes" rows="3" maxlength="600" placeholder="Teig, Rand, Boden, Geschmack …"></textarea>
      <label class="field-label" for="diary-next" style="margin-top:12px">Nächstes Mal ändern</label>
      <textarea class="text-input" id="diary-next" rows="2" maxlength="300" placeholder="z. B. 1 h länger gehen lassen"></textarea>
      <div class="field-label" style="margin-top:12px">Foto (optional)</div>
      <input type="file" id="diary-photo" accept="image/*" class="text-input">
      <img id="diary-preview" class="diary-photo" alt="" hidden>
      <div class="sheet-actions">
        <button class="btn" type="button" data-action="sheet-cancel">Abbrechen</button>
        <button class="btn primary" value="save" type="submit" id="diary-save">Speichern</button>
      </div>
    </form>`;
  sheet.returnValue = '';
  sheet.showModal();
  sheet.addEventListener('close', function onClose() {
    sheet.removeEventListener('close', onClose);
    if (sheet.returnValue !== 'save') { if (diaryDraft === draft) diaryDraft = null; return; }
    const copy = JSON.parse(JSON.stringify(state));
    copy.done = {}; copy.bakeAt = null;
    const entry = {
      id: Date.now().toString(36), created: Date.now(),
      date: ($('#diary-date') && /^\d{4}-\d{2}-\d{2}$/.test($('#diary-date').value)) ? $('#diary-date').value : iso,
      styleId: state.styleId, rating: draft.rating,
      notes: ($('#diary-notes') ? $('#diary-notes').value : '').trim(),
      next: ($('#diary-next') ? $('#diary-next').value : '').trim(),
      photo: draft.photo, state: copy
    };
    const list = load(DIARY_KEY, []);
    list.unshift(entry);
    if (!saveDiary(list)) {
      // Speicher voll: noch einmal ohne Foto versuchen
      entry.photo = '';
      if (saveDiary(list)) toast('Gespeichert, aber ohne Foto (Speicher voll)');
      else toast('Speicher voll – bitte alte Einträge löschen');
    } else toast('Eintrag gespeichert ♥');
    if (diaryDraft === draft) diaryDraft = null;
    if (currentView === 'tagebuch') renderTagebuch();
  });
}

// Foto verkleinern (max. 720 px, JPEG), damit viele Einträge in den Gerätespeicher passen.
function shrinkPhoto(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const max = 720;
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.7));
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(''); };
    img.src = url;
  });
}

document.addEventListener('change', async (e) => {
  if (e.target && e.target.id === 'diary-photo' && diaryDraft) {
    const draft = diaryDraft;
    const f = e.target.files && e.target.files[0];
    const pv = $('#diary-preview');
    const sv = $('#diary-save');
    const mine = ++draft.token; // nur die neueste Auswahl zählt
    if (!f) { draft.photo = ''; if (pv) { pv.hidden = true; pv.removeAttribute('src'); } return; }
    draft.busy = true; if (sv) { sv.disabled = true; sv.textContent = 'Foto wird verkleinert …'; }
    const photo = await shrinkPhoto(f);
    if (mine !== draft.token) return;
    draft.busy = false; draft.photo = photo;
    if (sv) { sv.disabled = false; sv.textContent = 'Speichern'; }
    if (pv && photo) { pv.src = photo; pv.hidden = false; }
    else { if (pv) { pv.hidden = true; pv.removeAttribute('src'); } toast('Das Foto konnte nicht gelesen werden'); }
  }
});


// ============================================================
// Sicherung: Tagebuch und Rezepte als Datei sichern und wieder einlesen
// ============================================================
function backupHtml() {
  return `
    <div class="section">
      <div class="card">
        <h3 style="margin:0 0 4px;font-size:16px">Sichern & Wiederherstellen</h3>
        <p style="margin:0 0 12px;color:var(--text-2);font-size:13.5px">Deine Einträge und Rezepte liegen nur auf diesem Gerät. Sichere sie als Datei, zum Beispiel vor einem Handywechsel.</p>
        <div class="plan-tools">
          <button class="btn" data-action="backup-export">${ICONS.share}Sichern</button>
          <button class="btn" data-action="backup-import">${ICONS.open}Einlesen</button>
        </div>
        <input type="file" id="backup-file" accept="application/json,.json" hidden>
      </div>
    </div>`;
}

async function exportBackup() {
  const data = { app: 'impasto', version: 1, exported: new Date().toISOString(), recipes: load(RECIPES_KEY, []), diary: load(DIARY_KEY, []) };
  if (!data.recipes.length && !data.diary.length) { toast('Es gibt noch nichts zu sichern'); return; }
  const d = new Date();
  const name = `impasto-sicherung-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
  const file = new File([JSON.stringify(data)], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Impasto Sicherung' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast('Sicherung gespeichert');
}

// Eingelesene Daten werden nie blind übernommen: nur bekannte Felder, Typen prüfen, Fotos nur als JPEG-Bild.
// Nur bekannte Felder mit passendem Typ übernehmen, Zahlen begrenzen, Auswahlfelder gegen erlaubte Werte prüfen.
function cleanState(raw) {
  if (!raw || typeof raw !== 'object' || !STYLES.some((x) => x.id === raw.styleId)) return null;
  const base = styleDefaults(styleById(raw.styleId));
  const out = {};
  const enums = { yeast: Object.keys(YEASTS), method: Object.keys(METHODS), kneading: ['hand', 'maschine', 'spirale'], ovenId: OVENS.map((o) => o.id) };
  for (const k of Object.keys(base)) {
    const b = base[k], v = raw[k];
    if (k === 'done') out[k] = {};
    else if (k === 'bakeAt') out[k] = null;
    else if (k === 'styleId') out[k] = raw.styleId;
    else if (enums[k]) out[k] = enums[k].includes(v) ? v : b;
    else if (typeof b === 'number') out[k] = Number.isFinite(Number(v)) && v !== null && v !== '' && Math.abs(Number(v)) < 10000 ? Number(v) : b;
    else if (typeof b === 'boolean') out[k] = typeof v === 'boolean' ? v : b;
    else out[k] = b;
  }
  out.count = Math.min(40, Math.max(1, Math.round(out.count)));
  return out;
}

function cleanDiaryEntry(e) {
  if (!e || typeof e !== 'object') return null;
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  const photo = typeof e.photo === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(e.photo) && e.photo.length < 1500000 ? e.photo : '';
  const st = cleanState(e.state);
  return {
    id: str(e.id, 30).replace(/[^a-z0-9]/gi, '') || Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    created: Number(e.created) || Date.now(),
    date: /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? e.date : '',
    styleId: STYLES.some((x) => x.id === e.styleId) ? e.styleId : STYLES[0].id,
    rating: Math.min(5, Math.max(0, Math.round(Number(e.rating)) || 0)),
    notes: str(e.notes, 600), next: str(e.next, 300), photo, state: st
  };
}
function cleanRecipe(r) {
  const cs = r && typeof r === 'object' ? cleanState(r.state) : null;
  if (!cs) return null;
  return {
    id: String(r.id || '').slice(0, 30).replace(/[^a-z0-9]/gi, '') || Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: String(r.name || 'Rezept').slice(0, 60), created: Number(r.created) || Date.now(), state: cs
  };
}

async function importBackup(file) {
  if (!file) return;
  if (file.size > 20 * 1024 * 1024) { toast('Die Datei ist zu groß'); return; }
  let data;
  try { data = JSON.parse(await file.text()); } catch (e) { toast('Das ist keine gültige Sicherung'); return; }
  if (!data || data.app !== 'impasto' || !Array.isArray(data.recipes || []) || !Array.isArray(data.diary || [])) { toast('Das ist keine Impasto-Sicherung'); return; }
  const diary = load(DIARY_KEY, []), recipes = load(RECIPES_KEY, []);
  const haveD = new Set(diary.map((x) => x.id)), haveR = new Set(recipes.map((x) => x.id));
  let nd = 0, nr = 0;
  (data.diary || []).map(cleanDiaryEntry).filter(Boolean).forEach((e) => { if (!haveD.has(e.id)) { diary.push(e); haveD.add(e.id); nd++; } });
  (data.recipes || []).map(cleanRecipe).filter(Boolean).forEach((r) => { if (!haveR.has(r.id)) { recipes.push(r); haveR.add(r.id); nr++; } });
  diary.sort((a, b) => (b.created || 0) - (a.created || 0));
  recipes.sort((a, b) => (b.created || 0) - (a.created || 0));
  const okD = saveDiary(diary);
  let okR = true;
  try { localStorage.setItem(RECIPES_KEY, JSON.stringify(recipes)); } catch (e) { okR = false; }
  if (!okD || !okR) { toast('Speicher voll – nicht alles konnte eingelesen werden'); }
  else toast(nd + nr ? `Eingelesen: ${nd} ${nd === 1 ? 'Eintrag' : 'Einträge'}, ${nr} ${nr === 1 ? 'Rezept' : 'Rezepte'}` : 'Alles war schon vorhanden');
  if (currentView === 'tagebuch') renderTagebuch();
  if (currentView === 'rezepte') renderRezepte();
}

document.addEventListener('change', (e) => {
  if (e.target && e.target.id === 'backup-file') { importBackup(e.target.files && e.target.files[0]); e.target.value = ''; }
});


// ============================================================
// Pizza-Bestellung: Speisekarte per Link, Bestellung per Nachricht (ohne Server)
// ============================================================
const DEFAULT_MENU = ['Margherita', 'Salami', 'Funghi', 'Prosciutto', 'Diavola', 'Quattro Formaggi', 'Marinara'];
let guestMenu = null;            // gesetzt, wenn die App über einen Speisekarten-Link geöffnet wurde
let guestCounts = {};
let guestName = '', guestNote = '';

function b64enc(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let bin = ''; bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64dec(str) {
  const b = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(b);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}
const cleanTxt = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
const cleanId = (v) => String(v || '').replace(/[^a-z0-9]/gi, '').slice(0, 14) || (Date.now().toString(36) + Math.random().toString(36).slice(2, 5));

function loadOrders() {
  const d = load(ORDERS_KEY, null);
  if (d && d.menu && Array.isArray(d.menu.items) && Array.isArray(d.orders)) return d;
  return { menu: { id: cleanId(''), title: 'Pizza-Abend', items: DEFAULT_MENU.map((name) => ({ name, on: true })) }, orders: [] };
}
function saveOrders(d) { return save(ORDERS_KEY, d); }

function cleanMenu(m) {
  if (!m || typeof m !== 'object' || !Array.isArray(m.i)) return null;
  const items = m.i.map((x) => cleanTxt(x, 30)).filter(Boolean).slice(0, 20);
  if (!items.length) return null;
  return { id: cleanId(m.id), title: cleanTxt(m.t, 40) || 'Pizza-Abend', items };
}
function cleanOrder(o) {
  if (!o || typeof o !== 'object' || !Array.isArray(o.o)) return null;
  const items = o.o.map((p) => (Array.isArray(p) ? [cleanTxt(p[0], 30), Math.round(Number(p[1]))] : null))
    .filter((p) => p && p[0] && p[1] >= 1 && p[1] <= 20).slice(0, 20);
  if (!items.length) return null;
  return { id: cleanId(o.id), menu: cleanId(o.m), name: cleanTxt(o.n, 30) || 'Gast', note: cleanTxt(o.x, 200), items, done: false, received: Date.now() };
}

function orderSummary(items) { return items.map(([n, c]) => `${c}× ${n}`).join(', '); }
function appBaseUrl() { return location.origin + location.pathname; }

function orderEntryCard() {
  return `
    <div class="section">
      <div class="card">
        <h3 style="margin:0 0 4px;font-size:16px">Pizza-Bestellung</h3>
        <p style="margin:0 0 12px;color:var(--text-2);font-size:13.5px">Du bist der Pizzabäcker: Schick deiner Familie eine Speisekarte, sie wählen aus und schicken dir ihre Bestellung zurück.</p>
        <button class="btn block" data-action="open-orders">${ICONS.open}Bestell-Menü öffnen</button>
      </div>
    </div>`;
}

function renderBestellung() {
  const el = $('#view-bestellung');
  if (guestMenu) { renderGuestOrder(el); return; }
  const d = loadOrders();
  const on = d.menu.items.filter((x) => x.on);
  const open = d.orders.filter((o) => !o.done);
  // Summe über alle offenen Bestellungen
  const tot = {};
  open.forEach((o) => o.items.forEach(([n, c]) => { tot[n] = (tot[n] || 0) + c; }));
  const total = Object.values(tot).reduce((a, b) => a + b, 0);
  el.innerHTML = `
    <section class="hero"><h1>Pizza-<em>Bestellung</em></h1><p>Speisekarte teilen, Bestellungen sammeln.</p></section>

    <div class="card">
      <h3 style="margin:0 0 8px;font-size:17px">1 · Speisekarte</h3>
      <label class="field-label" for="ord-title" style="display:block">Titel</label>
      <input class="text-input" id="ord-title" maxlength="40" value="${esc(d.menu.title)}">
      <div class="field-label" style="margin-top:12px">Was gibt es? Antippen zum An- und Abwählen</div>
      <div class="chips">${d.menu.items.map((x, i) => `<button type="button" class="chip ${x.on ? 'on' : ''}" aria-pressed="${x.on}" data-action="ord-toggle" data-i="${i}">${esc(x.name)}</button>`).join('')}</div>
      <div style="display:flex;gap:8px;margin-top:10px">
        <input class="text-input" id="ord-newitem" maxlength="30" placeholder="Eigene Pizza hinzufügen" style="flex:1">
        <button class="btn" data-action="ord-additem">Hinzufügen</button>
      </div>
      <button class="btn primary block" style="margin-top:12px" data-action="ord-sharemenu" ${on.length ? '' : 'disabled'}>${ICONS.share}Speisekarte teilen</button>
      <p class="step-text" style="margin-top:8px">Der Link enthält die Speisekarte. Deine Familie öffnet ihn, wählt aus und schickt dir eine Nachricht zurück.</p>
    </div>

    <div class="card" style="margin-top:12px">
      <h3 style="margin:0 0 8px;font-size:17px">2 · Bestellungen</h3>
      ${total ? `
        <div class="ord-total">
          <b>${total} ${total === 1 ? 'Pizza' : 'Pizzen'} offen</b>
          <div>${Object.entries(tot).map(([n, c]) => `${c}× ${esc(n)}`).join(' · ')}</div>
          <button class="btn small tint" style="margin-top:8px" data-action="ord-tocalc" data-n="${Math.min(40, total)}">${Math.min(40, total)} im Rechner einstellen</button>
        </div>` : '<p class="step-text">Noch keine offenen Bestellungen.</p>'}
      ${d.orders.map((o) => `
        <div class="ord-card ${o.done ? 'done' : ''}">
          <div style="flex:1;min-width:0">
            <b>${esc(o.name)}</b>
            <div>${esc(orderSummary(o.items))}</div>
            ${o.note ? `<div class="ord-note">„${esc(o.note)}“</div>` : ''}
          </div>
          <button class="btn small ${o.done ? '' : 'tint'}" data-action="ord-done" data-id="${o.id}">${o.done ? 'Wieder offen' : 'Fertig'}</button>
          <button class="btn small ghost" data-action="ord-del" data-id="${o.id}" aria-label="Bestellung löschen">${ICONS.trash}</button>
        </div>`).join('')}
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
        <button class="btn" data-action="ord-manual" ${on.length ? '' : 'disabled'}>Selbst eintragen</button>
        ${d.orders.length ? '<button class="btn ghost" data-action="ord-clear">Alle löschen</button>' : ''}
      </div>
    </div>

    <div class="card" style="margin-top:12px">
      <h3 style="margin:0 0 4px;font-size:17px">Bestellung einfügen</h3>
      <p class="step-text" style="margin:0 0 8px">Auf dem iPhone öffnen sich Links in Safari statt in dieser App. Kopiere dann die ganze Nachricht deiner Familie und füge sie hier ein.</p>
      <textarea class="text-input" id="ord-paste" rows="3" placeholder="Nachricht oder Link hier einfügen"></textarea>
      <button class="btn block" style="margin-top:8px" data-action="ord-import">Bestellung übernehmen</button>
    </div>`;
}

function renderGuestOrder(el) {
  const m = guestMenu;
  const total = Object.values(guestCounts).reduce((a, b) => a + b, 0);
  el.innerHTML = `
    <section class="hero"><h1><em>${esc(m.title)}</em></h1><p>Such dir deine Pizza aus.</p></section>
    <div class="card">
      ${m.items.map((n, i) => `
        <div class="ord-row">
          <span>${esc(n)}</span>
          <div class="stepper">
            <button type="button" data-action="ord-dec" data-i="${i}" aria-label="Eine weniger">−</button>
            <b aria-live="polite">${guestCounts[i] || 0}</b>
            <button type="button" data-action="ord-inc" data-i="${i}" aria-label="Eine mehr">+</button>
          </div>
        </div>`).join('')}
      <label class="field-label" for="ord-name" style="display:block;margin-top:14px">Dein Name</label>
      <input class="text-input" id="ord-name" maxlength="30" value="${esc(guestName)}" placeholder="z. B. Mama">
      <label class="field-label" for="ord-note" style="display:block;margin-top:10px">Wunsch (optional)</label>
      <input class="text-input" id="ord-note" maxlength="200" value="${esc(guestNote)}" placeholder="z. B. ohne Zwiebeln">
      <button class="btn primary block" style="margin-top:14px" data-action="ord-send" ${total ? '' : 'disabled'}>${ICONS.share}Bestellung senden${total ? ` (${total})` : ''}</button>
      <p class="step-text" style="margin-top:8px">Es öffnet sich deine Nachrichten-App. Die Bestellung geht an den Pizzabäcker, sonst nirgendwohin.</p>
    </div>
    <button class="btn block ghost" style="margin-top:12px" data-action="ord-leave">Zur Pizzateig-App</button>`;
}

async function importOrderObject(raw) {
  const o = cleanOrder(raw);
  if (!o) { toast('Das ist keine gültige Bestellung'); return false; }
  const d = loadOrders();
  if (d.orders.some((x) => x.id === o.id)) { toast('Diese Bestellung ist schon da'); return false; }
  if (await confirmSheet('Bestellung übernehmen?', `<b>${esc(o.name)}</b>: ${esc(orderSummary(o.items))}${o.note ? '<br>„' + esc(o.note) + '“' : ''}`, 'Übernehmen')) {
    d.orders.push(o);
    if (!saveOrders(d)) { toast('Speicher voll'); return false; }
    toast('Bestellung von ' + o.name + ' übernommen');
    return true;
  }
  return false;
}

function parseOrderInput(text) {
  const t = String(text || '');
  const m = /order=([A-Za-z0-9_-]{8,4000})/.exec(t) || /^\s*([A-Za-z0-9_-]{12,4000})\s*$/.exec(t);
  if (!m) return null;
  try { return b64dec(m[1]); } catch (e) { return null; }
}

// Links beim Start und bei Änderung der Adresse auswerten
async function handleHash() {
  const h = location.hash || '';
  const mm = /^#menu=([A-Za-z0-9_-]{8,4000})$/.exec(h);
  const oo = /^#order=([A-Za-z0-9_-]{8,4000})$/.exec(h);
  if (mm) {
    let menu = null;
    try { menu = cleanMenu(b64dec(mm[1])); } catch (e) { /* ungültig */ }
    history.replaceState(null, '', location.pathname + location.search);
    if (menu) { guestMenu = menu; guestCounts = {}; showView('bestellung'); }
    else toast('Der Speisekarten-Link ist ungültig');
  } else if (oo) {
    let raw = null;
    try { raw = b64dec(oo[1]); } catch (e) { /* ungültig */ }
    history.replaceState(null, '', location.pathname + location.search);
    guestMenu = null;
    if (raw) { await importOrderObject(raw); showView('bestellung'); }
    else toast('Der Bestell-Link ist ungültig');
  }
}
window.addEventListener('hashchange', handleHash);

document.addEventListener('input', (e) => {
  const id = e.target && e.target.id;
  if (id === 'ord-title') { const d = loadOrders(); d.menu.title = cleanTxt(e.target.value, 40) || 'Pizza-Abend'; saveOrders(d); }
  else if (id === 'ord-name') guestName = e.target.value;
  else if (id === 'ord-note') guestNote = e.target.value;
});

async function orderAction(act, t) {
  const d = loadOrders();
  switch (act) {
    case 'open-orders': guestMenu = null; showView('bestellung'); break;
    case 'ord-toggle': { const it = d.menu.items[Number(t.dataset.i)]; if (it) { it.on = !it.on; saveOrders(d); renderBestellung(); } break; }
    case 'ord-additem': {
      const inp = $('#ord-newitem'); const name = cleanTxt(inp && inp.value, 30);
      if (!name) return;
      if (d.menu.items.length >= 20) { toast('Mehr als 20 Sorten gehen nicht'); return; }
      if (!d.menu.items.some((x) => x.name.toLowerCase() === name.toLowerCase())) d.menu.items.push({ name, on: true });
      saveOrders(d); renderBestellung(); break;
    }
    case 'ord-sharemenu': {
      const items = d.menu.items.filter((x) => x.on).map((x) => x.name);
      const link = appBaseUrl() + '#menu=' + b64enc({ v: 1, id: d.menu.id, t: d.menu.title, i: items });
      shareText(`🍕 ${d.menu.title}\nSuch dir deine Pizza aus: ${link}`, d.menu.title);
      break;
    }
    case 'ord-done': { const o = d.orders.find((x) => x.id === t.dataset.id); if (o) { o.done = !o.done; saveOrders(d); renderBestellung(); } break; }
    case 'ord-del': {
      const o = d.orders.find((x) => x.id === t.dataset.id);
      if (o && await confirmSheet('Bestellung löschen?', 'Die Bestellung von „' + esc(o.name) + '“ wird entfernt.', 'Löschen')) { d.orders = d.orders.filter((x) => x.id !== o.id); saveOrders(d); renderBestellung(); }
      break;
    }
    case 'ord-clear':
      if (await confirmSheet('Alle Bestellungen löschen?', 'Alle Bestellungen werden von diesem Gerät entfernt.', 'Löschen')) { d.orders = []; saveOrders(d); renderBestellung(); }
      break;
    case 'ord-tocalc': state.count = Math.min(40, Math.max(1, Number(t.dataset.n))); persist(); showView('rechner'); toast(state.count + ' eingestellt'); break;
    case 'ord-import': {
      const raw = parseOrderInput($('#ord-paste') && $('#ord-paste').value);
      if (!raw) { toast('In dem Text steckt keine Bestellung'); return; }
      if (await importOrderObject(raw)) renderBestellung();
      break;
    }
    case 'ord-manual': openManualOrder(); break;
    // Gast
    case 'ord-inc': { const i = Number(t.dataset.i); guestCounts[i] = Math.min(20, (guestCounts[i] || 0) + 1); renderBestellung(); break; }
    case 'ord-dec': { const i = Number(t.dataset.i); guestCounts[i] = Math.max(0, (guestCounts[i] || 0) - 1); renderBestellung(); break; }
    case 'ord-send': {
      const items = guestMenu.items.map((n, i) => [n, guestCounts[i] || 0]).filter((p) => p[1] > 0);
      if (!items.length) return;
      const name = cleanTxt(guestName, 30) || 'Gast';
      const link = appBaseUrl() + '#order=' + b64enc({ v: 1, id: cleanId(''), m: guestMenu.id, n: name, x: cleanTxt(guestNote, 200), o: items });
      shareText(`🍕 Bestellung von ${name}: ${orderSummary(items)}${guestNote ? ` (${cleanTxt(guestNote, 200)})` : ''}\n${link}`, 'Pizza-Bestellung');
      break;
    }
    case 'ord-leave': guestMenu = null; showView('rechner'); break;
  }
}

function openManualOrder() {
  const d = loadOrders();
  const items = d.menu.items.filter((x) => x.on);
  const sheet = $('#sheet');
  sheet.innerHTML = `
    <form class="sheet-inner" method="dialog">
      <div class="sheet-grab"></div>
      <h2>Bestellung eintragen</h2>
      <label class="field-label" for="mo-name" style="display:block">Name</label>
      <input class="text-input" id="mo-name" maxlength="30" placeholder="z. B. Opa">
      ${items.map((x, i) => `<div class="ord-row"><span>${esc(x.name)}</span><input class="text-input" style="width:84px" type="number" inputmode="numeric" min="0" max="20" value="0" data-mo="${i}" aria-label="Anzahl ${esc(x.name)}"></div>`).join('')}
      <div class="sheet-actions">
        <button class="btn" type="button" data-action="sheet-cancel">Abbrechen</button>
        <button class="btn primary" value="save" type="submit">Speichern</button>
      </div>
    </form>`;
  sheet.returnValue = '';
  sheet.showModal();
  sheet.addEventListener('close', function onClose() {
    sheet.removeEventListener('close', onClose);
    if (sheet.returnValue !== 'save') return;
    const list = items.map((x, i) => [x.name, Math.min(20, Math.max(0, Math.round(Number(($(`[data-mo="${i}"]`) || {}).value) || 0)))]).filter((p) => p[1] > 0);
    if (!list.length) { toast('Keine Pizza ausgewählt'); return; }
    const dd = loadOrders();
    dd.orders.push({ id: cleanId(''), menu: dd.menu.id, name: cleanTxt(($('#mo-name') || {}).value, 30) || 'Gast', note: '', items: list, done: false, received: Date.now() });
    saveOrders(dd); renderBestellung(); toast('Eingetragen');
  });
}

function openSaveSheet() {
  const style = currentStyle();
  const sheet = $('#sheet');
  const suggestion = `${style.name} ${hoursText(state.totalHours)} · ${state.hydration} %`;
  sheet.innerHTML = `
    <form class="sheet-inner" method="dialog">
      <div class="sheet-grab"></div>
      <h2>Rezept speichern</h2>
      <p>${state.count} × ${style.name}, ${YEASTS[state.yeast].name}, ${hoursLong(state.totalHours)}</p>
      <input class="text-input" id="recipe-name" maxlength="60" value="${esc(suggestion)}" aria-label="Name">
      <div class="sheet-actions">
        <button class="btn" type="button" data-action="sheet-cancel">Abbrechen</button>
        <button class="btn primary" value="save" type="submit">Speichern</button>
      </div>
    </form>`;
  sheet.returnValue = ''; // sonst bleibt der Wert vom letzten Mal stehen, und Esc oder die Zurück-Geste würde ihn wiederverwenden
  sheet.showModal();
  sheet.addEventListener('close', function onClose() {
    sheet.removeEventListener('close', onClose);
    if (sheet.returnValue !== 'save') return;
    const name = ($('#recipe-name').value || suggestion).trim();
    const recipes = load(RECIPES_KEY, []);
    const copy = JSON.parse(JSON.stringify(state));
    copy.done = {}; copy.bakeAt = null;
    recipes.unshift({ id: Date.now().toString(36), name, state: copy, created: Date.now() });
    if (save(RECIPES_KEY, recipes)) toast('Gespeichert ♥');
    else toast('Speicher voll – bitte alte Tagebuch-Einträge oder Fotos löschen');
    if (currentView === 'rezepte') renderRezepte();
  });
}

function confirmSheet(title, text, okLabel) {
  return new Promise((resolve) => {
    const sheet = $('#sheet');
    sheet.innerHTML = `
      <form class="sheet-inner" method="dialog">
        <div class="sheet-grab"></div>
        <h2>${title}</h2><p>${text}</p>
        <div class="sheet-actions">
          <button class="btn" type="button" data-action="sheet-cancel">Abbrechen</button>
          <button class="btn primary" value="yes" type="submit">${okLabel}</button>
        </div>
      </form>`;
    sheet.returnValue = ''; // siehe openSaveSheet
    sheet.showModal();
    sheet.addEventListener('close', function c() { sheet.removeEventListener('close', c); resolve(sheet.returnValue === 'yes'); });
  });
}

// ============================================================
// Navigation & Ereignisse
// ============================================================
function showView(name) {
  currentView = name;
  $$('.view').forEach((v) => { v.classList.toggle('active', v.id === 'view-' + name); v.hidden = v.id !== 'view-' + name; });
  $$('.tab').forEach((t) => {
    t.classList.toggle('active', t.dataset.view === name);
    if (t.dataset.view === name) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
  });
  const subs = { rechner: 'Pizzateig-Rechner', plan: 'Backplan', wissen: 'Wissen', rezepte: 'Meine Rezepte', tagebuch: 'Backtagebuch', bestellung: 'Pizza-Bestellung' };
  $('#topbar-sub').textContent = subs[name];
  if (name === 'rechner') renderRechner();
  if (name === 'plan') renderPlan();
  if (name === 'wissen') renderWissen();
  if (name === 'rezepte') renderRezepte();
  if (name === 'tagebuch') renderTagebuch();
  if (name === 'bestellung') renderBestellung();
  window.scrollTo({ top: 0 });
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

let ovenMemory = null; // Ofeneinstellung vor dem Wechsel zu Lahmacun
function applyStyle(id) {
  const keep = { count: state.count, yeast: state.yeast, roomTemp: state.roomTemp, fridgeTemp: state.fridgeTemp, ovenId: state.ovenId, ovenTemp: state.ovenTemp, kneading: state.kneading, temperHours: state.temperHours, autolyse: state.autolyse, waste: state.waste, bakeAt: state.bakeAt, bakeAtAuto: state.bakeAtAuto };
  const prevShape = currentStyle().shape;
  if (styleById(id).shape !== prevShape) delete keep.count;
  // Lahmacun: das Rezept ergibt 8 dünne Fladen (und kommt vom Haushaltsofen, deshalb kein höherer Ofen als Vorgabe).
  const wasLahm = currentStyle().id === 'lahmacun';
  if (id === 'lahmacun') {
    if (!wasLahm) ovenMemory = { ovenId: state.ovenId, ovenTemp: state.ovenTemp };
    keep.count = 8; keep.ovenTemp = 250; keep.ovenId = 'stone';
  } else if (wasLahm) {
    delete keep.count;
    if (ovenMemory) { keep.ovenTemp = ovenMemory.ovenTemp; keep.ovenId = ovenMemory.ovenId; }
  }
  state = styleDefaults(styleById(id), keep);
  const y = window.scrollY;
  renderRechner();
  window.scrollTo({ top: y });
}

document.addEventListener('input', (e) => {
  const el = e.target;
  if (el && el.id === 'conv-flour') { convFlour = el.value; updateConverter(compute()); return; }
  if (el && el.id === 'conv-guests') { convGuests = el.value; updateGuests(); return; }
  if (el.matches('input[type=range][data-key]')) {
    const key = el.dataset.key;
    const def = fieldDef(key);
    let v = Number(el.value);
    if (def.steps) v = def.steps[v];
    if (key === 'ballWeight') { state.ballAuto = false; state.ballWeight = v; }
    else state[key] = v;
    if (key === 'totalHours') state.fridgeHours = Math.min(state.fridgeHours, fieldDef('fridgeHours').max);
    if (key === 'ovenTemp') syncOvenId(v);
    refreshDynamic(key);
  }
  if (el.matches('[data-conv]')) {
    const val = parseFloat(el.value.replace(',', '.'));
    if (isNaN(val)) return;
    const fresh = el.dataset.conv === 'fresh' ? val : el.dataset.conv === 'instant' ? val * 3 : val * 2.5;
    const set = (k, v) => { const i = $(`[data-conv="${k}"]`); if (i !== el) i.value = fmt(v, v < 10 ? 2 : 1); };
    set('fresh', fresh); set('instant', fresh / 3); set('active', fresh * 0.4);
  }
});

document.addEventListener('change', (e) => {
  if (e.target.id === 'bakeAt') {
    const d = new Date(e.target.value);
    if (!isNaN(d)) { state.bakeAt = d.toISOString(); state.bakeAtAuto = false; persist(); renderPlan(); }
  }
});

document.addEventListener('toggle', (e) => {
  if (e.target.matches && e.target.matches('details[data-adv]')) state._advOpen = e.target.open;
}, true);

document.addEventListener('click', async (e) => {
  const t = e.target.closest('button, [data-style]');
  if (!t) return;

  if (t.matches('.tab')) { showView(t.dataset.view); return; }
  if (t.dataset.style) { if (t.dataset.style !== state.styleId) applyStyle(t.dataset.style); return; }
  if (t.dataset.oven) {
    const o = OVENS.find((x) => x.id === t.dataset.oven);
    state.ovenId = o.id; state.ovenTemp = o.temp;
    $$('.oven').forEach((x) => { x.classList.toggle('active', x === t); x.setAttribute('aria-pressed', x === t); });
    refreshDynamic();
    return;
  }
  if (t.dataset.set) {
    const key = t.dataset.set, val = t.dataset.value;
    const prevTemper = temperFor();
    state[key] = key === 'temperHours' ? Number(val) : (key === 'autolyse' || key === 'ballsLate') ? val === '1' : val;
    if (key === 'temperHours' && state.fridgeHours > 0) {
      // Gesamtzeit und Zeit vor dem Kühlschrank bleiben gleich: die gewonnene oder verlorene Zeit geht in den Kühlschrank.
      state.fridgeHours = Math.max(1, Math.min(fieldDef('fridgeHours').max, state.fridgeHours + prevTemper - temperFor()));
    }
    if (key === 'yeast' && val === 'sauerteig') state.method = 'direkt';
    if (key === 'method') {
      state.prefShare = val === 'biga' ? 50 : 30;
      state.prefTemp = val === 'biga' ? 18 : 20;
      state.prefHours = val === 'biga' ? 18 : 16;
    }
    const y = window.scrollY;
    renderRechner();
    window.scrollTo({ top: y });
    return;
  }
  if (t.dataset.apply) {
    const applied = JSON.parse(t.dataset.apply);
    Object.assign(state, applied);
    if (applied.ovenTemp) syncOvenId(applied.ovenTemp);
    toast('Übernommen');
    refreshDynamic();
    return;
  }
  if (t.dataset.kb) { kbTab = t.dataset.kb; renderWissen(); return; }
  if (t.dataset.when) { state.bakeAt = t.dataset.when; state.bakeAtAuto = false; persist(); renderPlan(); return; }
  if (t.dataset.load) {
    const rc = load(RECIPES_KEY, []).find((x) => x.id === t.dataset.load);
    if (rc) { state = Object.assign(styleDefaults(styleById(rc.state.styleId)), rc.state, { done: {}, bakeAt: null }); persist(); toast('„' + rc.name + '“ geladen'); showView('rechner'); }
    return;
  }
  if (t.dataset.dload) {
    const en = load(DIARY_KEY, []).find((x) => x.id === t.dataset.dload);
    if (en && en.state) { state = Object.assign(styleDefaults(styleById(en.state.styleId)), en.state, { done: {}, bakeAt: null }); persist(); toast('Einstellungen geladen'); showView('rechner'); }
    return;
  }
  if (t.dataset.ddel) {
    const list = load(DIARY_KEY, []);
    const en = list.find((x) => x.id === t.dataset.ddel);
    if (en && await confirmSheet('Eintrag löschen?', 'Der Eintrag vom ' + diaryDateText(en.date) + ' wird von diesem Gerät entfernt.', 'Löschen')) {
      saveDiary(list.filter((x) => x.id !== en.id));
      renderTagebuch();
    }
    return;
  }
  if (t.dataset.del) {
    const recipes = load(RECIPES_KEY, []);
    const rc = recipes.find((x) => x.id === t.dataset.del);
    if (rc && await confirmSheet('Rezept löschen?', '„' + esc(rc.name) + '“ wird von diesem Gerät entfernt.', 'Löschen')) {
      save(RECIPES_KEY, recipes.filter((x) => x.id !== rc.id));
      renderRezepte();
    }
    return;
  }

  switch (t.dataset.action || t.id) {
    case 'count-': state.count = Math.max(1, state.count - 1); refreshDynamic(); break;
    case 'count+': state.count = Math.min(40, state.count + 1); refreshDynamic(); break;
    case 'ball-auto': state.ballAuto = true; refreshDynamic(); break;
    case 'goto-plan': showView('plan'); break;
    case 'open-orders': case 'ord-toggle': case 'ord-additem': case 'ord-sharemenu': case 'ord-done': case 'ord-del': case 'ord-clear': case 'ord-tocalc': case 'ord-import': case 'ord-manual': case 'ord-inc': case 'ord-dec': case 'ord-send': case 'ord-leave': orderAction(t.dataset.action, t); break;
    case 'sheet-cancel': { const sh = $('#sheet'); if (sh.open) sh.close('cancel'); break; }
    case 'diary-new': openDiarySheet(); break;
    case 'conv-full': state.count = Math.min(40, Math.max(1, Number(t.dataset.n))); state.ballAuto = false; state.ballWeight = Number(t.dataset.w); refreshDynamic(); toast('Menge angepasst'); break;
    case 'conv-apply': state.count = Math.min(40, Math.max(1, Number(t.dataset.n))); refreshDynamic(); toast('Anzahl angepasst'); break;
    case 'backup-export': exportBackup(); break;
    case 'backup-import': { const f = $('#backup-file'); if (f) f.click(); break; }
    case 'diary-rate': {
      const n = Number(t.dataset.n);
      if (diaryDraft) diaryDraft.rating = n;
      $$('.rate-star').forEach((b) => { const on = Number(b.dataset.n) <= n; b.classList.toggle('on', on); b.setAttribute('aria-checked', Number(b.dataset.n) === n); });
      break;
    }
    case 'share': shareText(recipeText(), 'Pizzateig-Rezept'); break;
    case 'share-shopping': {
      const items = $$('li', t.closest('.shopping') || document).map((li) => '• ' + li.children[0].textContent + ': ' + li.children[1].textContent);
      shareText('🛒 Pizza-Einkauf\n' + items.join('\n'), 'Einkaufsliste');
      break;
    }
    case 'ics': exportIcs(); break;
    case 'reset-done': state.done = {}; persist(); renderPlan(); toast('Häkchen zurückgesetzt'); break;
    case 'cookmode': setCookMode(!cookMode); break;
    case 'toggle-done': {
      const k = planKey() + t.dataset.id;
      if (state.done[k]) delete state.done[k]; else state.done[k] = 1;
      persist();
      t.closest('.step').classList.toggle('done', !!state.done[k]);
      t.closest('.step').classList.remove('now');
      t.setAttribute('aria-pressed', !!state.done[k]);
      break;
    }
    case 'timer': toggleTimer(t.dataset.id, Number(t.dataset.sec)); break;
    case 'intro-hide': save(INTRO_KEY, true); renderRechner(); break;
    case 'reset-all': {
      const ok = await confirmSheet('Alles zurücksetzen?', 'Alle Einstellungen gehen auf den Standard zurück. Gespeicherte Rezepte bleiben erhalten.', 'Zurücksetzen');
      if (ok) { state = styleDefaults(STYLES[0]); persist(); showView('rechner'); toast('Zurückgesetzt'); }
      break;
    }
    case 'save': case 'btn-save': openSaveSheet(); break;
  }
});

// Sheet per Tipp auf den Hintergrund schließen
$('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') e.target.close('cancel'); });

// ============================================================
// Start
// ============================================================
renderRechner();

handleHash();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Nach einem Update einmal neu laden, damit sofort die neue Version läuft (nicht, wenn gerade ein Dialog offen ist).
    if (!hadController || reloaded || document.querySelector('dialog[open]')) return;
    reloaded = true; location.reload();
  });
}
