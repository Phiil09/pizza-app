// Impasto – Oberfläche. Rechnet live über calc.js und baut daraus Ergebnis, Backplan und Anleitung.
'use strict';

// ============================================================
// Zustand & Speicher
// ============================================================
const STORE_KEY = 'impasto.state.v1';
const RECIPES_KEY = 'impasto.recipes.v1';
const DIARY_KEY = 'impasto.diary.v1';
const ORDERS_KEY = 'impasto.orders.v1';
const TIMERS_KEY = 'impasto.timers.v1';
const APP_VERSION = '21';
const TIME_STEPS = [1.5, 2, 3, 4, 5, 6, 8, 10, 12, 14, 16, 18, 20, 24, 30, 36, 42, 48, 60, 72, 84, 96];

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function load(key, fallback) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
}
function loadList(key) {
  const v = load(key, []);
  return Array.isArray(v) ? v.filter((x) => x && typeof x === 'object' && (key !== RECIPES_KEY || (x.state && typeof x.state === 'object'))) : [];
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
    planLead: keep.planLead ?? 0, // Vorlaufzeit, für die der Backtermin zuletzt vorgeschlagen wurde
    done: {}
  };
  if (s.yeast === 'sauerteig') s.method = 'direkt';
  return s;
}

// Gespeicherten Stand prüfen: Beschädigte Werte dürfen die App nicht am Starten hindern. Haken und Termin bleiben erhalten.
let state = (() => {
  const raw = load(STORE_KEY, null), clean = cleanState(raw);
  if (!clean) return styleDefaults(STYLES[0]);
  if (raw.done && typeof raw.done === 'object') clean.done = raw.done;
  if (raw.bakeAt && !isNaN(new Date(raw.bakeAt))) { clean.bakeAt = raw.bakeAt; clean.bakeAtAuto = !!raw.bakeAtAuto; clean.planLead = Number(raw.planLead) || 0; }
  return clean;
})();

let kbTab = 'hilfe';
let currentView = 'rechner';
let timers = {}; // stepId -> { end, total, label, finished }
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
  return fmt(a < 10 ? Math.floor(a * 2) / 2 : Math.floor(a), a < 10 ? 1 : 0).replace(',0', '') + '–' + fmt(Math.ceil(z * 2) / 2, z < 10 ? 1 : 0).replace(',0', '') + ' Min.';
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
// Symbole (Pizza-Illustrationen: art.js)
// ============================================================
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
  mark: '<svg viewBox="0 0 24 24"><path d="M6.5 3h11A1.5 1.5 0 0 1 19 4.5V21l-7-4.2L5 21V4.5A1.5 1.5 0 0 1 6.5 3z"/></svg>',
  open: '<svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  reset: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 2.5-5.8"/><path d="M4 4v4h4"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  minus: '<svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg>',
  book: '<svg viewBox="0 0 24 24"><rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M9 8h6M9 12h6M9 16h3.5"/></svg>'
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

function spokenValue(key, v) { return displayValue(key, v).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); }
function displayValue(key, v) {
  const def = fieldDef(key);
  if (key === 'totalHours') return `${fmt(v, v % 1 ? 1 : 0)}<span class="u">h</span>${v >= 30 ? `<span class="u days">${fmt(v / 24, v % 24 ? 1 : 0)} Tage</span>` : ''}`;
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

// "Empfohlen: 60–65 %" unter dem Regler, dazu eine grüne Markierung des Bereichs auf der Reglerbahn.
const REC_KEYS = { hydration: ['hydration', '%'], salt: ['salt', '%'], oil: ['oil', '%'], sugar: ['sugar', '%'], ovenTemp: ['oven', '°C'], totalHours: ['hours', 'h'] };
function recFor(key) {
  const m = REC_KEYS[key];
  return (m && RECOMMENDED[state.styleId] && RECOMMENDED[state.styleId][m[0]]) || null;
}
function recHtml(key, v) {
  const rec = recFor(key);
  if (!rec) return '';
  const [a, b] = rec;
  const unit = REC_KEYS[key][1];
  const f = (n) => fmt(n, Number.isInteger(n) ? 0 : 1);
  const text = a === b ? (a === 0 ? 'keins' : f(a) + ' ' + unit) : f(a) + '–' + f(b) + ' ' + unit;
  // Den Ofen kann man sich nicht aussuchen: hier nur das Ideal nennen, nicht mahnen.
  if (key === 'ovenTemp') return `Ideal für ${currentStyle().name}: <b>${text}</b>`;
  const outside = v < a - 1e-9 || v > b + 1e-9;
  return `Empfohlen: <b>${text}</b>${outside ? ` <span class="out">· du liegst ${v < a ? 'darunter' : 'darüber'}</span>` : ''}`;
}
// Anteil 0…1 eines Werts auf der Reglerbahn (bei Zeitstufen zwischen den Stufen interpoliert).
function trackShare(def, x) {
  if (!def.steps) return Math.min(1, Math.max(0, (x - def.min) / (def.max - def.min)));
  const S = def.steps, L = S.length - 1;
  if (x <= S[0]) return 0;
  for (let i = 1; i <= L; i++) if (x <= S[i]) return (i - 1 + (x - S[i - 1]) / (S[i] - S[i - 1])) / L;
  return 1;
}
function bandHtml(key) {
  const rec = recFor(key);
  if (!rec) return '';
  const def = fieldDef(key);
  return `<i class="band" style="--a:${trackShare(def, rec[0]).toFixed(4)};--b:${trackShare(def, rec[1]).toFixed(4)}"></i>`;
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
        <div class="field-ctl">
          <button type="button" class="nudge" data-nudge="${key}" data-dir="-1" aria-label="${label} verringern">${ICONS.minus}</button>
          <div class="field-value" data-out="${key}">${displayValue(key, v)}</div>
          <button type="button" class="nudge" data-nudge="${key}" data-dir="1" aria-label="${label} erhöhen">${ICONS.plus}</button>
        </div>
      </div>
      <div class="slider"><input type="range" id="r-${key}" data-key="${key}" min="${min}" max="${max}" step="${step}" value="${pos}" aria-valuetext="${spokenValue(key, v)}" style="--p:${pct(key, pos)}">${bandHtml(key)}</div>
      <div class="rec" data-rec="${key}">${recHtml(key, v)}</div>
      ${extra}
    </div>`;
}

// Einen Reglerwert setzen (vom Schieben oder von den Plus/Minus-Knöpfen) und Abhängiges nachziehen.
let roomKeep = null; // Stunden außerhalb des Kühlschranks, die beim Ändern der Gesamtzeit erhalten bleiben
function setField(key, v, skipKey) {
  const prevTotal = state.totalHours;
  if (key === 'ballWeight') { state.ballAuto = false; state.ballWeight = v; }
  else state[key] = v;
  if (key === 'totalHours') {
    // Längere Gare wandert in den Kühlschrank, sonst läge der Teig plötzlich tagelang warm.
    if (state.fridgeHours > 0) roomKeep = prevTotal - state.fridgeHours;
    if (roomKeep != null) {
      const f = Math.floor(state.totalHours - roomKeep);
      state.fridgeHours = f >= 4 ? f : 0;
    }
  }
  if (key === 'fridgeHours') roomKeep = null;
  if (key === 'ovenTemp') syncOvenId(v);
  refreshDynamic(skipKey);
}
function nudgeField(key, dir) {
  const def = fieldDef(key);
  const cur = key === 'ballWeight' ? effectiveBallWeight() : state[key];
  let v;
  if (def.steps) v = def.steps[Math.min(def.steps.length - 1, Math.max(0, nearestStepIndex(def.steps, cur) + dir))];
  else {
    // Auf das Raster des Reglers einrasten: von 2,3 geht es bei 0,5er-Schritten auf 2,5 bzw. 2,0.
    const raw = cur / def.step;
    const grid = dir > 0 ? Math.floor(raw + 1e-6) + 1 : Math.ceil(raw - 1e-6) - 1;
    v = Math.min(def.max, Math.max(def.min, Number((grid * def.step).toFixed(2))));
  }
  if (v !== cur) setField(key, v);
}

// Schnellwahl für die Gare: [Titel, Untertitel, Gesamtstunden, davon Kühlschrank]
function garePresets() {
  if (state.styleId === 'lahmacun') return [['1,5 h', 'wie im Rezept', 1.5, 0], ['4 h', 'im Haus', 4, 0], ['24 h', 'im Kühlschrank', 24, 20]];
  return [['8 h', 'im Haus', 8, 0], ['24 h', 'im Haus', 24, 0], ['24 h', 'im Kühlschrank', 24, 20], ['48 h', 'im Kühlschrank', 48, 45], ['72 h', 'im Kühlschrank', 72, 69]];
}
const presetFridge = (total, fridge) => Math.min(fridge, Math.max(0, Math.floor(total - Math.max(1, temperFor()))));
function presetActive(total, fridge) { return state.totalHours === total && state.fridgeHours === presetFridge(total, fridge); }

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
// Der Rechner zeigt nur das Wichtigste: Stil, Anzahl, vier Kacheln und die Mengen.
// Alle Regler liegen in Blättern, die sich über die Kacheln öffnen.
let convFlour = '';
let convGuests = '';
const advOpen = {}; // aufgeklappte Bereiche bleiben beim Neuzeichnen offen

function renderRechner() {
  const style = currentStyle();
  const stylesScroll = $('#styles') ? $('#styles').scrollLeft : null;

  $('#view-rechner').innerHTML = `
    <div class="styles" id="styles" role="group" aria-label="Pizzastil">
      ${STYLES.map((s) => `
        <button class="style-item ${s.id === style.id ? 'active' : ''}" data-style="${s.id}" aria-pressed="${s.id === style.id}">
          <span class="art">${styleArt(s.id)}</span><span class="name">${s.name.replace('Pizza in ', '')}</span>
        </button>`).join('')}
    </div>

    <div class="dough-head">
      <div><h1 class="${style.name.length > 11 && !style.name.includes(' ') ? 'long' : ''}">${style.name}</h1><p>${style.tag}</p></div>
      <div class="stepper">
        <button data-action="count-" aria-label="weniger">${ICONS.minus}</button>
        <div class="num" aria-live="polite"><span data-out="count">${state.count}</span><small data-out="countUnit"></small></div>
        <button data-action="count+" aria-label="mehr">${ICONS.plus}</button>
      </div>
    </div>

    <div class="tiles">
      ${Object.entries(PANELS).map(([id, title]) => `
        <button class="tile" data-panel="${id}" aria-haspopup="dialog">
          <span class="tile-label">${title}</span><span class="tile-value" data-out="tile-${id}"></span><span class="tile-sub" data-out="tilesub-${id}"></span>
        </button>`).join('')}
    </div>

    <div id="result-area"></div>
    <p class="foot">Alle Angaben sind Richtwerte, am Ende zählt der Fingertest.<br><a href="rechtliches.html" class="foot-link">Info, Rechtliches und Datenschutz</a></p>`;
  refreshDynamic();
  // Beim ersten Zeichnen den aktiven Stil zeigen, danach die Position der Leiste behalten.
  const box = $('#styles'), active = $('#styles .active');
  if (box && stylesScroll != null) box.scrollLeft = stylesScroll;
  if (box && active) {
    const l = active.offsetLeft - box.offsetLeft, r = l + active.offsetWidth;
    if (l < box.scrollLeft + 16 || r > box.scrollLeft + box.clientWidth - 16) box.scrollLeft = l - (box.clientWidth - active.offsetWidth) / 2;
  }
}

function updateTiles(r) {
  const style = currentStyle();
  const oven = OVENS.find((o) => o.id === state.ovenId);
  const method = r.pref ? METHODS[state.method].name : state.yeast === 'sauerteig' ? '' : 'direkt';
  const values = {
    groesse: [style.shape === 'rect' ? `${state.panL} × ${state.panW} cm` : `${state.diameter} cm`, `${grams(effectiveBallWeight())} g pro ${portionName(style)}`],
    ofen: [`${state.ovenTemp} °C`, oven ? oven.name : 'Ofen'],
    gare: [hoursText(state.totalHours), state.fridgeHours > 0 ? `${hoursText(state.fridgeHours)} im Kühlschrank` : 'nur im Haus'],
    teig: [`${fmt(state.hydration)} % Wasser`, YEASTS[state.yeast].name + (method ? ', ' + method : '')]
  };
  Object.entries(values).forEach(([id, [v, sub]]) => {
    const a = $(`[data-out="tile-${id}"]`), b = $(`[data-out="tilesub-${id}"]`);
    if (a) a.textContent = v;
    if (b) b.textContent = sub;
  });
}
function portionName(st) { return st.id === 'lahmacun' ? 'Fladen' : st.shape === 'round' ? 'Kugel' : 'Teigling'; }

// Aufklappbare Zeile: links der Name, rechts der Wert, die Erklärung erst auf Antippen.
function foldRow(id, title, value, body) {
  return `<details class="fold" data-adv="${id}" ${advOpen[id] ? 'open' : ''}><summary><span class="fold-title">${title}</span>${value ? `<span class="fold-value">${value}</span>` : ''}</summary><div class="fold-body">${body}</div></details>`;
}

// ---- Einstellungs-Blätter hinter den Kacheln ----
const PANELS = { groesse: 'Größe', ofen: 'Ofen', gare: 'Gare', teig: 'Teig' };
let panel = null; // gerade geöffnetes Blatt

function panelBody(kind) {
  const style = currentStyle();
  const isPan = style.shape !== 'round';
  if (kind === 'groesse') {
    return `
      ${style.shape === 'rect'
        ? rangeField('panL', 'Blechlänge') + rangeField('panW', 'Blechbreite')
        : rangeField('diameter', isPan ? 'Pfannendurchmesser' : 'Durchmesser')}
      ${rangeField('ballWeight', isPan ? 'Teiggewicht' : style.id === 'lahmacun' ? 'Gewicht pro Fladen' : 'Gewicht pro Teigkugel', '', '<div class="ideal-band" data-out="ballHint"></div>')}
      <div class="folds">${foldRow('conv', 'Vom Mehl oder den Gästen ausgehen', '', `
        <div class="conv-inputs">
          <div><label class="field-label" for="conv-flour">Mehl in Gramm</label>
            <input class="text-input" id="conv-flour" type="number" inputmode="numeric" min="50" max="20000" step="10" placeholder="z. B. 600" value="${esc(convFlour)}"></div>
          <div><label class="field-label" for="conv-guests">Personen</label>
            <input class="text-input" id="conv-guests" type="number" inputmode="numeric" min="1" max="40" step="1" placeholder="z. B. 4" value="${esc(convGuests)}"></div>
        </div>
        <div class="conv-out" data-out="convOut" aria-live="polite"></div>
        <div class="conv-out" data-out="guestOut" aria-live="polite"></div>`)}</div>`;
  }
  if (kind === 'ofen') {
    return `
      <div class="ovens">
        ${OVENS.map((o) => `
          <button type="button" class="oven ${o.id === state.ovenId ? 'active' : ''}" data-oven="${o.id}" aria-pressed="${o.id === state.ovenId}">
            <span class="t">${o.name}</span><span class="s">${o.sub}</span>
          </button>`).join('')}
      </div>
      ${rangeField('ovenTemp', 'Temperatur', 'was dein Ofen wirklich schafft')}`;
  }
  if (kind === 'gare') {
    return `
      <div class="presets" role="group" aria-label="Schnellwahl Gehzeit">
        ${garePresets().map(([t, sub, h, f]) => `<button type="button" class="preset" data-gare="${h}|${f}"><b>${t}</b><span>${sub}</span></button>`).join('')}
      </div>
      ${rangeField('totalHours', 'Gesamte Gehzeit', 'vom Kneten bis zum Backen')}
      ${rangeField('fridgeHours', 'Davon im Kühlschrank', 'kalte Gare gibt mehr Aroma')}
      <div class="ferment-bar" data-out="fermentBar" aria-hidden="true"></div>
      ${rangeField('roomTemp', 'Raumtemperatur', 'deine Küche')}
      <div class="folds">${foldRow('gare', 'Feineinstellung', '', `
        <div class="field" id="temperField">
          <div class="field-top"><div class="field-label">Vor dem Backen aus dem Kühlschrank<small>Ooni, Gozney und Baking Steel empfehlen 2–5 Stunden. Manche Profis backen direkt kalt (nur Rundpizza).</small></div></div>
          ${seg('temperHours', [{ value: '0', label: 'Direkt', sub: 'kalt backen', disabled: isPan }, { value: '2', label: '2 h', sub: 'im Haus' }, { value: '3', label: '3 h', sub: 'im Haus' }, { value: '5', label: '5 h', sub: 'im Haus' }], String(temperFor()))}
        </div>
        <div class="field" id="ballsField">
          <div class="field-top"><div class="field-label">Wann werden die Kugeln geformt?<small>Bei langer Kaltgare formen manche erst nach der Hälfte (höchstens 24 h).</small></div></div>
          ${seg('ballsLate', [{ value: '0', label: 'Gleich', sub: 'Kugeln gehen kalt' }, { value: '1', label: 'Nach der Hälfte', sub: 'erst ganzer Teig' }], state.ballsLate ? '1' : '0')}
        </div>
        ${rangeField('fridgeTemp', 'Kühlschrank', 'meist 4–6 °C')}`)}</div>`;
  }
  const sour = state.yeast === 'sauerteig';
  return `
    ${rangeField('hydration', 'Hydration', 'Wasser im Verhältnis zum Mehl')}
    <div class="field">
      <div class="field-top"><div class="field-label">Triebmittel</div></div>
      ${seg('yeast', [
        { value: 'frisch', label: 'Frischhefe', sub: 'Würfel' },
        { value: 'trocken', label: 'Trockenhefe', sub: 'Päckchen' },
        { value: 'sauerteig', label: 'Sauerteig', sub: 'Anstellgut' }
      ], state.yeast)}
    </div>
    ${sour ? '<p class="ideal-band">Mit Sauerteig ist das Anstellgut selbst der Vorteig.</p>' : `
    <div class="field">
      <div class="field-top"><div class="field-label">Methode</div></div>
      ${seg('method', [
        { value: 'direkt', label: 'Direkt', sub: 'alles auf einmal' },
        { value: 'poolish', label: 'Poolish', sub: 'flüssiger Vorteig' },
        { value: 'biga', label: 'Biga', sub: 'fester Vorteig' }
      ], state.method)}
    </div>`}
    ${!sour && state.method !== 'direkt' ? `
      ${rangeField('prefShare', state.method === 'poolish' ? 'Poolish-Anteil' : 'Biga-Anteil', 'Anteil vom Gesamtmehl',
        `<div class="ideal-band">Üblich: <b>${state.method === 'poolish' ? '20–50 %' : '30–100 %'}</b></div>`)}
      ${rangeField('prefHours', 'Reifezeit Vorteig')}
      ${rangeField('prefTemp', 'Temperatur Vorteig', state.method === 'biga' ? 'klassisch 16–18 °C (kühler Raum)' : 'Raumtemperatur, oder 4 °C im Kühlschrank')}` : ''}
    <div class="folds">
      ${foldRow('zutaten', 'Salz, Öl, Zucker', '', `
        ${rangeField('salt', 'Salz')}
        ${rangeField('oil', 'Olivenöl')}
        ${rangeField('sugar', 'Zucker / Honig', 'für Bräunung im Backofen')}
        ${rangeField('waste', 'Zugabe für Reste', 'was in Schüssel und an Händen hängen bleibt')}`)}
      ${foldRow('kneten', 'Kneten', '', `
        ${seg('kneading', [{ value: 'hand', label: 'Von Hand' }, { value: 'maschine', label: 'Maschine', sub: 'Haushalt' }, { value: 'spirale', label: 'Spiralkneter', sub: 'Ooni, Profi' }], state.kneading)}
        <div class="field">
          <div class="field-top"><div class="field-label">Autolyse<small>Mehl und Wasser vorab mischen und 30 Minuten ruhen lassen. Das Kneten wird danach leichter.</small></div></div>
          ${seg('autolyse', [{ value: '0', label: 'Aus' }, { value: '1', label: '30 Minuten', sub: 'nur Direktteig' }], state.autolyse ? '1' : '0')}
        </div>`)}
    </div>`;
}

let panelOpening = false;
async function openPanel(kind) {
  if (panel || panelOpening || !PANELS[kind]) return;
  panelOpening = true; // zweiter schneller Tipp öffnet kein zweites Blatt
  await openSheet(`
    <h2>${PANELS[kind]}</h2>
    <div id="panel-body">${panelBody(kind)}</div>
    <div class="panel-foot"><div class="amounts" data-out="amounts"></div><button type="button" class="btn primary" data-action="sheet-cancel">Fertig</button></div>`, () => {
    panel = kind; panelOpening = false;
    refreshDynamic();
    const pre = $('.presets'), on = $('.preset.active');
    if (pre && on) pre.scrollLeft = on.offsetLeft - pre.offsetLeft - (pre.clientWidth - on.offsetWidth) / 2;
  });
  panel = null;
  const tile = $(`[data-panel="${kind}"]`);
  if (tile) tile.focus({ preventScroll: true });
}

// Nach einer Auswahl neu zeichnen: im offenen Blatt nur dessen Inhalt, sonst den ganzen Rechner.
function redraw() {
  if (!panel) { renderRechner(); return; }
  const sheet = $('#sheet'), y = sheet.scrollTop;
  const f = document.activeElement, sel = f && f.dataset && f.dataset.set ? `[data-set="${f.dataset.set}"][data-value="${f.dataset.value}"]` : '';
  $('#panel-body').innerHTML = panelBody(panel);
  refreshDynamic();
  sheet.scrollTop = y;
  if (sel && $(sel)) $(sel).focus({ preventScroll: true });
}

// ---- Mengenumrechner: aus vorhandenem Mehl die Anzahl der Pizzen ableiten ----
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
  const n = Math.min(40, Math.floor((F + 0.5) / perBall)); // halbes Gramm Toleranz gegen Rundung, höchstens 40 Stück
  const st = currentStyle();
  const isRound = st.shape === 'round';
  const [u1, uN] = unitsFor(st);
  const lab = (k) => `${k} ${k === 1 ? u1 : uN}`;
  if (n < 1) {
    out.innerHTML = `<p class="step-text">Das reicht noch nicht für ${st.id === 'lahmacun' ? 'einen Fladen' : 'eine Portion'}: Eine braucht etwa <b>${grams(perBall)} g</b> Mehl. Wähle eine kleinere Größe oder ein geringeres Gewicht.</p>`;
    return;
  }
  const used = Math.min(F, perBall * n);
  const left = Math.max(0, F - used);
  const fullW = Math.round((F * (r.doughTotal / r.flour) / n / (1 + (state.waste || 0) / 100)) / 5) * 5; // Teigling-Gewicht, wenn das ganze Mehl aufgebraucht wird
  out.innerHTML = `
    <p class="step-text">Mit <b>${grams(F)} g</b> Mehl reicht es für <b>${lab(n)}</b> zu je ${grams(effectiveBallWeight())} g Teig. Du brauchst dafür <b>${grams(used)} g</b> Mehl${left >= 5 ? `, ${grams(left)} g bleiben übrig` : ''}.</p>
    ${n !== state.count ? `<button type="button" class="btn small" data-action="conv-apply" data-n="${n}">Auf ${lab(n)} umstellen</button>` : '<p class="step-text" style="color:var(--text-3)">Das ist schon eingestellt.</p>'}
    ${isRound && st.id !== 'lahmacun' && left >= 20 && fullW <= 480 && fullW > effectiveBallWeight() ? `<p class="step-text" style="margin-top:10px">Oder das ganze Mehl verbrauchen: ${lab(n)} zu je <b>${fullW} g</b> Teig (etwas größer oder dicker).</p><button type="button" class="btn small" data-action="conv-full" data-n="${n}" data-w="${fullW}">${n} × ${fullW} g einstellen</button>` : ''}`;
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
  const mk = (n, text) => (n === state.count ? '' : `<button type="button" class="btn small" data-action="conv-apply" data-n="${n}">${text}</button>`);
  out.innerHTML = `
    <p class="step-text">Für <b>${g} ${g === 1 ? 'Person' : 'Personen'}</b>: <b>${lab(normal)}</b> bei normalem Hunger, <b>${lab(big)}</b> bei großem Hunger.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap">${mk(normal, lab(normal) + ' einstellen')}${big !== normal ? mk(big, lab(big) + ' einstellen') : ''}</div>`;
}

// Aktualisiert alles, was sich beim Schieben ändert, ohne die Regler neu aufzubauen.
// Zahl und Einheit gehören zusammen: "22 °C" darf nicht am Zeilenende auseinanderbrechen.
function keepUnits(root) {
  if (!root) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) {
    const n = w.currentNode, t = n.nodeValue;
    const u = t.replace(/(\d) (?=(?:°C|%|g|kg|h|cm|min|Min|Minuten|Stunden|Sekunden|Tage|Uhr)(?![A-Za-zäöüß]))/g, '$1\u00a0');
    if (u !== t) n.nodeValue = u;
  }
}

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
    el.setAttribute('aria-valuetext', spokenValue(key, v));
    const out = $(`[data-out="${key}"]`);
    if (out) out.innerHTML = displayValue(key, v);
    const rc = $(`[data-rec="${key}"]`);
    if (rc) rc.innerHTML = recHtml(key, v);
  });
  const c = $('[data-out="count"]'), cu = $('[data-out="countUnit"]');
  if (c) c.textContent = state.count;
  if (cu) cu.textContent = unitsFor(style)[state.count === 1 ? 0 : 1];

  const hint = $('[data-out="ballHint"]');
  if (hint) {
    const sugg = suggestedBallWeight(style, sizeObj());
    hint.innerHTML = state.ballAuto
      ? `<b>Automatisch</b> passend zur Größe berechnet`
      : `Eigene Angabe · passend zur Größe wären ${sugg} g · <button type="button" class="link-btn" data-action="ball-auto">Auto</button>`;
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
  updateTiles(r);
  updateAmounts(r);
  keepUnits($('#view-rechner'));
  if (panel) keepUnits($('#panel-body'));
  $$('[data-gare]').forEach((b) => {
    const [h, f] = b.dataset.gare.split('|').map(Number);
    const on = presetActive(h, f);
    b.classList.toggle('active', on); b.setAttribute('aria-pressed', on);
  });
  persist();
}

// Die Mengen unten im Einstellungs-Blatt: So sieht man beim Schieben sofort, was sich ändert.
function updateAmounts(r) {
  const el = $('[data-out="amounts"]');
  if (!el) return;
  const y = state.yeast === 'sauerteig'
    ? [['Mehl', r.addFlour], ['Wasser', r.addWater], ['Salz', r.salt], ['Anstellgut', r.starter]]
    : [['Mehl', r.flour], ['Wasser', r.water], ['Salz', r.salt], ['Hefe', r.yeast]];
  el.innerHTML = y.map(([n, g]) => `<span>${grams(g)} g<small>${n}</small></span>`).join('') + (batches > 1 ? '<em>Ganzer Teig, alle Durchgänge zusammen</em>' : '');
}
let scrollTick = false;
window.addEventListener('scroll', () => {
  if (scrollTick) return;
  scrollTick = true;
  requestAnimationFrame(() => { scrollTick = false; $('#topbar').classList.toggle('scrolled', window.scrollY > 6); });
}, { passive: true });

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

// Wie lange nach dem Kühlschrank im Haus akklimatisiert wird. Blech- und Pfannenpizza
// brauchen immer mindestens 2 Stunden, weil der Teig erst in die Form muss und dort aufgeht.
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
  const inForm = currentStyle().shape === 'rect' ? 'Im Blech aufgehen' : 'In der Pfanne aufgehen';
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
      out.push({ where: 'haus', title: isRound ? 'Akklimatisieren' : inForm, sub: `im Haus bei ${state.roomTemp} °C, abgedeckt`, hours: split.after });
    } else {
      out.push({ where: 'ofen', title: 'Kalt backen', sub: 'direkt aus dem Kühlschrank in den Ofen', hours: 0 });
    }
  } else {
    out.push({ where: 'haus', title: 'Stockgare', sub: `im Haus bei ${state.roomTemp} °C, abgedeckt in der Schüssel`, hours: split.before });
    out.push({ where: 'haus', title: isRound ? 'Teigkugeln gehen' : inForm, sub: `im Haus bei ${state.roomTemp} °C, abgedeckt`, hours: split.after });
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
  const total = parts.reduce((a, x) => a + x[1], 0);
  bar.innerHTML = parts.map(([cls, h, label]) => `<div class="${cls}" style="flex-grow:${Math.max(h, 0.0001)}" title="${label}">${h / total * 250 >= String(label).length * 7.5 ? label : ''}</div>`).join('');
}

function yeastHint(r) {
  if (r.yeastType === 'frisch') {
    const cube = r.yeast / 42;
    if (r.yeast < 1.5) return 'ca. ' + (r.yeast < 0.6 ? 'linsengroß' : 'erbsengroß');
    if (cube < 0.9) return '≈ ' + fmt(cube * 100) + ' % eines Würfels (42 g)';
    return '≈ ' + fmt(cube, 1).replace(',0', '') + ' Würfel à 42 g';
  }
  if (r.yeastType === 'trocken') {
    const p = r.yeast / 7;
    if (p < 0.9) return '≈ ' + fmt(p * 100) + ' % eines Päckchens (7 g)';
    return '≈ ' + fmt(p, 1).replace(',0', '') + ' Päckchen à 7 g';
  }
  return '';
}

// Beim Abwiegen abgehakte Zutaten. Der Schlüssel enthält die Menge: ändert sich das Rezept, ist der Haken weg.
const weighed = new Set();
// Teig auf mehrere Durchgänge aufteilen, wenn nicht alles in die Teigmaschine passt.
// Hängt an der Maschine, nicht am Rezept: deshalb eigener Speicherplatz statt im Zustand.
const BATCH_KEY = 'impasto-batches';
const BATCH_NAMES = ['Alles', 'Hälfte', 'Drittel', 'Viertel'];
const BATCH_PARTS = ['', 'die Hälfte', 'ein Drittel', 'ein Viertel'];
let batches = [2, 3, 4].includes(load(BATCH_KEY, 1)) ? load(BATCH_KEY, 1) : 1;
// Kneten dauert je weiterem Durchgang etwa 15 Minuten länger.
function kneadMinutes() { return 30 + (batches - 1) * 15; }
// Hefe-Lösung statt Feinwaage: nur wenn je Durchgang weniger als 1 g Hefe nötig ist und das Wasser der Lösung ins Rezept passt.
function yeastSolution(r) {
  if (r.pref || r.yeastType === 'sauerteig' || !(r.yeast > 0) || r.yeast / batches >= 1) return null;
  if (r.yeast * 100 > r.water * (state.autolyse ? 0.3 : 0.8)) return null;
  const n = Math.ceil(r.yeast); // ganze Gramm Hefe, die für alle Durchgänge reichen
  return { total: r.yeast * 100, take: r.yeast * 100 / batches, mix: `${n} g ${YEASTS[state.yeast].name} in ${n * 100} g Wasser` };
}
function batchHtml() {
  return `
    <div class="batch">
      <div class="batch-label">Passt nicht in die Teigmaschine? Teig aufteilen:</div>
      <div class="seg" role="group" aria-label="Teig aufteilen">
        ${BATCH_NAMES.map((n, i) => `<button type="button" class="${i + 1 === batches ? 'active' : ''}" aria-pressed="${i + 1 === batches}" data-batches="${i + 1}">${n}</button>`).join('')}
      </div>
      ${batches > 1 ? `<p class="batch-note">Die Mengen gelten für <b>einen Durchgang</b>. Knete ${batches}× nacheinander.</p>` : ''}
    </div>`;
}
function ingRow(name, amount, meta = '', group = '') {
  const key = `${group}|${name}|${grams(amount)}`;
  const on = weighed.has(key);
  return `<button type="button" class="ing ${on ? 'weighed' : ''}" data-weigh="${esc(key)}" aria-pressed="${on}">
    <span class="tick">${ICONS.check}</span>
    <span class="ing-main"><span class="ing-name">${name}</span>${meta ? `<span class="ing-meta">${meta}</span>` : ''}</span>
    <span class="ing-amount">${grams(amount)}<span class="u">g</span></span>
  </button>`;
}

function ingredientsHtml(r) {
  const yName = YEASTS[state.yeast].name;
  const part = (g) => g / batches; // Menge für einen Durchgang
  const extras = `
    ${r.oil > 0 ? ingRow('Olivenöl', part(r.oil), fmt(state.oil, 1) + ' %') : ''}
    ${r.sugar > 0 ? ingRow('Zucker / Honig', part(r.sugar), fmt(state.sugar, 1) + ' %') : ''}`;
  const salt = !(r.salt > 0) ? '' : ingRow('Salz', part(r.salt), fmt(state.salt, 1) + ' %');
  if (r.pref) {
    const pname = METHODS[r.pref.type].name;
    return `
      <div class="ing-title">${pname}, ${hoursText(r.pref.hours)} vorher ansetzen</div>
      ${ingRow('Mehl', r.pref.flour, '', 'v')}
      ${ingRow('Wasser', r.pref.water, '', 'v')}
      ${ingRow(yName, r.pref.yeast, yeastHint({ yeastType: state.yeast, yeast: r.pref.yeast }), 'v')}
      <div class="ing-title">Hauptteig${batches > 1 ? ', je Durchgang' : ''}</div>
      ${ingRow(pname, part(r.pref.flour + r.pref.water + r.pref.yeast), batches > 1 ? BATCH_PARTS[batches - 1] + ' vom gereiften Vorteig' : 'der komplette, gereifte Vorteig')}
      ${r.mainFlour >= 0.5 ? ingRow('Mehl', part(r.mainFlour)) : ''}
      ${r.mainWater >= 0.5 ? ingRow('Wasser', part(r.mainWater), `${r.waterTemp} °C`) : ''}
      ${salt}
      ${r.mainYeast > 0 ? ingRow(yName, part(r.mainYeast), 'zusätzlich, damit die Hauptgare klappt') : ''}
      ${extras}`;
  }
  if (r.yeastType === 'sauerteig') {
    return `
      ${ingRow('Anstellgut', part(r.starter), fmt(r.starterPct, 0) + ' %, aktiv und aufgefrischt')}
      ${ingRow('Mehl', part(r.addFlour), 'mit Anstellgut ' + grams(part(r.flour)) + ' g')}
      ${ingRow('Wasser', part(r.addWater), `${r.waterTemp} °C, mit Anstellgut ${grams(part(r.water))} g`)}
      ${salt}${extras}`;
  }
  return `
    ${ingRow('Mehl', part(r.flour))}
    ${ingRow('Wasser', part(r.water), `${r.waterTemp} °C`)}
    ${salt}
    ${ingRow(yName, part(r.yeast), yeastHint({ yeastType: r.yeastType, yeast: part(r.yeast) }))}
    ${extras}`;
}

function renderResult(r) {
  const area = $('#result-area');
  if (!area) return;
  const style = currentStyle();
  const rec = r.flourRec;
  const oven = OVENS.find((o) => o.id === state.ovenId);
  const wMid = (rec.w[0] + rec.w[1]) / 2;
  const meterOn = wMid < 220 ? 1 : wMid < 260 ? 2 : wMid < 300 ? 3 : wMid < 340 ? 4 : 5;

  const sol = yeastSolution(r);
  const yPct = r.pref ? r.pref.yeastPct * (state.yeast === 'trocken' ? 1 / 3 : 1) : r.yeastPct;

  const hints = [
    ...r.warnings.map((w) => `<div class="hint warn"><h3>Achtung</h3><p>${w}</p></div>`),
    ...r.tips.map((t) => `<div class="hint"><h3>${t.title}</h3><p>${t.text}</p>${t.apply ? `<button class="btn small" data-apply='${JSON.stringify(t.apply)}'>${t.applyLabel}</button>` : ''}</div>`)
  ].join('');

  area.innerHTML = `
    <section class="card ings" id="result" aria-label="Zutaten">${batchHtml()}${ingredientsHtml(r)}
      <div class="ings-sum"><span>${batches > 1 ? 'Teig je Durchgang' : 'Teig gesamt'}</span><span>${fmt(r.doughTotal / batches)} g${batches > 1 ? ` (zusammen ${fmt(r.doughTotal)} g)` : ''}</span></div>
      ${batches > 1 ? '<button type="button" class="link-btn batch-reset" data-action="untick">Nächster Durchgang: Haken löschen</button>' : ''}
    </section>
    <div class="actions">
      <button class="btn primary" data-action="goto-plan">Zum Backplan</button>
      <button class="btn square" data-action="save" aria-label="Rezept speichern" title="Rezept speichern">${ICONS.mark}</button>
      <button class="btn square" data-action="share" aria-label="Rezept teilen" title="Rezept teilen">${ICONS.share}</button>
    </div>
    ${hints ? `<div class="hints">${hints}</div>` : ''}

    <section class="section">
      <div class="section-head"><h2 class="section-title">So ruht der Teig</h2><button class="link-btn" data-panel="gare">Ändern</button></div>
      <div class="card rest-list">${restListHtml(r)}</div>
    </section>

    ${style.topping === 'lahmacun' ? lahmacunMassHtml() : ''}

    <section class="section">
      <div class="section-head"><h2 class="section-title">Gut zu wissen</h2></div>
      <div class="card folds">
        ${foldRow('wasser', 'Wassertemperatur', `${r.waterTemp} °C`, `<p>${waterText(r)}</p>`)}
        ${foldRow('mehl', 'Welches Mehl?', `W ${rec.w[0]}–${rec.w[1]}`, `
          <p><b>${rec.best}</b></p><p>${rec.supermarket}</p>
          <div class="meter" aria-hidden="true">${[1, 2, 3, 4, 5].map((i) => `<span class="${i <= meterOn ? 'on' : ''}"></span>`).join('')}</div>
          <div class="meter-labels"><span>schwach</span><span>stark</span></div>`)}
        ${foldRow('backen', 'Backzeit', bakeRange(r.bake), `<p>Bei ${state.ovenTemp} °C im ${oven ? oven.name.replace(' + Stein', ' mit Stein') : 'Ofen'}. ${r.preheat} min vorheizen${state.ovenTemp >= 380 ? ', Stein mit dem Infrarot-Thermometer prüfen.' : ' auf höchster Stufe.'}</p>`)}
        ${r.yeastType === 'sauerteig' ? '' : foldRow('hefe', 'Hefemenge', `${fmt(yPct, yPct < 0.1 ? 3 : 2)} %`, `
          <p>${YEASTS[state.yeast].name} im Verhältnis zum ${r.pref ? 'Mehl im Vorteig' : 'Mehl'}, passend zu Zeit und Temperatur.</p>
          ${sol ? `<p><b>Keine Feinwaage?</b> Löse ${sol.mix} auf und gib davon <b>${grams(sol.take)} g</b> ${batches > 1 ? 'in jeden Durchgang' : 'in den Teig'}. Das Wasser daraus zählt zur Wassermenge, gib also entsprechend weniger Wasser zu.</p>` : ''}`)}
        ${foldRow('stil', `Über ${style.name}`, '', `<p>${style.desc}</p><p>${style.note}</p>`)}
      </div>
    </section>`;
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
  let h = state.totalHours + kneadMinutes() / 60; // Kneten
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
  const mixMin = kneadMinutes();
  const sol = yeastSolution(r);
  const fermentStart = T - state.totalHours * H;
  const mixStart = fermentStart - mixMin * M;
  // Stretch & Folds nur, wenn sehr viel Wasser im Teig ist oder von Hand geknetet wird.
  const highHydration = state.hydration >= 75 || (state.kneading === 'hand' && state.hydration >= 68);
  const autoOn = !!state.autolyse && !r.pref && state.yeast !== 'sauerteig';
  // Bei der Autolyse bleibt ein Teil des Wassers für die Hefe zurück (mindestens so viel, wie die Hefe-Lösung braucht).
  const holdW = !autoOn ? 0 : sol ? Math.max(r.water * 0.1, sol.total) : r.water * 0.1;
  // Bei sehr kleinen Hefemengen: Hefe-Lösung statt Feinwaage.
  const solTxt = sol
    ? ` Für so wenig Hefe geht auch eine Lösung: ${sol.mix} auflösen und davon <b>${grams(sol.take)} g</b>${batches > 1 ? ' je Durchgang' : ''} nehmen. Das Wasser darin zählt zur Wassermenge, gib also entsprechend weniger Wasser zu.`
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
  // Mengen im Knet-Schritt gelten für einen Durchgang.
  const k = { holdW: holdW / batches };
  ['mainWater', 'mainFlour', 'mainYeast', 'salt', 'addWater', 'addFlour', 'starter', 'yeast', 'water', 'flour', 'oil', 'sugar']
    .forEach((key) => { k[key] = r[key] / batches; });
  const lines = [];
  if (batches > 1) lines.push(`<b>In ${batches} Durchgängen kneten.</b> Die Mengen hier gelten für einen Durchgang${r.pref ? `, vom Vorteig jeweils ${BATCH_PARTS[batches - 1]} nehmen` : ''}. Den fertigen Teig abgedeckt beiseitestellen.`);
  if (r.pref) {
    const isBiga = r.pref.type === 'biga';
    const prefWhere = isBiga ? 'in der Biga' : 'im Poolish';
    lines.push(k.mainWater >= 0.5
      ? `<b>${grams(k.mainWater)} g Wasser</b> (${r.waterTemp} °C) in die Schüssel geben, ${isBiga ? 'die Biga in kleine Stücke reißen und darin einweichen' : 'den Poolish dazugeben und verrühren'}.`
      : `${isBiga ? 'Die Biga in kleine Stücke reißen' : 'Den Poolish'} in die Schüssel geben – das gesamte Wasser steckt schon darin.`);
    if (k.mainYeast > 0) lines.push(`<b>${grams(k.mainYeast)} g ${yName}</b> ${k.mainWater >= 0.5 ? 'darin auflösen' : k.mainFlour >= 0.5 ? 'unter das restliche Mehl mischen' : 'fein zerkrümelt in den Vorteig einarbeiten'}.`);
    if (k.mainFlour >= 0.5) lines.push(`<b>${grams(k.mainFlour)} g Mehl</b> nach und nach einarbeiten.`);
    if (k.salt > 0) lines.push(`Nach 2–3 Minuten <b>${grams(k.salt)} g Salz</b> einkneten – erst jetzt, damit es die Hefe ${prefWhere} nicht bremst.`);
  } else if (state.yeast === 'sauerteig') {
    lines.push(`<b>${grams(k.addWater)} g Wasser</b> (${r.waterTemp} °C) in die Schüssel, <b>${grams(k.starter)} g Anstellgut</b> darin auflösen.`);
    lines.push(`<b>${grams(k.addFlour)} g Mehl</b> dazugeben und grob vermengen.`);
    if (k.salt > 0) lines.push(`Nach 2–3 Minuten <b>${grams(k.salt)} g Salz</b> einarbeiten.`);
  } else if (autoOn) {
    // Nach der Autolyse: Hefe im zurückgehaltenen Wasser lösen und einarbeiten, Salz erst danach.
    const yeastTxt = `<b>${grams(k.yeast)} g ${yName}</b> in den zurückgehaltenen <b>${grams(k.holdW)} g Wasser</b> auflösen`;
    if (state.kneading === 'hand') {
      lines.push(`${yeastTxt} und in den Autolyse-Teig einarbeiten: drücken, falten, bis die Hefe gleichmäßig verteilt ist.${solTxt}`);
      if (k.salt > 0) lines.push(`Erst jetzt <b>${grams(k.salt)} g Salz</b> zugeben und einkneten. Salz bremst die Hefe, deshalb nicht früher.`);
    } else {
      lines.push(`Den Autolyse-Teig in die Maschine geben. ${yeastTxt} und bei <b>niedriger Stufe</b> einarbeiten.${solTxt}`);
    }
  } else if (state.kneading === 'hand') {
    // Von Hand: Wasser und Hefe zuerst, dann das Mehl in Portionen – so entstehen keine Klumpen.
    lines.push(`<b>${grams(k.water)} g Wasser</b> (${r.waterTemp} °C) in eine große Schüssel geben und <b>${grams(k.yeast)} g ${yName}</b> darin auflösen.${solTxt}`);
    lines.push(`Die Hälfte vom Mehl (<b>${grams(k.flour * 0.5)} g</b>) einrühren, bis keine Klumpen mehr da sind. Dann ${k.salt > 0 ? `<b>${grams(k.salt)} g Salz</b> und ` : ''}das restliche Mehl (insgesamt <b>${grams(k.flour)} g</b>) portionsweise einarbeiten.`);
  } else {
    // Maschine: Mehl und Hefe vorlegen, das Wasser in Etappen zugeben.
    lines.push(`<b>${grams(k.flour)} g Mehl</b> und <b>${grams(k.yeast)} g ${yName}</b> in die Schüssel geben. Frischhefe zerbröseln, Trockenhefe einfach untermischen.${solTxt}`);
    lines.push(`Etwa die Hälfte vom Wasser (<b>${grams(k.water * 0.5)} g</b>, ${r.waterTemp} °C) zugeben und bei <b>niedriger Stufe</b> laufen lassen, bis das Wasser gebunden ist.`);
  }
  // Zucker kommt mit dem Mehl (bei der Autolyse schon in den Autolyse-Schritt), Öl erst, wenn der Teig zusammenhält.
  if (k.sugar > 0 && !autoOn) lines.push(`<b>${grams(k.sugar)} g Zucker oder Honig</b> mit dem Mehl zugeben.`);
  const oilLine = k.oil > 0 ? `<b>${grams(k.oil)} g Olivenöl</b> erst jetzt zugeben, wenn der Teig schon zusammenhält, und gut einarbeiten.` : '';
  const isDirect = !r.pref && state.yeast !== 'sauerteig';
  if (state.kneading === 'hand') {
    lines.push(`Teig auf die Arbeitsfläche stürzen und <b>etwa 10 Minuten kneten</b>: dehnen, falten, aufschlagen („Slap & Fold“). ${state.hydration >= 66 ? 'Klebt am Anfang – nicht nachmehlen, sondern mit nassen Händen arbeiten.' : 'Nicht nachmehlen.'}`);
    if (oilLine) lines.push(`Nach 2–3 Minuten Kneten: ${oilLine}`);
    lines.push(`Dann <b>15 Minuten</b> abgedeckt im Haus ruhen lassen, damit sich der Kleber entspannt, und anschließend den Fenstertest machen.`);
  } else {
    const spiral = state.kneading === 'spirale';
    if (isDirect && !autoOn) lines.push(`Das restliche Wasser <b>schluckweise</b> zugeben – immer erst, wenn das letzte aufgenommen ist. Gibst du alles auf einmal dazu, entstehen Klumpen oder der Teig wird eine klebrige Pampe. Dabei das Tempo langsam steigern.`);
    if (isDirect) lines.push(`${autoOn ? 'Sobald die Hefe verteilt ist' : 'Wenn alles Wasser drin ist'}: ${k.salt > 0 ? `<b>${grams(k.salt)} g Salz</b> zugeben, ` : ''}Tempo erhöhen und <b>3–4 Minuten</b> weiterkneten.`);
    if (oilLine) lines.push(`Danach: ${oilLine}`);
    lines.push(`Insgesamt <b>${spiral ? '12–15' : '8–12'} Minuten</b>. Der Teig löst sich vom Rand, beginnt zu „schnalzen“ und macht Plopp-Geräusche: Dann ist Luft eingearbeitet. Ziel-Teigtemperatur: <b>${r.ddt} °C</b> (nicht über ca. 24 °C).`);
  }
  lines.push(`Fertig ist er, wenn er glatt ist und sich ein Stück hauchdünn ausziehen lässt, ohne zu reißen (Fenstertest). ${state.kneading === 'hand' ? 'Dann noch einmal kurz falten und zu einer Kugel auf Spannung ziehen.' : 'Danach auf der Arbeitsfläche kurz „Slap & Fold“ und zu einer Kugel auf Spannung schleifen.'}`);
  if (batches > 1) lines.push('<b>Zum Schluss</b> alle Teige zusammenlegen, kurz ineinander falten und gemeinsam gehen lassen.');
  if (autoOn) {
    add(mixStart - 30 * M, 'Teig', 'Autolyse – Mehl und Wasser vorab mischen', `
      <ul class="step-list">
        ${batches > 1 ? `<li><b>Für jeden der ${batches} Durchgänge eine eigene Schüssel ansetzen.</b> Die Mengen hier gelten für eine Schüssel.</li>` : ''}
        <li><b>${grams(k.flour)} g Mehl</b>${k.sugar > 0 ? ` mit <b>${grams(k.sugar)} g Zucker oder Honig</b>` : ''} und etwa ${Math.round((1 - k.holdW / k.water) * 100)} % vom Wasser (<b>${grams(k.water - k.holdW)} g</b>, ${r.waterTemp} °C) grob mit einem Löffel vermengen, nur bis kein trockenes Mehl mehr zu sehen ist.</li>
        <li>Trockene Stellen vom Schüsselrand abkratzen, damit sie nicht austrocknen.</li>
        <li><b>Wo?</b> Im Haus bei Raumtemperatur, abgedeckt, <b>30 Minuten</b>. Das Mehl quillt auf und der Kleber baut sich von selbst auf. Das Kneten geht danach leichter.</li>
        <li>Die restlichen <b>${grams(k.holdW)} g Wasser</b> für die Hefe zurückstellen.</li>
      </ul>`, { dur: '30 min im Haus', timer: 30 });
  }
  add(mixStart, 'Teig', 'Teig kneten', `<ul class="step-list">${lines.map((l) => `<li>${l}</li>`).join('')}</ul>`, { timer: 10, dur: `ca. ${mixMin} min` });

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
  add(T + Math.max(2, Math.ceil(r2.max / 60)) * M, 'Servieren', isLahm ? 'Servieren' : 'Abkühlen & schneiden', isLahm ? `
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

// Vorschlag für den Backtermin nur dann erneuern, wenn er wirklich nicht mehr passt. Wer schon angefangen hat
// (oder nur etwas später dran ist), behält seinen Termin.
function ensureBakeAt() {
  const lead = planLeadHours();
  const now = Date.now();
  if (state.bakeAt) {
    const at = new Date(state.bakeAt).getTime();
    const over = at + 12 * 3600000 < now; // Termin liegt länger zurück
    const changed = state.bakeAtAuto && state.planLead !== lead && !planStarted() && at < now + lead * 3600000;
    if (Number.isFinite(at) && !over && !changed) return;
    if (over) state.done = {};
  }
  state.bakeAt = defaultBakeAt().toISOString(); state.bakeAtAuto = true; state.planLead = lead;
  persist();
}
// Gibt es für den aktuellen Termin schon abgehakte Schritte?
function planStarted() {
  if (!state.bakeAt) return false;
  const k = planKey();
  return Object.keys(state.done || {}).some((x) => x.startsWith(k));
}

const planOpen = new Set(); // aufgeklappte Schritte
let planOpenFor = '';       // für welchen Plan die Auswahl gilt

// Welcher Schritt ist dran? Erst ein fälliger, noch offener Schritt, sonst der nächste kommende.
function planFocus(steps) {
  const k = planKey(), now = new Date();
  const open = steps.filter((s) => !state.done[k + s.id]);
  const due = open.filter((s) => s.at <= now);
  const step = due.length ? due[due.length - 1] : open[0] || null;
  return { step, due: due.length > 0, done: steps.length - open.length, total: steps.length };
}

function nextCardHtml(steps) {
  const f = planFocus(steps);
  const bar = `<div class="progress"><i style="width:${Math.round(f.done / f.total * 100)}%"></i></div><span class="progress-text">${f.done} von ${f.total} Schritten erledigt</span>`;
  if (!f.step) {
    return `<section class="next" id="next-card">
      <div class="next-eyebrow">Alles erledigt</div>
      <h2>Guten Appetit!</h2>
      <p>Halte fest, wie die Pizza geworden ist, dann wird die nächste noch besser.</p>
      ${bar}
      <div class="btn-row"><button class="btn primary" data-action="diary-new">${ICONS.book}Ins Tagebuch eintragen</button></div>
    </section>`;
  }
  const at = f.step.at;
  return `<section class="next" id="next-card">
    <div class="next-eyebrow">${f.due ? 'Jetzt dran' : 'Als Nächstes'}</div>
    <h2>${f.step.title}</h2>
    <p>${dayLabel(at)}, ${clock(at)} Uhr${f.due ? '' : ' · ' + relTime(at)}</p>
    ${bar}
    <div class="btn-row">
      <button class="btn primary" data-action="next-show" data-id="${f.step.id}">Anleitung</button>
      <button class="btn" data-action="toggle-done" data-id="${f.step.id}">${ICONS.check}Erledigt</button>
    </div>
  </section>`;
}

function stepHtml(s, focusId, last) {
  const done = !!state.done[planKey() + s.id];
  const open = planOpen.has(s.id);
  const secs = s.timerSec || (s.timer ? s.timer * 60 : 0);
  return `
    <div class="step ${done ? 'done' : ''} ${s.id === focusId ? 'now' : ''} ${last ? 'last' : ''}" data-step="${s.id}">
      <div class="step-time"><span>${clock(s.at)}</span></div>
      <div class="step-body">
        <div class="step-head">
          <button class="step-toggle" data-action="step-toggle" data-id="${s.id}" aria-expanded="${open}">
            <span class="step-title">${s.title}</span>
            <span class="step-dur">${s.phase}${s.dur ? ', ' + s.dur : ''}</span>
          </button>
          <button class="check" data-action="toggle-done" data-id="${s.id}" aria-label="${s.title}: erledigt" aria-pressed="${done}"><span class="tick">${ICONS.check}</span></button>
        </div>
        <div class="step-more" ${open ? '' : 'hidden'}>
          ${s.body}
          ${secs ? `<button class="timer-btn" data-action="timer" data-id="${s.id}" data-sec="${secs}" data-label="${esc(s.title)}">${ICONS.play}<span>Timer ${secondsText(secs)}</span></button>` : ''}
        </div>
      </div>
    </div>`;
}

let planTab = 'ablauf';     // 'ablauf' oder 'einkauf'
let planWhenOpen = false;   // Termin ändern, obwohl der Plan schon läuft

function renderPlan() {
  ensureBakeAt();
  const r = compute();
  const style = currentStyle();
  const steps = buildSteps(r);
  const items = shoppingItems(r);
  const missing = items.filter((x) => !shopGot(x)).length;

  $('#view-plan').innerHTML = `
    <div class="page-head"><h1>Backplan</h1><p>${state.count} × ${style.name}, ${hoursText(state.totalHours)} Gare${r.pref ? ' mit ' + METHODS[r.pref.type].name : ''}${state.yeast === 'sauerteig' ? ' mit Sauerteig' : ''}</p></div>
    <div class="seg page-seg" role="group" aria-label="Ansicht im Backplan">
      ${[['ablauf', 'Ablauf'], ['einkauf', `Einkauf${missing ? ` (${missing})` : ''}`]].map(([id, n]) => `<button type="button" class="${id === planTab ? 'active' : ''}" aria-pressed="${id === planTab}" data-plantab="${id}">${n}</button>`).join('')}
    </div>
    ${planTab === 'einkauf' ? shoppingHtml(items) : scheduleHtml(steps)}`;
  keepUnits($('#view-plan'));
  updateTimerButtons();
}

function scheduleHtml(steps) {
  const bake = bakeAtDate();
  const first = steps[0].at;
  const now = new Date();
  const started = planStarted();
  const late = !started && now - first > 20 * 60000; // ein paar Minuten Verspätung sind kein Problem
  const begun = started || (first <= now && !late);
  const focus = planFocus(steps).step;

  // Beim ersten Öffnen eines Plans nur den aktuellen Schritt aufklappen, wenn es schon losgeht.
  const planId = planKey() + state.styleId;
  if (planOpenFor !== planId) { planOpenFor = planId; planOpen.clear(); planWhenOpen = false; if (focus) planOpen.add(focus.id); }
  const allOpen = steps.every((s) => planOpen.has(s.id));

  // nächste Termine für die Schnellauswahl; "so früh wie möglich" auf die nächste Viertelstunde gerundet
  const earliest = new Date(now.getTime() + planLeadHours() * 3600000);
  const soon = new Date(Math.ceil((earliest.getTime() + 5 * 60000) / 900000) * 900000);
  const quick = [];
  for (let i = 0; i < 8 && quick.length < 3; i++) {
    const d = new Date(); d.setDate(d.getDate() + i); d.setHours(19, 0, 0, 0);
    if (d > earliest) quick.push(d);
  }
  const chip = (d, label) => `<button class="chip ${Math.abs(d - bake) < 60000 ? 'on' : ''}" data-when="${d.toISOString()}">${label}</button>`;

  const when = begun && !planWhenOpen ? `
    <button class="when-row" data-action="when-open"><span>Erste Pizza im Ofen</span><b>${dayLabel(bake)}, ${clock(bake)} Uhr</b><em>Ändern</em></button>` : `
    <div class="card">
      <label class="field-label" for="bakeAt">Wann soll die erste Pizza in den Ofen?</label>
      <input class="when-input" type="datetime-local" id="bakeAt" value="${toLocalInput(bake)}">
      <div class="quick-when">${chip(soon, 'So früh wie möglich')}${quick.map((d) => chip(d, `${dayLabel(d)} 19:00`)).join('')}</div>
      <div class="when-start ${late ? 'late' : ''}">
        <span>${late ? 'Zu knapp, Start wäre gewesen' : begun ? 'Los ging es' : 'Du fängst an'}</span>
        <b>${dayLabel(first)}, ${clock(first)} Uhr</b>
        <span>${late ? 'Wähle „So früh wie möglich“ oder eine kürzere Gare.' : first > now ? relTime(first) : ''}</span>
      </div>
    </div>`;

  let day = '';
  const timeline = steps.map((s, i) => {
    const lab = dayLabel(s.at, now);
    const nextLab = steps[i + 1] ? dayLabel(steps[i + 1].at, now) : '';
    let head = '';
    if (lab !== day) {
      day = lab;
      const full = `${WD_LONG[s.at.getDay()]}, ${s.at.getDate()}.${s.at.getMonth() + 1}.`;
      head = `<div class="day-head">${/^(Heute|Morgen|Gestern)$/.test(lab) ? `${lab} <small>${full}</small>` : full}</div>`;
    }
    return head + stepHtml(s, focus && focus.id, nextLab !== lab);
  }).join('');

  return `
    ${begun ? nextCardHtml(steps) : ''}
    ${when}
    <section class="section">
      <div class="section-head"><h2 class="section-title">Schritt für Schritt</h2><button class="link-btn" data-action="steps-all">${allOpen ? 'Alle zuklappen' : 'Alle aufklappen'}</button></div>
      <div class="timeline">${timeline}</div>
    </section>
    <div class="card list section">
      <div class="list-row"><span>Bildschirm anlassen<small>Timer klingeln nur, solange die App offen ist.</small></span>
        <button class="switch ${cookMode ? 'on' : ''}" data-action="cookmode" role="switch" aria-checked="${cookMode}" aria-label="Bildschirm anlassen"></button></div>
      <button class="list-row" data-action="ics"><span>In den Kalender eintragen</span>${ICONS.cal}</button>
      <button class="list-row" data-action="reset-done"><span>Haken löschen</span>${ICONS.reset}</button>
    </div>`;
}

// "in 3 Stunden" und "Jetzt dran" aktuell halten, ohne den ganzen Plan neu zu zeichnen.
setInterval(() => {
  const card = $('#next-card');
  if (currentView !== 'plan' || !card || document.visibilityState !== 'visible' || card.contains(document.activeElement)) return;
  card.outerHTML = nextCardHtml(buildSteps(compute()));
}, 30000);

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
    <section class="section">
      <div class="section-head"><h2 class="section-title">Hackfleischmasse</h2><span class="section-hint">für ${state.count} Fladen</span></div>
      <div class="card shopping"><ul>${m.items.map(([a, b]) => `<li><div class="shop-row"><span class="n">${a}</span><span class="amt">${b}</span></div></li>`).join('')}</ul></div>
      <div class="card folds">
        ${foldRow('masse', 'Menge und Würze', '', `<p>Pro Fladen kommen etwa <b>2 Esslöffel</b> Masse drauf (ca. ${m.perFlat} g). Die Zubereitung steht im Backplan.</p>
        <p>Das sind die Mengen aus dem Rezept von Teichners Pizza Palace. Andere Rezepte nehmen weniger Salz (rund die Hälfte, 5–7 g auf 400 g Fleisch) und weniger Chiliflocken (2–3 g). Oregano kommt dort selten vor, Kreuzkümmel dafür öfter. Lamm ist die klassische Fleischwahl, Rind funktioniert genauso. Beim ersten Mal lieber etwas vorsichtiger würzen und eine kleine Probe braten.</p>`)}
      </div>
    </section>`;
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

function shoppingItems(r) {
  const style = currentStyle();
  const yeast = [YEASTS[state.yeast].name, (state.yeast === 'sauerteig' ? grams(r.starter) : grams(r.yeast)) + ' g'];
  if (style.topping === 'lahmacun') {
    return [
      ['Mehl (Tipo 00 oder Type 405)', grams(r.flour) + ' g'], yeast,
      ...(r.salt > 0 ? [['Salz für den Teig', grams(r.salt) + ' g']] : []),
      ...(r.oil > 0 ? [['Olivenöl für den Teig', grams(r.oil) + ' g']] : []),
      ...(r.sugar > 0 ? [['Zucker für den Teig', grams(r.sugar) + ' g']] : []),
      ...lahmacunMass().items,
      ['Mehl zum Ausrollen', 'etwas']
    ];
  }
  const area = pizzaArea(style.shape === 'rect' ? 'rect' : 'round', sizeObj()) * state.count;
  const sauce = area * (style.shape === 'round' ? 0.11 : 0.14);
  const cheese = area * (style.id === 'detroit' ? 0.24 : style.shape === 'round' ? 0.12 : 0.16);
  const up10 = (g) => fmt(Math.ceil(g / 10) * 10) + ' g';
  const items = [
    ['Mehl', grams(r.flour) + ' g'], yeast,
    ...(r.salt > 0 ? [['Feines Meersalz', grams(r.salt) + ' g']] : []),
    ['Tomaten (passiert oder San Marzano)', up10(sauce)],
    [style.id === 'detroit' ? 'Käse (Mozzarella und Cheddar, gewürfelt)' : 'Mozzarella / Fior di Latte', up10(cheese)],
    ['Basilikum', '1 Bund'],
    ['Olivenöl', r.oil > 0 ? grams(r.oil) + ' g + etwas' : 'etwas']
  ];
  if (r.sugar > 0) items.push(['Zucker oder Honig', grams(r.sugar) + ' g']);
  if (style.shape === 'round') items.push(['Hartweizengrieß (Semola)', 'etwas']);
  return items;
}

// Abgehakt ist eine Zutat nur, solange die gekaufte Menge noch reicht (5 % Spielraum). Alte Haken ohne Menge gelten weiter.
function shopGot([name, amount]) {
  const had = state.done['shop|' + name];
  if (!had || had === 1) return !!had;
  const num = (x) => parseFloat(String(x).replace(/\./g, '').replace(',', '.'));
  return !(num(amount) > num(had) * 1.05);
}
function shoppingHtml(items) {
  return `
    <div class="card shopping"><ul>${items.map(([a, b]) => {
      const got = shopGot([a, b]);
      return `<li><button type="button" class="shop-row ${got ? 'got' : ''}" data-shop="${esc(a)}" aria-pressed="${got}"><span class="tick">${ICONS.check}</span><span class="n">${a}</span><span class="amt">${b}</span></button></li>`;
    }).join('')}</ul></div>
    <button class="btn block stack" data-action="share-shopping">${ICONS.share}Liste teilen</button>`;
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

function saveTimers() { save(TIMERS_KEY, timers); }
// Laufende Timer überstehen ein Neuladen. Längst abgelaufene werden verworfen.
(function restoreTimers() {
  const raw = load(TIMERS_KEY, {});
  if (!raw || typeof raw !== 'object') return;
  Object.entries(raw).forEach(([id, t]) => {
    if (t && Number.isFinite(t.end) && Number.isFinite(t.total) && t.end > Date.now() - 1800000) timers[id] = { end: t.end, total: t.total, label: String(t.label || 'Timer'), finished: !!t.finished };
  });
})();

async function toggleTimer(id, sec, label) {
  const t = timers[id];
  if (t && t.finished) { delete timers[id]; saveTimers(); updateTimerButtons(); return; }
  if (t) {
    if (!await confirmSheet('Timer stoppen?', `„${esc(t.label)}“ läuft noch ${timerText(t)} Minuten.`, 'Stoppen')) return;
    delete timers[id]; saveTimers(); updateTimerButtons(); return;
  }
  try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume(); } catch (e) { /* kein Audio */ }
  timers[id] = { end: Date.now() + sec * 1000, total: sec, label };
  saveTimers();
  updateTimerButtons();
  toast('Timer läuft. Lass die App offen, damit er klingelt.');
}

function timerText(t) {
  const left = Math.max(0, Math.ceil((t.end - Date.now()) / 1000));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
}

// Läuft jede Sekunde: Nur die Zeit austauschen, nicht den ganzen Knopf, sonst kann ein Tipp ins Leere gehen.
function setTimerHtml(el, html) {
  const shape = html.replace(/\d+:\d\d/, '#');
  if (el.dataset.shape === shape && el.lastElementChild) { const m = html.match(/<span>([^<]*)<\/span>$/); if (m && el.lastElementChild.textContent !== m[1]) el.lastElementChild.textContent = m[1]; return; }
  el.dataset.shape = shape; el.innerHTML = html;
}
// Der Timer in der Anzeige oben: ein fertiger zuerst, sonst der, der als Nächstes klingelt.
function pillTimerId() {
  const all = Object.entries(timers);
  if (!all.length) return null;
  return (all.find(([, t]) => t.finished) || all.reduce((a, b) => (b[1].end < a[1].end ? b : a)))[0];
}
function updateTimerButtons() {
  $$('.timer-btn').forEach((btn) => {
    const t = timers[btn.dataset.id];
    let cls = 'timer-btn', html;
    if (!t) html = ICONS.play + `<span>Timer ${secondsText(Number(btn.dataset.sec))}</span>`;
    else if (t.finished || t.end <= Date.now()) { cls += ' finished'; html = ICONS.check + '<span>Fertig, ausschalten</span>'; }
    else { cls += ' running'; html = ICONS.stop + `<span>${timerText(t)}</span>`; }
    if (btn.className !== cls) btn.className = cls;
    setTimerHtml(btn, html);
  });
  const id = pillTimerId();
  const pill = $('#timer-pill');
  pill.hidden = !id;
  if (id) {
    const t = timers[id];
    pill.classList.toggle('finished', !!t.finished);
    setTimerHtml(pill, (t.finished ? ICONS.check : ICONS.clock) + `<span>${t.finished ? 'Fertig' : timerText(t)}</span>`);
  }
}

// Läuft der Browser im Hintergrund, pausiert iOS die App. Die Endzeit steht fest,
// deshalb wird beim Zurückkehren sofort geprüft und nachgeholt. Es klingelt bis zu fünfmal.
function checkTimers() {
  const now = Date.now();
  let any = false;
  Object.values(timers).forEach((t) => {
    any = true;
    if (now < t.end) return;
    if (!t.finished) { t.finished = true; t.rings = 0; saveTimers(); toast(`Timer fertig: ${t.label}`); }
    if ((t.rings || 0) < 5 && now - t.end < 600000 && now - (t.lastRing || 0) > 4000) { t.rings = (t.rings || 0) + 1; t.lastRing = now; beep(); }
  });
  if (any) updateTimerButtons();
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
    if (r.mainFlour >= 0.5) L.push(`• ${grams(r.mainFlour)} g Mehl`);
    if (r.mainWater >= 0.5) L.push(`• ${grams(r.mainWater)} g Wasser (${r.waterTemp} °C)`);
    if (r.mainYeast > 0) L.push(`• ${grams(r.mainYeast)} g ${y}`);
  } else if (r.yeastType === 'sauerteig') {
    L.push(`• ${grams(r.starter)} g Anstellgut`, `• ${grams(r.addFlour)} g Mehl`, `• ${grams(r.addWater)} g Wasser (${r.waterTemp} °C)`);
  } else {
    L.push(`• ${grams(r.flour)} g Mehl`, `• ${grams(r.water)} g Wasser (${r.waterTemp} °C)`, `• ${grams(r.yeast)} g ${y}`);
  }
  if (r.salt > 0) L.push(`• ${grams(r.salt)} g Salz`);
  if (r.oil > 0) L.push(`• ${grams(r.oil)} g Olivenöl`);
  if (r.sugar > 0) L.push(`• ${grams(r.sugar)} g Zucker/Honig`);
  L.push('', `Mehl: ${r.flourRec.best}`, `Backen: ${bakeRange(r.bake)} bei ${state.ovenTemp} °C`);
  if (style.topping === 'lahmacun') {
    L.push('', `Hackfleischmasse (für ${state.count} Lahmacun, pro Fladen ca. 2 EL):`);
    lahmacunMass().items.forEach(([a, b]) => L.push(`• ${a}: ${b}`));
  }
  return L.join('\n');
}

// Kompakter Link, der genau diese Einstellungen enthält.
function recipeLink() {
  const s = {};
  Object.keys(styleDefaults(currentStyle())).forEach((k) => { if (!['done', 'bakeAt', 'bakeAtAuto', 'planLead'].includes(k)) s[k] = state[k]; });
  return appBaseUrl() + '#rezept=' + b64enc({ v: 1, s });
}
async function openSharedRecipe(raw) {
  const s = cleanState(raw && raw.s);
  if (!s) { toast('Der Rezept-Link ist ungültig'); return; }
  const st = styleById(s.styleId);
  if (await confirmSheet('Rezept übernehmen?', `<b>${s.count} × ${st.name}</b>, ${fmt(s.hydration)} % Wasser, ${hoursText(s.totalHours)} Gare, ${fmt(s.ovenTemp)} °C. Deine aktuellen Einstellungen werden ersetzt.`, 'Übernehmen') && await guardPlan()) {
    replaceState(s); showView('rechner'); toast('Rezept übernommen');
  }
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
let kbQuery = '';
// Alle Artikel: [Thema, Überschrift, Text]
function articles() {
  const rows = [[4, 0], [8, 0], [12, 0], [24, 0], [24, 20], [48, 44], [72, 68]].map(([t, f]) => {
    const room = t - f;
    const eff = effectiveHours(room, f, 21, 4);
    const fresh = freshYeastPct(eff) * (f > 0 ? 0.8 : 1);
    return `<tr><td>${t} h${f ? ` <span class="muted">(${f} h kalt)</span>` : ''}</td><td>${fmt(fresh, 2)} %</td><td>${fmt(fresh / 3, 3)} %</td></tr>`;
  }).join('');
  return [
    ...TROUBLESHOOTING.map((t) => ['hilfe', t.q, `<p>${t.a}</p>`]),
    ['mehl', 'Was bedeutet der W-Wert?', `
      <p>Der <b>W-Wert</b> beschreibt die Backkraft eines Mehls – wie viel Wasser es binden und wie lange der Kleber eine Gare durchhält. Je länger der Teig gehen soll und je mehr Wasser drin ist, desto stärker muss das Mehl sein.</p>
      <p>Deutsche Mehltypen (405, 550, 1050) sagen nur, wie viel Mineralstoffe drin sind – <b>nicht</b> wie stark das Mehl ist. Darum lieber auf den Eiweißgehalt (Protein) auf der Packung achten: ab ca. 12 % wird es pizzatauglich für lange Gare.</p>
      <table class="mini num">
        <tr><th>Gare</th><th>Empfohlen</th></tr>
        <tr><td>bis 10 h</td><td>W 180–240</td></tr>
        <tr><td>10–24 h</td><td>W 240–290</td></tr>
        <tr><td>24–48 h</td><td>W 280–320</td></tr>
        <tr><td>über 48 h</td><td>W 310–360</td></tr>
      </table>
      <p>Ab 70 % Hydration kommen nochmal ca. 20–40 W dazu.</p>`],
    ...FLOURS.map((f) => ['mehl', f.name, `<p class="muted">Protein ${f.protein}${f.w !== '—' ? `, ${f.w}` : ''}${f.supermarket ? ', im Supermarkt' : ''}</p><p>${f.use}</p>`]),
    ['hefe', 'Hefe-Umrechner', `
      <p>Trag eine Menge ein – die anderen rechnen sich mit.</p>
      <div class="conv-grid">
        <div><label for="cv-fresh">Frischhefe</label><input id="cv-fresh" inputmode="decimal" data-conv="fresh" value="1"></div>
        <div><label for="cv-instant">Trockenhefe</label><input id="cv-instant" inputmode="decimal" data-conv="instant" value="0,33"></div>
        <div><label for="cv-active">Aktiv trocken</label><input id="cv-active" inputmode="decimal" data-conv="active" value="0,4"></div>
      </div>
      <p>1 Würfel Frischhefe (42 g) ≈ 2 Päckchen Trockenhefe (je 7 g). In Deutschland ist Trockenhefe fast immer <b>Instant</b>-Hefe – sie kommt direkt ins Mehl oder Wasser.</p>`],
    ['hefe', 'Wie viel Hefe für welche Zeit?', `
      <p>Richtwerte bei 21 °C Raumtemperatur, in % vom Mehl. Der Rechner passt das automatisch an deine Temperatur an.</p>
      <table class="mini num"><tr><th>Gare</th><th>Frisch</th><th>Trocken</th></tr>${rows}</table>
      <p>Faustregel: Pro 7–8 °C wärmer arbeitet die Hefe etwa doppelt so schnell. Im Kühlschrank (4 °C) nur noch mit ca. einem Fünftel.</p>`],
    ['hefe', 'Sauerteig (Lievito Madre)', `
      <p>Statt Hefe nimmst du aktives Anstellgut (100 % Hydration, 4–8 h vorher aufgefrischt). Bei 8–12 h im Haus ca. <b>8–12 %</b> vom Mehl, bei 24–72 h mit Kühlschrank ca. <b>6–12 %</b>. Je länger und kälter die Gare, desto weniger. Das Anstellgut zählt zur Mehl- und Wassermenge – das rechnet Impasto automatisch heraus.</p>`],
    ['gare', 'Wo ruht der Teig? Fünf Wege', `
      <p>Fünf erprobte Neapolitaner-Rezepte aus Video-Anleitungen, jeweils mit 1 kg Mehl. Die Hefemenge sinkt, je länger und kälter der Teig ruht.</p>
      <table class="mini">
        <tr><th>Weg</th><th>Wo & wie lange</th></tr>
        <tr><td><b>24 h im Haus</b><br><span class="muted">63 % Wasser, 0,1 % Frischhefe</span></td><td>18 h Stockgare im Haus, Kugeln formen, 6 h im Haus. Kein Kühlschrank.</td></tr>
        <tr><td><b>48 h kalt</b><br><span class="muted">70 % Wasser, 0,25 % Frischhefe</span></td><td>30 min im Haus, Kugeln formen, ca. 46 h Kühlschrank, 2 h im Haus.</td></tr>
        <tr><td><b>72 h kalt</b><br><span class="muted">70 % Wasser, 0,15 % Frischhefe</span></td><td>30 min im Haus, 24 h Kühlschrank als ganzer Teig, Kugeln formen, 48 h Kühlschrank, <b>direkt kalt backen</b>.</td></tr>
        <tr><td><b>44–48 h kalt mit Autolyse</b><br><span class="muted">ca. 0,3 % Frischhefe</span></td><td>30 min Autolyse im Haus (Mehl + 90 % Wasser), Hefe und Salz einkneten, 15 min ruhen, 24 h ganzer Teig im Kühlschrank, Kugeln formen, 20 h Kühlschrank.</td></tr>
        <tr><td><b>Biga (100 % vom Mehl)</b><br><span class="muted">68 % Wasser gesamt, 0,3 % + 0,1 % Hefe</span></td><td>Biga: 1 h im Haus, dann 16–48 h Kühlschrank. Hauptteig: kaltes Wasser schluckweise, Salz nach ca. 9 min, 12–16 min kneten, 15 min ruhen, Kugeln, dann 4–5 h im Haus oder bis 48 h Kühlschrank.</td></tr>
      </table>
      <p>Manche Profi-Rezepte backen die Kugeln direkt kalt. Ooni, Gozney, Baking Steel und Modernist Cuisine empfehlen dagegen <b>2–5 Stunden im Haus</b>, weil sich warmer Teig leichter ausziehen lässt. Dass kalte Teiglinge besser backen, ist nirgends belegt. Im Rechner wählst du es unter „Gare“, die Vorgabe sind 2 Stunden.</p>
      <p>Zu den Hefemengen: Die Video-Rezepte nehmen etwas mehr Hefe (z. B. 0,25 % bei 48 h kalt) als die unabhängige Fachtabelle (0,10–0,15 %). Der Rechner liegt bewusst dazwischen, weil zu viel Hefe bei langer Gare zu Übergare führt.</p>`],
    ['gare', 'Stockgare & Stückgare', `
      <p><b>Stockgare</b> = der ganze Teig geht am Stück in der Schüssel. <b>Stückgare</b> = nach dem Portionieren gehen die einzelnen Kugeln. Ohne Kühlschrank ist eine Aufteilung von etwa 75 : 25 bewährt, z. B. 18 h Stockgare und 6 h Kugeln.</p>`],
    ['gare', 'Kalte Gare', `
      <p>Im Kühlschrank arbeitet die Hefe kaum, aber Enzyme bauen weiter Stärke zu Zucker ab. Ergebnis: <b>mehr Aroma, bessere Bräunung, leichter verdaulich</b>. 24–72 h sind ideal – danach baut der Teig langsam ab.</p>
      <ul>
        <li>Kugeln vor dem Kühlschrank formen, in luftdichte Dosen.</li>
        <li>Vor dem Backen <b>2–3 h</b> im Haus akklimatisieren lassen, in einer kalten Küche bis zu <b>5 h</b> (Ooni). Im Rechner wählst du „2 h“, „3 h“, „5 h“ oder „Direkt“ (kalt backen).</li>
      </ul>`],
    ['gare', 'Der Fingertest', `
      <p>Finger ca. 1 cm hineindrücken: springt sofort zurück = noch nicht bereit. <b>Langsam zurück, kleine Delle bleibt = perfekt.</b> Loch bleibt = übergangen, sofort backen.</p>`],
    ['gare', 'Poolish', `
      <p>Flüssiger Vorteig aus gleich viel Mehl und Wasser mit wenig Hefe, 12–24 h. Macht den Teig <b>dehnbar und aromatisch</b>, Rand besonders luftig. Typisch 20–50 % vom Mehl.</p>`],
    ['gare', 'Biga', `
      <p>Fester, krümeliger Vorteig mit ca. 45–50 % Wasser und etwa 0,3–0,5 % Frischhefe (vom Biga-Mehl), klassisch 16–18 h bei 18 °C oder 1 h im Haus und dann 16–48 h im Kühlschrank. Gibt <b>Kraft und ein komplexes, leicht nussiges Aroma</b>. Typisch 30–100 % vom Mehl.</p>`],
    ['technik', 'Kneten', `
      <ul>
        <li>Salz erst nach Hefe und Mehl zugeben (oder nach den ersten Minuten Kneten). Salz bremst die Hefe, deshalb nicht direkt zusammen.</li>
        <li>Von Hand 8–10 min, Maschine Stufe 1–2 für 8–10 min.</li>
        <li><b>Fenstertest:</b> Ein Stück Teig lässt sich so dünn ziehen, dass Licht durchscheint.</li>
        <li>Von Hand ab ca. 68 % Wasser (mit Maschine ab ca. 75 %): weniger kneten, dafür 3–4 Runden <b>Stretch & Folds</b> alle 20–30 min.</li>
        <li>Öl erst nach 2–3 min Kneten dazu – sonst behindert es den Kleber.</li>
        <li><b>Autolyse:</b> Mehl und etwa 90 % des Wassers grob mischen und 30 min im Haus ruhen lassen. Hefe (im Restwasser) und Salz kommen danach. Das Mehl quillt, der Kleber baut sich von selbst auf, und das Kneten wird leichter.</li>
        <li><b>Teigtemperatur:</b> Beim Kneten entsteht Wärme. Mehrere Video-Rezepte nennen etwa 24 °C als Obergrenze. Mit langer Knetzeit deshalb kaltes Wasser nehmen.</li>
      </ul>`],
    ['technik', 'Kugeln formen', `
      <p>Ränder unter die Kugel schlagen und sie mit der hohlen Hand über die Arbeitsfläche ziehen, bis die Oberfläche gespannt ist. Gute Spannung = runde Pizza und luftiger Rand.</p>`],
    ['technik', 'Ausziehen', `
      <p>In Grieß oder Mehl legen, von der Mitte nach außen drücken und den Rand frei lassen. Über die Handrücken drehen oder „Slap“-Technik. <b>Kein Nudelholz</b> – außer bei der dünnen Romana.</p>`],
    ['technik', 'Backofen-Tuning', `
      <ul>
        <li><b>Pizzastahl</b> (6–10 mm) leitet Hitze besser als Stein – die beste Investition für den Backofen.</li>
        <li>45–60 min auf Maximum vorheizen, Stahl auf die zweitoberste Schiene.</li>
        <li>Letzte Minuten mit Grill – so bekommt die Oberseite Farbe.</li>
        <li>Im Backofen 2 % Öl und 1 % Zucker/Honig in den Teig – bessere Bräunung bei niedriger Hitze.</li>
      </ul>`],
    ['technik', 'Pizzaofen', `
      <ul>
        <li>Steintemperatur zählt: 400–450 °C, mit IR-Thermometer messen.</li>
        <li>Nach 20–30 s das erste Mal drehen, danach alle 15–20 s.</li>
        <li>Kein Zucker, wenig oder kein Öl – verbrennt bei der Hitze.</li>
      </ul>`]
  ];
}

function renderWissen() {
  const tabs = [['hilfe', 'Probleme'], ['mehl', 'Mehl'], ['hefe', 'Hefe'], ['gare', 'Gare'], ['technik', 'Technik']];
  $('#view-wissen').innerHTML = `
    <div class="page-head"><h1>Wissen</h1></div>
    <input class="text-input search" type="search" id="kb-q" placeholder="Suchen, z. B. klebt oder Biga" aria-label="Im Wissen suchen" autocomplete="off" value="${esc(kbQuery)}">
    <div class="kb-tabs" role="group" aria-label="Themen">${tabs.map(([id, n]) => `<button class="${id === kbTab ? 'active' : ''}" aria-pressed="${id === kbTab}" data-kb="${id}">${n}</button>`).join('')}</div>
    <div class="card folds kb">${articles().map(([cat, title, html]) => `<details class="fold" data-cat="${cat}"><summary><span class="fold-title">${title}</span></summary><div class="fold-body kb-text">${html}</div></details>`).join('')}</div>
    <p class="foot" id="kb-none" hidden>Dazu habe ich nichts gefunden. Probier ein kürzeres Wort.</p>`;
  filterWissen();
}
// Ohne Suchwort zählt das gewählte Thema, mit Suchwort wird überall gesucht.
function filterWissen() {
  const q = kbQuery.trim().toLowerCase();
  let hits = 0;
  $$('.kb .fold').forEach((d) => {
    const on = q ? d.textContent.toLowerCase().includes(q) : d.dataset.cat === kbTab;
    d.hidden = !on; if (on) hits++;
  });
  $('.kb').hidden = !hits; $('#kb-none').hidden = !!hits;
  $('.kb-tabs').classList.toggle('off', !!q);
}

// ============================================================
// Ansicht: Rezepte
// ============================================================
// Fertige Startpunkte: Stil plus Gare, die Mengen rechnet der Rechner für den eigenen Ofen aus.
const STARTERS = [
  { name: 'Heute Abend', styleId: 'napoletana', set: { totalHours: 8, fridgeHours: 0 } },
  { name: '48-Stunden-Klassiker', styleId: 'napoletana', set: {} },
  { name: 'Ohne Kühlschrank', styleId: 'napoletana', set: { totalHours: 24, fridgeHours: 0 } },
  { name: 'Extra luftiger Rand', styleId: 'canotto', set: {} },
  { name: 'Für den Backofen', styleId: 'newyork', set: {} },
  { name: 'Blech für alle', styleId: 'teglia', set: {} },
  { name: 'Lahmacun-Abend', styleId: 'lahmacun', set: {} }
];
// Umschalter oben in der Sammlung: Rezepte und Tagebuch teilen sich einen Reiter.
let lastCollection = 'rezepte';
function collectionHead(current) {
  return `
    <div class="page-head"><h1>Sammlung</h1></div>
    <div class="seg page-seg" role="group" aria-label="Sammlung">
      ${[['rezepte', 'Rezepte'], ['tagebuch', 'Tagebuch']].map(([id, n]) => `<button type="button" class="${id === current ? 'active' : ''}" aria-pressed="${id === current}" data-goto="${id}">${n}</button>`).join('')}
    </div>`;
}
const localNote = '<p class="foot">Rezepte und Tagebuch liegen nur auf diesem Gerät.<br><button class="foot-link" data-action="settings">Sichern oder einlesen</button></p>';

function renderRezepte() {
  const recipes = loadList(RECIPES_KEY);
  $('#view-rezepte').innerHTML = `
    ${collectionHead('rezepte')}
    ${recipes.length ? `<div class="card list">${recipes.map((rc) => {
      const st = styleById(rc.state.styleId);
      return `
      <div class="recipe">
        <button class="recipe-main" data-load="${rc.id}">
          <span class="art">${styleArt(st.id)}</span>
          <span class="tx"><b>${esc(rc.name)}</b><small>${fmt(rc.state.count)} × ${st.name}, ${hoursText(Number(rc.state.totalHours))}, ${(YEASTS[rc.state.yeast] || YEASTS.frisch).name}</small></span>
        </button>
        <button class="quiet-btn" data-del="${rc.id}" aria-label="${esc(rc.name)} löschen">${ICONS.trash}</button>
      </div>`;
    }).join('')}</div>` : '<p class="lead">Noch kein eigenes Rezept. Stell im Rechner deinen Teig ein und speichere ihn hier.</p>'}
    <button class="btn block stack" data-action="save">${ICONS.plus}Aktuellen Teig speichern</button>

    <section class="section">
      <div class="section-head"><h2 class="section-title">Schnell loslegen</h2></div>
      <div class="card list">${STARTERS.map((x, i) => {
        const st = styleById(x.styleId);
        const h = x.set.totalHours ?? st.total, f = x.set.fridgeHours ?? st.fridge;
        return `<button class="recipe-main" data-starter="${i}"><span class="art">${styleArt(st.id)}</span><span class="tx"><b>${x.name}</b><small>${st.name}, ${hoursText(h)} ${f > 0 ? 'mit Kühlschrank' : 'im Haus'}</small></span></button>`;
      }).join('')}</div>
    </section>

    <section class="section">
      <div class="card list"><button class="list-row" data-action="open-orders"><span>Pizza-Bestellung<small>Speisekarte an die Familie schicken und Bestellungen sammeln</small></span>${ICONS.open}</button></div>
    </section>
    ${localNote}`;
}


// ============================================================
// Ansicht: Backtagebuch (alles bleibt lokal auf dem Gerät)
// ============================================================
let diaryDraft = null;

function diaryDateText(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}
function starsHtml(n) { return '★'.repeat(n) + `<i>${'★'.repeat(5 - n)}</i>`; }

function saveDiary(list) {
  try { localStorage.setItem(DIARY_KEY, JSON.stringify(list)); return true; } catch (e) { return false; }
}

function renderTagebuch() {
  const list = loadList(DIARY_KEY);
  const rated = list.filter((e) => e.rating);
  const avg = rated.reduce((a, e) => a + e.rating, 0) / (rated.length || 1);
  $('#view-tagebuch').innerHTML = `
    ${collectionHead('tagebuch')}
    ${list.length ? `<button class="btn primary block" data-action="diary-new">${ICONS.plus}Neuer Eintrag</button>
    <p class="lead">${list.length} ${list.length === 1 ? 'Eintrag' : 'Einträge'}${rated.length ? `, im Schnitt ${fmt(avg, 1)} von 5 Sternen` : ''}</p>` : ''}
    ${list.length ? list.map((e) => {
      const st = styleById(e.styleId);
      const s = e.state || {};
      const sum = s.count ? `${s.count} × ${st.name} · ${s.hydration} % Wasser · ${hoursText(Number(s.totalHours))} Gare · ${s.ovenTemp} °C` : '';
      return `
      <article class="card diary-entry">
        ${e.photo ? `<img class="diary-photo" src="${esc(e.photo)}" alt="Foto vom Backergebnis" loading="lazy">` : ''}
        <div class="diary-head">
          <div class="art">${styleArt(st.id)}</div>
          <div style="flex:1;min-width:0">
            <h3>${esc(st.name)}</h3>
            <div class="diary-date">${diaryDateText(e.date)}</div>
            ${e.rating ? `<div class="diary-stars" role="img" aria-label="${e.rating} von 5 Sternen">${starsHtml(e.rating)}</div>` : ''}
          </div>
          <button class="quiet-btn" data-ddel="${esc(e.id)}" aria-label="Eintrag löschen">${ICONS.trash}</button>
        </div>
        ${sum ? `<p class="diary-sum">${esc(sum)}</p>` : ''}
        ${e.notes ? `<p class="diary-notes">${esc(e.notes).replace(/\n/g, '<br>')}</p>` : ''}
        ${e.next ? `<p class="diary-next"><b>Nächstes Mal:</b> ${esc(e.next).replace(/\n/g, '<br>')}</p>` : ''}
        ${e.state ? `<button class="btn small stack" data-dload="${esc(e.id)}">Nochmal so backen</button>` : ''}
      </article>`;
    }).join('') : `
      <div class="card empty">
        <div class="art">${styleArt('canotto')}</div>
        <h3>Noch kein Eintrag</h3>
        <p>Foto, Sterne und kurze Notizen nach dem Backen. Die Einstellungen aus dem Rechner werden gleich mitgespeichert.</p>
        <button class="btn primary" data-action="diary-new">${ICONS.plus}Ersten Eintrag anlegen</button>
      </div>`}
    ${localNote}`;
}

async function openDiarySheet() {
  const style = currentStyle();
  const today = new Date();
  const iso = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
  const draft = { rating: 0, photo: '', token: 0 };
  diaryDraft = draft;
  const result = await openSheet(`
      <h2>Wie ist sie geworden?</h2>
      <p>${state.count} × ${style.name}, ${fmt(state.hydration)} % Wasser, ${hoursText(state.totalHours)} Gare, ${state.ovenTemp} °C. Das wird mitgespeichert.</p>
      <div class="rate" role="radiogroup" aria-label="Bewertung">
        ${[1, 2, 3, 4, 5].map((n) => `<button type="button" role="radio" aria-checked="false" class="rate-star" data-action="diary-rate" data-n="${n}" aria-label="${n} von 5 Sternen">★</button>`).join('')}
      </div>
      <label class="field-label" for="diary-notes">Notizen</label>
      <textarea class="text-input" id="diary-notes" rows="3" maxlength="600" placeholder="Teig, Rand, Boden, Geschmack …"></textarea>
      <label class="field-label" for="diary-next">Nächstes Mal ändern</label>
      <textarea class="text-input" id="diary-next" rows="2" maxlength="300" placeholder="z. B. 1 h länger gehen lassen"></textarea>
      <label class="field-label" for="diary-photo">Foto</label>
      <input type="file" id="diary-photo" accept="image/*" class="text-input">
      <img id="diary-preview" class="diary-photo" alt="Vorschau" hidden>
      <label class="field-label" for="diary-date">Datum</label>
      <input class="text-input" type="date" id="diary-date" value="${iso}">
      ${sheetActions('Speichern', 'save', 'diary-save')}`);
  if (diaryDraft === draft) diaryDraft = null;
  if (result !== 'save') return;
  const val = (id) => ($(id) ? $(id).value.trim() : '');
  const copy = JSON.parse(JSON.stringify(state));
  copy.done = {}; copy.bakeAt = null;
  const entry = {
    id: Date.now().toString(36), created: Date.now(),
    date: /^\d{4}-\d{2}-\d{2}$/.test(val('#diary-date')) ? val('#diary-date') : iso,
    styleId: state.styleId, rating: draft.rating, notes: val('#diary-notes'), next: val('#diary-next'),
    photo: draft.photo, state: copy
  };
  const list = loadList(DIARY_KEY);
  list.unshift(entry);
  if (saveDiary(list)) toast('Eintrag gespeichert');
  else {
    // Speicher voll: noch einmal ohne Foto versuchen
    entry.photo = '';
    toast(saveDiary(list) ? 'Gespeichert, aber ohne Foto (Speicher voll)' : 'Speicher voll. Bitte lösche alte Einträge.');
  }
  if (currentView !== 'tagebuch') showView('tagebuch'); else renderTagebuch();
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
    if (sv) { sv.disabled = true; sv.textContent = 'Foto wird verkleinert …'; }
    const photo = await shrinkPhoto(f);
    if (mine !== draft.token) return;
    draft.photo = photo;
    if (sv) { sv.disabled = false; sv.textContent = 'Speichern'; }
    if (pv && photo) { pv.src = photo; pv.hidden = false; }
    else { if (pv) { pv.hidden = true; pv.removeAttribute('src'); } toast('Das Foto konnte nicht gelesen werden'); }
  }
});


// ============================================================
// Sicherung: Tagebuch und Rezepte als Datei sichern und wieder einlesen
// ============================================================
async function exportBackup() {
  const data = { app: 'impasto', version: 1, exported: new Date().toISOString(), recipes: loadList(RECIPES_KEY), diary: loadList(DIARY_KEY) };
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
    else if (k === 'bakeAtAuto') out[k] = false;
    else if (k === 'planLead') out[k] = 0;
    else if (k === 'styleId') out[k] = raw.styleId;
    else if (enums[k]) out[k] = enums[k].includes(v) ? v : b;
    else if (typeof b === 'number') out[k] = Number.isFinite(Number(v)) && v !== null && v !== '' && Math.abs(Number(v)) < 10000 ? Number(v) : b;
    else if (typeof b === 'boolean') out[k] = typeof v === 'boolean' ? v : b;
    else out[k] = b;
  }
  // Zahlen auf die Grenzen der Regler bringen.
  const lim = (k, lo, hi) => { out[k] = Math.min(hi, Math.max(lo, out[k])); };
  lim('count', 1, 40); out.count = Math.round(out.count);
  lim('hydration', 40, 90); lim('salt', 0, 4); lim('oil', 0, 8); lim('sugar', 0, 5); lim('waste', 0, 6);
  lim('totalHours', 1.5, 96); lim('fridgeHours', 0, Math.max(0, out.totalHours - 1)); lim('ovenTemp', 200, 500);
  lim('roomTemp', 15, 32); lim('fridgeTemp', 2, 10); lim('diameter', 15, 60); lim('panL', 15, 60); lim('panW', 15, 60);
  lim('ballWeight', 60, 2200); lim('prefShare', 10, 100); lim('prefHours', 6, 48); lim('prefTemp', 4, 26);
  if (![0, 2, 3, 5].includes(out.temperHours)) out.temperHours = 2;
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
  const diary = loadList(DIARY_KEY), recipes = loadList(RECIPES_KEY);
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
    <button class="back-btn" data-action="goto-rezepte">${ICONS.back}Sammlung</button>
    <div class="page-head"><h1>Pizza-Bestellung</h1><p>Speisekarte teilen, Bestellungen sammeln.</p></div>

    <div class="card">
      <h3 class="card-title">Speisekarte</h3>
      <label class="field-label stack" for="ord-title">Titel</label>
      <input class="text-input" id="ord-title" maxlength="40" value="${esc(d.menu.title)}">
      <div class="field-label" style="margin-bottom:10px">Was gibt es heute?</div>
      <div class="chips">${d.menu.items.map((x, i) => `<button type="button" class="chip ${x.on ? 'on' : ''}" aria-pressed="${x.on}" data-action="ord-toggle" data-i="${i}">${esc(x.name)}</button>`).join('')}</div>
      <div class="add-row">
        <input class="text-input" id="ord-newitem" maxlength="30" placeholder="Eigene Pizza" aria-label="Eigene Pizza">
        <button class="btn" data-action="ord-additem">Hinzufügen</button>
      </div>
      <button class="btn primary block stack" data-action="ord-sharemenu" ${on.length ? '' : 'disabled'}>${ICONS.share}Speisekarte teilen</button>
      <p class="step-text">Der Link enthält die Speisekarte. Deine Familie öffnet ihn, wählt aus und schickt dir eine Nachricht zurück.</p>
    </div>

    <div class="card">
      <h3 class="card-title">Bestellungen</h3>
      ${total ? `
        <div class="ord-total">
          <b>${total} ${total === 1 ? 'Pizza' : 'Pizzen'} offen</b>
          <div>${Object.entries(tot).map(([n, c]) => `${c}× ${esc(n)}`).join(' · ')}</div>
          <button class="btn small" style="margin-top:8px" data-action="ord-tocalc" data-n="${Math.min(40, total)}">${Math.min(40, total)} im Rechner einstellen</button>
        </div>` : '<p class="step-text">Noch keine offenen Bestellungen.</p>'}
      ${d.orders.map((o) => `
        <div class="ord-card ${o.done ? 'done' : ''}">
          <div class="ord-what">
            <b>${esc(o.name)}</b>
            <div>${esc(orderSummary(o.items))}</div>
            ${o.note ? `<div class="ord-note">„${esc(o.note)}“</div>` : ''}
          </div>
          <button class="btn small" data-action="ord-done" data-id="${o.id}">${o.done ? 'Offen' : 'Fertig'}</button>
          <button class="quiet-btn" data-action="ord-del" data-id="${o.id}" aria-label="Bestellung von ${esc(o.name)} löschen">${ICONS.trash}</button>
        </div>`).join('')}
      <div class="btn-row">
        <button class="btn" data-action="ord-manual" ${on.length ? '' : 'disabled'}>Selbst eintragen</button>
        ${d.orders.length ? '<button class="btn" data-action="ord-clear">Alle löschen</button>' : ''}
      </div>
    </div>

    <div class="card">
      <h3 class="card-title">Bestellung einfügen</h3>
      <p class="card-sub" style="margin-bottom:12px">Auf dem iPhone öffnen sich Links in Safari statt in dieser App. Kopiere dann die ganze Nachricht deiner Familie und füge sie hier ein.</p>
      <textarea class="text-input" id="ord-paste" rows="3" placeholder="Nachricht oder Link hier einfügen" aria-label="Nachricht mit der Bestellung"></textarea>
      <button class="btn block" data-action="ord-import">Bestellung übernehmen</button>
    </div>`;
}

function renderGuestOrder(el) {
  const m = guestMenu;
  const total = Object.values(guestCounts).reduce((a, b) => a + b, 0);
  el.innerHTML = `
    <div class="page-head"><h1>${esc(m.title)}</h1><p>Such dir deine Pizza aus.</p></div>
    <div class="card">
      ${m.items.map((n, i) => `
        <div class="ord-row">
          <span>${esc(n)}</span>
          <div class="stepper">
            <button type="button" data-action="ord-dec" data-i="${i}" aria-label="Eine ${esc(n)} weniger">${ICONS.minus}</button>
            <span class="num" aria-live="polite">${guestCounts[i] || 0}</span>
            <button type="button" data-action="ord-inc" data-i="${i}" aria-label="Eine ${esc(n)} mehr">${ICONS.plus}</button>
          </div>
        </div>`).join('')}
      <label class="field-label stack" for="ord-name">Dein Name</label>
      <input class="text-input" id="ord-name" maxlength="30" value="${esc(guestName)}" placeholder="z. B. Mama">
      <label class="field-label" for="ord-note">Wunsch</label>
      <input class="text-input" id="ord-note" maxlength="200" value="${esc(guestNote)}" placeholder="z. B. ohne Zwiebeln">
      <button class="btn primary block" data-action="ord-send" ${total ? '' : 'disabled'}>${ICONS.share}Bestellung senden${total ? ` (${total})` : ''}</button>
      <p class="step-text">Es öffnet sich deine Nachrichten-App. Die Bestellung geht an den Pizzabäcker, sonst nirgendwohin.</p>
    </div>
    <button class="btn block stack" data-action="ord-leave">Zur Pizzateig-App</button>`;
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
  const rr = /^#rezept=([A-Za-z0-9_-]{8,4000})$/.exec(h);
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
  } else if (rr) {
    let raw = null;
    try { raw = b64dec(rr[1]); } catch (e) { /* ungültig */ }
    history.replaceState(null, '', location.pathname + location.search);
    await openSharedRecipe(raw);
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

async function openManualOrder() {
  const items = loadOrders().menu.items.filter((x) => x.on);
  const result = await openSheet(`
      <h2>Bestellung eintragen</h2>
      <label class="field-label" for="mo-name">Name</label>
      <input class="text-input" id="mo-name" maxlength="30" placeholder="z. B. Opa" autocomplete="off">
      ${items.map((x, i) => `<div class="ord-row"><span>${esc(x.name)}</span><input class="text-input" style="width:84px;margin:0;text-align:center" type="number" inputmode="numeric" min="0" max="20" value="0" data-mo="${i}" aria-label="Anzahl ${esc(x.name)}"></div>`).join('')}
      ${sheetActions('Speichern', 'save')}`);
  if (result !== 'save') return;
  const list = items.map((x, i) => [x.name, Math.min(20, Math.max(0, Math.round(Number(($(`[data-mo="${i}"]`) || {}).value) || 0)))]).filter((q) => q[1] > 0);
  if (!list.length) { toast('Keine Pizza ausgewählt'); return; }
  const d = loadOrders();
  d.orders.push({ id: cleanId(''), menu: d.menu.id, name: cleanTxt(($('#mo-name') || {}).value, 30) || 'Gast', note: '', items: list, done: false, received: Date.now() });
  toast(saveOrders(d) ? 'Eingetragen' : 'Speicher voll');
  renderBestellung();
}

// ============================================================
// Dialoge (ein gemeinsames Blatt von unten)
// ============================================================
let sheetDone = Promise.resolve();
// Öffnet das Blatt und liefert den Wert des gedrückten Knopfs ('' oder 'cancel' beim Abbrechen).
// Die Dialoge laufen strikt nacheinander: Der nächste öffnet erst, wenn das Schließen des vorigen ganz durch ist.
function openSheet(inner, onOpen) {
  const sheet = $('#sheet');
  if (sheet.open) sheet.close('cancel');
  const run = sheetDone.then(() => new Promise((resolve) => {
    sheet.innerHTML = `<form class="sheet-inner" method="dialog"><div class="sheet-grab"></div>${inner}</form>`;
    const head = $('h2', sheet);
    if (head) { head.id = 'sheet-title'; sheet.setAttribute('aria-labelledby', 'sheet-title'); } else sheet.removeAttribute('aria-labelledby');
    sheet.returnValue = '';
    sheet.addEventListener('close', () => resolve(sheet.returnValue), { once: true });
    sheet.showModal();
    sheet.scrollTop = 0;
    if (onOpen) onOpen();
  }));
  sheetDone = run.catch(() => {});
  return run;
}
function sheetActions(label, value, id = '') {
  return `<div class="sheet-actions">
        <button class="btn" type="button" data-action="sheet-cancel">Abbrechen</button>
        <button class="btn primary" value="${value}" type="submit" ${id ? `id="${id}"` : ''}>${label}</button>
      </div>`;
}
async function confirmSheet(title, text, okLabel) {
  return (await openSheet(`<h2>${title}</h2><p>${text}</p>${sheetActions(okLabel, 'yes')}`)) === 'yes';
}

async function openSaveSheet() {
  const style = currentStyle();
  const suggestion = `${style.name} ${hoursText(state.totalHours)}, ${state.hydration} %`;
  const result = await openSheet(`
      <h2>Rezept speichern</h2>
      <p>${state.count} × ${style.name}, ${YEASTS[state.yeast].name}, ${hoursLong(state.totalHours)}</p>
      <label class="field-label" for="recipe-name">Name</label>
      <input class="text-input" id="recipe-name" maxlength="60" value="${esc(suggestion)}" autocomplete="off">
      ${sheetActions('Speichern', 'save')}`);
  if (result !== 'save') return;
  const name = ($('#recipe-name').value || '').trim() || suggestion;
  const recipes = loadList(RECIPES_KEY);
  const copy = JSON.parse(JSON.stringify(state));
  copy.done = {}; copy.bakeAt = null;
  recipes.unshift({ id: Date.now().toString(36), name, state: copy, created: Date.now() });
  toast(save(RECIPES_KEY, recipes) ? 'Rezept gespeichert' : 'Speicher voll. Bitte lösche alte Einträge oder Fotos.');
  if (currentView === 'rezepte') renderRezepte();
}

function openSettings() {
  const pref = window.impastoTheme.get();
  const standalone = navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  return openSheet(`
      <h2>Einstellungen</h2>
      <div class="settings-block">
        <div class="field-label">Aussehen</div>
        <div class="seg" role="radiogroup" aria-label="Aussehen">
          ${[['auto', 'Automatisch'], ['light', 'Hell'], ['dark', 'Dunkel']].map(([v, n]) => `<button type="button" role="radio" aria-checked="${v === pref}" class="${v === pref ? 'active' : ''}" data-action="theme" data-v="${v}">${n}</button>`).join('')}
        </div>
      </div>
      ${standalone ? '' : `<div class="settings-block"><div class="field-label">Als App aufs Handy</div><p>iPhone: in Safari auf „Teilen“ und dann „Zum Home-Bildschirm“. Android: im Chrome-Menü auf „App installieren“.</p></div>`}
      <div class="settings-block">
        <div class="field-label">Deine Daten</div>
        <p>Rezepte und Tagebuch liegen nur auf diesem Gerät.</p>
        <div class="plan-tools">
          <button class="btn" type="button" data-action="backup-export">${ICONS.share}Sichern</button>
          <button class="btn" type="button" data-action="backup-import">${ICONS.open}Einlesen</button>
        </div>
      </div>
      <div class="settings-block">
        <button class="btn block" type="button" data-action="reset-all">${ICONS.reset}Einstellungen zurücksetzen</button>
      </div>
      <div class="settings-foot"><a href="rechtliches.html">Info, Rechtliches, Datenschutz</a><span>Version ${APP_VERSION}</span></div>
      <button class="btn block" type="button" data-action="sheet-cancel">Schließen</button>`);
}
// Aktionen aus dem Einstellungsblatt heraus: erst schließen, dann ausführen.
function closeSheet() { const sh = $('#sheet'); if (sh.open) sh.close('cancel'); }

// ============================================================
// Navigation & Ereignisse
// ============================================================
const scrollPos = {}; // gemerkte Scrollposition je Ansicht
function showView(name, keepScroll = false) {
  scrollPos[currentView] = window.scrollY;
  currentView = name;
  if (name !== 'bestellung') guestMenu = null;
  document.body.classList.toggle('guest', !!guestMenu);
  $$('.view').forEach((v) => { v.classList.toggle('active', v.id === 'view-' + name); v.hidden = v.id !== 'view-' + name; });
  if (name === 'rezepte' || name === 'tagebuch') lastCollection = name;
  const tab = name === 'bestellung' || name === 'tagebuch' ? 'rezepte' : name;
  $$('.tab').forEach((t) => {
    t.classList.toggle('active', t.dataset.view === tab);
    if (t.dataset.view === tab) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
  });
  if (name === 'rechner') renderRechner();
  if (name === 'plan') renderPlan();
  if (name === 'wissen') renderWissen();
  if (name === 'rezepte') renderRezepte();
  if (name === 'tagebuch') renderTagebuch();
  if (name === 'bestellung') renderBestellung();
  keepUnits($('#view-' + name));
  window.scrollTo({ top: keepScroll ? scrollPos[name] || 0 : 0 });
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

let ovenMemory = load('impasto-oven', null); // Ofen vor dem Wechsel zu Lahmacun, auch nach einem Neustart
function styleState(id) {
  const keep = { count: state.count, yeast: state.yeast, roomTemp: state.roomTemp, fridgeTemp: state.fridgeTemp, ovenId: state.ovenId, ovenTemp: state.ovenTemp, kneading: state.kneading, temperHours: state.temperHours, autolyse: state.autolyse, waste: state.waste, bakeAt: state.bakeAt, bakeAtAuto: state.bakeAtAuto, planLead: state.planLead };
  if (styleById(id).shape !== currentStyle().shape) delete keep.count;
  // Lahmacun: das Rezept ergibt 8 dünne Fladen (und kommt vom Haushaltsofen, deshalb kein höherer Ofen als Vorgabe).
  const wasLahm = state.styleId === 'lahmacun';
  if (id === 'lahmacun') {
    if (!wasLahm) { ovenMemory = { ovenId: state.ovenId, ovenTemp: state.ovenTemp }; save('impasto-oven', ovenMemory); }
    keep.count = 8; keep.ovenTemp = 250; keep.ovenId = 'stone';
  } else if (wasLahm) {
    delete keep.count;
    if (ovenMemory) { keep.ovenTemp = ovenMemory.ovenTemp; keep.ovenId = ovenMemory.ovenId; }
  }
  return styleDefaults(styleById(id), keep);
}
// Neue Einstellungen übernehmen. Der Merker für die Raumzeit gehört zum alten Teig.
function replaceState(next) {
  state = next; roomKeep = null; weighed.clear(); persist();
}
// Läuft gerade ein Backplan mit Haken, nicht aus Versehen überschreiben.
async function guardPlan() {
  if (!planStarted() || new Date(state.bakeAt).getTime() + 6 * 3600000 < Date.now()) return true;
  if (!planFocus(buildSteps(compute())).step) return true; // alles abgehakt, es gibt nichts zu verlieren
  return confirmSheet('Laufenden Plan verlassen?', `Du bist mitten im Backplan für ${currentStyle().name}. Deine Haken gehen dabei verloren.`, 'Verlassen');
}
async function applyStyle(id) {
  if (!await guardPlan()) return;
  replaceState(styleState(id));
  const y = window.scrollY;
  renderRechner();
  window.scrollTo({ top: y });
}

document.addEventListener('input', (e) => {
  const el = e.target;
  if (el && el.id === 'conv-flour') { convFlour = el.value; updateConverter(compute()); return; }
  if (el && el.id === 'conv-guests') { convGuests = el.value; updateGuests(); return; }
  if (el && el.id === 'kb-q') { kbQuery = el.value; filterWissen(); return; }
  if (el.matches('input[type=range][data-key]')) {
    const key = el.dataset.key, def = fieldDef(key);
    setField(key, def.steps ? def.steps[Number(el.value)] : Number(el.value), key);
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
  if (e.target.matches && e.target.matches('details[data-adv]')) advOpen[e.target.dataset.adv] = e.target.open;
}, true);

document.addEventListener('click', async (e) => {
  const t = e.target.closest('button, [data-style]');
  if (!t) return;

  if (t.matches('.tab')) {
    // Aktiver Reiter: nach oben scrollen. Anderer Reiter: dort weitermachen, wo man war.
    const same = t.dataset.view === currentView || (t.dataset.view === 'rezepte' && currentView === 'tagebuch');
    if (same) window.scrollTo({ top: 0, behavior: 'smooth' });
    else showView(t.dataset.view === 'rezepte' ? lastCollection : t.dataset.view, true);
    return;
  }
  if (t.dataset.panel) { openPanel(t.dataset.panel); return; }
  if (t.dataset.goto) { showView(t.dataset.goto); return; }
  if (t.dataset.batches) { batches = Number(t.dataset.batches); save(BATCH_KEY, batches); weighed.clear(); refreshDynamic(); $(`[data-batches="${batches}"]`).focus({ preventScroll: true }); return; }
  if (t.dataset.plantab) { planTab = t.dataset.plantab; renderPlan(); window.scrollTo({ top: 0 }); return; }
  if (t.dataset.nudge) { nudgeField(t.dataset.nudge, Number(t.dataset.dir)); return; }
  if (t.dataset.weigh) {
    const k = t.dataset.weigh;
    if (weighed.has(k)) weighed.delete(k); else weighed.add(k);
    t.classList.toggle('weighed', weighed.has(k)); t.setAttribute('aria-pressed', weighed.has(k));
    return;
  }
  if (t.dataset.gare) {
    const [h, f] = t.dataset.gare.split('|').map(Number);
    roomKeep = null; state.totalHours = h; state.fridgeHours = presetFridge(h, f);
    refreshDynamic();
    return;
  }
  if (t.dataset.shop) {
    const k = 'shop|' + t.dataset.shop;
    const all = shoppingItems(compute()), item = all.find(([a]) => a === t.dataset.shop);
    if (!item) return;
    if (shopGot(item)) delete state.done[k]; else state.done[k] = item[1];
    persist();
    t.classList.toggle('got', !!state.done[k]); t.setAttribute('aria-pressed', !!state.done[k]);
    const open = all.filter((x) => !shopGot(x)).length;
    $('[data-plantab="einkauf"]').textContent = 'Einkauf' + (open ? ` (${open})` : '');
    return;
  }
  if (t.dataset.starter) {
    const x = STARTERS[Number(t.dataset.starter)];
    if (!await guardPlan()) return;
    replaceState(Object.assign(styleState(x.styleId), x.set));
    showView('rechner'); toast(`„${x.name}“ ist eingestellt`);
    return;
  }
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
    if (key === 'temperHours') roomKeep = null;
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
    redraw();
    return;
  }
  if (t.dataset.apply) {
    const applied = JSON.parse(t.dataset.apply);
    Object.assign(state, applied);
    if (applied.fridgeHours != null) roomKeep = null;
    if (applied.ovenTemp) syncOvenId(applied.ovenTemp);
    toast('Übernommen');
    refreshDynamic();
    return;
  }
  if (t.dataset.kb) { kbTab = t.dataset.kb; kbQuery = ''; renderWissen(); return; }
  if (t.dataset.when) { state.bakeAt = t.dataset.when; state.bakeAtAuto = false; planWhenOpen = false; persist(); renderPlan(); return; }
  if (t.dataset.load) {
    const rc = loadList(RECIPES_KEY).find((x) => x.id === t.dataset.load);
    if (rc && await guardPlan()) { replaceState(Object.assign(styleDefaults(styleById(rc.state.styleId)), rc.state, { done: {}, bakeAt: null, bakeAtAuto: false })); toast('„' + rc.name + '“ geladen'); showView('rechner'); }
    return;
  }
  if (t.dataset.dload) {
    const en = loadList(DIARY_KEY).find((x) => x.id === t.dataset.dload);
    if (en && en.state && await guardPlan()) { replaceState(Object.assign(styleDefaults(styleById(en.state.styleId)), en.state, { done: {}, bakeAt: null, bakeAtAuto: false })); toast('Einstellungen geladen'); showView('rechner'); }
    return;
  }
  if (t.dataset.ddel) {
    const list = loadList(DIARY_KEY);
    const en = list.find((x) => x.id === t.dataset.ddel);
    if (en && await confirmSheet('Eintrag löschen?', 'Der Eintrag ' + (en.date ? 'vom ' + diaryDateText(en.date) + ' ' : '') + 'wird von diesem Gerät entfernt.', 'Löschen')) {
      saveDiary(list.filter((x) => x.id !== en.id));
      renderTagebuch();
    }
    return;
  }
  if (t.dataset.del) {
    const recipes = loadList(RECIPES_KEY);
    const rc = recipes.find((x) => x.id === t.dataset.del);
    if (rc && await confirmSheet('Rezept löschen?', '„' + esc(rc.name) + '“ wird von diesem Gerät entfernt.', 'Löschen')) {
      save(RECIPES_KEY, recipes.filter((x) => x.id !== rc.id));
      renderRezepte();
    }
    return;
  }

  switch (t.dataset.action || t.id) {
    case 'untick': [...weighed].forEach((k) => { if (!k.startsWith('v|')) weighed.delete(k); }); // den Vorteig setzt man nur einmal an
      refreshDynamic(); break;
    case 'count-': state.count = Math.max(1, state.count - 1); refreshDynamic(); break;
    case 'count+': state.count = Math.min(40, state.count + 1); refreshDynamic(); break;
    case 'ball-auto': state.ballAuto = true; refreshDynamic(); break;
    case 'goto-plan': showView('plan'); break;
    case 'timer-pill': {
      // Gibt es den Schritt nach einem Stilwechsel nicht mehr, lässt sich der Timer nur noch hier ausschalten.
      const id = pillTimerId();
      if (id && !buildSteps(compute()).some((s) => s.id === id)) toggleTimer(id); else showView('plan');
      break;
    }
    case 'goto-rezepte': showView(lastCollection, true); break;
    case 'home': if (guestMenu) break; if (currentView === 'rechner') window.scrollTo({ top: 0, behavior: 'smooth' }); else showView('rechner'); break;
    case 'when-open': planWhenOpen = true; renderPlan(); break;
    case 'settings': openSettings(); break;
    case 'theme':
      window.impastoTheme.set(t.dataset.v);
      $$('[data-action="theme"]').forEach((b) => { const on = b === t; b.classList.toggle('active', on); b.setAttribute('aria-checked', on); });
      break;
    case 'steps-all': {
      const steps = buildSteps(compute());
      const all = steps.every((x) => planOpen.has(x.id));
      planOpen.clear(); if (!all) steps.forEach((x) => planOpen.add(x.id));
      renderPlan(); break;
    }
    case 'step-toggle': {
      const id = t.dataset.id, open = !planOpen.has(id);
      if (open) planOpen.add(id); else planOpen.delete(id);
      t.setAttribute('aria-expanded', open); $('.step-more', t.closest('.step')).hidden = !open;
      break;
    }
    case 'next-show': {
      const el = $(`.step[data-step="${t.dataset.id}"]`);
      if (!el) break;
      planOpen.add(t.dataset.id); $('.step-more', el).hidden = false; $('.step-toggle', el).setAttribute('aria-expanded', true);
      window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - $('#topbar').offsetHeight - 12, behavior: 'smooth' });
      break;
    }
    case 'open-orders': case 'ord-toggle': case 'ord-additem': case 'ord-sharemenu': case 'ord-done': case 'ord-del': case 'ord-clear': case 'ord-tocalc': case 'ord-import': case 'ord-manual': case 'ord-inc': case 'ord-dec': case 'ord-send': case 'ord-leave': orderAction(t.dataset.action, t); break;
    case 'sheet-cancel': closeSheet(); break;
    case 'diary-new': openDiarySheet(); break;
    case 'conv-full': state.count = Math.min(40, Math.max(1, Number(t.dataset.n))); state.ballAuto = false; state.ballWeight = Number(t.dataset.w); refreshDynamic(); break;
    case 'conv-apply': state.count = Math.min(40, Math.max(1, Number(t.dataset.n))); refreshDynamic(); break;
    case 'backup-export': closeSheet(); exportBackup(); break;
    case 'backup-import': closeSheet(); $('#backup-file').click(); break;
    case 'diary-rate': {
      const n = Number(t.dataset.n);
      if (diaryDraft) diaryDraft.rating = n;
      $$('.rate-star').forEach((b) => { const on = Number(b.dataset.n) <= n; b.classList.toggle('on', on); b.setAttribute('aria-checked', Number(b.dataset.n) === n); });
      break;
    }
    case 'share': shareText(recipeText() + '\n\nIn der App öffnen: ' + recipeLink(), 'Pizzateig-Rezept'); break;
    case 'share-shopping': {
      // Nur teilen, was noch fehlt (ist alles abgehakt, die ganze Liste).
      const all = shoppingItems(compute()), open = all.filter((x) => !shopGot(x));
      shareText('🛒 Pizza-Einkauf\n' + (open.length ? open : all).map(([a, b]) => `• ${a}: ${b}`).join('\n'), 'Einkaufsliste');
      break;
    }
    case 'ics': exportIcs(); break;
    case 'reset-done':
      if (Object.keys(state.done).length && await confirmSheet('Haken löschen?', 'Alle Haken im Backplan und in der Einkaufsliste werden entfernt.', 'Löschen')) { state.done = {}; planOpenFor = ''; persist(); renderPlan(); }
      break;
    case 'cookmode': setCookMode(!cookMode); break;
    case 'toggle-done': {
      const id = t.dataset.id, k = planKey() + id;
      if (state.done[k]) { delete state.done[k]; planOpen.add(id); }
      else {
        state.done[k] = 1; planOpen.delete(id);
        const next = planFocus(buildSteps(compute())).step;
        if (next) planOpen.add(next.id);
      }
      persist();
      // Neu zeichnen, ohne dass der angetippte Schritt unter dem Finger wegspringt.
      const sel = t.closest('.step') ? `.step[data-step="${id}"]` : '#next-card';
      const before = $(sel) ? $(sel).getBoundingClientRect().top : 0;
      renderPlan();
      if ($(sel)) window.scrollBy(0, $(sel).getBoundingClientRect().top - before);
      break;
    }
    case 'timer': toggleTimer(t.dataset.id, Number(t.dataset.sec), t.dataset.label); break;
    case 'reset-all': {
      const ok = await confirmSheet('Rechner zurücksetzen?', 'Alle Einstellungen im Rechner und die Haken im Backplan gehen auf den Standard zurück. Rezepte, Tagebuch und Bestellungen bleiben.', 'Zurücksetzen');
      if (ok) { replaceState(styleDefaults(STYLES[0])); showView('rechner'); toast('Zurückgesetzt'); }
      break;
    }
    case 'save': openSaveSheet(); break;
  }
});

// Sheet per Tipp auf den Hintergrund schließen
$('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') e.target.close('cancel'); });

// ============================================================
// Start
// ============================================================
$('#brand-mark').innerHTML = styleArt('napoletana');
renderRechner();
updateTimerButtons();
handleHash();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Nach einem Update einmal neu laden, damit sofort die neue Version läuft (nicht bei offenem Dialog, offener Speisekarte oder angefangener Eingabe).
    if (!hadController || reloaded || document.querySelector('dialog[open]') || guestMenu || $$('input[type=text], input[type=number], textarea').some((x) => x.value && x.value !== x.defaultValue)) return;
    reloaded = true; location.reload();
  });
}
