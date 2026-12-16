// ARCHIVED: not loaded by the site, only by the dev page (/dev/). Kept to look
// at and work on later. Loaded after infinity.js and motion.js.

// ---- Fireflies -----------------------------------------------------------------
// A summer night's fireflies, each flashing to its own rhythm and dark between
// flashes, falling into step with each other as some kinds really do. Each one
// keeps time with a clock, a phase going round once a flash, at its own natural
// pace, a little quicker or slower than the rest; and it sees the flashes of
// the fireflies near it, and nudges its clock towards theirs, the more the
// further out of step it is: Kuramoto's model of coupled oscillators, each one
// coupled only to its neighbours. At first they twinkle at random. Then
// neighbours come into step and patches form, flashing together; the patches
// grow, meet and merge, waves of flashing run across the dark where one patch
// leads another, and in the end all of them flash as one. They wander slowly
// about, which mixes them.
// The cursor carries a lantern, flashing at its own steady pace, and the
// fireflies near it fall into step with it, so it can lead a patch, or the
// whole field; flick it, and those near it are startled out of step. Without a
// cursor there is no lantern; on a phone a shake startles all of them.
// Dots: the lantern's first, the rest fireflies. A firefly between flashes is
// out of sight, as it is in the dark.
const fireflies = {
  period: [62, 86], // frames between a firefly's flashes, quickest to slowest
  couple: 0.02, // how hard each pulls its clock towards its neighbours'
  reach: 70, // px within which fireflies see each other's flashes
  flash: 0.1, // share of its cycle a flash lasts
  drift: 0.3, // px a frame they wander at, at most
  lantern: 0.08, // how hard the lantern pulls the clocks of fireflies near it
  lanternReach: 180, // px round the cursor its light carries
  lanternPeriod: 72, // frames between its flashes
  lanternDots: 30, // dots that make it
  startle: 30, // px a frame of the cursor that startles fireflies near it
  gather: 90, // frames the pattern's dots take to scatter into the dark
};

const FIREFLY_TURN = Math.PI * 2;

let fireflyTime = 0;
let fireflyLanternPhase = 0;
let fireflyShakes = 0;
let fireflyCursorX = 0;
let fireflyCursorY = 0;
let fireflyLanternCount = 0;
let fireflyX = new Float32Array(0);
let fireflyY = new Float32Array(0);
let fireflyVX = new Float32Array(0);
let fireflyVY = new Float32Array(0);
let fireflyPhase = new Float32Array(0);
let fireflyPace = new Float32Array(0); // radians a frame its clock runs at by itself
let fireflyFromX = new Float32Array(0); // where the pattern left each dot
let fireflyFromY = new Float32Array(0);
let fireflyLit = new Float32Array(0);
// For seeing neighbours: by cells as wide as the reach, the sums of the sines
// and cosines of the clocks in each, and how many; then the same summed over
// each cell's block of nine.
let fireflyCols = 0;
let fireflyRows = 0;
let fireflySin = new Float32Array(0);
let fireflyCos = new Float32Array(0);
let fireflyCount = new Float32Array(0);
let fireflyNearSin = new Float32Array(0);
let fireflyNearCos = new Float32Array(0);
let fireflyNearCount = new Float32Array(0);
let fireflyCell = new Int32Array(0);

// How bright a firefly is at a point of its cycle: a flash, rising and falling,
// at the start of each, and dark the rest of the way round.
function fireflyBrightness(phase) {
  const u = phase / FIREFLY_TURN;
  const flash = Math.max(0.01, fireflies.flash);
  if (u >= flash) return 0;
  const s = Math.sin((Math.PI * u) / flash);
  return s * s;
}

function startFireflies() {
  const n = whiteElements.length;
  const w = canvas.width;
  const h = canvas.height;
  fireflyTime = 0;
  fireflyLanternPhase = 0;
  fireflyShakes = phone.shakes;
  fireflyCursorX = cursorPosition.x;
  fireflyCursorY = cursorPosition.y;
  fireflyLanternCount = Math.max(0, Math.min(n, Math.round(fireflies.lanternDots)));
  fireflyX = new Float32Array(n);
  fireflyY = new Float32Array(n);
  fireflyVX = new Float32Array(n);
  fireflyVY = new Float32Array(n);
  fireflyPhase = new Float32Array(n);
  fireflyPace = new Float32Array(n);
  fireflyFromX = new Float32Array(n);
  fireflyFromY = new Float32Array(n);
  fireflyLit = new Float32Array(n);
  fireflyCell = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    fireflyFromX[i] = whiteElements[i].x;
    fireflyFromY[i] = whiteElements[i].y;
    fireflyX[i] = Math.random() * w;
    fireflyY[i] = Math.random() * h;
    fireflyPhase[i] = Math.random() * FIREFLY_TURN;
    const period = fireflies.period[0] + Math.random() * (fireflies.period[1] - fireflies.period[0]);
    fireflyPace[i] = FIREFLY_TURN / Math.max(2, period);
  }
}

// Each cell's clocks summed, then each cell's block of nine.
function fireflyNeighbours(first, n, w, h) {
  const reach = Math.max(10, fireflies.reach);
  const cols = Math.max(1, Math.ceil(w / reach));
  const rows = Math.max(1, Math.ceil(h / reach));
  if (cols * rows !== fireflySin.length) {
    fireflySin = new Float32Array(cols * rows);
    fireflyCos = new Float32Array(cols * rows);
    fireflyCount = new Float32Array(cols * rows);
    fireflyNearSin = new Float32Array(cols * rows);
    fireflyNearCos = new Float32Array(cols * rows);
    fireflyNearCount = new Float32Array(cols * rows);
  }
  fireflyCols = cols;
  fireflyRows = rows;
  fireflySin.fill(0);
  fireflyCos.fill(0);
  fireflyCount.fill(0);
  for (let i = first; i < n; i++) {
    const cx = Math.min(cols - 1, Math.max(0, Math.floor(fireflyX[i] / reach)));
    const cy = Math.min(rows - 1, Math.max(0, Math.floor(fireflyY[i] / reach)));
    const c = cy * cols + cx;
    fireflyCell[i] = c;
    fireflySin[c] += Math.sin(fireflyPhase[i]);
    fireflyCos[c] += Math.cos(fireflyPhase[i]);
    fireflyCount[c]++;
  }
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      let s = 0;
      let co = 0;
      let k = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const y = cy + dy;
        if (y < 0 || y >= rows) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const x = cx + dx;
          if (x < 0 || x >= cols) continue;
          const c = y * cols + x;
          s += fireflySin[c];
          co += fireflyCos[c];
          k += fireflyCount[c];
        }
      }
      const c = cy * cols + cx;
      fireflyNearSin[c] = s;
      fireflyNearCos[c] = co;
      fireflyNearCount[c] = k;
    }
  }
}

function stepFireflies() {
  const n = whiteElements.length;
  const w = canvas.width;
  const h = canvas.height;
  fireflyTime++;
  const lanternDots = Math.min(fireflyLanternCount, n);

  // The cursor's flick, and a phone's shake: those near, or all, startled.
  const moved = Math.hypot(cursorPosition.x - fireflyCursorX, cursorPosition.y - fireflyCursorY);
  fireflyCursorX = cursorPosition.x;
  fireflyCursorY = cursorPosition.y;
  const flicked = cursorOnPage && moved > fireflies.startle;
  let shaken = false;
  if (phone.shakes !== fireflyShakes) {
    fireflyShakes = phone.shakes;
    shaken = true;
  }

  // Each clock runs at its own pace, nudged towards its neighbours': by the
  // sine of how far out of step each one is, summed, the firefly's own left out.
  fireflyNeighbours(lanternDots, n, w, h);
  const couple = fireflies.couple;
  fireflyLanternPhase = (fireflyLanternPhase + FIREFLY_TURN / Math.max(2, fireflies.lanternPeriod)) % FIREFLY_TURN;
  const lanternOn = cursorOnPage && lanternDots >= 0;
  const lanternReach = Math.max(1, fireflies.lanternReach);
  const lanternPull = fireflies.lantern;
  const drift = fireflies.drift;
  const gathering = fireflyTime < fireflies.gather;
  const g0 = Math.min(1, fireflyTime / Math.max(1, fireflies.gather));
  const gathered = g0 * g0 * (3 - 2 * g0);
  for (let i = lanternDots; i < n; i++) {
    const c = fireflyCell[i];
    let phase = fireflyPhase[i];
    const s = Math.sin(phase);
    const co = Math.cos(phase);
    const others = fireflyNearCount[c] - 1;
    let pull = 0;
    if (others > 0) {
      const sumSin = fireflyNearSin[c] - s;
      const sumCos = fireflyNearCos[c] - co;
      pull = (couple * (sumSin * co - sumCos * s)) / others;
    }
    let x = fireflyX[i];
    let y = fireflyY[i];
    if (lanternOn) {
      const d = Math.hypot(x - cursorPosition.x, y - cursorPosition.y);
      if (d < lanternReach) {
        const near = 1 - d / lanternReach;
        pull += lanternPull * near * Math.sin(fireflyLanternPhase - phase);
        if (flicked && d < lanternReach * 0.6) phase += (Math.random() - 0.5) * Math.PI * 1.5 * near;
      }
    }
    if (shaken) phase += (Math.random() - 0.5) * Math.PI * 2;
    phase += fireflyPace[i] + pull;
    phase %= FIREFLY_TURN;
    if (phase < 0) phase += FIREFLY_TURN;
    fireflyPhase[i] = phase;

    // Wandering slowly about, round the edges and in again at the other side.
    let vx = fireflyVX[i] * 0.97 + (Math.random() - 0.5) * 0.06;
    let vy = fireflyVY[i] * 0.97 + (Math.random() - 0.5) * 0.06;
    const speed = Math.hypot(vx, vy);
    if (speed > drift) {
      vx *= drift / speed;
      vy *= drift / speed;
    }
    fireflyVX[i] = vx;
    fireflyVY[i] = vy;
    x += vx;
    y += vy;
    if (x < 0) x += w;
    else if (x >= w) x -= w;
    if (y < 0) y += h;
    else if (y >= h) y -= h;
    fireflyX[i] = x;
    fireflyY[i] = y;

    // Seen only while it flashes; at first, the pattern's dots scattering
    // into the dark as they fade.
    const e = whiteElements[i];
    const bright = fireflyBrightness(phase);
    if (gathering) {
      e.x = fireflyFromX[i] + (x - fireflyFromX[i]) * gathered;
      e.y = fireflyFromY[i] + (y - fireflyFromY[i]) * gathered;
      fireflyLit[i] = Math.max(0.6 * (1 - gathered), bright * gathered);
    } else if (bright > 0.01) {
      e.x = x;
      e.y = y;
      fireflyLit[i] = bright;
    } else {
      e.x = -100;
      e.y = -100;
      fireflyLit[i] = 0;
    }
  }

  // The lantern: a small glow on the cursor, flashing at its own pace.
  const lantern = fireflyBrightness(fireflyLanternPhase);
  for (let i = 0; i < lanternDots; i++) {
    const e = whiteElements[i];
    if (!lanternOn || lantern <= 0.01) {
      e.x = -100;
      e.y = -100;
      fireflyLit[i] = 0;
      continue;
    }
    const a = (i / lanternDots) * FIREFLY_TURN + fireflyTime * 0.02;
    const r = 2 + 3 * ((i * 7) % lanternDots) / lanternDots;
    e.x = cursorPosition.x + Math.cos(a) * r;
    e.y = cursorPosition.y + Math.sin(a) * r;
    fireflyLit[i] = lantern;
  }
}

// Each firefly's own flash, dimmed with its distance from the cursor as every
// background's dots are.
function fireflyLight(x, y, i) {
  const lit = fireflyLit[i] || 0;
  if (!cursorOnPage) return lit;
  const d = Math.hypot(x - cursorPosition.x, y - cursorPosition.y) || 1;
  return lit * Math.min(1, Math.max(cursorGlow.floor, cursorGlow.full / d));
}

registerBackground("fireflies", {
  start: startFireflies,
  step: stepFireflies,
  light: fireflyLight,
  settings: fireflies,
  archived: true,
});
