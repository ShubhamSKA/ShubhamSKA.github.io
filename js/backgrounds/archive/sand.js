// ARCHIVED: not loaded by the site, only by the dev page (/dev/). Kept to look
// at and work on later. Loaded after infinity.js and motion.js.

// ---- Sand ------------------------------------------------------------------------
// Dunes of sand along the foot of the screen, every dot a grain. The grains sit
// in a grid. One with nothing under it falls, faster and faster; one that lands
// on others rolls off them, down a slope steeper than 45 degrees, if there is
// room to. Friction does the rest: a grain lying still for a while settles and
// holds where it is on any slope up to 45 degrees, while a grain already moving
// may slip on down a gentler one, to half as steep. When a grain moves, the
// grains that rested on it or against it are stirred too, and those on a slope
// steeper than the gentle one may slip in turn and stir others: so knock a
// slope, and an avalanche runs down it, small or large. Grains packed in tight,
// with grains either side of them, can hang over a hollow, so tunnels stand,
// but now and then a grain drops from the roof.
// The cursor, held still above the sand, pours sand from it, building dunes;
// moved into the sand, it pushes the grains aside, digging a hollow wherever it
// goes, and tunnels where it goes through, undercutting the slopes so that they
// slide. Sand that runs off either side of the screen comes back to be poured;
// when there is none, the cursor pours sand blown off the far dunes instead.
// Without a cursor, sand pours from a point wandering across the sky. On a
// phone a shake stirs all the sand at once.
// Dots: all of them grains, the ones waiting to be poured out of sight.
const sand = {
  grain: 5, // px between grains
  fill: 0.7, // share of the grains in the dunes at first; the rest fall from the pattern
  dunes: 3, // how many dunes across the screen at first, about
  pour: 3, // grains a frame poured from the cursor
  still: 2.5, // px a frame the cursor may move and still pour
  wait: 20, // frames it must be that still before it pours
  dig: 16, // px round the cursor it pushes the sand away from
  fall: 0.3, // cells a frame a falling grain speeds up by, each frame
  fallMost: 4, // cells a frame it falls at most
  slide: 0.12, // chance a frame that a moving grain slips down a slope gentler than 45 degrees
  settle: 10, // frames a grain lies still before it settles
  crumble: 0.0015, // chance a frame that a grain hanging over a hollow drops
  ease: 0.35, // share of the way a grain is seen to move to its place each frame
};

let sandCell = 5;
let sandCols = 1;
let sandRows = 1;
let sandLeft = 0; // px from the left of the screen to the grid, and from the top
let sandTop = 0;
let sandGrid = new Int32Array(0); // each cell's grain, plus one; 0 when empty
let sandTime = 0;
let sandStill = 0; // frames the cursor has been still
let sandPrevX = 0;
let sandPrevY = 0;
let sandShakes = 0;
// Each grain: its cell (-1 while it waits to be poured), how fast it is
// falling, whether it is moving, how long it has lain still, where it is seen
// and its own small offset from its cell's middle.
let sandX = new Int32Array(0);
let sandY = new Int32Array(0);
let sandFall = new Float32Array(0);
let sandAwake = new Uint8Array(0);
let sandRest = new Int16Array(0);
let sandSeenX = new Float32Array(0);
let sandSeenY = new Float32Array(0);
let sandJitterX = new Float32Array(0);
let sandJitterY = new Float32Array(0);
let sandWaiting = new Int32Array(0); // the grains waiting to be poured
let sandWaitingCount = 0;
let sandOrder = new Int32Array(0); // the grains, lowest first, this frame
let sandRowStart = new Int32Array(0);

function sandAt(x, y) {
  if (x < 0 || x >= sandCols || y < 0) return 0;
  if (y >= sandRows) return -1; // the ground
  return sandGrid[y * sandCols + x];
}

function sandEmpty(x, y) {
  return x >= 0 && x < sandCols && y >= 0 && y < sandRows && sandGrid[y * sandCols + x] === 0;
}

function sandPut(g, x, y) {
  sandX[g] = x;
  sandY[g] = y;
  sandGrid[y * sandCols + x] = g + 1;
}

function sandLift(g) {
  sandGrid[sandY[g] * sandCols + sandX[g]] = 0;
}

// Off the grid, to wait to be poured.
function sandAway(g) {
  sandLift(g);
  sandX[g] = -1;
  sandY[g] = -1;
  sandWaiting[sandWaitingCount++] = g;
}

function sandWake(x, y) {
  const v = sandAt(x, y);
  if (v > 0) {
    sandAwake[v - 1] = 1;
    sandRest[v - 1] = 0;
  }
}

// A grain has left (x, y): the grains on it and against it are stirred.
function sandStir(x, y) {
  sandWake(x - 1, y - 1);
  sandWake(x, y - 1);
  sandWake(x + 1, y - 1);
  sandWake(x - 1, y);
  sandWake(x + 1, y);
}

// Held up over a hollow by the grains either side of it.
function sandHanging(x, y) {
  return sandAt(x - 1, y) !== 0 && sandAt(x + 1, y) !== 0;
}

function sandMove(g, x, y) {
  const ox = sandX[g];
  const oy = sandY[g];
  sandLift(g);
  if (x < 0 || x >= sandCols) {
    // Off the side of the screen: back to be poured.
    sandX[g] = -1;
    sandY[g] = -1;
    sandWaiting[sandWaitingCount++] = g;
  } else {
    sandPut(g, x, y);
  }
  sandRest[g] = 0;
  sandStir(ox, oy);
}

function startSand() {
  const n = whiteElements.length;
  const w = canvas.width;
  const h = canvas.height;
  sandCell = Math.max(2, sand.grain);
  sandCols = Math.max(4, Math.floor(w / sandCell));
  sandRows = Math.max(4, Math.floor(h / sandCell));
  sandLeft = (w - sandCols * sandCell) / 2;
  sandTop = h - sandRows * sandCell;
  sandGrid = new Int32Array(sandCols * sandRows);
  sandTime = 0;
  sandStill = 0;
  sandPrevX = cursorPosition.x;
  sandPrevY = cursorPosition.y;
  sandShakes = phone.shakes;
  sandX = new Int32Array(n).fill(-1);
  sandY = new Int32Array(n).fill(-1);
  sandFall = new Float32Array(n);
  sandAwake = new Uint8Array(n);
  sandRest = new Int16Array(n);
  sandSeenX = new Float32Array(n);
  sandSeenY = new Float32Array(n);
  sandJitterX = new Float32Array(n);
  sandJitterY = new Float32Array(n);
  sandWaiting = new Int32Array(n);
  sandWaitingCount = 0;
  sandOrder = new Int32Array(n);
  sandRowStart = new Int32Array(sandRows + 1);

  // The dunes: a few broad humps on a thin layer, as many grains as `fill`
  // says, never higher than most of the screen.
  const humps = [];
  const count = Math.max(1, Math.round(sand.dunes));
  for (let k = 0; k < count; k++) {
    humps.push({
      at: ((k + 0.2 + 0.6 * Math.random()) / count) * sandCols,
      wide: (0.35 + 0.4 * Math.random()) * (sandCols / count),
      tall: 0.5 + Math.random(),
    });
  }
  const shape = new Float64Array(sandCols);
  let total = 0;
  for (let x = 0; x < sandCols; x++) {
    let v = 0.15;
    for (const hump of humps) v += hump.tall * Math.exp(-Math.pow((x - hump.at) / hump.wide, 2));
    shape[x] = v;
    total += v;
  }
  const inDunes = Math.round(n * Math.max(0, Math.min(1, sand.fill)));
  let g = 0;
  for (let x = 0; x < sandCols && g < inDunes; x++) {
    const tall = Math.min(Math.floor(sandRows * 0.7), Math.round((shape[x] / total) * inDunes));
    for (let k = 0; k < tall && g < inDunes; k++) sandPut(g++, x, sandRows - 1 - k);
  }
  // Every grain is first seen where the pattern left it; those not in the
  // dunes fall from there, or wait if their cell is taken.
  for (let i = 0; i < n; i++) {
    const e = whiteElements[i];
    sandSeenX[i] = e.x;
    sandSeenY[i] = e.y;
    sandJitterX[i] = (Math.random() - 0.5) * sandCell * 0.6;
    sandJitterY[i] = (Math.random() - 0.5) * sandCell * 0.6;
    if (i < g) continue;
    const x = Math.floor((e.x - sandLeft) / sandCell);
    const y = Math.floor((e.y - sandTop) / sandCell);
    if (sandEmpty(x, y)) {
      sandPut(i, x, y);
      sandAwake[i] = 1;
    } else {
      sandWaiting[sandWaitingCount++] = i;
    }
  }
}

// The cursor, or without one a point wandering across the sky; in cells.
function sandPointer() {
  let px;
  let py;
  if (cursorOnPage) {
    px = cursorPosition.x;
    py = cursorPosition.y;
  } else {
    const t = sandTime;
    px = canvas.width * (0.5 + 0.4 * Math.sin(t * 0.0011));
    py = canvas.height * (0.22 + 0.08 * Math.sin(t * 0.0017 + 1));
  }
  return { px, py, x: (px - sandLeft) / sandCell - 0.5, y: (py - sandTop) / sandCell - 0.5 };
}

// The cursor pushing into the sand: every grain within its reach goes out
// along the line from its middle to the first empty cell beyond it.
function sandDig(cx, cy) {
  const r = sand.dig / sandCell;
  if (r <= 0) return;
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(sandCols - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(sandRows - 1, Math.ceil(cy + r));
  const r2 = r * r;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy > r2) continue;
      const v = sandGrid[y * sandCols + x];
      if (!v) continue;
      const g = v - 1;
      let len = Math.hypot(dx, dy);
      let ux = dx;
      let uy = dy;
      if (len < 0.01) {
        const a = Math.random() * Math.PI * 2;
        ux = Math.cos(a);
        uy = Math.sin(a);
        len = 1;
      }
      ux /= len;
      uy /= len;
      // Straight out from the middle, or if that runs into the ground, up
      // through the sand above to its surface.
      let placed = false;
      for (let tries = 0; tries < 2 && !placed; tries++) {
        const vx = tries ? ux * 0.3 : ux;
        const vy = tries ? -1 : uy;
        for (let t = r + 0.5; t < r * 3 + sandRows; t += 0.5) {
          const tx = Math.round(cx + vx * t);
          const ty = Math.round(cy + vy * t);
          if (tx < 0 || tx >= sandCols || ty < 0 || ty >= sandRows) break;
          if (sandGrid[ty * sandCols + tx] === 0) {
            sandLift(g);
            sandPut(g, tx, ty);
            sandStir(x, y);
            placed = true;
            break;
          }
        }
      }
      if (!placed) {
        sandAway(g);
        sandStir(x, y);
      }
      sandAwake[g] = 1;
      sandRest[g] = 0;
      sandFall[g] = 0;
    }
  }
}

// Sand poured from the cursor: a grain waiting, or else one blown off the top
// of a dune well away from it.
function sandPour(cx, cy) {
  const x0 = Math.round(cx);
  const y0 = Math.round(cy);
  for (let k = 0; k < sand.pour; k++) {
    const x = x0 + Math.floor(Math.random() * 3) - 1;
    if (!sandEmpty(x, y0)) continue;
    let g = -1;
    if (sandWaitingCount > 0) {
      g = sandWaiting[--sandWaitingCount];
    } else {
      for (let tries = 0; tries < 8 && g < 0; tries++) {
        const col = Math.floor(Math.random() * sandCols);
        if (Math.abs(col - x0) < sandCols / 4) continue;
        for (let y = 0; y < sandRows; y++) {
          const v = sandGrid[y * sandCols + col];
          if (!v) continue;
          g = v - 1;
          sandLift(g);
          sandStir(col, y);
          break;
        }
      }
      if (g < 0) return;
    }
    sandPut(g, x, y0);
    sandAwake[g] = 1;
    sandRest[g] = 0;
    sandFall[g] = 0;
    sandSeenX[g] = sandLeft + (x + 0.5) * sandCell + sandJitterX[g];
    sandSeenY[g] = sandTop + (y0 + 0.5) * sandCell + sandJitterY[g];
  }
}

// One grain's move, if it has one.
function sandStep(g) {
  const x = sandX[g];
  const y = sandY[g];
  const below = sandAt(x, y + 1);
  if (!sandAwake[g]) {
    // Settled: it stays unless the grain under it has gone, or the slope
    // beside it is steeper than 45 degrees.
    if (below === 0) {
      if (sandHanging(x, y) && Math.random() > sand.crumble) return;
    } else if (!(sandAt(x - 1, y + 1) === 0 && sandAt(x - 1, y) === 0) && !(sandAt(x + 1, y + 1) === 0 && sandAt(x + 1, y) === 0)) {
      return;
    }
    sandAwake[g] = 1;
    sandRest[g] = 0;
  }
  // Falling, faster and faster, unless it was lying still and is held over a
  // hollow by the grains either side of it.
  const held = below === 0 && sandFall[g] === 0 && sandHanging(x, y) && Math.random() > sand.crumble;
  if (below === 0 && !held) {
    const fall = Math.min(sand.fallMost, sandFall[g] + sand.fall);
    sandFall[g] = fall;
    let to = y;
    const most = Math.max(1, Math.floor(fall));
    while (to - y < most && sandAt(x, to + 1) === 0) to++;
    sandMove(g, x, to);
    return;
  }
  if (held) {
    if (++sandRest[g] > sand.settle) sandAwake[g] = 0;
    return;
  }
  sandFall[g] = 0;
  const first = Math.random() < 0.5 ? -1 : 1;
  // Rolling off, down a slope steeper than 45 degrees.
  for (let k = 0; k < 2; k++) {
    const d = k ? -first : first;
    if (sandAt(x + d, y + 1) === 0 && sandAt(x + d, y) === 0) {
      sandMove(g, x + d, y + 1);
      return;
    }
  }
  // Slipping, now and then, down a gentler one, half as steep.
  if (Math.random() < sand.slide) {
    for (let k = 0; k < 2; k++) {
      const d = k ? -first : first;
      if (sandAt(x + d, y) === 0 && sandAt(x + 2 * d, y + 1) === 0) {
        sandMove(g, x + d, y);
        return;
      }
    }
  }
  // Lying still, and after a while settled.
  if (++sandRest[g] > sand.settle) sandAwake[g] = 0;
}

function stepSand() {
  const n = whiteElements.length;
  sandTime++;
  const p = sandPointer();

  // Shaken: every grain stirred.
  if (phone.shakes !== sandShakes) {
    sandShakes = phone.shakes;
    for (let g = 0; g < n; g++) {
      sandAwake[g] = 1;
      sandRest[g] = 0;
    }
  }

  // The cursor digs where it is in the sand, and pours where it is still above it.
  const moved = Math.hypot(p.px - sandPrevX, p.py - sandPrevY);
  sandPrevX = p.px;
  sandPrevY = p.py;
  sandStill = moved <= sand.still ? sandStill + 1 : 0;
  const inSand = sandAt(Math.round(p.x), Math.round(p.y)) !== 0;
  if (cursorOnPage) sandDig(p.x, p.y);
  if (!inSand && sandStill >= sand.wait) sandPour(p.x, p.y);

  // The grains, lowest first, so that a column falls together.
  const rows = sandRows;
  const start = sandRowStart;
  start.fill(0);
  for (let g = 0; g < n; g++) if (sandY[g] >= 0) start[rows - 1 - sandY[g] + 1]++;
  for (let r = 0; r < rows; r++) start[r + 1] += start[r];
  const total = start[rows];
  for (let g = 0; g < n; g++) if (sandY[g] >= 0) sandOrder[start[rows - 1 - sandY[g]]++] = g;
  for (let k = 0; k < total; k++) {
    const g = sandOrder[k];
    if (sandY[g] >= 0) sandStep(g);
  }

  // Each grain seen easing to its place; those waiting, out of sight.
  const ease = sand.ease;
  for (let g = 0; g < n; g++) {
    const e = whiteElements[g];
    if (sandY[g] < 0) {
      e.x = -100;
      e.y = -100;
      continue;
    }
    const tx = sandLeft + (sandX[g] + 0.5) * sandCell + sandJitterX[g];
    const ty = sandTop + (sandY[g] + 0.5) * sandCell + sandJitterY[g];
    sandSeenX[g] += (tx - sandSeenX[g]) * ease;
    sandSeenY[g] += (ty - sandSeenY[g]) * ease;
    e.x = sandSeenX[g];
    e.y = sandSeenY[g];
  }
}

registerBackground("sand", {
  start: startSand,
  step: stepSand,
  settings: sand,
  archived: true,
});
