// The fireworks background. Loaded after infinity.js and motion.js.

// ---- Fireworks -----------------------------------------------------------------
// Shells fired up from below the screen, each climbing to the cursor and
// bursting on it. A shell rises on a slowing arc, fired from somewhere beneath
// the cursor and a little to one side, strewing sparks that fall away behind
// it, and steers after the cursor as it climbs, so that wherever the cursor has
// got to, the shell bursts there, at the top of its climb. No two bursts are
// alike: each draws its own size and, apart from that, its own number of stars,
// anything from a dozen big comets to hundreds of fine sparks, and how long
// they burn, how long their trails are and whether they crackle as they die.
// The stars fly out as from a sphere seen from outside, spaced evenly over it,
// so a burst is thickest at its rim; now and then a shell is a ring instead, a
// tilted circle. The air slows the stars and gravity bends them down into
// drooping arcs, while they fade and their trails shorten. Shells go up one at
// a time at random intervals, and now and then a volley of several in quick
// succession, bursting on the cursor one after another. Without a cursor they
// burst about the upper sky at random; on a phone, tilting steers them, they
// rise against gravity as it really is, and a shake fires a volley.
// Dots: the climbing shells and their sparks first; then a dot for each star,
// and their trails from what is left, thinned evenly if they would take more
// than there are, a burst with fewer stars giving each a longer trail. At
// first the pattern's dots fall away as embers, burning out along it like a
// fuse. The rest are parked out of sight.
const fireworks = {
  every: [30, 100], // frames between one shell and the next, least to most
  volley: 0.12, // chance a shell is the first of a volley
  volleySize: [3, 6], // shells in a volley, fewest to most
  volleyGap: [6, 16], // frames between a volley's shells, least to most
  size: [0.05, 0.32], // a burst's radius, share of the shorter side, smallest to largest
  stars: [10, 360], // stars in a burst, fewest to most; any number between as likely as ten times it
  burn: [45, 125], // frames its stars burn, the smallest burst to the largest
  tail: [4, 22], // frames of a star's path its trail covers, shortest to longest
  trail: 1500, // dots a burst shares out among its stars' trails
  trailMost: 28, // most dots in one star's trail
  rings: 0.15, // share of bursts that are a ring
  crackle: 0.35, // share of bursts whose stars crackle as they die
  drag: 0.05, // share of a star's speed the air takes each frame
  fall: 0.045, // px per frame per frame gravity gives the stars
  climb: 0.28, // px per frame per frame gravity slows the shells by: the less, the longer they take to climb
  slant: 0.22, // how far to one side of beneath its target a shell is fired from, at most, share of the width
  follow: 0.18, // how closely a climbing shell keeps after the cursor
  sparks: 36, // dots in a climbing shell's trail of sparks
  scatter: 1.4, // px the dots of a trail stray from it
  embers: 70, // frames the pattern's dots take to burn out
};

const FIRE_HISTORY = 32; // frames of each star's path kept for its trail: more than any trail covers
const FIRE_STARS = 4000; // most stars alight at once
const FIRE_SHELLS = 16; // most shells climbing at once
const FIRE_SPARK_FRAMES = 22; // frames of a climbing shell's path its sparks are strewn along
const FIRE_GOLDEN = Math.PI * (3 - Math.sqrt(5));

let fireTime = 0;
let fireNext = 0; // the frame the next shell goes up
let fireQueue = 0; // shells of a volley still to go up
let fireShakes = 0;
let fireShells = [];

// The stars alight, every array by star, the first fireCount of them in use.
let fireCount = 0;
let fireX = null;
let fireY = null;
let fireVX = null;
let fireVY = null;
let fireAge = null;
let fireLife = null; // frames it burns
let fireTail = null; // frames of its path its trail covers
let fireDots = null; // dots in its trail, all being well
let fireCrackle = null;
let fireGlow = null; // how bright it still is, this frame
let firePathX = null; // where it has been, FIRE_HISTORY frames a star, by frame
let firePathY = null;

// Each dot's light, and the embers the pattern's dots become.
let fireLit = new Float32Array(0);
let fireEmberX = new Float32Array(0);
let fireEmberY = new Float32Array(0);
let fireEmberVX = new Float32Array(0);
let fireEmberVY = new Float32Array(0);
let fireEmberLife = new Float32Array(0);

function fireBetween(range, k) {
  return range[0] + (range[1] - range[0]) * k;
}

function fireRamp(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function fireMake() {
  if (fireX) return;
  fireX = new Float32Array(FIRE_STARS);
  fireY = new Float32Array(FIRE_STARS);
  fireVX = new Float32Array(FIRE_STARS);
  fireVY = new Float32Array(FIRE_STARS);
  fireAge = new Int32Array(FIRE_STARS);
  fireLife = new Float32Array(FIRE_STARS);
  fireTail = new Float32Array(FIRE_STARS);
  fireDots = new Float32Array(FIRE_STARS);
  fireCrackle = new Uint8Array(FIRE_STARS);
  fireGlow = new Float32Array(FIRE_STARS);
  firePathX = new Float32Array(FIRE_STARS * FIRE_HISTORY);
  firePathY = new Float32Array(FIRE_STARS * FIRE_HISTORY);
}

// A star burnt out: the last one takes its place.
function fireDrop(s) {
  const last = --fireCount;
  if (s === last) return;
  fireX[s] = fireX[last];
  fireY[s] = fireY[last];
  fireVX[s] = fireVX[last];
  fireVY[s] = fireVY[last];
  fireAge[s] = fireAge[last];
  fireLife[s] = fireLife[last];
  fireTail[s] = fireTail[last];
  fireDots[s] = fireDots[last];
  fireCrackle[s] = fireCrackle[last];
  firePathX.copyWithin(s * FIRE_HISTORY, last * FIRE_HISTORY, (last + 1) * FIRE_HISTORY);
  firePathY.copyWithin(s * FIRE_HISTORY, last * FIRE_HISTORY, (last + 1) * FIRE_HISTORY);
}

// ---- Shells --------------------------------------------------------------------
// Aimed at the cursor, or without one at a spot in the upper sky, and fired from
// just past the edge of the screen gravity points to, beneath it and a little to
// one side. Its climb takes as long as gravity would take to stop a shell
// thrown up that high.
function fireLaunch() {
  const w = canvas.width;
  const h = canvas.height;
  const downX = phone.downX;
  const downY = phone.downY;
  const aimed = cursorOnPage;
  const toX = aimed ? cursorPosition.x : w * fireBetween([0.15, 0.85], Math.random());
  const toY = aimed ? cursorPosition.y : h * fireBetween([0.15, 0.5], Math.random());
  let reach = Infinity;
  if (downX > 1e-6) reach = Math.min(reach, (w - toX) / downX);
  if (downX < -1e-6) reach = Math.min(reach, -toX / downX);
  if (downY > 1e-6) reach = Math.min(reach, (h - toY) / downY);
  if (downY < -1e-6) reach = Math.min(reach, -toY / downY);
  if (!isFinite(reach)) reach = h;
  reach = Math.max(0, reach) + 10;
  const aside = (Math.random() * 2 - 1) * fireworks.slant * w;
  const fromX = toX + downX * reach - downY * aside;
  const fromY = toY + downY * reach + downX * aside;
  const shell = {
    fromX,
    fromY,
    toX,
    toY,
    aimed,
    upX: -downX,
    upY: -downY,
    age: 0,
    time: Math.max(18, Math.sqrt((2 * reach) / Math.max(0.01, fireworks.climb))),
    x: fromX,
    y: fromY,
    pathX: new Float32Array(FIRE_SPARK_FRAMES),
    pathY: new Float32Array(FIRE_SPARK_FRAMES),
    beat: Math.random() * Math.PI * 2,
  };
  shell.pathX[0] = fromX;
  shell.pathY[0] = fromY;
  fireShells.push(shell);
}

// One after another at random, a volley now and then, and one at once on a shake.
function fireSchedule() {
  if (phone.shakes !== fireShakes) {
    fireShakes = phone.shakes;
    fireQueue = Math.max(fireQueue, Math.round(fireBetween(fireworks.volleySize, Math.random())));
    fireNext = fireTime;
  }
  if (fireTime < fireNext || fireShells.length >= FIRE_SHELLS) return;
  fireLaunch();
  if (fireQueue > 0) fireQueue--;
  else if (Math.random() < fireworks.volley) fireQueue = Math.round(fireBetween(fireworks.volleySize, Math.random())) - 1;
  const gap = fireQueue > 0 ? fireworks.volleyGap : fireworks.every;
  fireNext = fireTime + fireBetween(gap, Math.random());
}

// Each shell climbs, slowing to a stop at the top, to where its target is now:
// so following the cursor bends its path, and it still bursts on it.
function fireClimb() {
  for (let k = fireShells.length - 1; k >= 0; k--) {
    const s = fireShells[k];
    if (s.aimed && cursorOnPage) {
      s.toX += (cursorPosition.x - s.toX) * fireworks.follow;
      s.toY += (cursorPosition.y - s.toY) * fireworks.follow;
    }
    s.age++;
    const t = Math.min(1, s.age / s.time);
    const rise = 1 - (1 - t) * (1 - t);
    const ox = s.toX - s.fromX;
    const oy = s.toY - s.fromY;
    const up = ox * s.upX + oy * s.upY;
    const across = -ox * s.upY + oy * s.upX + Math.sin(s.age * 0.3 + s.beat) * 0.6 * (1 - t);
    s.x = s.fromX + s.upX * up * rise - s.upY * across * t;
    s.y = s.fromY + s.upY * up * rise + s.upX * across * t;
    s.pathX[s.age % FIRE_SPARK_FRAMES] = s.x;
    s.pathY[s.age % FIRE_SPARK_FRAMES] = s.y;
    if (t >= 1) {
      fireBurst(s.x, s.y);
      fireShells.splice(k, 1);
    }
  }
}

// ---- Bursts --------------------------------------------------------------------
// Its size, its number of stars, how long they burn and their trails, each
// drawn for itself. The stars are spread evenly over a sphere, by the golden
// angle, turned at random, and thrown out so fast that the air stops them at
// the burst's radius; a ring's are spread round a tilted circle.
function fireBurst(x, y) {
  const big = Math.random();
  const radius = Math.min(canvas.width, canvas.height) * fireBetween(fireworks.size, big);
  const few = Math.max(1, fireworks.stars[0]);
  const many = Math.max(few, fireworks.stars[1]);
  const wanted = Math.max(1, Math.round(few * Math.pow(many / few, Math.random())));
  const stars = Math.min(wanted, FIRE_STARS - fireCount);
  if (stars <= 0) return;
  const life = fireBetween(fireworks.burn, 0.7 * big + 0.3 * Math.random());
  const tail = fireBetween(fireworks.tail, Math.random());
  const dots = Math.max(1, Math.min(fireworks.trailMost, Math.round(fireworks.trail / wanted)));
  const crackle = Math.random() < fireworks.crackle ? 1 : 0;
  const drag = Math.min(0.5, Math.max(0.001, fireworks.drag));
  const speed = (radius * drag) / (1 - drag);
  const ring = Math.random() < fireworks.rings;
  // A turn at random, from a random unit quaternion; a ring tips over a little
  // way at most, so that it never shows edge on.
  const u = Math.random();
  const a = Math.random() * Math.PI * 2;
  const b = Math.random() * Math.PI * 2;
  const qx = Math.sqrt(1 - u) * Math.sin(a);
  const qy = Math.sqrt(1 - u) * Math.cos(a);
  const qz = Math.sqrt(u) * Math.sin(b);
  const qw = Math.sqrt(u) * Math.cos(b);
  const r00 = 1 - 2 * (qy * qy + qz * qz);
  const r01 = 2 * (qx * qy - qz * qw);
  const r02 = 2 * (qx * qz + qy * qw);
  const r10 = 2 * (qx * qy + qz * qw);
  const r11 = 1 - 2 * (qx * qx + qz * qz);
  const r12 = 2 * (qy * qz - qx * qw);
  const tilt = Math.cos(Math.random() * 1.2);
  const spinC = Math.cos(a);
  const spinS = Math.sin(a);
  for (let k = 0; k < stars; k++) {
    let dx;
    let dy;
    if (ring) {
      const angle = ((k + 0.3 * Math.random()) / stars) * Math.PI * 2;
      const px = Math.cos(angle);
      const py = Math.sin(angle) * tilt;
      dx = px * spinC - py * spinS;
      dy = px * spinS + py * spinC;
    } else {
      const pz = 1 - (2 * (k + 0.5)) / stars;
      const r = Math.sqrt(Math.max(0, 1 - pz * pz));
      const px = r * Math.cos(k * FIRE_GOLDEN);
      const py = r * Math.sin(k * FIRE_GOLDEN);
      dx = r00 * px + r01 * py + r02 * pz;
      dy = r10 * px + r11 * py + r12 * pz;
    }
    const v = speed * (0.94 + 0.12 * Math.random());
    const s = fireCount++;
    fireX[s] = x;
    fireY[s] = y;
    fireVX[s] = dx * v;
    fireVY[s] = dy * v;
    fireAge[s] = 0;
    fireLife[s] = life * (0.85 + 0.3 * Math.random());
    fireTail[s] = tail;
    fireDots[s] = dots;
    fireCrackle[s] = crackle;
    firePathX[s * FIRE_HISTORY] = x;
    firePathY[s * FIRE_HISTORY] = y;
  }
}

// The air slows each star and gravity pulls it down, as it really is.
function fireFly() {
  const keep = 1 - Math.min(0.5, Math.max(0, fireworks.drag));
  const gx = fireworks.fall * phone.downX;
  const gy = fireworks.fall * phone.downY;
  for (let s = 0; s < fireCount; ) {
    const age = ++fireAge[s];
    if (age >= fireLife[s]) {
      fireDrop(s);
      continue;
    }
    fireVX[s] = fireVX[s] * keep + gx;
    fireVY[s] = fireVY[s] * keep + gy;
    fireX[s] += fireVX[s];
    fireY[s] += fireVY[s];
    const at = s * FIRE_HISTORY + (age % FIRE_HISTORY);
    firePathX[at] = fireX[s];
    firePathY[at] = fireY[s];
    s++;
  }
}

// ---- Dots ----------------------------------------------------------------------
function fireDraw() {
  const n = whiteElements.length;
  let next = 0;
  function put(x, y, lit) {
    if (next >= n) return;
    const e = whiteElements[next];
    e.x = x;
    e.y = y;
    fireLit[next++] = lit;
  }
  const scatter = fireworks.scatter;

  // The shells, a bright head and sparks strewn along the way they came, a
  // fresh handful each frame, straying and falling away the further back.
  const sparks = Math.max(0, Math.round(fireworks.sparks));
  for (let k = 0; k < fireShells.length; k++) {
    const s = fireShells[k];
    put(s.x, s.y, 1);
    put(s.x - s.upX, s.y - s.upY, 0.8);
    const frames = Math.min(s.age, FIRE_SPARK_FRAMES - 1);
    for (let j = 0; j < sparks; j++) {
      const f = ((j + Math.random()) / sparks) * frames;
      const f0 = Math.floor(f);
      const mix = f - f0;
      const p = (s.age - f0) % FIRE_SPARK_FRAMES;
      const q = (s.age - f0 - 1 + FIRE_SPARK_FRAMES) % FIRE_SPARK_FRAMES;
      const back = f / FIRE_SPARK_FRAMES;
      const stray = scatter * (0.5 + 3 * back);
      const drop = 0.04 * f * f;
      put(
        s.pathX[p] + (s.pathX[q] - s.pathX[p]) * mix + (Math.random() * 2 - 1) * stray - s.upX * drop,
        s.pathY[p] + (s.pathY[q] - s.pathY[p]) * mix + (Math.random() * 2 - 1) * stray - s.upY * drop,
        (1 - back) * (0.3 + 0.7 * Math.random())
      );
    }
  }

  // The stars: how bright each still is, and so how much trail it would have.
  let wanted = 0;
  for (let s = 0; s < fireCount; s++) {
    const glow = 1 - fireRamp(0.45, 1, fireAge[s] / fireLife[s]);
    fireGlow[s] = glow;
    wanted += fireDots[s] * glow;
  }
  const heads = Math.min(fireCount, n - next);
  const room = n - next - heads;
  const share = wanted > room ? room / Math.max(1, wanted) : 1;
  let carry = 0;
  for (let s = 0; s < heads; s++) {
    const age = fireAge[s];
    const glow = fireGlow[s];
    // A crackling star, past its prime, flashes on and off.
    const crackling = fireCrackle[s] && age > fireLife[s] * 0.4;
    put(fireX[s], fireY[s], crackling ? (Math.random() < 0.35 ? 0.5 + 0.5 * glow : 0.1 * glow) : glow);
    // Its trail, back along where it has been, shortening as it fades.
    carry += fireDots[s] * glow * share;
    const m = Math.floor(carry);
    carry -= m;
    if (!m) continue;
    const frames = Math.min(age, FIRE_HISTORY - 1, fireTail[s] * (0.35 + 0.65 * glow));
    const base = s * FIRE_HISTORY;
    const stray = scatter * (crackling ? 2.5 : 1);
    for (let j = 1; j <= m; j++) {
      const back = j / m;
      const f = back * frames;
      const f0 = Math.floor(f);
      const mix = f0 < age ? f - f0 : 0;
      const p = base + ((age - f0) % FIRE_HISTORY);
      const q = base + ((age - f0 - 1 + FIRE_HISTORY) % FIRE_HISTORY);
      let lit = glow * (1 - back) * 0.85;
      if (crackling) lit *= Math.random() < 0.35 ? 1.5 : 0.2;
      put(
        firePathX[p] + (firePathX[q] - firePathX[p]) * mix + (Math.random() * 2 - 1) * stray * back,
        firePathY[p] + (firePathY[q] - firePathY[p]) * mix + (Math.random() * 2 - 1) * stray * back,
        lit
      );
    }
  }

  // The rest: at first, the pattern's dots as embers, falling and burning out;
  // then out of sight.
  const downX = phone.downX;
  const downY = phone.downY;
  for (let i = next; i < n; i++) {
    const e = whiteElements[i];
    if (fireTime < fireEmberLife[i]) {
      fireEmberVX[i] = fireEmberVX[i] * 0.97 + 0.04 * downX;
      fireEmberVY[i] = fireEmberVY[i] * 0.97 + 0.04 * downY;
      fireEmberX[i] += fireEmberVX[i];
      fireEmberY[i] += fireEmberVY[i];
      e.x = fireEmberX[i];
      e.y = fireEmberY[i];
      fireLit[i] = 0.7 * (1 - fireTime / fireEmberLife[i]);
    } else {
      e.x = -100;
      e.y = -100;
      fireLit[i] = 0;
    }
  }
}

// ---- Running it ----------------------------------------------------------------
function startFireworks() {
  fireMake();
  const n = whiteElements.length;
  fireTime = 0;
  fireNext = 0;
  fireQueue = 0;
  fireShakes = phone.shakes;
  fireShells = [];
  fireCount = 0;
  fireLit = new Float32Array(n);
  fireEmberX = new Float32Array(n);
  fireEmberY = new Float32Array(n);
  fireEmberVX = new Float32Array(n);
  fireEmberVY = new Float32Array(n);
  fireEmberLife = new Float32Array(n);
  // The first dots are the first the fireworks need, so they burn out first:
  // along the pattern, like a fuse.
  for (let i = 0; i < n; i++) {
    fireEmberX[i] = whiteElements[i].x;
    fireEmberY[i] = whiteElements[i].y;
    fireEmberVX[i] = (Math.random() - 0.5) * 1.2;
    fireEmberVY[i] = (Math.random() - 0.6) * 1.2;
    fireEmberLife[i] = fireworks.embers * (0.25 + (0.75 * i) / n) * (0.6 + 0.4 * Math.random());
  }
}

function stepFireworks() {
  fireTime++;
  fireSchedule();
  fireClimb();
  fireFly();
  fireDraw();
}

// Each dot's own light, dimmed with its distance from the cursor as every
// background's dots are, so that it is the cursor that shows.
function fireLight(x, y, i) {
  const lit = fireLit[i] || 0;
  if (!cursorOnPage) return lit;
  const d = Math.hypot(x - cursorPosition.x, y - cursorPosition.y) || 1;
  return lit * Math.min(1, Math.max(cursorGlow.floor, cursorGlow.full / d));
}

registerBackground("fireworks", {
  start: startFireworks,
  step: stepFireworks,
  light: fireLight,
  settings: fireworks,
});
