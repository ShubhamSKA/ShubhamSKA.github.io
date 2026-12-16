// The strange attractor background, in development. Loaded after infinity.js,
// by the canvas lab only.

// ---- Strange attractor -----------------------------------------------------------
// One of six chaotic flows in three dimensions: Lorenz's, Rössler's, Aizawa's,
// Thomas's, Halvorsen's and Dadras's. Every dot is a point carried along by the
// flow. Wherever they start, the flow draws them onto its attractor, a shape
// they wind round for ever without once repeating, and since any two that
// start close soon part, they spread out over all of it, as thick in each part
// as one point's path would be in the long run. So they start out spaced along
// one long path already on it, and keep moving, each one tracing the shape.
// Where the cursor is decides the flow's parameters, smoothly, as it decides
// the Chladni figure: every point of the screen has a shape of its own, a
// little different from its neighbours' and nothing like those far off. Sets
// of parameters are scattered over the screen at evenly spread points, and the
// point the cursor is at mixes the nearest few, each the more the nearer. The
// sets are drawn at random each time from wide ranges, which take each flow
// through all its moods, and mostly from near their ends, so that
// neighbouring sets are far apart and the shape changes a great deal from one
// part of the screen to the next: Lorenz's butterfly from two plump wings to a
// tall tangle, and at its highest settings to a single knotted loop; Rössler's
// band from one plain loop, doubling and doubling, into chaos; Thomas's knot
// unravelling into a labyrinth. Every set in the ranges was found, by following
// the flow, never to die away to a standstill or run off to infinity, and a mix
// of sets lies between them, so it stays within them too. In places the flow
// settles on a long closed loop rather than chaos, and the dots draw in onto
// it, one bright looping path, until the cursor moves on and it breaks up
// again. However fast the flow runs for its size, which changes as much as
// the shape does, the dots go round at the same pace. The shape is centred on
// the cursor and glides after it wherever it goes, so the cursor is always its
// middle: between the butterfly's wings, in the hole of Rössler's band, at the
// heart of Aizawa's sphere; lit by the cursor as every background's dots are,
// it is brightest there and dims outwards. It keeps the same size as it grows
// and shrinks in the flow's own measure, and turns slowly about its upright,
// tipping gently towards and away, nearer dots brighter. Without a cursor, it
// wanders slowly over the screen, and the point that mixes the parameters
// with it. After a while the dots fly over to another flow, picked at random,
// with parameters of its own scattered afresh.
// Dots: all of them points of the flow.
const attractor = {
  flow: 0, // which flow: 0 picks at random; 1 Lorenz, 2 Rossler, 3 Aizawa, 4 Thomas, 5 Halvorsen, 6 Dadras
  size: 0.34, // how far out it reaches from the cursor, share of the shorter side
  chase: 0.08, // how closely its middle keeps up with the cursor
  pace: 0.03, // share of its radius a dot goes a frame, on average
  figures: 14, // sets of parameters scattered over the screen
  extremes: 0.5, // how far towards the ends of their ranges they are drawn: 1 evenly, less nearer the ends
  nearest: 3, // how many of the nearest are mixed at once
  reach: 0.45, // how far each one carries, share of the distance between them
  follow: 0.04, // how closely the mix keeps up with the cursor
  refit: 0.03, // how quickly the view keeps up with the shape's size and middle
  spin: 0.0025, // radians a frame it turns about its upright
  tip: 0.35, // radians it tips towards and away, at most
  depth: 3, // how far off the eye is, in the shape's own radius: less, deeper perspective
  near: [0.3, 1], // how bright a dot is, furthest to nearest
  space: 6, // steps of the flow between one dot and the next along the path they start on
  stay: 2400, // frames before the dots go over to another flow
  morph: 90, // frames they take to fly over
};

// Each flow: the rate of change at a point for parameters p, the step it is
// followed by, a point to set off from, and the range each parameter is drawn
// from. In these ranges the flow neither came to a standstill nor ran off,
// for sets drawn at random and at every corner; past their ends, it did one
// or the other. Aizawa's b and c are left as they are: they brought it to a
// standstill wherever they went.
const ATTRACTOR_FLOWS = [
  {
    name: "Lorenz",
    dt: 0.006,
    from: [0.1, 0, 20],
    ranges: { s: [8, 20], r: [35, 220], b: [0.5, 3.5] },
    rate(x, y, z, p, d) {
      d[0] = p.s * (y - x);
      d[1] = x * (p.r - z) - y;
      d[2] = x * y - p.b * z;
    },
  },
  {
    name: "Rossler",
    dt: 0.03,
    from: [1, 1, 1],
    fit: 0.8, // drawn smaller: its spikes reach well past the rest
    ranges: { a: [0.12, 0.32], b: [0.1, 0.6], c: [2.5, 18] },
    rate(x, y, z, p, d) {
      d[0] = -y - z;
      d[1] = x + p.a * y;
      d[2] = p.b + z * (x - p.c);
    },
  },
  {
    name: "Aizawa",
    dt: 0.012,
    from: [0.1, 0, 0],
    ranges: { a: [0.75, 0.95], b: [0.7, 0.7], c: [0.6, 0.6], d: [3, 6], e: [0.2, 0.45], f: [0.08, 0.2] },
    rate(x, y, z, p, d) {
      d[0] = (z - p.b) * x - p.d * y;
      d[1] = p.d * x + (z - p.b) * y;
      d[2] = p.c + p.a * z - (z * z * z) / 3 - (x * x + y * y) * (1 + p.e * z) + p.f * z * x * x * x;
    },
  },
  {
    name: "Thomas",
    dt: 0.08,
    from: [0.1, 0, 0],
    ranges: { b: [0.03, 0.3] },
    rate(x, y, z, p, d) {
      d[0] = Math.sin(y) - p.b * x;
      d[1] = Math.sin(z) - p.b * y;
      d[2] = Math.sin(x) - p.b * z;
    },
  },
  {
    name: "Halvorsen",
    dt: 0.008,
    from: [-1.48, -1.51, 2.04],
    ranges: { a: [1.3, 3] },
    rate(x, y, z, p, d) {
      d[0] = -p.a * x - 4 * y - 4 * z - y * y;
      d[1] = -p.a * y - 4 * z - 4 * x - z * z;
      d[2] = -p.a * z - 4 * x - 4 * y - x * x;
    },
  },
  {
    name: "Dadras",
    dt: 0.006,
    from: [1.1, 2.1, -2],
    ranges: { a: [2, 4], b: [2, 4], c: [1.5, 3], d: [1, 3], e: [5, 13] },
    rate(x, y, z, p, d) {
      d[0] = y - p.a * x + p.b * y * z;
      d[1] = p.c * y - x * z + z;
      d[2] = p.d * x * y - p.e * z;
    },
  },
];

let attractorFlow = ATTRACTOR_FLOWS[0];
let attractorTime = 0; // frames on this flow
let attractorClock = 0; // frames in all, for the wandering point
let attractorFigures = []; // { x, y, p }: sets of parameters scattered over the screen
let attractorParams = {}; // the mix at the point, this frame
const attractorAt = { x: 0, y: 0 }; // the point the parameters are mixed at, easing after the cursor
const attractorCentre = { x: 0, y: 0 }; // where the shape's middle is drawn, following the cursor more closely
let attractorX = new Float64Array(0); // each dot's point
let attractorY = new Float64Array(0);
let attractorZ = new Float64Array(0);
let attractorMid = [0, 0, 0]; // the middle of its shape, as the view has it
let attractorRadius = 1; // how far out the shape reaches, as the view has it
let attractorFromX = new Float32Array(0); // where each dot was on screen as this flow began
let attractorFromY = new Float32Array(0);
let attractorLit = new Float32Array(0);
let attractorTurn = 0; // how far it has turned about its upright
let attractorSpeed = 1; // how much faster than its own step the flow is run, to keep the pace
const ATTRACTOR_PIECE = 2.5; // longest step taken at once, in the flow's own steps
// The dots counted by how far they are from the middle, in sixteenths of the
// view's radius, out to five radii, to find how far out the shape reaches.
const ATTRACTOR_BIN_SPLIT = 16;
const ATTRACTOR_BINS = 5 * ATTRACTOR_BIN_SPLIT;
const attractorBins = new Int32Array(ATTRACTOR_BINS);
const attractorRate = [0, 0, 0];

// One step of the flow from (x, y, z), by Runge and Kutta's fourth order,
// written into out.
function attractorStep(flow, p, x, y, z, h, out) {
  const d = attractorRate;
  flow.rate(x, y, z, p, d);
  const k1x = d[0];
  const k1y = d[1];
  const k1z = d[2];
  flow.rate(x + (h / 2) * k1x, y + (h / 2) * k1y, z + (h / 2) * k1z, p, d);
  const k2x = d[0];
  const k2y = d[1];
  const k2z = d[2];
  flow.rate(x + (h / 2) * k2x, y + (h / 2) * k2y, z + (h / 2) * k2z, p, d);
  const k3x = d[0];
  const k3y = d[1];
  const k3z = d[2];
  flow.rate(x + h * k3x, y + h * k3y, z + h * k3z, p, d);
  out[0] = x + (h / 6) * (k1x + 2 * k2x + 2 * k3x + d[0]);
  out[1] = y + (h / 6) * (k1y + 2 * k2y + 2 * k3y + d[1]);
  out[2] = z + (h / 6) * (k1z + 2 * k2z + 2 * k3z + d[2]);
}

// ---- Parameters by place ---------------------------------------------------------
// Spread evenly, as the Chladni figures are: each new point the best of a
// handful of candidates, the one furthest from any already placed; each with
// a set of parameters drawn from the flow's ranges.
function attractorScatter(flow) {
  const w = canvas.width;
  const h = canvas.height;
  const keys = Object.keys(flow.ranges);
  attractorFigures = [];
  const count = Math.max(1, Math.round(attractor.figures));
  for (let i = 0; i < count; i++) {
    let best = null;
    let room = -1;
    for (let c = 0; c < 24; c++) {
      const x = Math.random() * w;
      const y = Math.random() * h;
      let near = Infinity;
      for (const f of attractorFigures) near = Math.min(near, (f.x - x) ** 2 + (f.y - y) ** 2);
      if (near > room) {
        room = near;
        best = { x, y };
      }
    }
    // Each parameter drawn towards the ends of its range: a number from -1 to
    // 1, raised to a power below 1, keeps its sign and moves out from 0.
    const p = {};
    for (const k of keys) {
      const [lo, hi] = flow.ranges[k];
      const u = Math.random() * 2 - 1;
      const out = Math.sign(u) * Math.pow(Math.abs(u), Math.max(0.05, attractor.extremes));
      p[k] = lo + (hi - lo) * (0.5 + 0.5 * out);
    }
    attractorFigures.push({ x: best.x, y: best.y, p });
  }
}

// The parameters at a point of the screen: the nearest few sets, each by how
// near it is, falling off smoothly with distance, with the next nearest's
// share taken off each, so that a set stops being among them just as its
// share comes to nothing.
function attractorMix(px, py) {
  const w = canvas.width;
  const h = canvas.height;
  const figures = attractorFigures;
  const apart = Math.sqrt((w * h) / Math.max(1, figures.length));
  const reach = 2 * Math.pow(attractor.reach * apart, 2);
  const near = figures.map(function (f) {
    return { p: f.p, weight: Math.exp(-((f.x - px) ** 2 + (f.y - py) ** 2) / reach) };
  });
  near.sort(function (a, b) {
    return b.weight - a.weight;
  });
  const count = Math.max(1, Math.min(near.length, Math.round(attractor.nearest)));
  const floor = near.length > count ? near[count].weight : 0;
  const keys = Object.keys(near[0].p);
  const mixed = {};
  for (const k of keys) mixed[k] = 0;
  let total = 0;
  for (let i = 0; i < count; i++) {
    const weight = near[i].weight - floor;
    if (weight <= 0) continue;
    for (const k of keys) mixed[k] += weight * near[i].p[k];
    total += weight;
  }
  if (!total) return Object.assign({}, near[0].p);
  for (const k of keys) mixed[k] /= total;
  return mixed;
}

// The point the parameters are mixed at: the cursor, or without one, a point
// wandering slowly over the screen.
function attractorTarget() {
  if (cursorOnPage) return { x: cursorPosition.x, y: cursorPosition.y };
  const t = attractorClock;
  return {
    x: canvas.width * (0.5 + 0.38 * Math.sin(t * 0.0011)),
    y: canvas.height * (0.5 + 0.34 * Math.sin(t * 0.0017 + 1)),
  };
}

// ---- Running it ----------------------------------------------------------------
// The dots spaced along one long path, once it has settled onto the attractor
// for the parameters where the point is; the middle of the shape they make;
// and how far out it reaches, leaving out the furthest few.
function attractorBegin(flow) {
  const n = whiteElements.length;
  attractorFlow = flow;
  attractorScatter(flow);
  const target = attractorTarget();
  attractorAt.x = target.x;
  attractorAt.y = target.y;
  const params = attractorMix(attractorAt.x, attractorAt.y);
  attractorParams = params;
  const p = [flow.from[0], flow.from[1], flow.from[2]];
  for (let s = 0; s < 3000; s++) attractorStep(flow, params, p[0], p[1], p[2], flow.dt, p);
  const space = Math.max(1, Math.round(attractor.space));
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (let i = 0; i < n; i++) {
    for (let s = 0; s < space; s++) attractorStep(flow, params, p[0], p[1], p[2], flow.dt, p);
    attractorX[i] = p[0];
    attractorY[i] = p[1];
    attractorZ[i] = p[2];
    sx += p[0];
    sy += p[1];
    sz += p[2];
  }
  attractorMid = [sx / n, sy / n, sz / n];
  const far = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    far[i] = Math.hypot(attractorX[i] - attractorMid[0], attractorY[i] - attractorMid[1], attractorZ[i] - attractorMid[2]);
  }
  far.sort();
  attractorRadius = Math.max(1e-6, far[Math.floor(n * 0.98)]);
  // The dots fly over from wherever they are.
  for (let i = 0; i < n; i++) {
    attractorFromX[i] = whiteElements[i].x;
    attractorFromY[i] = whiteElements[i].y;
  }
  attractorTime = 0;
  attractorSpeed = 1;
}

function attractorPick() {
  const fixed = Math.round(attractor.flow);
  if (fixed >= 1 && fixed <= ATTRACTOR_FLOWS.length) return ATTRACTOR_FLOWS[fixed - 1];
  const others = ATTRACTOR_FLOWS.filter((flow) => flow !== attractorFlow);
  return others[Math.floor(Math.random() * others.length)];
}

function startAttractor() {
  const n = whiteElements.length;
  attractorX = new Float64Array(n);
  attractorY = new Float64Array(n);
  attractorZ = new Float64Array(n);
  attractorFromX = new Float32Array(n);
  attractorFromY = new Float32Array(n);
  attractorLit = new Float32Array(n);
  attractorTurn = Math.random() * Math.PI * 2;
  attractorClock = Math.floor(Math.random() * 10000);
  const target = attractorTarget();
  attractorCentre.x = target.x;
  attractorCentre.y = target.y;
  attractorBegin(attractorPick());
}

function stepAttractor() {
  const n = whiteElements.length;
  const w = canvas.width;
  const h = canvas.height;
  attractorTime++;
  attractorClock++;
  if (attractorTime > attractor.stay) attractorBegin(attractorPick());
  if (attractorFigures.length !== Math.max(1, Math.round(attractor.figures))) attractorScatter(attractorFlow);
  const flow = attractorFlow;

  // The parameters where the point has got to.
  const target = attractorTarget();
  attractorAt.x += (target.x - attractorAt.x) * attractor.follow;
  attractorAt.y += (target.y - attractorAt.y) * attractor.follow;
  const params = attractorMix(attractorAt.x, attractorAt.y);
  attractorParams = params;
  attractorCentre.x += (target.x - attractorCentre.x) * attractor.chase;
  attractorCentre.y += (target.y - attractorCentre.y) * attractor.chase;
  const centreX = attractorCentre.x;
  const centreY = attractorCentre.y;

  // Turned by itself about its upright, tipping gently.
  attractorTurn += attractor.spin;
  const yaw = attractorTurn;
  const pitch = attractor.tip * Math.sin(attractorTurn * 0.7);
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);

  // Each dot carried along the flow, run faster or slower than its own step
  // to keep the pace, in pieces no longer than ATTRACTOR_PIECE of its steps.
  const steps = Math.max(1, Math.ceil(attractorSpeed / ATTRACTOR_PIECE));
  const dt = attractor.pace > 0 ? (flow.dt * attractorSpeed) / steps : 0;
  let moved = 0;
  const p = [0, 0, 0];
  const mid = attractorMid;
  const radius = attractorRadius;
  const scale = (attractor.size * (flow.fit || 1) * Math.min(w, h)) / radius;
  const eye = Math.max(1.2, attractor.depth);
  const near = attractor.near;
  const k = Math.min(1, attractorTime / Math.max(1, attractor.morph));
  const flown = k * k * (3 - 2 * k);
  let sumX = 0;
  let sumY = 0;
  let sumZ = 0;
  const bins = attractorBins;
  bins.fill(0);
  for (let i = 0; i < n; i++) {
    p[0] = attractorX[i];
    p[1] = attractorY[i];
    p[2] = attractorZ[i];
    if (dt > 0) for (let s = 0; s < steps; s++) attractorStep(flow, params, p[0], p[1], p[2], dt, p);
    // A point thrown far off by the step is set back on the path of another.
    if (!isFinite(p[0] + p[1] + p[2]) || Math.abs(p[0] - mid[0]) + Math.abs(p[1] - mid[1]) + Math.abs(p[2] - mid[2]) > radius * 20) {
      const j = Math.floor(Math.random() * n);
      p[0] = attractorX[j];
      p[1] = attractorY[j];
      p[2] = attractorZ[j];
    } else {
      moved += Math.hypot(p[0] - attractorX[i], p[1] - attractorY[i], p[2] - attractorZ[i]);
    }
    attractorX[i] = p[0];
    attractorY[i] = p[1];
    attractorZ[i] = p[2];
    const x = p[0] - mid[0];
    const y = p[1] - mid[1];
    const z = p[2] - mid[2];
    sumX += p[0];
    sumY += p[1];
    sumZ += p[2];
    const out = Math.sqrt(x * x + y * y + z * z) / radius;
    bins[Math.min(ATTRACTOR_BINS - 1, Math.floor(out * ATTRACTOR_BIN_SPLIT))]++;
    // Turned about its upright, then tipped; seen from in front.
    const rx = x * cy - y * sy;
    const ry = x * sy + y * cy;
    const away = ry * cp - z * sp;
    const up = ry * sp + z * cp;
    const seen = eye / (eye + away / radius);
    let screenX = centreX + rx * scale * seen;
    let screenY = centreY - up * scale * seen;
    if (flown < 1) {
      screenX = attractorFromX[i] + (screenX - attractorFromX[i]) * flown;
      screenY = attractorFromY[i] + (screenY - attractorFromY[i]) * flown;
    }
    const e = whiteElements[i];
    e.x = screenX;
    e.y = screenY;
    const nearness = Math.max(0, Math.min(1, 0.5 - away / radius / 2));
    attractorLit[i] = near[0] + (near[1] - near[0]) * nearness;
  }

  // The view following the shape's middle and size as the parameters change
  // them, and its form with them: how far out all but the furthest few dots
  // are, read off a count of them by distance from the middle.
  const refit = attractor.refit;
  for (let a = 0; a < 3; a++) attractorMid[a] += ([sumX, sumY, sumZ][a] / n - mid[a]) * refit;
  let counted = 0;
  let b = 0;
  while (b < ATTRACTOR_BINS - 1 && counted + bins[b] < n * 0.98) counted += bins[b++];
  const reach = ((b + 1) / ATTRACTOR_BIN_SPLIT) * radius;
  attractorRadius = Math.max(1e-6, radius + (reach - radius) * refit);

  // How far the dots went this frame for the shape's size, against the pace
  // wanted: the flow run a little faster or slower for the next.
  const went = moved / n / radius;
  if (attractor.pace > 0 && went > 0) {
    const nudge = Math.pow(attractor.pace / went, 0.2);
    attractorSpeed = Math.max(0.1, Math.min(5, attractorSpeed * Math.max(0.9, Math.min(1.1, nudge))));
  }
}

// Nearer dots brighter, all dimmed with their distance from the cursor as every
// background's dots are.
function attractorLight(x, y, i) {
  const lit = attractorLit[i] || 0;
  if (!cursorOnPage) return lit;
  const d = Math.hypot(x - cursorPosition.x, y - cursorPosition.y) || 1;
  return lit * Math.min(1, Math.max(cursorGlow.floor, cursorGlow.full / d));
}

registerBackground("attractor", {
  start: startAttractor,
  step: stepAttractor,
  light: attractorLight,
  settings: attractor,
  lab: true,
});
