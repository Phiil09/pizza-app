// Stammdaten: Pizzastile, Öfen, Mehle, Triebmittel. Alle Prozentangaben als Bäckerprozent (bezogen auf Mehl = 100 %).
'use strict';

const STYLES = [
  {
    id: 'napoletana', name: 'Napoletana', tag: 'Klassiker',
    desc: 'Weicher, luftiger Rand (Cornicione), Leopardenflecken. Gebacken in 60–90 Sekunden.',
    shape: 'round', density: 0.35, diameter: 32, sizeRange: [22, 36],
    hydration: 63, hydrationRange: [58, 72], salt: 3, oil: 0, sugar: 0,
    oven: 450, ovenIdeal: [400, 500], total: 48, fridge: 45, method: 'direkt',
    stretch: 'hand',
    note: 'Nur Mehl, Wasser, Salz und Hefe – kein Öl, kein Zucker. Im Pizzaofen starten Einsteiger bei 60–63 % Wasser, Geübte gehen bis 70 %. Im Haushaltsofen helfen etwa 66 % gegen trockenen Teig.'
  },
  {
    id: 'canotto', name: 'Contemporanea', tag: 'Canotto',
    desc: 'Moderne Neapolitanerin mit extrem aufgeblähtem, luftigem Rand. Hohe Hydration.',
    shape: 'round', density: 0.38, diameter: 30, sizeRange: [24, 36],
    hydration: 70, hydrationRange: [65, 80], salt: 2.8, oil: 0, sugar: 0,
    oven: 450, ovenIdeal: [400, 500], total: 72, fridge: 69, method: 'direkt',
    stretch: 'hand',
    note: 'Viel Wasser (70 %), sehr wenig Hefe und 72 h Gare, fast alles davon im Kühlschrank – dann wird der Rand luftig. Braucht starkes Mehl (ca. 13 % Eiweiß). Mit Poolish oder Biga geht es auch.'
  },
  {
    id: 'newyork', name: 'New York', tag: 'Zum Falten',
    desc: 'Große, dünne Scheiben mit knusprig-zähem Boden. Ideal für den normalen Backofen.',
    shape: 'round', density: 0.33, diameter: 35, sizeRange: [28, 45],
    hydration: 65, hydrationRange: [60, 70], salt: 3, oil: 5, sugar: 1,
    oven: 280, ovenIdeal: [250, 330], total: 72, fridge: 69, method: 'direkt',
    stretch: 'hand',
    note: 'Öl und Zucker sorgen für Bräune und Biss bei Backofen-Temperaturen.'
  },
  {
    id: 'romana', name: 'Romana', tag: 'Tonda, hauchdünn',
    desc: 'Römische Pizza – flach, kross und knusprig bis zum Rand. Wird ausgerollt.',
    shape: 'round', density: 0.24, diameter: 30, sizeRange: [24, 36],
    hydration: 57, hydrationRange: [52, 62], salt: 2.5, oil: 4, sugar: 0,
    oven: 320, ovenIdeal: [280, 380], total: 24, fridge: 20, method: 'direkt',
    stretch: 'roll',
    note: 'Wenig Wasser, viel Öl – wird mit dem Nudelholz dünn ausgerollt.'
  },
  {
    id: 'teglia', name: 'Pizza in Teglia', tag: 'Römisches Blech',
    desc: 'Luftig-knusprige Blechpizza mit großen Poren. Sehr hohe Hydration, lange kalte Gare.',
    shape: 'rect', density: 0.58, pan: [30, 40], panRange: [20, 60],
    hydration: 80, hydrationRange: [70, 90], salt: 2.5, oil: 2.5, sugar: 0,
    oven: 260, ovenIdeal: [240, 290], total: 48, fridge: 44, method: 'direkt',
    stretch: 'pan',
    note: 'Mit Stretch & Folds statt Kneten. Ins geölte Blech drücken, nicht ausrollen.'
  },
  {
    id: 'detroit', name: 'Detroit', tag: 'Käserand',
    desc: 'Dicke, fluffige Pan-Pizza mit karamellisiertem Käserand im eckigen Blech.',
    shape: 'rect', density: 0.6, pan: [25, 35], panRange: [18, 45],
    hydration: 80, hydrationRange: [70, 85], salt: 2.2, oil: 2.3, sugar: 0,
    oven: 260, ovenIdeal: [240, 290], total: 24, fridge: 20, method: 'direkt',
    stretch: 'pan',
    note: 'Käse bis an den Blechrand verteilen – dort entsteht die knusprige Käsekruste.'
  },
  {
    id: 'pfanne', name: 'Pfannenpizza', tag: 'Gusseisen',
    desc: 'Dicker, knuspriger Boden aus der gusseisernen Pfanne – fast unmöglich zu verhauen.',
    shape: 'pan-round', density: 0.75, diameter: 26, sizeRange: [20, 32],
    hydration: 65, hydrationRange: [60, 72], salt: 2.2, oil: 3, sugar: 1,
    oven: 250, ovenIdeal: [230, 280], total: 24, fridge: 18, method: 'direkt',
    stretch: 'pan',
    note: 'Großzügig Öl in die Pfanne – der Boden frittiert dabei leicht und wird extra kross.'
  },
  {
    id: 'lahmacun', name: 'Lahmacun', tag: 'Türkische Pizza',
    desc: 'Hauchdünner, knuspriger Fladen mit würziger Hackfleischmasse. Backt im Haushaltsofen in wenigen Minuten.',
    shape: 'round', density: 0.2, diameter: 25, sizeRange: [20, 32],
    hydration: 50, hydrationRange: [46, 56], salt: 2.4, oil: 6, sugar: 1,
    oven: 250, ovenIdeal: [250, 360], total: 1.5, fridge: 0, method: 'direkt',
    stretch: 'roll', topping: 'lahmacun', yeastMax: 3,
    bakeTable: [[220, 600], [250, 480], [300, 260], [340, 150], [400, 100]],
    note: 'Nach dem Rezept von Teichners Pizza Palace: 8 Fladen aus 500 g Mehl. Das Wasser ist mit 50 % niedrig, dazu kommen 6 % Öl (zusammen 56 %), damit der Fladen knusprig bleibt und sich trotzdem aufrollen lässt. Mehl Type 405 geht genauso wie Tipo 00. Andere Rezepte nehmen mehr Wasser (ca. 60 %) und rollen auf 20–25 cm aus. Wird der Teig dir zu fest, gib 20–30 g Wasser dazu.'
  }
];

// Empfohlene Bereiche je Stil (Bäckerprozent, Stunden, °C). Quellen: Ooni, Gozney, Baking Steel, King Arthur,
// die Video-Rezepte und der Abgleich dieser Quellen. Nur zur Orientierung, kein Muss. Gut belegt sind vor allem die
// Hydration (Napoletana, New York, Detroit, Teglia) und die Gehzeiten; Salz, Öl und Temperatur sind teils nur einfach belegt.
const RECOMMENDED = {
  napoletana: { hydration: [60, 65], salt: [2.5, 3], oil: [0, 0], sugar: [0, 0], oven: [400, 480], hours: [24, 72] },
  canotto:    { hydration: [65, 75], salt: [2.5, 3], oil: [0, 0], sugar: [0, 0], oven: [400, 480], hours: [48, 72] },
  newyork:    { hydration: [60, 65], salt: [2, 3],   oil: [1.5, 5], sugar: [1, 2], oven: [250, 300], hours: [24, 72] },
  romana:     { hydration: [55, 60], salt: [2, 2.5], oil: [3, 5], sugar: [0, 0], oven: [280, 340], hours: [24, 48] },
  teglia:     { hydration: [70, 80], salt: [2, 2.5], oil: [2, 4], sugar: [0, 0], oven: [240, 290], hours: [24, 72] },
  detroit:    { hydration: [70, 80], salt: [2, 2.5], oil: [2, 3], sugar: [0, 0], oven: [240, 290], hours: [24, 48] },
  pfanne:     { hydration: [62, 72], salt: [2, 2.5], oil: [2, 4], sugar: [0, 1], oven: [230, 280], hours: [12, 24] },
  lahmacun:   { hydration: [50, 60], salt: [1.5, 2.4], oil: [2, 6], sugar: [0, 1], oven: [250, 300], hours: [1, 2] }
};

const OVENS = [
  { id: 'home',   name: 'Backofen',       sub: 'Blech / Gitter', temp: 250 },
  { id: 'stone',  name: 'Backofen + Stein', sub: 'Pizzastein oder Stahl', temp: 280 },
  { id: 'electric', name: 'Elektro-Pizzaofen', sub: 'z. B. Effeuno, G3', temp: 400 },
  { id: 'pizza',  name: 'Pizzaofen',      sub: 'Gas / Holz, z. B. Ooni', temp: 450 }
];

const YEASTS = {
  frisch:    { name: 'Frischhefe', short: 'Frischhefe', factor: 1 },
  trocken:   { name: 'Trockenhefe', short: 'Trockenhefe', factor: 1 / 3 },
  sauerteig: { name: 'Sauerteig', short: 'Anstellgut', factor: null }
};

const METHODS = {
  direkt:  { name: 'Direkt', sub: 'Alles auf einmal' },
  poolish: { name: 'Poolish', sub: 'Flüssiger Vorteig' },
  biga:    { name: 'Biga', sub: 'Fester Vorteig' }
};

// Mehl-Lexikon für den Wissensbereich und die Empfehlung.
const FLOURS = [
  {
    name: 'Weizenmehl Type 405', protein: '≈ 10 %', w: 'W 150–200',
    use: 'Kuchenmehl. Geht für schnelle Teige (bis ca. 8–12 h), reißt bei langer Gare und viel Wasser schnell.',
    rating: 1, supermarket: true
  },
  {
    name: 'Weizenmehl Type 550', protein: '≈ 11–12 %', w: 'W 200–260',
    use: 'Der Supermarkt-Allrounder für Pizza. Funktioniert gut bis ca. 24–48 h Gare und 60–68 % Hydration.',
    rating: 3, supermarket: true
  },
  {
    name: 'Tipo 00 „Pizzeria“', protein: '≈ 12,5 %', w: 'W 260–280',
    use: 'Das klassische Neapolitaner-Mehl (z. B. Caputo Pizzeria). Sehr fein gemahlen, dehnbar, für 8–24 h Gare.',
    rating: 5, supermarket: false
  },
  {
    name: 'Caputo Nuvola (Tipo 0)', protein: '≈ 12,5–13 %', w: 'W 270–290',
    use: 'Der Luftige fürs Blech und moderne Pizza. Für 65–70 % Hydration und bis ca. 24 h Gare, laut Hersteller auch 48 h kalt plus 24 h warm.',
    rating: 4, supermarket: false
  },
  {
    name: 'Caputo Cuoco („Chef“, Tipo 00 stark)', protein: '≈ 13 %', w: 'W 300–320',
    use: 'Für lange Gare (24–72 h) und Vorteige (z. B. Caputo Cuoco / „Chef’s Flour“). Verträgt 65–75 % Wasser.',
    rating: 5, supermarket: false
  },
  {
    name: 'Manitoba', protein: '≈ 14 %', w: 'W 350–400',
    use: 'Sehr starkes Mehl. Pur selten – 20–40 % beigemischt macht jedes Mehl fit für lange Gare und hohe Hydration.',
    rating: 4, supermarket: false
  },
  {
    name: 'Type 812 / 1050', protein: '≈ 12 %', w: '—',
    use: 'Dunkler, mehr Geschmack, saugt mehr Wasser. 10–20 % beigemischt für einen rustikalen Teig.',
    rating: 2, supermarket: true
  },
  {
    name: 'Hartweizengrieß (Semola rimacinata)', protein: '≈ 12–13 %', w: '—',
    use: 'Nicht für den Teig, sondern zum Bemehlen von Arbeitsfläche und Schieber: Die Pizza rutscht gut. Überschuss abschütteln, sonst verbrennt er auf dem Stein.',
    rating: 0, supermarket: true
  }
];

const TROUBLESHOOTING = [
  { q: 'Teig klebt wie verrückt', a: 'Nicht sofort Mehl dazukippen: 15–20 Minuten abgedeckt ruhen lassen, dann mit nassen Händen weiterarbeiten. Hilft das nicht, 5–10 g Mehl nach und nach einarbeiten. Fürs nächste Mal 2–3 % weniger Hydration.' },
  { q: 'Teig reißt beim Ausziehen', a: 'Meist ist er noch zu kalt oder zu wenig entspannt: Kugeln 1–2 Stunden länger bei Raumtemperatur lassen. Auch zu kurz geknetet oder zu schwaches Mehl für die lange Gare kann schuld sein.' },
  { q: 'Teig zieht sich immer wieder zusammen', a: 'Das Gluten ist noch angespannt. 10–15 Minuten abdecken und ruhen lassen, dann weiter ausziehen.' },
  { q: 'Teig geht nicht auf', a: 'Hefe abgelaufen oder Wasser zu heiß (über 40 °C)? Im kalten Raum oder Kühlschrank geht es einfach langsamer – Geduld oder an einen wärmeren Ort stellen.' },
  { q: 'Teig ist übergangen', a: 'Erkennbar an: fällt beim Anfassen zusammen, riecht stark nach Alkohol, große Blasen, sehr weich. Sofort backen (schmeckt meist trotzdem) und nächstes Mal weniger Hefe oder kühler gehen lassen.' },
  { q: 'Fingertest – ist der Teig bereit?', a: 'Finger ca. 1 cm in die Kugel drücken. Springt sofort zurück = braucht noch Zeit. Kommt langsam zurück, kleine Delle bleibt = perfekt. Bleibt das Loch = übergangen, schnell backen.' },
  { q: 'Boden blass, Belag schon fertig', a: 'Der Stein/Stahl war nicht heiß genug. Mindestens 45–60 Minuten auf Maximum vorheizen. Im Backofen hilft 2 % Öl und 1 % Zucker oder Honig im Teig.' },
  { q: 'Boden verbrennt, Rand bleibt hell', a: 'Der Stein ist zu heiß im Verhältnis zur Hitze von oben. Im Pizzaofen vor dem Einschießen die Flamme kurz klein stellen, bis der Stein etwas abgekühlt ist. Zum Backen wieder hochdrehen, damit der Rand schnell Farbe bekommt, und die Pizza zum Schluss kurz anheben („Doming“).' },
  { q: 'Pizza bleibt am Schieber kleben', a: 'Schieber großzügig mit Grieß (Semola) bemehlen und die Pizza nur kurz belegen. Direkt vor dem Einschießen immer den Rütteltest machen: Rutscht sie? Wenn nicht, die Stelle anheben und Grieß daruntergeben. Ein gelochter Schieber lässt überschüssigen Grieß durchfallen, sonst verbrennt er auf dem Stein und schmeckt bitter.' },
  { q: 'Warmer Belag lässt den Teig kleben', a: 'Belag sollte etwa die Temperatur des Teigs haben. Frisch eingekochte, warme Soße lässt den Teig „schwitzen“ – er klebt dann fest an Arbeitsfläche und Schieber. Soße immer kalt oder Raumtemperatur verwenden und wenig belegen.' },
  { q: 'Loch im Teig beim Ausziehen', a: 'Kein Drama: Das gerissene Stück einfach überlappen und leicht andrücken – der Teig hält wieder. Zieh die Pizza auf der Arbeitsfläche nicht ganz auf Endgröße aus, die letzten Zentimeter gehen auf dem Schieber leichter.' },
  { q: 'Große Luftblasen im Teig', a: 'Große Blasen vor dem Belegen mit den Fingern zerdrücken oder aufstechen. Im 400–500 °C heißen Ofen verbrennen sie sofort. Die Luft sanft von innen nach außen in den Rand schieben.' },
  { q: 'Boden nach dem Backen matschig', a: 'Die Pizza auf ein Abkühlgitter legen statt auf einen Teller – so kann der Dampf unten entweichen. Zum Schneiden eine Schere statt des Pizzarollers nehmen, dann wird der luftige Rand nicht zusammengedrückt.' },
  { q: 'Teig wird beim Kneten zu warm', a: 'Mehrere Video-Rezepte nennen etwa 24 °C als Obergrenze der Teigtemperatur, darüber wird der Teig weich und kleisterig. Bei Maschinen mit langer Knetzeit deshalb sehr kaltes Wasser (4–10 °C) nehmen – der Rechner zeigt dir die passende Wassertemperatur.' },
  { q: 'Pizza ist in der Mitte matschig', a: 'Zu viel Soße oder nasser Mozzarella. Mozzarella vorher abtropfen lassen (am besten am Vortag zerzupfen) und Soße dünn verstreichen.' }
];
