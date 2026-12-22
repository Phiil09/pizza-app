// Rechenkern – reine Funktionen ohne DOM, damit sie auch mit Node getestet werden können.
'use strict';

// Hefe-Aktivität relativ zu 21 °C: verdoppelt sich etwa alle 7,5 °C.
function tempFactor(t) {
  return Math.pow(2, (t - 21) / 7.5);
}

// "Effektive Stunden" = Gärzeit umgerechnet auf 21 °C.
function effectiveHours(roomHours, fridgeHours, roomTemp, fridgeTemp) {
  return roomHours * tempFactor(roomTemp) + fridgeHours * tempFactor(fridgeTemp);
}

// Frischhefe in % vom Mehl für eine bestimmte effektive Gärzeit.
// Kalibriert: 2 h ≈ 2,5 %, 8 h ≈ 0,47 %, 24 h ≈ 0,11 %, 48 h ≈ 0,045 % (21 °C).
function freshYeastPct(eff) {
  const e = Math.max(eff, 1);
  return clamp(7 * Math.pow(e, -1.3), 0.01, 3.5);
}

// Anstellgut (100 % Hydration) in % vom Gesamtmehl. Quellen: ca. 5–8 % bei 24 h kalt (Gozney, Ooni), bis ca. 13 % bei 36–48 h
// (Salt Butter Smoke). Wert: 8–12 h im Haus ≈ 8–12 %, 24 h mit Kühlschrank ≈ 12 %, 48–72 h kalt ≈ 6–8 %.
function starterPct(eff) {
  return clamp(100 / Math.max(eff, 1), 5, 25);
}

function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
function round(v, d = 0) { const f = Math.pow(10, d); return Math.round(v * f) / f; }

// Teilt die Zeit im Haus (Raumtemperatur) auf.
// Ohne Kühlschrank: Stockgare, dann Kugeln formen und Stückgare (bei 24 h: 18 h + 6 h).
// Mit Kühlschrank: erst kurz im Haus ruhen (vor dem Kugelformen), dann kalt, und danach
// "temper" Stunden im Haus akklimatisieren (0 = die kalten Kugeln direkt backen).
function splitRoomTime(roomHours, fridgeHours, temper = 2) {
  if (fridgeHours <= 0) {
    const balls = clamp(roundHalf(roomHours * 0.4), Math.min(1, roomHours / 2), 6);
    return { before: roomHours - balls, after: balls, ballBeforeFridge: false };
  }
  const after = Math.min(Math.max(temper, 0), roomHours);
  return { before: roomHours - after, after, ballBeforeFridge: true };
}
function roundHalf(v) { return Math.round(v * 2) / 2; }

// Teigfläche pro Pizza in cm².
function pizzaArea(shape, size) {
  if (shape === 'rect') return size.length * size.width;
  const r = size.diameter / 2;
  return Math.PI * r * r;
}

function suggestedBallWeight(style, size) {
  return Math.round(pizzaArea(style.shape, size) * style.density / 5) * 5;
}

// Ziel-Teigtemperatur (°C) je nach Gärplan.
function targetDoughTemp(totalHours, fridgeHours) {
  if (fridgeHours > 0) return 22;
  if (totalHours >= 16) return 21;
  if (totalHours >= 8) return 23;
  return 24; // nie über 24 °C, sonst wird das Gluten schwach
}

// Wassertemperatur über die Bäckerformel: 3 × Teigtemperatur − Raum − Mehl − Reibung.
// Mit Vorteig: 4 × Teigtemperatur − Raum − Mehl − Vorteig − Reibung.
function waterTemperature({ ddt, roomTemp, flourTemp, friction, prefermentTemp }) {
  let w;
  if (prefermentTemp == null) w = 3 * ddt - roomTemp - flourTemp - friction;
  else w = 4 * ddt - roomTemp - flourTemp - prefermentTemp - friction;
  return clamp(Math.round(w), 2, 35);
}

// Backzeit in Sekunden je Steintemperatur (lineare Interpolation über Messpunkte).
// Ab 400 °C nach Ooni (750–850 °F: 60–90 s) und den Video-Rezepten (410–430 °C: 50–90 s).
// Im Haushaltsofen: 230 °C ≈ 12 min, 250 °C ≈ 9,5 min, 280 °C ≈ 6,5 min. Mit Grill am Ende geht es etwas schneller
// (Baking Steel: etwa 4–5 min bei 288 °C).
const BAKE_ROUND = [[220, 780], [250, 570], [280, 400], [300, 320], [350, 170], [400, 85], [430, 75], [450, 70], [480, 62], [500, 55]];
const BAKE_PAN = [[200, 1320], [230, 1020], [250, 870], [280, 720], [300, 660], [350, 560]];
function bakeSeconds(temp, shape, table) {
  const pts = table || (shape === 'round' ? BAKE_ROUND : BAKE_PAN);
  if (temp <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (temp <= pts[i][0]) {
      const [t0, s0] = pts[i - 1], [t1, s1] = pts[i];
      return s0 + (s1 - s0) * (temp - t0) / (t1 - t0);
    }
  }
  return pts[pts.length - 1][1];
}

// Benötigte Mehlstärke (W-Wert) je nach Gärdauer und Hydration.
function flourStrength(effTotal, realHours, hydration) {
  let w;
  if (realHours <= 10 && effTotal <= 10) w = [180, 240];
  else if (realHours <= 24) w = [240, 290];
  else if (realHours <= 48) w = [280, 320];
  else w = [310, 360];
  if (hydration >= 75) w = [w[0] + 40, w[1] + 40];
  else if (hydration >= 70) w = [w[0] + 20, w[1] + 20];
  return w;
}

function flourRecommendation(w, hydration, realHours) {
  const mid = (w[0] + w[1]) / 2;
  let best, supermarket, verdict;
  if (mid < 240) {
    best = 'Tipo 00 „Pizzeria“ oder Type 550';
    supermarket = 'Type 550 aus dem Supermarkt passt perfekt. Selbst Type 405 geht bei so kurzer Gare.';
    verdict = 'ok';
  } else if (mid < 290) {
    best = 'Tipo 00 „Pizzeria“ (z. B. Caputo Pizzeria, W 260–280)';
    supermarket = 'Type 550 funktioniert gut. Type 405 eher meiden – der Teig wird schnell weich.';
    verdict = 'ok';
  } else if (mid < 330) {
    best = 'Starkes Tipo 00 (z. B. Caputo Cuoco, W 300–320)';
    supermarket = 'Type 550 geht – mische für mehr Stabilität 20–30 % Manitoba bei.';
    verdict = 'mix';
  } else {
    best = 'Sehr starkes Mehl: Tipo 00 W 330+ oder Manitoba-Mischung';
    supermarket = hydration >= 75
      ? 'Mit reinem Type 550 wird der Teig bei so viel Wasser sehr schwer zu handhaben. Mische mind. 30–40 % Manitoba bei.'
      : 'Type 550 nur mit 30–40 % Manitoba – sonst wird der Teig nach ' + realHours + ' h zu schwach.';
    verdict = 'mix';
  }
  return { w, best, supermarket, verdict };
}

/*
 * Hauptberechnung.
 * input: { style, count, ballWeight, hydration, salt, oil, sugar, waste,
 *          yeast: 'frisch'|'trocken'|'sauerteig', method: 'direkt'|'poolish'|'biga',
 *          totalHours, fridgeHours, roomTemp, fridgeTemp, ovenTemp, kneading: 'hand'|'maschine',
 *          prefShare, prefHours, prefTemp }
 */
function calculate(input) {
  const style = input.style;
  const h = input.hydration / 100, s = input.salt / 100, o = input.oil / 100, su = input.sugar / 100;
  const yeastType = input.yeast;
  const method = yeastType === 'sauerteig' ? 'direkt' : input.method;
  const fridgeTemp = input.fridgeTemp ?? 4;
  const fridgeHours = Math.min(input.fridgeHours, input.totalHours - 1);
  const roomHours = input.totalHours - Math.max(0, fridgeHours);
  const effMain = effectiveHours(roomHours, Math.max(0, fridgeHours), input.roomTemp, fridgeTemp);
  // Bei Kaltgare liegen die Video-Rezepte (0,25–0,3 % bei 48 h) über der unabhängigen Fachtabelle (0,10–0,15 %).
  // Zu viel Hefe führt zu Übergare, zu wenig nur zu etwas längerem Gehen – deshalb ca. 20 % weniger als nach den Videos.
  const coldFactor = fridgeHours > 0 ? 0.8 : 1;

  const doughTotal = input.count * input.ballWeight * (1 + (input.waste || 0) / 100);
  const result = {
    method, yeastType, effMain, roomHours, fridgeHours: Math.max(0, fridgeHours),
    doughTotal, warnings: [], tips: []
  };

  // ---------- Hefe / Sauerteig ----------
  let yeastPctFresh = 0, starterP = 0;
  let pref = null;
  if (yeastType === 'sauerteig') {
    starterP = starterPct(effMain) / 100;
  } else if (method === 'direkt') {
    yeastPctFresh = freshYeastPct(effMain) * coldFactor / 100;
    // Manche Stile (Lahmacun) kommen mit einer festen Obergrenze aus (Rezept: 3 % Frischhefe).
    if (style.yeastMax) yeastPctFresh = Math.min(yeastPctFresh, style.yeastMax / 100);
  }

  // Mehl aus Gesamtteig zurückrechnen. Hefe wird mitgerechnet (Frischhefe-Masse bzw. Trockenhefe-Masse).
  const yeastFactor = yeastType === 'trocken' ? 1 / 3 : 1;
  let flour;
  if (method === 'direkt') {
    flour = doughTotal / (1 + h + s + o + su + yeastPctFresh * yeastFactor);
  } else {
    // Die Vorteig-Hefe (unter 1 % des Teigs) wird nicht herausgerechnet: das Gesamtgewicht liegt dadurch um höchstens 1 % darüber.
    flour = doughTotal / (1 + h + s + o + su);
  }

  if (method === 'poolish' || method === 'biga') {
    const share = input.prefShare / 100;
    const prefHydration = method === 'poolish' ? 1 : 0.5;
    let pFlour = flour * share;
    let pWater = pFlour * prefHydration;
    const totalWater = flour * h;
    if (pWater > totalWater) {
      pWater = totalWater;
      pFlour = pWater / prefHydration;
      result.warnings.push('Der Vorteig-Anteil ist für diese Hydration zu hoch – er wurde auf ' + Math.round(pFlour / flour * 100) + ' % begrenzt.');
    }
    // Kalter Vorteig (unter 8 °C): 1 h im Haus anspringen lassen, den Rest im Kühlschrank (wie im Plan).
    const prefCold = input.prefTemp <= 8;
    const prefEff = prefCold
      ? effectiveHours(1, 0, 21, 0) + effectiveHours(0, Math.max(0, input.prefHours - 1), 21, input.prefTemp)
      : effectiveHours(input.prefHours, 0, input.prefTemp, 0);
    if (prefCold && fridgeHours > 0) {
      result.warnings.push('Kalter Vorteig und Kühlschrank-Gare im Hauptteig zusammen: Die Hefe im Vorteig reicht für beides. Halte die Gesamtzeit lieber kürzer, sonst geht der Teig über.');
    }
    // Biga: Ooni-Rezept (1000 g Mehl, 4 g Frischhefe) entspricht ca. 0,4 % Frischhefe bei 16 h.
    const mult = method === 'poolish' ? 2.5 : 1.5;
    const prefYeastPct = clamp(freshYeastPct(prefEff) * mult, 0.05, 3) / 100; // auf Vorteig-Mehl
    const prefYeastFresh = pFlour * prefYeastPct;
    // Hefe im Hauptteig nur, falls der Vorteig die Hauptgare nicht allein schafft.
    const needMain = flour * freshYeastPct(effMain) * coldFactor / 100;
    let mainYeastFresh = Math.max(0, needMain - prefYeastFresh * 3);
    if (mainYeastFresh < 0.1) mainYeastFresh = 0;
    pref = {
      type: method, flour: pFlour, water: pWater,
      yeast: prefYeastFresh * yeastFactor, yeastPct: prefYeastPct * 100,
      hours: input.prefHours, temp: input.prefTemp, share: pFlour / flour * 100
    };
    result.pref = pref;
    result.mainYeast = mainYeastFresh * yeastFactor;
    yeastPctFresh = (prefYeastFresh + mainYeastFresh) / flour;
  }

  const water = flour * h;
  result.flour = flour;
  result.water = water;
  result.salt = flour * s;
  result.oil = flour * o;
  result.sugar = flour * su;
  result.yeast = flour * yeastPctFresh * yeastFactor; // in g des gewählten Hefetyps
  result.yeastPct = yeastPctFresh * yeastFactor * 100;
  result.yeastFresh = flour * yeastPctFresh;

  if (yeastType === 'sauerteig') {
    const starter = flour * starterP;
    result.starter = starter;
    result.starterPct = starterP * 100;
    result.addFlour = flour - starter / 2;
    result.addWater = water - starter / 2;
  }
  if (pref) {
    result.mainFlour = flour - pref.flour;
    result.mainWater = water - pref.water;
  }

  // Sehr kleine Hefemengen: Hefe-Lösung vorschlagen.
  if (yeastType !== 'sauerteig' && result.yeast < 1 && result.yeast > 0) {
    // 1 g Hefe in 100 g Wasser lösen; davon "take" g in den Teig geben.
    result.yeastSolution = { dissolve: 1, waterG: 100, take: result.yeast * 100 };
  }

  // ---------- Temperaturen ----------
  const ddt = targetDoughTemp(input.totalHours, result.fridgeHours);
  // Reibungswärme beim Kneten: von Hand ca. 3 °C, Küchenmaschine ca. 11 °C, Spiralkneter (12–15 min) ca. 20 °C.
  const friction = input.kneading === 'spirale' ? 20 : input.kneading === 'maschine' ? 11 : 3;
  let prefTempForFormula = null;
  if (pref) prefTempForFormula = input.prefTemp;
  if (yeastType === 'sauerteig') prefTempForFormula = Math.max(input.roomTemp, 22);
  result.ddt = ddt;
  result.waterTemp = waterTemperature({ ddt, roomTemp: input.roomTemp, flourTemp: input.roomTemp, friction, prefermentTemp: prefTempForFormula });

  // ---------- Backen ----------
  const bake = bakeSeconds(input.ovenTemp, style.shape === 'round' ? 'round' : 'pan', style.bakeTable);
  result.bake = { min: bake * 0.85, max: bake * 1.15 };
  result.preheat = input.ovenTemp >= 380 ? 30 : 60; // Minuten

  // ---------- Mehl ----------
  const realTotal = input.totalHours + (pref ? input.prefHours : 0);
  const effTotal = effMain + (pref ? effectiveHours(input.prefHours, 0, input.prefTemp, 0) : 0);
  result.flourRec = flourRecommendation(flourStrength(effTotal, realTotal, input.hydration), input.hydration, realTotal);

  // ---------- Hinweise ----------
  const [ideal0, ideal1] = style.ovenIdeal;
  const isNeapolitanStyle = style.id === 'napoletana' || style.id === 'canotto';
  if (isNeapolitanStyle && input.ovenTemp < 350) {
    // Nur anzeigen, solange die Anpassung noch nicht übernommen ist; der Knopf nennt die tatsächlichen Werte.
    const adj = { hydration: Math.max(input.hydration, 66), oil: Math.max(input.oil, 2), sugar: Math.max(input.sugar, 1) };
    const changes = [];
    if (adj.hydration !== input.hydration) changes.push(adj.hydration + ' % Wasser');
    if (adj.oil !== input.oil) changes.push(adj.oil + ' % Öl');
    if (adj.sugar !== input.sugar) changes.push(adj.sugar + ' % Zucker');
    if (changes.length) {
      result.tips.push({
        id: 'homeoven',
        title: 'Neapolitaner im Backofen',
        text: 'Bei ' + input.ovenTemp + ' °C dauert das Backen ein paar Minuten. Ohne Anpassung wird der Rand blass und trocken. Mehr Wasser, etwas Öl und Zucker gleichen das aus.',
        apply: adj,
        applyLabel: changes.join(', ')
      });
    }
  }
  // Ofen deutlich zu kühl für den gewählten Stil (gilt für alle Stile, nicht nur Neapolitaner).
  if (!isNeapolitanStyle && input.ovenTemp < ideal0 - 20) {
    let target = Math.round((ideal0 + ideal1) / 20) * 10;
    if (input.ovenMax) target = Math.min(target, input.ovenMax); // mehr schafft der gewählte Ofen nicht
    if (target > input.ovenTemp) {
      result.tips.push({
        id: 'cooloven',
        title: 'Ofen eher zu kühl',
        text: 'Für ' + style.name + ' sind ' + ideal0 + '–' + ideal1 + ' °C ideal. Bei ' + input.ovenTemp + ' °C wird der Boden blass und zäh. Heize höher auf oder backe länger.',
        apply: { ovenTemp: target },
        applyLabel: target + ' °C'
      });
    }
  }
  if (input.ovenTemp >= 400 && input.sugar > 0) {
    result.tips.push({
      id: 'sugarburn',
      title: 'Zucker verbrennt bei hoher Hitze',
      text: 'Über 400 °C wird Zucker im Teig schnell schwarz. Lass ihn weg.',
      apply: { sugar: 0 }, applyLabel: 'Zucker auf 0 %'
    });
  }
  if (input.ovenTemp >= 420 && input.oil > 2) {
    result.tips.push({
      id: 'oilhot',
      title: 'Viel Öl im heißen Ofen',
      text: 'Öl macht den Boden mürbe und bräunt schneller. Für 400 °C+ reichen 0–2 %.',
      apply: { oil: 1 }, applyLabel: 'Öl auf 1 %'
    });
  }
  if (style.shape !== 'round' && input.ovenTemp > 320) {
    result.warnings.push('Blech- und Pfannenpizza backt man bei ' + ideal0 + '–' + ideal1 + ' °C. Bei ' + input.ovenTemp + ' °C verbrennt der Belag, bevor der dicke Teig durch ist.');
  } else if (input.ovenTemp > ideal1 + 30 && !isNeapolitanStyle) {
    result.warnings.push('Ideal für ' + style.name + ' sind ' + ideal0 + '–' + ideal1 + ' °C.');
  }
  if (input.hydration > style.hydrationRange[1]) {
    result.warnings.push('Über ' + style.hydrationRange[1] + ' % Wasser ist der Teig für ' + style.name + ' sehr weich und klebrig – nur für Geübte.');
  }
  if (roomHours > 30 && method === 'direkt') {
    const cold = Math.floor(input.totalHours - 4);
    result.tips.push({
      id: 'longroom',
      title: 'Besser in den Kühlschrank',
      text: 'So lange im Haus wird der Teig leicht sauer und schlaff. Im Kühlschrank reift er ruhiger und lässt sich besser ausbreiten.',
      apply: { fridgeHours: cold },
      applyLabel: cold + ' h kalt'
    });
  }
  if (input.roomTemp >= 27 && roomHours >= 10) {
    result.warnings.push('Bei ' + input.roomTemp + ' °C und ' + roomHours + ' h Raumgare wird es knapp – im Sommer lieber einen Teil der Zeit in den Kühlschrank.');
  }
  if (yeastType === 'sauerteig' && input.totalHours < 8) {
    result.warnings.push('Sauerteig braucht Zeit: In unter 8 Stunden geht der Teig kaum auf. Plane mindestens 8 bis 12 Stunden ein oder nimm Hefe.');
  }
  if (result.waterTemp <= 5) {
    result.tips.push({ id: 'icewater', title: 'Eiskaltes Wasser', text: 'Die Rechnung will ' + result.waterTemp + ' °C – nimm Wasser direkt aus dem Kühlschrank, ggf. mit 1–2 Eiswürfeln.' });
  }
  if (yeastType === 'trocken' && pref == null && result.yeast < 0.3) {
    result.tips.push({ id: 'tinyyeast', title: 'Winzige Hefemenge', text: 'Für so wenig Hefe brauchst du eine Feinwaage (0,01 g) – oder die Hefe-Lösung unter „Hefemenge“.' });
  }

  return result;
}

function fmtDuration(sec) {
  if (sec < 120) return Math.round(sec / 5) * 5 + ' Sekunden';
  const m = sec / 60;
  return (m < 10 ? round(m, 1).toString().replace('.', ',') : Math.round(m)) + ' Minuten';
}

if (typeof module !== 'undefined') {
  module.exports = { calculate, tempFactor, effectiveHours, freshYeastPct, starterPct, splitRoomTime, pizzaArea, suggestedBallWeight, targetDoughTemp, waterTemperature, bakeSeconds, flourStrength, flourRecommendation, fmtDuration, clamp, round };
}
