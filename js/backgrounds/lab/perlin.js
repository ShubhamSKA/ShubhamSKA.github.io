// The Perlin noise field background, in development. Loaded after infinity.js,
// by the canvas lab only.

// ---- Perlin noise field ----------------------------------------------------------
// Specks drifting on a current that Perlin's noise makes: smooth random hills
// and hollows over the screen, changing slowly as though a third dimension,
// time, were passing through them. The current goes two ways at once, in a
// share the parameters set. It can go in the direction the noise gives,
// turning as the height turns, so that streams of specks converge into
// strands and part again; or round the noise's hills and hollows, along their
// contours, as fluid circles the eddies of a stream, never piling up. Each
// speck draws a long thread behind it, the path it has taken over the last
// second or so, fading towards its tail, so the current shows as streams of
// silk. A speck has weight: it carries on the way it was going and turns into
// the current gently, so its path bends in smooth curves and never kinks; and
// the noise is kept broad and smooth, and changes slowly, so the threads
// sweep and sway rather than wriggle.
// It all centres on the cursor. A speck that fades starts again near it, at a
// distance picked evenly between nothing and `spread`; spread over rings that
// grow with distance, that thins the specks as 1 / distance, so they crowd
// round the cursor and the current is drawn out of it in streams that thin as
// they go, as the Chladni sand is. And the cursor stirs the current with an
// eddy of its own, strongest a little way out and dying away beyond, as a
// whirlpool's does: it may whirl either way, draw the specks in to it like a
// drain, swallowing them, or send them out like a spring, as the parameters
// say; lit by the cursor as every background's dots are, it is brightest
// there.
// Where the cursor is decides what kind of current it is, as it decides the
// Chladni figure and the attractor's shape: sets of parameters are scattered
// over the screen, drawn mostly from near the ends of their ranges, and the
// point the cursor is at mixes the nearest few, each the more the nearer. So
// one part of the screen may be a broad, slow, even wind; another fast streams
// braiding into strands; another a field of slow eddies. A set says how broad
// the hills are, how many times round the direction turns from the lowest to the
// highest, how much of the current circles them, how rough they are with a
// finer layer of noise over them, how fast the specks go, how fast the noise
// changes, which way the current tends where the ground is level, and how the
// cursor's eddy whirls, draws in or sends out, and how wide it is. Without a
// cursor, all of it wanders slowly over the screen.
// Dots: each speck's head and its thread. At first the specks start where the
// pattern left its dots, and the current carries it away.
const perlinField = {
  trail: 24, // dots a speck's thread has, its head included
  gap: 3, // frames between them
  ease: 0.07, // share of the way a speck turns into the current each frame: less, heavier and smoother
  life: [240, 560], // frames a speck drifts before it starts again elsewhere, least to most
  fade: 40, // frames it takes to fade in, and out
  scale: [0.0008, 0.005], // how fine the noise is, per px, broadest to finest
  turn: [0.25, 1.6], // times round the direction turns over the noise's range
  curl: [0, 1], // share of the current that circles the hills rather than following the direction
  rough: [0, 0.3], // how much of a finer layer of noise is laid over it
  speed: [1, 2.6], // px a frame the specks go
  churn: [0.0004, 0.004], // how fast the noise changes, a frame
  heading: [0, 6.283], // radians: which way the current tends where the ground is level
  swirl: [-1.2, 1.2], // how hard the cursor's eddy whirls, for the specks' speed; its sign, which way round
  pull: [-0.6, 0.5], // how hard it sends specks out, for their speed: below 0, draws them in
  eddy: [80, 300], // px from the cursor to where it is strongest
  spread: 0.5, // how far from the cursor specks start again, at most, share of the screen's diagonal
  chase: 0.15, // how closely the eddy keeps up with the cursor
  figures: 14, // sets of parameters scattered over the screen
  extremes: 0.5, // how far towards the ends of their ranges they are drawn: 1 evenly, less nearer the ends
  nearest: 3, // how many of the nearest are mixed at once
  reach: 0.45, // how far each one carries, share of the distance between them
  follow: 0.05, // how closely the mix keeps up with the cursor
};

// The parameters a set holds, each drawn from the setting of the same name;
// how broad the hills are is drawn and mixed by its logarithm, so that broad
// and fine count alike.
const PERLIN_KEYS = ["scale", "turn", "curl", "rough", "speed", "churn", "heading", "swirl", "pull", "eddy"];

// ---- Noise -----------------------------------------------------------------------
// Perlin's improved noise in three dimensions: at each corner of the unit cube
// round a point, a gradient picked by hashing the corner, and the point's
// height blended between the corners' with a curve smooth to the second
// derivative. Between about -1 and 1, and 0 at every corner.
const PERLIN_PERM = new Uint8Array(512);

function perlinShuffle() {
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = p[i];
    p[i] = p[j];
    p[j] = t;
  }
  for (let i = 0; i < 512; i++) PERLIN_PERM[i] = p[i & 255];
}

function perlinFade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function perlinGrad(hash, x, y, z) {
  const h = hash & 15;
  const u = h < 8 ? x : y;
  const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
  return (h & 1 ? -u : u) + (h & 2 ? -v : v);
}

function perlinNoise(x, y, z) {
  const fx = Math.floor(x);
  const fy = Math.floor(y);
  const fz = Math.floor(z);
  x -= fx;
  y -= fy;
  z -= fz;
  const X = fx & 255;
  const Y = fy & 255;
  const Z = fz & 255;
  const u = perlinFade(x);
  const v = perlinFade(y);
  const w = perlinFade(z);
  const P = PERLIN_PERM;
  const A = P[X] + Y;
  const AA = P[A] + Z;
  const AB = P[A + 1] + Z;
  const B = P[X + 1] + Y;
  const BA = P[B] + Z;
  const BB = P[B + 1] + Z;
  const g0 = perlinGrad(P[AA], x, y, z);
  const g1 = perlinGrad(P[BA], x - 1, y, z);
  const g2 = perlinGrad(P[AB], x, y - 1, z);
  const g3 = perlinGrad(P[BB], x - 1, y - 1, z);
  const g4 = perlinGrad(P[AA + 1], x, y, z - 1);
  const g5 = perlinGrad(P[BA + 1], x - 1, y, z - 1);
  const g6 = perlinGrad(P[AB + 1], x, y - 1, z - 1);
  const g7 = perlinGrad(P[BB + 1], x - 1, y - 1, z - 1);
  const x0 = g0 + u * (g1 - g0);
  const x1 = g2 + u * (g3 - g2);
  const x2 = g4 + u * (g5 - g4);
  const x3 = g6 + u * (g7 - g6);
  const y0 = x0 + v * (x1 - x0);
  const y1 = x2 + v * (x3 - x2);
  return y0 + w * (y1 - y0);
}

// The ground the current runs over: the noise, and a finer layer of it, offset
// so the two do not line up.
function perlinGround(nx, ny, z, rough) {
  let n = perlinNoise(nx, ny, z);
  if (rough > 0) n += rough * 0.5 * perlinNoise(nx * 2.03 + 17.1, ny * 2.03 - 9.4, z * 1.3 + 3.7);
  return n;
}

// ---- Parameters by place ---------------------------------------------------------
let perlinFigures = []; // { x, y, p }
const perlinAt = { x: 0, y: 0 }; // the point the parameters are mixed at, easing after the cursor

function perlinDraw(key) {
  const [lo, hi] = perlinField[key];
  const u = Math.random() * 2 - 1;
  const out = 0.5 + 0.5 * Math.sign(u) * Math.pow(Math.abs(u), Math.max(0.05, perlinField.extremes));
  if (key === "scale") return Math.log(lo) + (Math.log(hi) - Math.log(lo)) * out;
  return lo + (hi - lo) * out;
}

// Spread evenly, each new point the best of a handful of candidates, as the
// Chladni figures are.
function perlinScatter() {
  const w = canvas.width;
  const h = canvas.height;
  perlinFigures = [];
  const count = Math.max(1, Math.round(perlinField.figures));
  for (let i = 0; i < count; i++) {
    let best = null;
    let room = -1;
    for (let c = 0; c < 24; c++) {
      const x = Math.random() * w;
      const y = Math.random() * h;
      let near = Infinity;
      for (const f of perlinFigures) near = Math.min(near, (f.x - x) ** 2 + (f.y - y) ** 2);
      if (near > room) {
        room = near;
        best = { x, y };
      }
    }
    const p = {};
    for (const key of PERLIN_KEYS) p[key] = perlinDraw(key);
    perlinFigures.push({ x: best.x, y: best.y, p });
  }
}

// The nearest few sets, each by how near, with the next nearest's share taken
// off each so that a set leaves the mix just as its share comes to nothing.
function perlinMix(px, py) {
  const w = canvas.width;
  const h = canvas.height;
  const apart = Math.sqrt((w * h) / Math.max(1, perlinFigures.length));
  const reach = 2 * Math.pow(perlinField.reach * apart, 2);
  const near = perlinFigures.map(function (f) {
    return { p: f.p, weight: Math.exp(-((f.x - px) ** 2 + (f.y - py) ** 2) / reach) };
  });
  near.sort(function (a, b) {
    return b.weight - a.weight;
  });
  const count = Math.max(1, Math.min(near.length, Math.round(perlinField.nearest)));
  const floor = near.length > count ? near[count].weight : 0;
  const mixed = {};
  for (const key of PERLIN_KEYS) mixed[key] = 0;
  let total = 0;
  for (let i = 0; i < count; i++) {
    const weight = near[i].weight - floor;
    if (weight <= 0) continue;
    for (const key of PERLIN_KEYS) mixed[key] += weight * near[i].p[key];
    total += weight;
  }
  if (!total) Object.assign(mixed, near[0].p);
  else for (const key of PERLIN_KEYS) mixed[key] /= total;
  mixed.scale = Math.exp(mixed.scale);
  return mixed;
}

function perlinTarget() {
  if (cursorOnPage) return { x: cursorPosition.x, y: cursorPosition.y };
  const t = perlinClock;
  return {
    x: canvas.width * (0.5 + 0.38 * Math.sin(t * 0.0011)),
    y: canvas.height * (0.5 + 0.34 * Math.sin(t * 0.0017 + 1)),
  };
}

// ---- Specks ----------------------------------------------------------------------
let perlinClock = 0;
let perlinTime = 0; // how far through the noise's third dimension, time, it has gone
let perlinCount = 0; // specks
let perlinTrail = 1; // dots each shows
let perlinX = new Float32Array(0);
let perlinY = new Float32Array(0);
let perlinAge = new Float32Array(0);
let perlinLife = new Float32Array(0);
let perlinVX = new Float32Array(0); // how each is going, px a frame
let perlinVY = new Float32Array(0);
let perlinPastX = new Float32Array(0); // where each was, perlinTrail - 1 places a speck, newest first
let perlinPastY = new Float32Array(0);
let perlinLit = new Float32Array(0);
const perlinCentre = { x: 0, y: 0 }; // the middle of the cursor's eddy, following it closely

function perlinBorn(s, x, y) {
  perlinX[s] = x;
  perlinY[s] = y;
  perlinAge[s] = 0;
  perlinVX[s] = 0;
  perlinVY[s] = 0;
  const life = perlinField.life;
  perlinLife[s] = life[0] + Math.random() * (life[1] - life[0]);
  const past = perlinTrail - 1;
  for (let k = 0; k < past; k++) {
    perlinPastX[s * past + k] = x;
    perlinPastY[s * past + k] = y;
  }
}

// Somewhere for a speck to start again: round the cursor's eddy, at a
// distance picked evenly between nothing and `spread`, on the screen if a few
// tries find it.
function perlinNear(w, h) {
  const most = perlinField.spread * Math.hypot(w, h);
  for (let tries = 0; tries < 6; tries++) {
    const r = Math.random() * most;
    const a = Math.random() * Math.PI * 2;
    const x = perlinCentre.x + Math.cos(a) * r;
    const y = perlinCentre.y + Math.sin(a) * r;
    if (x >= 0 && y >= 0 && x <= w && y <= h) return { x, y };
  }
  return { x: Math.random() * w, y: Math.random() * h };
}

function startPerlin() {
  const n = whiteElements.length;
  perlinShuffle();
  perlinScatter();
  perlinClock = Math.floor(Math.random() * 10000);
  perlinTime = Math.random() * 100;
  const target = perlinTarget();
  perlinAt.x = target.x;
  perlinAt.y = target.y;
  perlinCentre.x = target.x;
  perlinCentre.y = target.y;
  perlinTrail = Math.max(1, Math.round(perlinField.trail));
  perlinCount = Math.floor(n / perlinTrail);
  const past = perlinTrail - 1;
  perlinX = new Float32Array(perlinCount);
  perlinY = new Float32Array(perlinCount);
  perlinAge = new Float32Array(perlinCount);
  perlinLife = new Float32Array(perlinCount);
  perlinVX = new Float32Array(perlinCount);
  perlinVY = new Float32Array(perlinCount);
  perlinPastX = new Float32Array(perlinCount * past);
  perlinPastY = new Float32Array(perlinCount * past);
  perlinLit = new Float32Array(n);
  // Each speck starts where one of the pattern's dots is, partway through its life.
  for (let s = 0; s < perlinCount; s++) {
    const e = whiteElements[s * perlinTrail];
    perlinBorn(s, e.x, e.y);
    perlinAge[s] = Math.random() * perlinLife[s] * 0.5;
  }
}

function stepPerlin() {
  const n = whiteElements.length;
  const w = canvas.width;
  const h = canvas.height;
  if (perlinFigures.length !== Math.max(1, Math.round(perlinField.figures))) perlinScatter();
  perlinClock++;

  // The current where the point has got to.
  const target = perlinTarget();
  perlinAt.x += (target.x - perlinAt.x) * perlinField.follow;
  perlinAt.y += (target.y - perlinAt.y) * perlinField.follow;
  const p = perlinMix(perlinAt.x, perlinAt.y);
  perlinTime += p.churn;
  const z = perlinTime;
  const scale = p.scale;
  const curl = Math.max(0, Math.min(1, p.curl));
  const across = 1 - curl;
  const turn = Math.PI * 2 * p.turn;
  const rough = Math.max(0, p.rough);
  const speed = p.speed;
  const heading = p.heading;
  perlinCentre.x += (target.x - perlinCentre.x) * perlinField.chase;
  perlinCentre.y += (target.y - perlinCentre.y) * perlinField.chase;
  const centreX = perlinCentre.x;
  const centreY = perlinCentre.y;
  const eddy = Math.max(1, p.eddy);
  const swirl = p.swirl;
  const pull = p.pull;
  const e = 0.02; // in the noise's own units, for its slope
  const gap = Math.max(1, Math.round(perlinField.gap));
  const shift = perlinClock % gap === 0;
  const past = perlinTrail - 1;
  const fade = Math.max(1, perlinField.fade);
  const ease = Math.max(0.001, Math.min(1, perlinField.ease));

  let next = 0;
  for (let s = 0; s < perlinCount; s++) {
    let x = perlinX[s];
    let y = perlinY[s];
    const nx = x * scale;
    const ny = y * scale;
    // Along the direction the ground gives, and round its hills.
    let vx = 0;
    let vy = 0;
    if (across > 0) {
      const a = heading + turn * perlinGround(nx, ny, z, rough);
      vx += across * Math.cos(a);
      vy += across * Math.sin(a);
    }
    if (curl > 0) {
      const dx = (perlinGround(nx + e, ny, z, rough) - perlinGround(nx - e, ny, z, rough)) / (2 * e);
      const dy = (perlinGround(nx, ny + e, z, rough) - perlinGround(nx, ny - e, z, rough)) / (2 * e);
      let cx = dy / 1.5;
      let cy = -dx / 1.5;
      const m = Math.hypot(cx, cy);
      if (m > 1.6) {
        cx *= 1.6 / m;
        cy *= 1.6 / m;
      }
      vx += curl * cx;
      vy += curl * cy;
    }
    // The cursor's eddy, round it and out from it or in to it: strongest a
    // little way out and dying away beyond, as a whirlpool's is, going as
    // (1 - e^(-s^2)) / s for s the distance in its width, scaled to peak at 1.
    const ox = x - centreX;
    const oy = y - centreY;
    const r = Math.hypot(ox, oy);
    if (r > 0.5) {
      const s2 = r / eddy;
      const strength = (1 - Math.exp(-s2 * s2)) / (s2 * 0.638) / r;
      vx += strength * (pull * ox - swirl * oy);
      vy += strength * (pull * oy + swirl * ox);
    }
    // Where it was, every few frames.
    if (shift && past > 0) {
      const base = s * past;
      for (let k = past - 1; k > 0; k--) {
        perlinPastX[base + k] = perlinPastX[base + k - 1];
        perlinPastY[base + k] = perlinPastY[base + k - 1];
      }
      perlinPastX[base] = x;
      perlinPastY[base] = y;
    }
    // It has weight: it turns into the current gently.
    perlinVX[s] += (vx * speed - perlinVX[s]) * ease;
    perlinVY[s] += (vy * speed - perlinVY[s]) * ease;
    x += perlinVX[s];
    y += perlinVY[s];
    let age = perlinAge[s] + 1;
    // Faded, gone off the screen, or swallowed by the eddy drawing it in:
    // started again near the cursor.
    if (age >= perlinLife[s] || x < -20 || y < -20 || x > w + 20 || y > h + 20 || (pull < 0 && r < 8)) {
      const near = perlinNear(w, h);
      perlinBorn(s, near.x, near.y);
      x = perlinX[s];
      y = perlinY[s];
      age = 0;
    }
    perlinX[s] = x;
    perlinY[s] = y;
    perlinAge[s] = age;

    // Its head, then its thread fading behind it; faded in and out at the
    // ends of its life.
    const lit = Math.min(1, age / fade, (perlinLife[s] - age) / fade);
    let dot = whiteElements[next];
    dot.x = x;
    dot.y = y;
    perlinLit[next++] = lit;
    for (let k = 0; k < past; k++) {
      dot = whiteElements[next];
      dot.x = perlinPastX[s * past + k];
      dot.y = perlinPastY[s * past + k];
      perlinLit[next++] = lit * (1 - (k + 1) / (past + 1));
    }
  }
  for (; next < n; next++) {
    const dot = whiteElements[next];
    dot.x = -100;
    dot.y = -100;
    perlinLit[next] = 0;
  }
}

// Each speck's own light, dimmed with its distance from the cursor as every
// background's dots are.
function perlinLight(x, y, i) {
  const lit = perlinLit[i] || 0;
  if (!cursorOnPage) return lit;
  const d = Math.hypot(x - cursorPosition.x, y - cursorPosition.y) || 1;
  return lit * Math.min(1, Math.max(cursorGlow.floor, cursorGlow.full / d));
}

registerBackground("perlin", {
  start: startPerlin,
  step: stepPerlin,
  light: perlinLight,
  settings: perlinField,
  lab: true,
});
