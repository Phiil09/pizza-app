// Pizza-Illustrationen. Werden einmal pro Stil berechnet und als Bild (Data-URL) eingebunden:
// keine doppelten Verlaufs-IDs im Dokument, und beim Schieben der Regler muss nichts neu gezeichnet werden.
'use strict';

const pizzaArt = (() => {
  // Fester Zufall: Jede Pizza sieht handgemacht aus, aber immer gleich.
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const n1 = (v) => Math.round(v * 10) / 10;

  // Geschlossene, weiche Kurve durch Punkte (Catmull-Rom → Bézier).
  function smooth(pts) {
    const L = pts.length;
    let d = `M${n1(pts[0][0])} ${n1(pts[0][1])}`;
    for (let i = 0; i < L; i++) {
      const p0 = pts[(i - 1 + L) % L], p1 = pts[i], p2 = pts[(i + 1) % L], p3 = pts[(i + 2) % L];
      d += `C${n1(p1[0] + (p2[0] - p0[0]) / 6)} ${n1(p1[1] + (p2[1] - p0[1]) / 6)} ${n1(p2[0] - (p3[0] - p1[0]) / 6)} ${n1(p2[1] - (p3[1] - p1[1]) / 6)} ${n1(p2[0])} ${n1(p2[1])}`;
    }
    return d + 'Z';
  }
  function blob(R, cx, cy, r, n, jitter, sx = 1, sy = 1) {
    const off = R() * 6.28, pts = [];
    for (let i = 0; i < n; i++) {
      const a = off + i / n * Math.PI * 2, rr = r * (1 + (R() - 0.5) * jitter);
      pts.push([cx + Math.cos(a) * rr * sx, cy + Math.sin(a) * rr * sy]);
    }
    return smooth(pts);
  }
  // Unregelmäßiges Rechteck mit runden Ecken (für Blechpizza).
  function slab(R, x, y, w, h, wob) {
    const j = () => (R() - 0.5) * wob, pts = [], c = 7;
    const edge = (x0, y0, x1, y1, k) => { for (let i = 0; i <= k; i++) pts.push([x0 + (x1 - x0) * i / k + j(), y0 + (y1 - y0) * i / k + j()]); };
    edge(x + c, y, x + w - c, y, 5); edge(x + w, y + c, x + w, y + h - c, 3);
    edge(x + w - c, y + h, x + c, y + h, 5); edge(x, y + h - c, x, y + c, 3);
    return smooth(pts);
  }

  const DEFS = `
    <radialGradient id="crust" cx="50%" cy="50%" r="50%"><stop offset=".6" stop-color="#e2a457"/><stop offset=".8" stop-color="#f0c27c"/><stop offset=".92" stop-color="#dd9c50"/><stop offset="1" stop-color="#ae682e"/></radialGradient>
    <radialGradient id="sauce" cx="42%" cy="38%" r="70%"><stop offset="0" stop-color="#ec5733"/><stop offset=".6" stop-color="#d63d20"/><stop offset="1" stop-color="#ab2712"/></radialGradient>
    <radialGradient id="mozz" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#fffdf6"/><stop offset=".65" stop-color="#fbeecb"/><stop offset="1" stop-color="#eccb90"/></radialGradient>
    <radialGradient id="gold" cx="45%" cy="40%" r="75%"><stop offset="0" stop-color="#fbdc8b"/><stop offset=".7" stop-color="#efbb57"/><stop offset="1" stop-color="#d28f35"/></radialGradient>
    <linearGradient id="leaf" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6bb350"/><stop offset="1" stop-color="#2c6f2f"/></linearGradient>
    <radialGradient id="pep" cx="42%" cy="38%" r="65%"><stop offset="0" stop-color="#d9482c"/><stop offset=".75" stop-color="#b52f1a"/><stop offset="1" stop-color="#7f1c0f"/></radialGradient>
    <linearGradient id="iron" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5b504a"/><stop offset=".5" stop-color="#352d29"/><stop offset="1" stop-color="#1e1916"/></linearGradient>
    <radialGradient id="meat" cx="42%" cy="38%" r="70%"><stop offset="0" stop-color="#cf5a30"/><stop offset=".7" stop-color="#b1401f"/><stop offset="1" stop-color="#8a2b14"/></radialGradient>
    <radialGradient id="gloss" cx="34%" cy="26%" r="62%"><stop offset="0" stop-color="#fff" stop-opacity=".3"/><stop offset=".5" stop-color="#fff" stop-opacity=".07"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>`;

  const shadowOf = (d, dy = 5) => `<path d="${d}" transform="translate(0 ${dy})" fill="#1a0a04" opacity=".32"/>`;

  // Röstblasen auf einem Ring (Leopardenflecken): Hof, dann dunkler Kern.
  // Auf die Teigform (clip) beschnitten, damit nichts über den Rand ragt.
  function char(R, clip, cx, cy, rIn, rOut, count, sx = 1, sy = 1) {
    let halo = '', core = '';
    for (let i = 0; i < count; i++) {
      const a = R() * 6.283, r = rIn + (rOut - rIn) * Math.sqrt(R()), s = 0.8 + R() * R() * 4.2;
      const x = cx + Math.cos(a) * r * sx, y = cy + Math.sin(a) * r * sy;
      halo += blob(R, x, y, s * 1.9, 6, 0.5);
      core += blob(R, x, y, s, 6, 0.6);
    }
    return `<clipPath id="edge"><path d="${clip}"/></clipPath><g clip-path="url(#edge)"><path d="${halo}" fill="#8f4d1f" opacity=".32"/><path d="${core}" fill="#34190c" opacity=".82"/></g>`;
  }
  // Aufgepuffte Stellen im Rand.
  function puffs(R, cx, cy, r, count, size, sx = 1, sy = 1) {
    let light = '', dark = '';
    for (let i = 0; i < count; i++) {
      const a = (i + R() * 0.7) / count * 6.283, s = size * (0.65 + R() * 0.6);
      const x = cx + Math.cos(a) * r * sx, y = cy + Math.sin(a) * r * sy, deg = n1(a * 57.3 + 90);
      dark += `<ellipse cx="${n1(x + 0.8)}" cy="${n1(y + 1.6)}" rx="${n1(s * 1.35)}" ry="${n1(s * 0.8)}" transform="rotate(${deg} ${n1(x)} ${n1(y)})"/>`;
      light += `<ellipse cx="${n1(x)}" cy="${n1(y)}" rx="${n1(s * 1.15)}" ry="${n1(s * 0.62)}" transform="rotate(${deg} ${n1(x)} ${n1(y)})"/>`;
    }
    return `<g fill="#b87233" opacity=".28">${dark}</g><g fill="#fbdca0" opacity=".6">${light}</g>`;
  }
  // Kleine Sprenkel in einer Fläche.
  function flecks(R, cx, cy, r, count, sMin, sMax, fill, op, sx = 1, sy = 1) {
    let d = '';
    for (let i = 0; i < count; i++) {
      const a = R() * 6.283, rr = r * Math.sqrt(R()), s = sMin + R() * (sMax - sMin);
      d += blob(R, cx + Math.cos(a) * rr * sx, cy + Math.sin(a) * rr * sy, s, 5, 0.7);
    }
    return `<path d="${d}" fill="${fill}" opacity="${op}"/>`;
  }
  function mozz(R, x, y, r) {
    const d = blob(R, x, y, r, 9, 0.42);
    let toast = '';
    const k = 1 + Math.floor(R() * 3);
    for (let i = 0; i < k; i++) toast += blob(R, x + (R() - 0.5) * r, y + (R() - 0.4) * r, r * (0.1 + R() * 0.13), 6, 0.6);
    return `<path d="${d}" fill="#7d1f0e" opacity=".28" transform="translate(.8 1.8)"/><path d="${d}" fill="url(#mozz)" stroke="#f0b98a" stroke-width="1.1" stroke-opacity=".6"/>`
      + `<path d="${toast}" fill="#c9832f" opacity=".5"/><ellipse cx="${n1(x - r * 0.28)}" cy="${n1(y - r * 0.34)}" rx="${n1(r * 0.34)}" ry="${n1(r * 0.17)}" fill="#fff" opacity=".75" transform="rotate(-24 ${n1(x)} ${n1(y)})"/>`;
  }
  function basil(x, y, s, rot) {
    return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"><path d="M0-13C8.5-9 9.5 4 0 13.500C-9.500 4-8.500-9 0-13Z" fill="#3b1208" opacity=".3" transform="translate(1.4 2.2)"/><path d="M0-13C8.500-9 9.500 4 0 13.500C-9.500 4-8.500-9 0-13Z" fill="url(#leaf)"/><path d="M0-11V12M0-5L4.600-8M0-5L-4.600-8M0 1L5.600-2.600M0 1L-5.600-2.600M0 6.500L4 3.500M0 6.500L-4 3.500" stroke="#245a27" stroke-width=".9" fill="none" stroke-linecap="round" opacity=".75"/><path d="M-3.400-8.500C-6-4-6 2-3.800 6" stroke="#a9dc8c" stroke-width="1.300" fill="none" stroke-linecap="round" opacity=".7"/></g>`;
  }
  function pepperoni(R, x, y, r) {
    let dots = '';
    for (let i = 0; i < 6; i++) dots += blob(R, x + (R() - 0.5) * r * 1.2, y + (R() - 0.5) * r * 1.2, r * 0.1, 5, 0.5);
    return `<circle cx="${x + 0.8}" cy="${y + 1.8}" r="${r}" fill="#6b3409" opacity=".35"/><circle cx="${x}" cy="${y}" r="${r}" fill="url(#pep)"/><path d="${dots}" fill="#f0a184" opacity=".5"/><ellipse cx="${n1(x - r * 0.3)}" cy="${n1(y - r * 0.38)}" rx="${n1(r * 0.36)}" ry="${n1(r * 0.17)}" fill="#ffd2ad" opacity=".55" transform="rotate(-28 ${x} ${y})"/>`;
  }
  function oil(R, cx, cy, r, count) {
    let s = '';
    for (let i = 0; i < count; i++) {
      const a = R() * 6.283, rr = r * Math.sqrt(R());
      s += `<circle cx="${n1(cx + Math.cos(a) * rr)}" cy="${n1(cy + Math.sin(a) * rr)}" r="${n1(0.9 + R() * 1.8)}"/>`;
    }
    return `<g fill="#ffc861" opacity=".5">${s}</g>`;
  }

  // Runde Pizza; inner = Radius der Soße, bestimmt die Randbreite.
  function round(R, o) {
    const base = blob(R, 100, 98, o.r, 18, o.wob);
    return shadowOf(base)
      + `<path d="${base}" fill="url(#crust)"/>`
      + puffs(R, 100, 98, (o.r + o.inner) / 2 + 1, o.puffs, o.puff)
      + char(R, base, 100, 98, o.inner + 3, o.r - 2, o.char)
      + `<path d="${blob(R, 100, 98, o.inner + 2.5, 16, 0.06)}" fill="#a5521f" opacity=".45"/>`
      + `<path d="${blob(R, 100, 98, o.inner, 16, 0.06)}" fill="url(#sauce)"/>`
      + flecks(R, 100, 98, o.inner - 6, 34, 0.7, 2.2, '#8f1f0d', 0.35) + flecks(R, 100, 98, o.inner - 6, 22, 0.6, 1.6, '#ff9a6b', 0.5)
      + o.cheese.map(([x, y, r]) => mozz(R, x, y, r)).join('')
      + flecks(R, 100, 98, o.inner - 8, o.toast || 0, 0.8, 2, '#3a1a0c', 0.55)
      + o.basil.map((b) => basil(...b)).join('') + oil(R, 100, 98, o.inner - 8, 14)
      + `<path d="${base}" fill="url(#gloss)"/>`;
  }

  const DRAW = {
    napoletana: () => round(rng(11), {
      r: 91, inner: 67, wob: 0.045, puffs: 13, puff: 9, char: 40, toast: 6,
      cheese: [[78, 78, 17], [124, 88, 18], [96, 122, 16], [66, 112, 11], [130, 124, 11], [104, 62, 10]],
      basil: [[100, 95, 1.25, 28], [68, 92, 0.95, -58], [126, 108, 1, 112], [112, 142, 0.85, 62]]
    }),
    canotto: () => round(rng(29), {
      r: 93, inner: 54, wob: 0.07, puffs: 11, puff: 14.5, char: 52, toast: 4,
      cheese: [[84, 84, 15], [118, 94, 16], [94, 120, 13], [112, 68, 9]],
      basil: [[101, 97, 1.2, -32], [76, 106, 0.85, 64], [122, 116, 0.9, 140]]
    }),
    romana: () => round(rng(47), {
      r: 90, inner: 81, wob: 0.03, puffs: 26, puff: 4, char: 44, toast: 22,
      cheese: [[72, 70, 15], [118, 62, 14], [136, 102, 15], [104, 104, 16], [66, 116, 14], [100, 146, 14], [136, 138, 10]],
      basil: [[94, 80, 1, 40], [120, 124, 1.050, -44], [78, 142, 0.9, 100], [50, 92, 0.75, -20]]
    }),
    newyork: () => {
      const R = rng(5);
      const slice = 'M100 189C96 189 93 185 90 178L20 50C52 24 148 24 180 50L110 178C107 185 104 189 100 189Z';
      const crust = 'M10 47C6 38 13 28 24 23C70 3 130 3 176 23C187 28 194 38 190 47C187 56 177 57 168 52C126 33 74 33 32 52C23 57 13 56 10 47Z';
      return `<clipPath id="cut"><path d="${slice}"/></clipPath>` + shadowOf(slice) + `<path d="${slice}" fill="url(#gold)"/><g clip-path="url(#cut)">`
        + flecks(R, 100, 88, 88, 24, 4, 12, '#e2672d', 0.38) + flecks(R, 100, 88, 86, 26, 4, 10, '#fff0be', 0.6) + flecks(R, 100, 88, 86, 34, 0.8, 2.4, '#9c5a1c', 0.5)
        + '</g>' + [[66, 74, 16], [126, 68, 16], [98, 112, 15.500], [135, 103, 11], [94, 60, 9], [103, 151, 10]].map((p) => pepperoni(R, ...p)).join('')
        + basil(80, 104, 0.8, -50) + oil(R, 100, 90, 60, 16)
        + shadowOf(crust, 3) + `<path d="${crust}" fill="#d69145"/><path d="M20 37C66 12 134 12 180 37" stroke="#f7d08c" stroke-width="9" fill="none" stroke-linecap="round" opacity=".7"/>`
        + `<path d="${[30, 52, 78, 104, 131, 156, 172].map((x) => blob(R, x + R() * 6, 22 + Math.abs(x - 100) * 0.13 + R() * 11, 1.6 + R() * 2.6, 6, 0.5)).join('')}" fill="#6b3413" opacity=".6"/>`;
    },
    teglia: () => {
      const R = rng(83);
      const pie = slab(R, 20, 45, 160, 112, 3.5);
      return `<rect x="8" y="37" width="184" height="134" rx="15" fill="#1a0a04" opacity=".3"/><rect x="8" y="31" width="184" height="134" rx="15" fill="url(#iron)"/><rect x="13" y="36" width="174" height="124" rx="11" fill="#1d1714"/>`
        + `<path d="${pie}" fill="#d9964a"/><path d="${slab(R, 25, 50, 150, 102, 4)}" fill="#f2c884"/>`
        + `<path d="${[[24, 60], [40, 48], [90, 47], [140, 49], [176, 70], [177, 120], [150, 153], [100, 154], [52, 153], [23, 118]].map(([x, y]) => blob(R, x, y, 2 + R() * 3, 6, 0.5)).join('')}" fill="#4a2410" opacity=".7"/>`
        + `<path d="${slab(R, 33, 58, 134, 86, 5)}" fill="url(#sauce)"/>` + flecks(R, 100, 101, 60, 30, 0.8, 2.2, '#8f1f0d', 0.35, 1.05, 0.65)
        + [[60, 80, 15], [104, 74, 13], [143, 84, 15], [82, 116, 14], [126, 122, 14], [50, 124, 9]].map((p) => mozz(R, ...p)).join('')
        + basil(83, 90, 1, 38) + basil(124, 98, 1.050, -50) + basil(57, 104, 0.85, 98) + basil(150, 116, 0.8, 20)
        + `<path d="M100 47V155M23 101H177" stroke="#5a1c0b" stroke-width="2.200" opacity=".4"/><path d="M101.500 47V155M23 102.500H177" stroke="#ffd9a0" stroke-width=".9" opacity=".4"/>` + oil(R, 100, 100, 55, 12);
    },
    detroit: () => {
      const R = rng(61);
      // Soße in groben Streifen obenauf: ineinanderlaufende Kleckse statt glatter Balken.
      const stripe = (y) => {
        let d = '';
        for (let x = 46; x <= 154; x += 13) d += blob(R, x + (R() - 0.5) * 5, y + (R() - 0.5) * 5, 8 + R() * 4.5, 9, 0.35, 1.25, 0.85);
        return `<path d="${d}" fill="#7d1f0e" opacity=".32" transform="translate(0 2.2)"/><path d="${d}" fill="#d23c20"/>` + flecks(R, 100, y, 52, 16, 0.8, 2, '#8f1f0d', 0.45, 1, 0.1) + flecks(R, 100, y - 2, 52, 14, 0.8, 2, '#ff9a6b', 0.6, 1, 0.08);
      };
      return `<rect x="10" y="29" width="180" height="150" rx="16" fill="#1a0a04" opacity=".3"/><rect x="10" y="23" width="180" height="150" rx="16" fill="url(#iron)"/><rect x="16" y="29" width="168" height="138" rx="11" fill="#1a1512"/>`
        + `<path d="${slab(R, 21, 34, 158, 128, 4)}" fill="#5a2a10"/><path d="${slab(R, 25, 38, 150, 120, 5)}" fill="#a5601f"/><path d="${slab(R, 31, 44, 138, 108, 5)}" fill="url(#gold)"/>`
        + flecks(R, 100, 98, 64, 26, 3, 8, '#fff0be', 0.55, 1, 0.78) + flecks(R, 100, 98, 66, 34, 0.9, 3, '#a65a1b', 0.5, 1, 0.78)
        + [[52, 62], [98, 58], [146, 64], [66, 98], [122, 96], [154, 116], [50, 134], [98, 138], [142, 142]].map(([x, y]) => pepperoni(R, x, y, 9.500)).join('')
        + stripe(76) + stripe(116) + basil(84, 97, 0.7, 40) + basil(140, 98, 0.65, -30);
    },
    pfanne: () => {
      const R = rng(37);
      const pie = blob(R, 88, 98, 66, 16, 0.03);
      return `<path d="M150 86H190A12 12 0 0 1 190 110H150Z" transform="translate(0 5)" fill="#1a0a04" opacity=".3"/><path d="M148 85H187A13 13 0 0 1 187 111H148Z" fill="url(#iron)"/><circle cx="186" cy="98" r="5" fill="#120d0b"/>`
        + `<circle cx="88" cy="103" r="80" fill="#1a0a04" opacity=".3"/><circle cx="88" cy="98" r="80" fill="url(#iron)"/><circle cx="88" cy="98" r="73" fill="#17110f"/><path d="M28 62A70 70 0 0 1 70 27" stroke="#8b7c73" stroke-width="2.500" fill="none" stroke-linecap="round" opacity=".6"/>`
        + `<path d="${pie}" fill="url(#crust)"/>` + puffs(R, 88, 98, 61, 14, 6) + char(R, pie, 88, 98, 57, 65, 18)
        + `<path d="${blob(R, 88, 98, 53, 16, 0.07)}" fill="url(#sauce)"/>` + flecks(R, 88, 98, 47, 24, 0.7, 2, '#8f1f0d', 0.35)
        + [[70, 82, 15], [108, 88, 15], [84, 118, 14], [112, 118, 10], [92, 66, 9]].map((p) => mozz(R, ...p)).join('')
        + basil(90, 97, 1.100, 24) + basil(64, 104, 0.85, -56) + basil(110, 104, 0.8, 100) + oil(R, 88, 98, 46, 10) + `<path d="${pie}" fill="url(#gloss)"/>`;
    },
    lahmacun: () => {
      const R = rng(71);
      const base = blob(R, 98, 97, 93, 18, 0.05, 1, 0.84);
      let green = '';
      for (let i = 0; i < 34; i++) {
        const a = R() * 6.283, rr = 78 * Math.sqrt(R()), x = 98 + Math.cos(a) * rr, y = 97 + Math.sin(a) * rr * 0.82;
        green += `<ellipse cx="${n1(x)}" cy="${n1(y)}" rx="${n1(1.6 + R() * 2.2)}" ry="${n1(0.9 + R())}" transform="rotate(${Math.round(R() * 180)} ${n1(x)} ${n1(y)})"/>`;
      }
      return shadowOf(base) + `<path d="${base}" fill="#dca055"/><path d="${blob(R, 98, 96, 90, 18, 0.03, 1, 0.84)}" fill="#efc583"/>` + char(R, base, 98, 97, 84, 91, 34, 1, 0.84)
        + `<path d="${blob(R, 98, 97, 82, 18, 0.05, 1, 0.83)}" fill="url(#meat)"/>`
        + flecks(R, 98, 97, 78, 90, 1.2, 3.6, '#7a2410', 0.5, 1, 0.82) + flecks(R, 98, 97, 78, 60, 0.9, 2.6, '#f08a52', 0.6, 1, 0.82) + flecks(R, 98, 97, 76, 16, 1.6, 3.2, '#e0361a', 0.8, 1, 0.82)
        + `<g fill="#4f9a3e">${green}</g><path d="${base}" fill="url(#gloss)"/>`
        + `<g transform="translate(160 150) rotate(-24)"><path d="M-27 3A27 27 0 0 0 27 3Z" fill="#1a0a04" opacity=".3" transform="translate(1 4)"/><path d="M-27 0A27 27 0 0 0 27 0Z" fill="#eebf2c"/><path d="M-23 0A23 23 0 0 0 23 0Z" fill="#fff6cf"/><path d="M-20 1.500A20 20 0 0 0 20 1.500Z" fill="#fbdc55"/><path d="M0 1.500V20M0 1.500L-13 15M0 1.500L13 15" stroke="#fff6cf" stroke-width="1.800" stroke-linecap="round"/></g>`;
    }
  };

  const cache = {};
  function url(id) {
    const key = DRAW[id] ? id : 'napoletana';
    if (!cache[key]) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="400" height="400"><defs>${DEFS}</defs>${DRAW[key]()}</svg>`;
      cache[key] = 'data:image/svg+xml,' + encodeURIComponent(svg);
    }
    return cache[key];
  }
  return { url };
})();

function styleArt(id) {
  return `<img class="pizza" src="${pizzaArt.url(id)}" alt="" width="200" height="200" decoding="async" draggable="false">`;
}
