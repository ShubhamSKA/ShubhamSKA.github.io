// The Turing patterns background, in development. Loaded after infinity.js, by
// the canvas lab only.

// ---- Turing patterns ---------------------------------------------------------------
// How the leopard gets its spots, as Alan Turing worked it out in 1952. Two
// substances spread through the skin: an activator, which makes more of itself
// and turns the pigment on, and an inhibitor, which the activator makes too and
// which holds it back. The inhibitor spreads much further. So wherever there
// happens to be a little more activator it builds up, while the inhibitor it
// sends out keeps others from starting too near: even skin cannot stay even,
// and breaks up into markings a set distance apart, out of nothing but noise.
// Tip the balance a little and they are spots; leave it level and they run
// together into stripes, a labyrinth; tip it the other way and the stripes
// close into a net round bare patches, as a giraffe's do.
// The cursor is where the skin grows from. New skin comes up at it and carries
// the markings outwards, and since they keep their distance, new ones open
// between them as they part; or the skin is drawn in to it instead, and it may
// wind round it as it goes. The skin can have a grain too, round the cursor,
// along which the activator spreads more easily, and stripes lie along the
// grain: rings, like the whorl of a fingerprint, which really is a Turing
// pattern that spreads in ridges from the middle of the fingertip; spokes; or,
// between the two, spirals.
// Where the cursor is also decides what kind of skin it is, as it decides the
// Chladni figure: sets of parameters are scattered over the screen, drawn
// mostly from near the ends of their ranges, and the point the cursor is at
// mixes the nearest few, each the more the nearer. Every corner of those
// ranges was found to make markings, and a mix lies between them, so there is
// no bare skin anywhere. Markings once made are slow to change, though: stripes
// stay stripes on skin that would by now come up spotted. So once the cursor
// has come far enough, or to a different enough kind of skin, the skin moults:
// a front runs out from the cursor, dissolving the old markings, and the new
// kind comes up out of the bare skin behind it, centred where the cursor now
// is, with most of the dots that were on the old. Without a cursor it all
// wanders slowly over the screen.
// Dots: each has its own measure of pigment, and slides to where the skin has
// just that much: a share of them to the very edge of the markings, the rest
// spread through them. They are carried along as the skin grows, and after a
// while each fades and comes up somewhere else, thickest round the cursor and
// thinning out to nothing at the edge of the skin.
const turing = {
  cell: 4.5, // px across a cell of the skin
  skin: 170, // cells across the patch of skin, which the cursor is always in the middle of
  pace: 0.6, // how much of the skin's own time passes a frame
  coat: [-0.055, 0.055], // the balance: spots at one end, stripes in the middle, a net at the other
  wave: [44, 74], // px from one marking to the next
  grain: [0, 0.45], // how much more easily the activator spreads along the grain than across it
  angle: [0, 3.1416], // radians from the spokes to the grain: rings half way, spirals either side
  grow: [-0.8, 1.4], // px a frame the skin goes outwards from the cursor; below 0, in to it
  whirl: [-1.2, 1.2], // px a frame it goes round it
  moult: 0.35, // how different the skin has to be to moult, the whole of one range being 1
  stray: 260, // px the cursor can come that count for as much as that
  sweep: 9, // px a frame the moult runs out at
  edge: 0.5, // share of the dots on the edges of the markings
  inside: 0.5, // how bright the ones inside them are, to theirs
  slide: 1.8, // px a frame a dot goes, at most, to where it belongs
  life: [140, 380], // frames a dot stays before it comes up somewhere else, least to most
  fade: 24, // frames it takes to fade in, and out
  shed: 0.6, // share of the dots a moult takes with the old skin, to come up again round the cursor
  chase: 0.2, // how closely the middle of the skin keeps up with the cursor
  figures: 14, // sets of parameters scattered over the screen
  extremes: 0.5, // how far towards the ends of their ranges they are drawn: 1 evenly, less nearer the ends
  nearest: 3, // how many of the nearest are mixed at once
  reach: 0.45, // how far each one carries, share of the distance between them
  follow: 0.06, // how closely the mix keeps up with the cursor
  gather: 60, // frames the dots take to fly in from the pattern
};

const TURING_KEYS = ["coat", "wave", "grain", "angle", "grow", "whirl"];
const TURING_GAIN = 0.9; // how fast the activator makes more of itself
// How many times further the inhibitor spreads, as an area, for how long each of
// them lasts. Much less and only stripes come up, slowly; much more and the
// edges of the markings get so thin, next to a cell, that they catch on the
// cells as they are carried over them, and rings come out square. A strong
// grain thins them too, and so do markings only a few cells apart.
const TURING_FURTHER = 8;
const TURING_LAG = 0.2; // how long it takes to catch up with the activator
const TURING_SOFT = 14; // cells from the cursor over which the skin's growth gets up to speed

let turingClock = 0;
let turingFrames = 0; // since it started
let turingFigures = []; // { x, y, p }: sets of parameters scattered over the screen
const turingAt = { x: 0, y: 0 }; // the point the parameters are mixed at, easing after the cursor
const turingCentre = { x: 0, y: 0 }; // the middle of the skin, following it more closely

// The patch of skin: the activator and inhibitor in each cell, with room to
// work out the next; which way is out from the middle, and how far up to
// speed the growth is; and the cell of the screen the patch is centred on.
let turingSize = 0;
let turingA = new Float32Array(0);
let turingNext = new Float32Array(0);
let turingB = new Float32Array(0);
let turingChange = new Float32Array(0);
let turingCos2 = new Float32Array(0); // of twice the angle out from the middle
let turingSin2 = new Float32Array(0);
let turingOutX = new Float32Array(0);
let turingOutY = new Float32Array(0);
let turingBlotches = new Float32Array(0); // the unevenness of bare skin
let turingEven = 0; // and the level it is about
let turingFar = new Float32Array(0); // how far from the middle, in cells
let turingBack = new Float32Array(0); // for the inhibitor's spreading, along a row or a column
let turingOver = new Float32Array(0);
// The moult: how far out its front is, in cells, past the edge when there is
// none; and the parameters and the place of the cursor the last one was for.
let turingFront = Infinity;
let turingBehind = Infinity; // where it was the frame before
let turingSince = 0; // frames since it set out
let turingWas = null;
let turingCol = 0;
let turingRow = 0;

// The dots: where each is, its measure of pigment, its age and how long it
// stays, where the pattern left it, and its light.
let turingX = new Float32Array(0);
let turingY = new Float32Array(0);
let turingLevel = new Float32Array(0);
let turingAge = new Float32Array(0);
let turingLife = new Float32Array(0);
let turingFromX = new Float32Array(0);
let turingFromY = new Float32Array(0);
let turingLit = new Float32Array(0);

// ---- Parameters by place ---------------------------------------------------------
// Spread evenly, as the Chladni figures are: each new point the best of a
// handful of candidates, the one furthest from any already placed; each
// parameter drawn towards the ends of its range.
function turingScatter() {
  const w = canvas.width;
  const h = canvas.height;
  turingFigures = [];
  const count = Math.max(1, Math.round(turing.figures));
  for (let i = 0; i < count; i++) {
    let best = null;
    let room = -1;
    for (let c = 0; c < 24; c++) {
      const x = Math.random() * w;
      const y = Math.random() * h;
      let near = Infinity;
      for (const f of turingFigures) near = Math.min(near, (f.x - x) ** 2 + (f.y - y) ** 2);
      if (near > room) {
        room = near;
        best = { x, y };
      }
    }
    const p = {};
    for (const key of TURING_KEYS) {
      const [lo, hi] = turing[key];
      const u = Math.random() * 2 - 1;
      p[key] = lo + (hi - lo) * (0.5 + 0.5 * Math.sign(u) * Math.pow(Math.abs(u), Math.max(0.05, turing.extremes)));
    }
    turingFigures.push({ x: best.x, y: best.y, p });
  }
}

// The nearest few sets, each by how near, with the next nearest's share taken
// off each so that a set leaves the mix just as its share comes to nothing.
function turingMix(px, py) {
  const apart = Math.sqrt((canvas.width * canvas.height) / Math.max(1, turingFigures.length));
  const reach = 2 * Math.pow(turing.reach * apart, 2);
  const near = turingFigures.map(function (f) {
    return { p: f.p, weight: Math.exp(-((f.x - px) ** 2 + (f.y - py) ** 2) / reach) };
  });
  near.sort(function (a, b) {
    return b.weight - a.weight;
  });
  const count = Math.max(1, Math.min(near.length, Math.round(turing.nearest)));
  const floor = near.length > count ? near[count].weight : 0;
  const mixed = {};
  for (const key of TURING_KEYS) mixed[key] = 0;
  let total = 0;
  for (let i = 0; i < count; i++) {
    const weight = near[i].weight - floor;
    if (weight <= 0) continue;
    for (const key of TURING_KEYS) mixed[key] += weight * near[i].p[key];
    total += weight;
  }
  if (!total) return Object.assign({}, near[0].p);
  for (const key of TURING_KEYS) mixed[key] /= total;
  return mixed;
}

function turingTarget() {
  if (cursorOnPage) return { x: cursorPosition.x, y: cursorPosition.y };
  const t = turingClock;
  return {
    x: canvas.width * (0.5 + 0.38 * Math.sin(t * 0.0011)),
    y: canvas.height * (0.5 + 0.34 * Math.sin(t * 0.0017 + 1)),
  };
}

// ---- The skin ----------------------------------------------------------------------
// Bare skin has the activator and inhibitor at the level where they balance,
// were it even. But it is not quite: it has random blotches, about the size
// the markings will be, for them to start from. Were it any evener, they would
// start from the imprint of the old markings beside it, and copy them. The
// blotches are drawn afresh for each moult, and belong to places on the screen.
function turingBlotch(p) {
  const size = turingSize;
  const wave = p.wave;
  // Where gain a - a^3 - a + coat is nothing, by a few of Newton's steps.
  turingEven = Math.cbrt(p.coat);
  for (let k = 0; k < 6; k++) {
    const a = turingEven;
    turingEven -= ((TURING_GAIN - 1) * a - a * a * a + p.coat) / (TURING_GAIN - 1 - 3 * a * a);
  }
  const across = Math.max(4, Math.round((size * 2.2) / Math.max(5, wave / turingCell())));
  const lumps = new Float32Array(across * across);
  for (let k = 0; k < lumps.length; k++) lumps[k] = (Math.random() - 0.5) * 0.9;
  for (let y = 0; y < size; y++) {
    const v = (y / size) * across;
    const y0 = Math.floor(v);
    const y1 = ((y0 + 1) % across) * across;
    const ty = v - y0;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * across;
      const x0 = Math.floor(u);
      const x1 = (x0 + 1) % across;
      const tx = u - x0;
      const upper = lumps[y0 * across + x0] * (1 - tx) + lumps[y0 * across + x1] * tx;
      const lower = lumps[y1 + x0] * (1 - tx) + lumps[y1 + x1] * tx;
      turingBlotches[y * size + x] = upper * (1 - ty) + lower * ty;
    }
  }
}

function turingBare(x, y) {
  const size = turingSize;
  const i = y * size + x;
  const col = (((turingCol + x) % size) + size) % size;
  const row = (((turingRow + y) % size) + size) % size;
  turingA[i] = turingEven + turingBlotches[row * size + col];
  turingB[i] = turingEven;
}

// A moult sets out when the skin the cursor has come to is different enough
// from the last one it moulted to, or far enough off, or some of each; no
// sooner than the last has had time to get well away. Its front leaves bare
// skin behind it.
function turingMoult(p) {
  turingSince++;
  if (!turingWas) turingWas = { p, x: turingCentre.x, y: turingCentre.y };
  let different = Math.hypot(turingCentre.x - turingWas.x, turingCentre.y - turingWas.y) / Math.max(1, turing.stray);
  different *= turing.moult;
  let most = 0;
  for (const key of TURING_KEYS) {
    if (key === "grow" || key === "whirl") continue; // these show at once
    const [lo, hi] = turing[key];
    // Which way the grain runs hardly matters where there is hardly any.
    const counts = key === "angle" ? Math.min(1, (2 * Math.max(p.grain, turingWas.p.grain)) / (turing.grain[1] || 1)) : 1;
    most = Math.max(most, (counts * Math.abs(p[key] - turingWas.p[key])) / (hi - lo || 1));
  }
  if (different + most > turing.moult && turingSince > 40) {
    turingWas = { p, x: turingCentre.x, y: turingCentre.y };
    turingFront = 0;
    turingSince = 0;
    turingBlotch(p);
  }
  turingBehind = turingFront;
  if (turingFront > turingSize) return;
  const from = turingFront;
  turingFront += Math.max(0.1, turing.sweep) / turingCell();
  for (let i = 0; i < turingFar.length; i++) {
    if (turingFar[i] >= from && turingFar[i] < turingFront) turingBare(i % turingSize, Math.floor(i / turingSize));
  }
}

function turingNewSkin(size) {
  const cells = size * size;
  turingSize = size;
  turingA = new Float32Array(cells);
  turingNext = new Float32Array(cells);
  turingB = new Float32Array(cells);
  turingChange = new Float32Array(cells);
  turingCos2 = new Float32Array(cells);
  turingSin2 = new Float32Array(cells);
  turingOutX = new Float32Array(cells);
  turingOutY = new Float32Array(cells);
  turingFar = new Float32Array(cells);
  turingBlotches = new Float32Array(cells);
  turingCol = Math.round(turingCentre.x / turingCell());
  turingRow = Math.round(turingCentre.y / turingCell());
  turingBlotch(turingMix(turingAt.x, turingAt.y));
  turingBack = new Float32Array(size);
  turingOver = new Float32Array(size);
  const middle = size >> 1;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const dx = x - middle;
      const dy = y - middle;
      const r2 = dx * dx + dy * dy || 1;
      turingCos2[i] = (dx * dx - dy * dy) / r2;
      turingSin2[i] = (2 * dx * dy) / r2;
      const ramp = 1 / Math.sqrt(r2 + TURING_SOFT * TURING_SOFT);
      turingOutX[i] = dx * ramp;
      turingOutY[i] = dy * ramp;
      turingFar[i] = Math.hypot(dx, dy);
      turingBare(x, y);
    }
  }
  turingFront = Infinity;
  turingBehind = Infinity;
  turingSince = 0;
  turingWas = null;
}

function turingCell() {
  return Math.max(2, turing.cell);
}

// The patch brought round to be centred on the cursor: the markings stay where
// they are on the screen, and bare skin comes in at the side it moves towards.
function turingMove() {
  const col = Math.round(turingCentre.x / turingCell());
  const row = Math.round(turingCentre.y / turingCell());
  const dx = col - turingCol;
  const dy = row - turingRow;
  if (!dx && !dy) return;
  turingCol = col;
  turingRow = row;
  const size = turingSize;
  // In the order that never reads a cell already written.
  for (let k = 0; k < size; k++) {
    const y = dy >= 0 ? k : size - 1 - k;
    const fromY = y + dy;
    for (let j = 0; j < size; j++) {
      const x = dx >= 0 ? j : size - 1 - j;
      const fromX = x + dx;
      const i = y * size + x;
      if (fromX < 0 || fromY < 0 || fromX >= size || fromY >= size) {
        turingBare(x, y);
      } else {
        turingA[i] = turingA[fromY * size + fromX];
        turingB[i] = turingB[fromY * size + fromX];
      }
    }
  }
}

// One step of the skin's time. The activator makes more of itself, up to a
// limit, is held back by the inhibitor, and spreads, more easily along the
// grain; the inhibitor spreads much further and catches up with it; and both
// are carried along as the skin grows. The slopes and spreads are taken from
// all eight cells round each, weighted so that every direction counts alike,
// or rings would come out square. The inhibitor spreads so far in a step that
// it is worked out ahead, a sweep along the rows and one down the columns,
// applied to the change in it and not to it, so that where it settles no
// longer depends on the order they are done in.
function turingStep(dt, wave, coat, grain, angle, grow, whirl) {
  const size = turingSize;
  const a = turingA;
  const b = turingB;
  const next = turingNext;
  const change = turingChange;
  const far = (Math.sqrt(TURING_FURTHER) - 1) * Math.pow(wave / (Math.PI * 2), 2);
  const near = far / TURING_FURTHER;
  const cos = grain * Math.cos(2 * angle);
  const sin = grain * Math.sin(2 * angle);
  const slower = 1 + dt / TURING_LAG;
  for (let y = 0; y < size; y++) {
    const up = (y ? y - 1 : 0) * size;
    const here = y * size;
    const down = (y < size - 1 ? y + 1 : y) * size;
    for (let x = 0; x < size; x++) {
      const l = x ? x - 1 : 0;
      const r = x < size - 1 ? x + 1 : x;
      const i = here + x;
      const A = a[i];
      const aw = a[here + l];
      const ae = a[here + r];
      const an = a[up + x];
      const as = a[down + x];
      const anw = a[up + l];
      const ane = a[up + r];
      const asw = a[down + l];
      const ase = a[down + r];
      const axx = (10 * (aw + ae - 2 * A) + anw + ane - 2 * an + asw + ase - 2 * as) / 12;
      const ayy = (10 * (an + as - 2 * A) + anw + asw - 2 * aw + ane + ase - 2 * ae) / 12;
      const axy = (ase + anw - asw - ane) / 4;
      const along = turingCos2[i] * cos - turingSin2[i] * sin;
      const aslant = turingSin2[i] * cos + turingCos2[i] * sin;
      const spread = near * ((1 + along) * axx + (1 - along) * ayy + 2 * aslant * axy);
      const ox = turingOutX[i];
      const oy = turingOutY[i];
      const wx = (grow * ox - whirl * oy) / 12;
      const wy = (grow * oy + whirl * ox) / 12;
      const carriedA = wx * (4 * (ae - aw) + ane - anw + ase - asw) + wy * (4 * (as - an) + asw - anw + ase - ane);
      const B = b[i];
      next[i] = A + dt * (TURING_GAIN * A - A * A * A - B + coat + spread - carriedA);
      const bw = b[here + l];
      const be = b[here + r];
      const bn = b[up + x];
      const bs = b[down + x];
      const bnw = b[up + l];
      const bne = b[up + r];
      const bsw = b[down + l];
      const bse = b[down + r];
      const carriedB = wx * (4 * (be - bw) + bne - bnw + bse - bsw) + wy * (4 * (bs - bn) + bsw - bnw + bse - bne);
      const spreadB = (4 * (bw + be + bn + bs) + bnw + bne + bsw + bse - 20 * B) / 6;
      change[i] = (dt * ((far * spreadB + A - B) / TURING_LAG - carriedB)) / slower;
    }
  }
  const q = (dt * far) / TURING_LAG / slower;
  const back = turingBack;
  const over = turingOver;
  over[0] = 1 / (1 + q);
  back[0] = -q * over[0];
  for (let k = 1; k < size; k++) {
    over[k] = 1 / ((k === size - 1 ? 1 + q : 1 + 2 * q) + q * back[k - 1]);
    back[k] = -q * over[k];
  }
  for (let y = 0; y < size; y++) {
    const here = y * size;
    let last = change[here] * over[0];
    change[here] = last;
    for (let x = 1; x < size; x++) {
      last = (change[here + x] + q * last) * over[x];
      change[here + x] = last;
    }
    for (let x = size - 2; x >= 0; x--) {
      last = change[here + x] - back[x] * last;
      change[here + x] = last;
    }
  }
  for (let x = 0; x < size; x++) change[x] *= over[0];
  for (let y = 1; y < size; y++) {
    const here = y * size;
    for (let x = 0; x < size; x++) change[here + x] = (change[here + x] + q * change[here + x - size]) * over[y];
  }
  for (let y = size - 2; y >= 0; y--) {
    const here = y * size;
    for (let x = 0; x < size; x++) change[here + x] -= back[y] * change[here + x + size];
  }
  for (let i = 0; i < b.length; i++) b[i] += change[i];
  turingA = next;
  turingNext = a;
}

// A frame of the skin's time, in steps short enough for the activator's
// spreading. Lengths and speeds go from px to cells, and speeds from frames
// to the skin's time.
function turingGrow(p) {
  const cell = turingCell();
  const wave = Math.max(5, p.wave / cell);
  const grain = Math.max(0, Math.min(0.9, p.grain));
  const near = ((Math.sqrt(TURING_FURTHER) - 1) * Math.pow(wave / (Math.PI * 2), 2)) / TURING_FURTHER;
  const pace = Math.max(0.01, turing.pace);
  const steps = Math.min(12, Math.ceil(pace / Math.min(0.25, 0.3 / (near * (1 + grain)))));
  const speed = 1 / (cell * pace);
  for (let s = 0; s < steps; s++) turingStep(pace / steps, wave, p.coat, grain, p.angle, p.grow * speed, p.whirl * speed);
}

// ---- Dots --------------------------------------------------------------------------
// How far out the skin reaches, short of its edge.
function turingRadius() {
  return (turingSize / 2 - 4) * turingCell();
}

// A dot comes up round the cursor, at a distance that thins them as they go
// out, from thickest at the cursor to none at the edge of the skin.
function turingBorn(i) {
  const radius = turingRadius();
  for (let tries = 0; tries < 6; tries++) {
    const r = radius * (1 - Math.sqrt(1 - Math.random()));
    const a = Math.random() * Math.PI * 2;
    turingX[i] = turingCentre.x + Math.cos(a) * r;
    turingY[i] = turingCentre.y + Math.sin(a) * r;
    if (turingX[i] >= 0 && turingY[i] >= 0 && turingX[i] <= canvas.width && turingY[i] <= canvas.height) break;
  }
  turingLevel[i] = Math.random() < turing.edge ? 0 : 0.08 + 0.4 * Math.random();
  turingAge[i] = 0;
  turingLife[i] = turing.life[0] + Math.random() * (turing.life[1] - turing.life[0]);
}

function startTuring() {
  const n = whiteElements.length;
  turingClock = Math.floor(Math.random() * 10000);
  turingFrames = 0;
  turingScatter();
  const target = turingTarget();
  turingAt.x = target.x;
  turingAt.y = target.y;
  turingCentre.x = target.x;
  turingCentre.y = target.y;
  turingNewSkin(Math.max(24, Math.round(turing.skin)));
  turingX = new Float32Array(n);
  turingY = new Float32Array(n);
  turingLevel = new Float32Array(n);
  turingAge = new Float32Array(n);
  turingLife = new Float32Array(n);
  turingFromX = new Float32Array(n);
  turingFromY = new Float32Array(n);
  turingLit = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    turingFromX[i] = whiteElements[i].x;
    turingFromY[i] = whiteElements[i].y;
    turingBorn(i);
    turingAge[i] = Math.random() * turingLife[i];
  }
}

function stepTuring() {
  const n = whiteElements.length;
  turingClock++;
  turingFrames++;
  if (turingFigures.length !== Math.max(1, Math.round(turing.figures))) turingScatter();
  if (turingSize !== Math.max(24, Math.round(turing.skin))) turingNewSkin(Math.max(24, Math.round(turing.skin)));

  const target = turingTarget();
  turingAt.x += (target.x - turingAt.x) * turing.follow;
  turingAt.y += (target.y - turingAt.y) * turing.follow;
  turingCentre.x += (target.x - turingCentre.x) * turing.chase;
  turingCentre.y += (target.y - turingCentre.y) * turing.chase;
  const p = turingMix(turingAt.x, turingAt.y);
  turingMove();
  turingMoult(p);
  turingGrow(p);

  const size = turingSize;
  const cell = turingCell();
  const skin = turingA;
  const left = turingCol - (size >> 1); // the patch's first column and row, in cells of the screen
  const top = turingRow - (size >> 1);
  const radius = turingRadius();
  const soft = TURING_SOFT * cell;
  const fade = Math.max(1, turing.fade);
  const g0 = Math.min(1, turingFrames / Math.max(1, turing.gather));
  const gathered = g0 * g0 * (3 - 2 * g0);
  for (let i = 0; i < n; i++) {
    let x = turingX[i];
    let y = turingY[i];
    const ox = x - turingCentre.x;
    const oy = y - turingCentre.y;
    const r = Math.hypot(ox, oy);
    turingAge[i]++;
    // Faded, off the skin, shed with it as it moults, or drawn in to the cursor:
    // up somewhere else.
    const shed = r >= turingBehind * cell && r < turingFront * cell && Math.random() < turing.shed;
    if (shed || turingAge[i] >= turingLife[i] || r > radius || (p.grow < 0 && r < 4)) {
      turingBorn(i);
      x = turingX[i];
      y = turingY[i];
    } else {
      // Carried along with the skin.
      const ramp = 1 / Math.sqrt(r * r + soft * soft);
      x += (p.grow * ox - p.whirl * oy) * ramp;
      y += (p.grow * oy + p.whirl * ox) * ramp;
    }
    // The activator there, and which way it rises, between the four cells round it.
    const fx = Math.max(0, Math.min(size - 1.001, x / cell - left));
    const fy = Math.max(0, Math.min(size - 1.001, y / cell - top));
    const cx = Math.floor(fx);
    const cy = Math.floor(fy);
    const tx = fx - cx;
    const ty = fy - cy;
    const c = cy * size + cx;
    const a00 = skin[c];
    const a10 = skin[c + 1];
    const a01 = skin[c + size];
    const a11 = skin[c + size + 1];
    const across0 = a10 - a00;
    const across1 = a11 - a01;
    const here = a00 + tx * across0 + ty * (a01 + tx * across1 - a00 - tx * across0);
    const gx = (across0 + ty * (across1 - across0)) / cell;
    const gy = (a01 - a00 + tx * (a11 - a10 - a01 + a00)) / cell;
    // To where the skin has its own measure: straight up or down the slope,
    // gently where it is nearly level, so as to settle on a crest and not
    // jump about it.
    const short = turingLevel[i] - here;
    // Nowhere near it after a while, on some slight rise between the markings:
    // up somewhere else.
    if (turingAge[i] > 50 && short > 0.3) turingLife[i] = 0;
    const pull = short / (gx * gx + gy * gy + 0.0025);
    let mx = gx * pull;
    let my = gy * pull;
    const m = Math.hypot(mx, my);
    if (m > turing.slide) {
      mx *= turing.slide / m;
      my *= turing.slide / m;
    }
    x += mx + (Math.random() - 0.5) * 0.4;
    y += my + (Math.random() - 0.5) * 0.4;
    turingX[i] = x;
    turingY[i] = y;

    const e = whiteElements[i];
    e.x = turingFromX[i] + (x - turingFromX[i]) * gathered;
    e.y = turingFromY[i] + (y - turingFromY[i]) * gathered;
    // Dim on its way there, and where there is no edge for it to be on, the skin
    // being bare; and fading in and out at the ends of its stay.
    let placed = Math.max(0, 1 - Math.abs(short) * 2.5);
    if (!turingLevel[i]) placed *= Math.min(1, Math.hypot(gx, gy) * 30);
    const showing = Math.max(0, Math.min(1, turingAge[i] / fade, (turingLife[i] - turingAge[i]) / fade));
    const lit = (turingLevel[i] ? turing.inside : 1) * (0.1 + 0.9 * placed) * showing;
    turingLit[i] = gathered < 1 ? lit + (0.6 - lit) * (1 - gathered) : lit;
  }
}

// Each dot's own light, dimmed with its distance from the cursor as every
// background's dots are.
function turingLight(x, y, i) {
  const lit = turingLit[i] || 0;
  if (!cursorOnPage) return lit;
  const d = Math.hypot(x - cursorPosition.x, y - cursorPosition.y) || 1;
  return lit * Math.min(1, Math.max(cursorGlow.floor, cursorGlow.full / d));
}

registerBackground("turing", {
  start: startTuring,
  step: stepTuring,
  light: turingLight,
  settings: turing,
  lab: true,
});
