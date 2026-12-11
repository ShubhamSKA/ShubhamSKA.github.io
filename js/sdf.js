// Implicit surfaces for the 3D project figures. Body parts are built from tapered capsules and ellipsoids,
// blended with a smooth minimum, and meshed once on load with naive surface nets. No dependencies, so the
// same code runs in a test under Node.

export function smin(a, b, k) {
  if (k <= 0) return Math.min(a, b);
  var h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function sub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
export function norm(a) {
  var l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
export function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
export function add(a, b, s) {
  s = s === undefined ? 1 : s;
  return [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
}
// Rodrigues: v rotated by angle (radians) about the unit axis k.
export function rotate(v, k, angle) {
  var c = Math.cos(angle), s = Math.sin(angle), kv = cross(k, v), kd = dot(k, v) * (1 - c);
  return [v[0] * c + kv[0] * s + k[0] * kd, v[1] * c + kv[1] * s + k[1] * kd, v[2] * c + kv[2] * s + k[2] * kd];
}

// A capsule from a to b whose radius tapers from ra to rb (Inigo Quilez's round cone). squash < 1 flattens
// its cross-section along the unit vector up, for forearms and palms that are wider than they are deep.
export function roundCone(a, b, ra, rb, up, squash) {
  var ba = sub(b, a), l2 = dot(ba, ba), rr = ra - rb, a2 = l2 - rr * rr, il2 = 1 / l2;
  var s = squash || 1, u = up ? norm(up) : [0, 1, 0], stretch = 1 / s - 1;
  var r = Math.max(ra, rb);
  return {
    min: [Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, Math.min(a[2], b[2]) - r],
    max: [Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r, Math.max(a[2], b[2]) + r],
    d: function (x, y, z) {
      var px = x - a[0], py = y - a[1], pz = z - a[2];
      if (stretch) {
        var e = (px * u[0] + py * u[1] + pz * u[2]) * stretch;
        px += u[0] * e;
        py += u[1] * e;
        pz += u[2] * e;
      }
      var yy = px * ba[0] + py * ba[1] + pz * ba[2];
      var zz = yy - l2;
      var qx = px * l2 - ba[0] * yy, qy = py * l2 - ba[1] * yy, qz = pz * l2 - ba[2] * yy;
      var x2 = qx * qx + qy * qy + qz * qz;
      var y2 = yy * yy * l2, z2 = zz * zz * l2;
      var k = Math.sign(rr) * rr * rr * x2;
      if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - rb;
      if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - ra;
      return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - ra;
    }
  };
}

// An ellipsoid with radii r along the unit axes ex, ey and ez (ez = ex x ey if left out).
export function ellipsoid(c, r, ex, ey) {
  ex = ex ? norm(ex) : [1, 0, 0];
  ey = ey ? norm(ey) : [0, 1, 0];
  var ez = cross(ex, ey), m = Math.max(r[0], r[1], r[2]);
  return {
    min: [c[0] - m, c[1] - m, c[2] - m],
    max: [c[0] + m, c[1] + m, c[2] + m],
    d: function (x, y, z) {
      var px = x - c[0], py = y - c[1], pz = z - c[2];
      var lx = (px * ex[0] + py * ex[1] + pz * ex[2]) / r[0];
      var ly = (px * ey[0] + py * ey[1] + pz * ey[2]) / r[1];
      var lz = (px * ez[0] + py * ez[1] + pz * ez[2]) / r[2];
      var k0 = Math.sqrt(lx * lx + ly * ly + lz * lz);
      var k1 = Math.sqrt((lx * lx) / (r[0] * r[0]) + (ly * ly) / (r[1] * r[1]) + (lz * lz) / (r[2] * r[2]));
      return k1 > 1e-9 ? (k0 * (k0 - 1)) / k1 : -Math.min(r[0], r[1], r[2]);
    }
  };
}

// A set of primitives blended into one surface. Each primitive is only evaluated near its bounding box, so a
// field of a few dozen parts meshes quickly; far from all of them the field just reports "outside".
export function field(prims, k) {
  var margin = k * 2;
  return function (x, y, z) {
    var d = margin * 4, hit = false;
    for (var i = 0; i < prims.length; i++) {
      var p = prims[i];
      if (x < p.min[0] - margin || y < p.min[1] - margin || z < p.min[2] - margin ||
        x > p.max[0] + margin || y > p.max[1] + margin || z > p.max[2] + margin) continue;
      d = hit ? smin(d, p.d(x, y, z), p.k === undefined ? k : p.k) : p.d(x, y, z);
      hit = true;
    }
    return d;
  };
}

export function gradient(f, x, y, z, h) {
  h = h || 1e-4;
  return [
    f(x + h, y, z) - f(x - h, y, z),
    f(x, y + h, z) - f(x, y - h, z),
    f(x, y, z + h) - f(x, y, z - h)
  ];
}

// Walks a point onto the surface f = offset along the field's gradient.
export function project(f, p, offset, steps) {
  var q = p.slice();
  for (var i = 0; i < (steps || 4); i++) {
    var g = gradient(f, q[0], q[1], q[2]), gl = Math.hypot(g[0], g[1], g[2]) / 2e-4;
    if (!gl) break;
    var d = (f(q[0], q[1], q[2]) - (offset || 0)) / gl;
    q = add(q, norm(g), -d);
  }
  return q;
}

// The outward surface normal at p.
export function normalAt(f, p) {
  return norm(gradient(f, p[0], p[1], p[2]));
}

// Marches from origin along dir until it meets the surface; returns the hit point or null.
export function trace(f, origin, dir, maxDist) {
  var t = 0, d = norm(dir);
  for (var i = 0; i < 200 && t < (maxDist || 1); i++) {
    var p = add(origin, d, t), v = f(p[0], p[1], p[2]);
    if (Math.abs(v) < 1e-5) return p;
    t += Math.max(Math.abs(v) * 0.8, 1e-5);
    if (v < 0) return project(f, p);
  }
  return null;
}

// Naive surface nets: one vertex per grid cell the surface crosses, placed at the mean of its edge
// crossings and then pulled onto the surface, and one quad per crossed grid edge. Returns flat arrays.
export function surfaceNets(f, min, max, cell) {
  var nx = Math.ceil((max[0] - min[0]) / cell) + 1;
  var ny = Math.ceil((max[1] - min[1]) / cell) + 1;
  var nz = Math.ceil((max[2] - min[2]) / cell) + 1;
  var vals = new Float32Array(nx * ny * nz);
  var i, j, k, n = 0;
  // First a coarse pass, B cells apart: blocks whose corners are all far from the surface (allowing for the
  // flattened shapes overstating distance by up to 3 times) are filled in without evaluating the field.
  var B = 4, bx = Math.ceil((nx - 1) / B), by = Math.ceil((ny - 1) / B), bz = Math.ceil((nz - 1) / B);
  var coarse = new Float32Array((bx + 1) * (by + 1) * (bz + 1));
  for (k = 0, n = 0; k <= bz; k++) {
    for (j = 0; j <= by; j++) {
      for (i = 0; i <= bx; i++) coarse[n++] = f(min[0] + i * B * cell, min[1] + j * B * cell, min[2] + k * B * cell);
    }
  }
  var far = 3 * B * cell * Math.sqrt(3);
  var skip = new Int8Array(bx * by * bz);
  for (k = 0; k < bz; k++) {
    for (j = 0; j < by; j++) {
      for (i = 0; i < bx; i++) {
        var allOut = true, allIn = true;
        for (var c8 = 0; c8 < 8; c8++) {
          var cvv = coarse[(i + (c8 & 1)) + (j + ((c8 >> 1) & 1)) * (bx + 1) + (k + ((c8 >> 2) & 1)) * (bx + 1) * (by + 1)];
          if (cvv <= far) allOut = false;
          if (cvv >= -far) allIn = false;
        }
        skip[i + j * bx + k * bx * by] = allOut ? 1 : allIn ? -1 : 0;
      }
    }
  }
  n = 0;
  for (k = 0; k < nz; k++) {
    var z = min[2] + k * cell, kb = Math.min(bz - 1, (k / B) | 0);
    for (j = 0; j < ny; j++) {
      var y = min[1] + j * cell, jb = Math.min(by - 1, (j / B) | 0);
      for (i = 0; i < nx; i++) {
        var s = skip[Math.min(bx - 1, (i / B) | 0) + jb * bx + kb * bx * by];
        vals[n++] = s ? s * far : f(min[0] + i * cell, y, z);
      }
    }
  }
  var sx = 1, sy = nx, sz = nx * ny;
  var cx = nx - 1, cy = ny - 1, cz = nz - 1;
  var cellVert = new Int32Array(cx * cy * cz).fill(-1);
  var pos = [];
  var corner = new Float32Array(8);
  var EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (k = 0; k < cz; k++) {
    for (j = 0; j < cy; j++) {
      for (i = 0; i < cx; i++) {
        var base = i * sx + j * sy + k * sz, mask = 0;
        for (var c = 0; c < 8; c++) {
          var v = vals[base + (c & 1) * sx + ((c >> 1) & 1) * sy + ((c >> 2) & 1) * sz];
          corner[c] = v;
          if (v < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        var ax = 0, ay = 0, az = 0, cnt = 0;
        for (var e = 0; e < 12; e++) {
          var c0 = EDGES[e][0], c1 = EDGES[e][1], v0 = corner[c0], v1 = corner[c1];
          if ((v0 < 0) === (v1 < 0)) continue;
          var t = v0 / (v0 - v1);
          ax += (c0 & 1) + ((c1 & 1) - (c0 & 1)) * t;
          ay += ((c0 >> 1) & 1) + (((c1 >> 1) & 1) - ((c0 >> 1) & 1)) * t;
          az += ((c0 >> 2) & 1) + (((c1 >> 2) & 1) - ((c0 >> 2) & 1)) * t;
          cnt++;
        }
        cellVert[i + j * cx + k * cx * cy] = pos.length / 3;
        pos.push(min[0] + (i + ax / cnt) * cell, min[1] + (j + ay / cnt) * cell, min[2] + (k + az / cnt) * cell);
      }
    }
  }
  var idx = [];
  function cv(a, b, c2) {
    return cellVert[a + b * cx + c2 * cx * cy];
  }
  function quad(q0, q1, q2, q3, flip) {
    if (q0 < 0 || q1 < 0 || q2 < 0 || q3 < 0) return;
    if (flip) idx.push(q0, q2, q1, q0, q3, q2);
    else idx.push(q0, q1, q2, q0, q2, q3);
  }
  for (k = 0; k < nz; k++) {
    for (j = 0; j < ny; j++) {
      for (i = 0; i < nx; i++) {
        var p0 = vals[i * sx + j * sy + k * sz], in0 = p0 < 0;
        if (i < cx && j > 0 && k > 0 && j < ny && k < nz && in0 !== (vals[(i + 1) * sx + j * sy + k * sz] < 0)) {
          quad(cv(i, j - 1, k - 1), cv(i, j, k - 1), cv(i, j, k), cv(i, j - 1, k), !in0);
        }
        if (j < cy && i > 0 && k > 0 && in0 !== (vals[i * sx + (j + 1) * sy + k * sz] < 0)) {
          quad(cv(i - 1, j, k - 1), cv(i - 1, j, k), cv(i, j, k), cv(i, j, k - 1), !in0);
        }
        if (k < cz && i > 0 && j > 0 && in0 !== (vals[i * sx + j * sy + (k + 1) * sz] < 0)) {
          quad(cv(i - 1, j - 1, k), cv(i, j - 1, k), cv(i, j, k), cv(i - 1, j, k), !in0);
        }
      }
    }
  }
  // Pull each vertex onto the surface and take its normal from the field.
  var positions = new Float32Array(pos.length), normals = new Float32Array(pos.length);
  var h = cell * 0.05;
  for (var q = 0; q < pos.length; q += 3) {
    var px = pos[q], py = pos[q + 1], pz = pos[q + 2];
    for (var it = 0; it < 2; it++) {
      var gx = f(px + h, py, pz) - f(px - h, py, pz);
      var gy = f(px, py + h, pz) - f(px, py - h, pz);
      var gz = f(px, py, pz + h) - f(px, py, pz - h);
      var g2 = gx * gx + gy * gy + gz * gz;
      if (!g2) break;
      var dv = (f(px, py, pz) * 2 * h) / g2;
      dv = Math.max(-cell, Math.min(cell, dv));
      px -= gx * dv;
      py -= gy * dv;
      pz -= gz * dv;
    }
    positions[q] = px;
    positions[q + 1] = py;
    positions[q + 2] = pz;
    var nx2 = f(px + h, py, pz) - f(px - h, py, pz);
    var ny2 = f(px, py + h, pz) - f(px, py - h, pz);
    var nz2 = f(px, py, pz + h) - f(px, py, pz - h);
    var nl = Math.hypot(nx2, ny2, nz2) || 1;
    normals[q] = nx2 / nl;
    normals[q + 1] = ny2 / nl;
    normals[q + 2] = nz2 / nl;
  }
  return { positions: positions, normals: normals, indices: new Uint32Array(idx) };
}

// Distance from p to the segment a-b, and how far along it p falls (0 to 1).
export function segmentDistance(p, a, b) {
  var ab = sub(b, a), ap = sub(p, a), t = Math.max(0, Math.min(1, dot(ap, ab) / dot(ab, ab)));
  var q = add(a, ab, t);
  return { d: Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), t: t };
}

// Skin weights: each vertex follows the bones whose segments it lies closest to, blended over a few
// millimetres so knuckles bend smoothly. segments: [{ a, b, ra, rb, bone }]. Up to four bones per vertex.
export function skinWeights(positions, segments, blend) {
  var n = positions.length / 3;
  var index = new Uint16Array(n * 4), weight = new Float32Array(n * 4);
  var ds = new Float32Array(segments.length);
  for (var v = 0; v < n; v++) {
    var p = [positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]];
    var best = Infinity;
    for (var s = 0; s < segments.length; s++) {
      var g = segments[s], sd = segmentDistance(p, g.a, g.b);
      ds[s] = sd.d - (g.ra + (g.rb - g.ra) * sd.t);
      if (ds[s] < best) best = ds[s];
    }
    // Gather weight per bone (several segments can share one).
    var acc = {};
    for (s = 0; s < segments.length; s++) {
      var w = Math.exp(-(ds[s] - best) / blend);
      if (w < 0.02) continue;
      acc[segments[s].bone] = Math.max(acc[segments[s].bone] || 0, w);
    }
    var list = Object.keys(acc).map(function (b) {
      return [Number(b), acc[b]];
    }).sort(function (x, y) {
      return y[1] - x[1];
    }).slice(0, 4);
    var tot = list.reduce(function (a, e) {
      return a + e[1];
    }, 0);
    for (var m = 0; m < list.length; m++) {
      index[v * 4 + m] = list[m][0];
      weight[v * 4 + m] = list[m][1] / tot;
    }
  }
  return { index: index, weight: weight };
}
