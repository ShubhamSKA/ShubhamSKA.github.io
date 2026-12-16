// ARCHIVED: not loaded by the site, only by the dev page (/dev/). Kept to look
// at and work on later. Loaded after infinity.js.

// ---- Buddhabrot ----------------------------------------------------------------
// The Mandelbrot set's ghost. Take a point c of the plane and follow its orbit:
// z starts at 0 and becomes z * z + c, over and over. For c in the set the orbit
// stays close for ever; for c outside it, sooner or later it flies off. Mark
// where the orbits of the points outside go before they leave, and the marks
// pile up into a seated figure, the Buddhabrot, shown as it always is with the
// real axis upright.
// Out of sight, the orbits of a great many points are followed and counted,
// cell by cell of the screen, both halves at once since the figure is the same
// either side; the count builds up over the first seconds like a photograph
// developing, then goes on sharpening slowly. The dots show it: each sits
// where the count is high, far likelier the higher it is, glows as brightly as
// the figure is there, and after a while fades and comes back somewhere else,
// so the figure shimmers, and sharpens as the count does.
// The cursor is a c too, and a share of the dots follow the orbits of points
// close round it, starting out from the cursor and hopping from each point of
// the orbit to the next: inside the set they spiral in to the cycle its orbits
// settle on, as many points as the period of the bulb it is in; just outside,
// they wander a long while before flying off; further out they are gone at
// once. They light up wherever they go, while the figure is lit by the cursor
// as every background's dots are. Without a cursor the point creeps round the
// edge of the main cardioid, through the bulbs on it.
// Dots: the cursor's first, the rest the figure.
const buddhabrot = {
  span: 3.1, // how much of the plane the screen's shorter side takes in
  middle: -0.6, // the real part at the middle of the screen
  most: 800, // steps after which an orbit that has not flown off never will
  least: 6, // fewest steps an orbit in the figure takes to fly off
  develop: [250000, 25000], // steps of orbits followed out of sight a frame, at first and later
  developing: 120, // frames it is at first
  sharpen: 3, // a dot's chance of sitting in a cell goes as the count there to this power
  glow: [0.1, 1], // how bright a figure dot is, where the orbits are thinnest to thickest
  contrast: 0.8, // power the count is raised to for that: less brings the haze up
  life: [60, 220], // frames a figure dot stays before it fades and comes back elsewhere
  fade: 24, // frames it takes to fade in, and out
  probes: 700, // dots following the orbits of points round the cursor
  probePace: 9, // frames they take over each step of an orbit
  dwell: 0.7, // share of a step they rest at the point they reached
  flight: 0.35, // how bright they are between points
  probeSteps: 36, // steps they follow an orbit before starting again on the cursor
  reach: 3, // px round the cursor their points are spread
  far: 24, // px the cursor can move from a dot's point before it starts again on it
  creep: 0.0012, // radians a frame the point creeps round the cardioid without a cursor
  gather: 60, // frames the dots take to fly in from the pattern
};

const BUDDHA_CELL = 3; // px a cell of the count covers

let buddhaTime = 0;
let buddhaAngle = 0; // where on the cardioid the point is, without a cursor
let buddhaProbes = 0; // the first this many dots are the cursor's

// The count, by cells of the screen; the count lit fully; and the running
// total of each cell's chance of holding a dot, to pick cells by.
let buddhaCount = new Float32Array(0);
let buddhaCols = 0;
let buddhaRows = 0;
let buddhaView = ""; // what of the plane it was counted for
let buddhaPeak = 1;
let buddhaOdds = new Float64Array(0);

// A figure dot: where it sits, how bright, its age and how long it stays.
// A cursor's dot: its orbit's c, the point it is at and the one it came from,
// the steps it has taken, its clock through the step, and whether it is
// leaving (1, flying off; 2, fading where it is).
let buddhaX = new Float32Array(0);
let buddhaY = new Float32Array(0);
let buddhaGlow = new Float32Array(0);
let buddhaAge = new Float32Array(0);
let buddhaLife = new Float32Array(0);
let buddhaCR = new Float64Array(0);
let buddhaCI = new Float64Array(0);
let buddhaZR = new Float64Array(0);
let buddhaZI = new Float64Array(0);
let buddhaFromR = new Float64Array(0);
let buddhaFromI = new Float64Array(0);
let buddhaStep = new Int32Array(0);
let buddhaClock = new Float32Array(0);
let buddhaGone = new Uint8Array(0);
let buddhaLit = new Float32Array(0); // each dot's light, this frame
let buddhaPatternX = new Float32Array(0); // where the pattern left each dot
let buddhaPatternY = new Float32Array(0);

function buddhaScale() {
  return Math.min(canvas.width, canvas.height) / buddhabrot.span;
}

// ---- The count -----------------------------------------------------------------
// Steps c's orbit takes to fly off, 0 if it never does: the main cardioid and
// the bulb on its left are known at once.
function buddhaSteps(cr, ci, most) {
  const xq = cr - 0.25;
  const q = xq * xq + ci * ci;
  if (q * (q + xq) <= 0.25 * ci * ci) return 0;
  if ((cr + 1) * (cr + 1) + ci * ci <= 0.0625) return 0;
  let zr = cr;
  let zi = ci;
  for (let k = 1; k < most; k++) {
    if (zr * zr + zi * zi > 4) return k;
    const t = zr * zr - zi * zi + cr;
    zi = 2 * zr * zi + ci;
    zr = t;
  }
  return 0;
}

// Follows orbits for about `steps` steps in all, from points picked at random
// among those whose orbits take at least `least` steps to leave, counting each
// point of each, and its mirror image, in the cell it falls in.
function buddhaDevelop(steps, scale) {
  const w = canvas.width;
  const h = canvas.height;
  const cols = Math.ceil(w / BUDDHA_CELL);
  const rows = Math.ceil(h / BUDDHA_CELL);
  // Counted afresh whenever the screen, or what of the plane it shows, changes.
  const view = [scale, buddhabrot.middle, buddhabrot.least, buddhabrot.most].join();
  if (cols !== buddhaCols || rows !== buddhaRows || view !== buddhaView) {
    buddhaCols = cols;
    buddhaRows = rows;
    buddhaView = view;
    buddhaCount = new Float32Array(cols * rows);
    buddhaOdds = new Float64Array(cols * rows);
    buddhaPeak = 1;
  }
  const least = Math.max(2, buddhabrot.least);
  const most = Math.max(least + 1, buddhabrot.most);
  const k = scale / BUDDHA_CELL;
  const midCol = w / 2 / BUDDHA_CELL;
  const midRow = (h / 2 - buddhabrot.middle * scale) / BUDDHA_CELL;
  const count = buddhaCount;
  let spent = 0;
  while (spent < steps) {
    const cr = -2 + Math.random() * 2.5;
    const ci = (Math.random() * 2 - 1) * 1.2;
    const n = buddhaSteps(cr, ci, most);
    spent += n || most / 4; // most of those that never leave are known at once
    if (n < least) continue;
    let zr = cr;
    let zi = ci;
    for (let s = 1; s < n; s++) {
      const row = Math.floor(midRow + zr * k);
      if (row >= 0 && row < rows) {
        const col = Math.floor(midCol + zi * k);
        const mirror = Math.floor(midCol - zi * k);
        if (col >= 0 && col < cols) count[row * cols + col]++;
        if (mirror >= 0 && mirror < cols) count[row * cols + mirror]++;
      }
      const t = zr * zr - zi * zi + cr;
      zi = 2 * zr * zi + ci;
      zr = t;
    }
    spent += n;
  }
}

// The count lit fully, near the top of the counts of cells picked at random so
// that the few brightest specks do not leave the rest dark; and each cell's
// chance of holding a dot, as a running total.
function buddhaReckon() {
  const count = buddhaCount;
  const picks = [];
  for (let k = 0; k < 4000; k++) {
    const v = count[Math.floor(Math.random() * count.length)];
    if (v > 0) picks.push(v);
  }
  if (picks.length) {
    picks.sort((a, b) => a - b);
    buddhaPeak = Math.max(1, picks[Math.floor(picks.length * 0.985)]);
  }
  const odds = buddhaOdds;
  const power = buddhabrot.sharpen;
  const peak = buddhaPeak;
  let sum = 0;
  for (let c = 0; c < count.length; c++) {
    const v = count[c];
    if (v > 0) sum += Math.pow(Math.min(v / peak, 4), power);
    odds[c] = sum;
  }
}

// A cell picked by its chance, and somewhere in it.
function buddhaPlace(i) {
  const odds = buddhaOdds;
  const total = odds.length ? odds[odds.length - 1] : 0;
  let x;
  let y;
  if (total > 0) {
    const target = Math.random() * total;
    let lo = 0;
    let hi = odds.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (odds[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    x = ((lo % buddhaCols) + Math.random()) * BUDDHA_CELL;
    y = (Math.floor(lo / buddhaCols) + Math.random()) * BUDDHA_CELL;
  } else {
    x = Math.random() * canvas.width;
    y = Math.random() * canvas.height;
  }
  buddhaX[i] = x;
  buddhaY[i] = y;
  const row = Math.floor(y / BUDDHA_CELL);
  const col = Math.floor(x / BUDDHA_CELL);
  const v = row < buddhaRows && col < buddhaCols ? buddhaCount[row * buddhaCols + col] / buddhaPeak : 0;
  const glow = buddhabrot.glow;
  buddhaGlow[i] = glow[0] + (glow[1] - glow[0]) * Math.min(1, Math.pow(v, buddhabrot.contrast));
  buddhaAge[i] = 0;
  buddhaLife[i] = buddhabrot.life[0] + Math.random() * (buddhabrot.life[1] - buddhabrot.life[0]);
}

// ---- The cursor's orbits ---------------------------------------------------------
// A new orbit for one of the cursor's dots, from a point close round it.
function buddhaAim(i, atR, atI, scale) {
  const spread = buddhabrot.reach / scale;
  const r = spread * Math.sqrt(-2 * Math.log(1 - Math.random()));
  const a = Math.random() * Math.PI * 2;
  const cr = atR + r * Math.cos(a);
  const ci = atI + r * Math.sin(a);
  buddhaCR[i] = cr;
  buddhaCI[i] = ci;
  buddhaZR[i] = cr;
  buddhaZI[i] = ci;
  buddhaFromR[i] = cr;
  buddhaFromI[i] = ci;
  buddhaStep[i] = 1;
  buddhaClock[i] = 0;
  buddhaGone[i] = 0;
}

// Where the cursor's point is in the plane, or without a cursor, on the
// cardioid's edge.
function buddhaPoint(scale) {
  if (cursorOnPage) {
    return {
      r: (cursorPosition.y - canvas.height / 2) / scale + buddhabrot.middle,
      i: (cursorPosition.x - canvas.width / 2) / scale,
    };
  }
  const a = buddhaAngle;
  return {
    r: Math.cos(a) / 2 - Math.cos(2 * a) / 4,
    i: Math.sin(a) / 2 - Math.sin(2 * a) / 4,
  };
}

// ---- Running it ----------------------------------------------------------------
function startBuddhabrot() {
  const n = whiteElements.length;
  const scale = buddhaScale();
  buddhaTime = 0;
  buddhaAngle = Math.random() * Math.PI * 2;
  buddhaProbes = Math.max(0, Math.min(n, Math.round(buddhabrot.probes)));
  buddhaX = new Float32Array(n);
  buddhaY = new Float32Array(n);
  buddhaGlow = new Float32Array(n);
  buddhaAge = new Float32Array(n);
  buddhaLife = new Float32Array(n);
  buddhaCR = new Float64Array(n);
  buddhaCI = new Float64Array(n);
  buddhaZR = new Float64Array(n);
  buddhaZI = new Float64Array(n);
  buddhaFromR = new Float64Array(n);
  buddhaFromI = new Float64Array(n);
  buddhaStep = new Int32Array(n);
  buddhaClock = new Float32Array(n);
  buddhaGone = new Uint8Array(n);
  buddhaLit = new Float32Array(n);
  buddhaPatternX = new Float32Array(n);
  buddhaPatternY = new Float32Array(n);
  buddhaCols = 0; // a fresh count
  buddhaDevelop(buddhabrot.develop[0], scale);
  buddhaReckon();
  const at = buddhaPoint(scale);
  for (let i = 0; i < n; i++) {
    buddhaPatternX[i] = whiteElements[i].x;
    buddhaPatternY[i] = whiteElements[i].y;
    if (i >= buddhaProbes) {
      buddhaPlace(i);
      buddhaAge[i] = Math.random() * buddhaLife[i];
      continue;
    }
    // Each of the cursor's dots partway along its orbit already.
    buddhaAim(i, at.r, at.i, scale);
    const steps = Math.floor(Math.random() * buddhabrot.probeSteps);
    for (let s = 0; s < steps; s++) {
      const zr = buddhaZR[i];
      const zi = buddhaZI[i];
      const nr = zr * zr - zi * zi + buddhaCR[i];
      const ni = 2 * zr * zi + buddhaCI[i];
      if (nr * nr + ni * ni > 4) break;
      buddhaFromR[i] = zr;
      buddhaFromI[i] = zi;
      buddhaZR[i] = nr;
      buddhaZI[i] = ni;
      buddhaStep[i]++;
    }
    buddhaClock[i] = Math.random() * buddhabrot.probePace;
  }
}

function stepBuddhabrot() {
  const n = whiteElements.length;
  const scale = buddhaScale();
  const midX = canvas.width / 2;
  const midY = canvas.height / 2 - buddhabrot.middle * scale;
  buddhaTime++;
  if (!cursorOnPage) buddhaAngle += buddhabrot.creep;
  buddhaDevelop(buddhabrot.develop[buddhaTime < buddhabrot.developing ? 0 : 1], scale);
  if (buddhaTime % 20 === 0) buddhaReckon();
  const gathering = buddhaTime < buddhabrot.gather;
  const g0 = Math.min(1, buddhaTime / Math.max(1, buddhabrot.gather));
  const gathered = g0 * g0 * (3 - 2 * g0);
  const probes = Math.min(buddhaProbes, n);

  // The figure: each dot fading in where it is put, staying, fading out, and
  // put somewhere else.
  const fade = Math.max(1, buddhabrot.fade);
  for (let i = probes; i < n; i++) {
    let age = buddhaAge[i] + 1;
    if (age >= buddhaLife[i]) {
      buddhaPlace(i);
      age = 0;
    }
    buddhaAge[i] = age;
    const showing = Math.min(1, age / fade, (buddhaLife[i] - age) / fade);
    let x = buddhaX[i];
    let y = buddhaY[i];
    if (gathering) {
      x = buddhaPatternX[i] + (x - buddhaPatternX[i]) * gathered;
      y = buddhaPatternY[i] + (y - buddhaPatternY[i]) * gathered;
    }
    const e = whiteElements[i];
    e.x = x;
    e.y = y;
    buddhaLit[i] = buddhaGlow[i] * (gathering ? 0.6 : showing);
  }

  // The cursor's dots, hopping along their orbits.
  const at = buddhaPoint(scale);
  const far = buddhabrot.far / scale;
  const far2 = far * far;
  const probeSteps = Math.max(1, buddhabrot.probeSteps);
  const pace = Math.max(1, buddhabrot.probePace);
  const moving = Math.max(0.01, 1 - buddhabrot.dwell);
  const flight = buddhabrot.flight;
  for (let i = 0; i < probes; i++) {
    // The cursor has moved off: start again on it, once this one has faded.
    if (!buddhaGone[i]) {
      const dr = buddhaCR[i] - at.r;
      const di = buddhaCI[i] - at.i;
      if (dr * dr + di * di > far2) buddhaGone[i] = 2;
    }
    let clock = buddhaClock[i] + 1;
    if (clock >= pace) {
      clock = 0;
      if (buddhaGone[i]) {
        buddhaAim(i, at.r, at.i, scale);
      } else {
        // The next step of the orbit: z * z + c.
        const zr = buddhaZR[i];
        const zi = buddhaZI[i];
        buddhaFromR[i] = zr;
        buddhaFromI[i] = zi;
        const nr = zr * zr - zi * zi + buddhaCR[i];
        const ni = 2 * zr * zi + buddhaCI[i];
        buddhaZR[i] = nr;
        buddhaZI[i] = ni;
        if (nr * nr + ni * ni > 4) buddhaGone[i] = 1;
        else if (++buddhaStep[i] >= probeSteps) buddhaGone[i] = 2;
      }
    }
    buddhaClock[i] = clock;
    // Off to the next point, then resting there.
    const u = clock / pace;
    const k = Math.min(1, u / moving);
    const travel = k * k * (3 - 2 * k);
    let x = midX + (buddhaFromI[i] + (buddhaZI[i] - buddhaFromI[i]) * travel) * scale;
    let y = midY + (buddhaFromR[i] + (buddhaZR[i] - buddhaFromR[i]) * travel) * scale;
    let lit = travel < 1 ? flight : 1;
    if (buddhaGone[i] === 1) lit = flight * (1 - travel);
    else if (buddhaGone[i] === 2) lit *= 1 - u;
    if (gathering) {
      x = buddhaPatternX[i] + (x - buddhaPatternX[i]) * gathered;
      y = buddhaPatternY[i] + (y - buddhaPatternY[i]) * gathered;
    }
    const e = whiteElements[i];
    e.x = x;
    e.y = y;
    buddhaLit[i] = lit;
  }
}

// The cursor's own dots are lit wherever they go; the figure's are dimmed with
// their distance from the cursor, as every background's dots are.
function buddhaLight(x, y, i) {
  const lit = buddhaLit[i] || 0;
  if (i < buddhaProbes || !cursorOnPage) return lit;
  const d = Math.hypot(x - cursorPosition.x, y - cursorPosition.y) || 1;
  return lit * Math.min(1, Math.max(cursorGlow.floor, cursorGlow.full / d));
}

registerBackground("buddhabrot", {
  start: startBuddhabrot,
  step: stepBuddhabrot,
  light: buddhaLight,
  settings: buddhabrot,
  archived: true,
});
