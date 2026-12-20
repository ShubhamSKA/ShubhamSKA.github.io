// An original right hand and arm, built from tapered capsules and ellipsoids for the 3D figures.
//
// Frame (metres): the origin is the middle of the wrist, +z runs along the arm toward the fingertips, +y is
// the back of the hand, and +x is the thumb side. With the palm down, +y is up.
import { roundCone, ellipsoid, rotate, norm, cross, add } from "./sdf.js";

var D = Math.PI / 180;

// The four fingers, index to little: knuckle centre, splay toward the thumb (degrees), bone lengths and
// radii at the knuckle, the two finger joints and the tip.
export var FINGERS = [
  { base: [0.0265, 0.003, 0.096], splay: 5, len: [0.041, 0.025, 0.020], r: [0.0094, 0.0086, 0.0077, 0.0069] },
  { base: [0.0080, 0.004, 0.099], splay: 0, len: [0.044, 0.028, 0.021], r: [0.0097, 0.0089, 0.0079, 0.0071] },
  { base: [-0.0105, 0.003, 0.095], splay: -5, len: [0.041, 0.027, 0.021], r: [0.0092, 0.0084, 0.0075, 0.0067] },
  { base: [-0.0270, 0.000, 0.086], splay: -11, len: [0.032, 0.021, 0.018], r: [0.0082, 0.0075, 0.0068, 0.0061] }
];
// The thumb starts at its base joint inside the ball of the thumb.
export var THUMB = {
  base: [0.017, -0.006, 0.014],
  dir: [0.50, -0.26, 0.82],
  nail: [0.80, 0.60, 0.0],
  len: [0.045, 0.033, 0.027],
  r: [0.0120, 0.0104, 0.0094, 0.0080]
};

// A finger as a chain of three bones. flex: [knuckle, middle joint, end joint] in degrees, toward the palm.
// Returns the joints, each bone's direction and the axis its joint turns about.
export function fingerChain(f, flex) {
  var dir0 = rotate([0, 0, 1], [0, 1, 0], f.splay * D);
  var axis = norm(cross([0, 1, 0], dir0));
  var joints = [f.base], dirs = [], ups = [], total = 0;
  for (var i = 0; i < 3; i++) {
    total += flex[i] * D;
    var d = rotate(dir0, axis, total);
    dirs.push(d);
    ups.push(rotate([0, 1, 0], axis, total));
    joints.push(add(joints[i], d, f.len[i]));
  }
  return { joints: joints, dirs: dirs, ups: ups, axis: axis, dir0: dir0 };
}

// The thumb the same way. Where it has to reach round something, flex can instead be its four joints as points.
export function thumbChain(t, flex) {
  if (flex[0].length) return {
    joints: flex,
    dirs: [0, 1, 2].map(function (i) {
      return norm(add(flex[i + 1], flex[i], -1));
    }),
    ups: [0, 1, 2].map(function () {
      return [0.35, -0.94, 0];
    })
  };
  var d0 = norm(t.dir);
  // The nail faces away from the palm; flexion swings the tip toward the palm and the fingers.
  var nail = norm(add(t.nail, d0, -(t.nail[0] * d0[0] + t.nail[1] * d0[1] + t.nail[2] * d0[2])));
  var axis = norm(cross(nail, d0));
  var joints = [t.base], dirs = [], ups = [], total = 0;
  for (var i = 0; i < 3; i++) {
    total += flex[i] * D;
    var d = rotate(d0, axis, total);
    dirs.push(d);
    ups.push(rotate(nail, axis, total));
    joints.push(add(joints[i], d, t.len[i]));
  }
  return { joints: joints, dirs: dirs, ups: ups, axis: axis, dir0: d0, nail: nail };
}

// Primitives for the hand, posed. pose: { fingers: [[k, m, e] x4], thumb: [b, k, e] } in degrees, or the
// thumb as points.
// Each finger bone is tagged with its bone number (1 + 3 * finger + joint; the thumb is 13 to 15, the palm
// and forearm 0) so the mesh can be skinned to the same chain later.
export function handPrims(pose) {
  var prims = [], segs = [];
  function push(p, k, bone, a, b, ra, rb) {
    p.k = k;
    prims.push(p);
    if (bone !== undefined) segs.push({ a: a, b: b, ra: ra, rb: rb, bone: bone });
  }
  // Wrist and palm.
  var wristA = [0, 0, -0.014], wristB = [0, 0.001, 0.016];
  push(roundCone(wristA, wristB, 0.0285, 0.0290, [0, 1, 0], 0.64), 0.012, 0, wristA, wristB, 0.025, 0.025);
  var palmA = [0.001, -0.001, 0.024], palmB = [0.0, 0.0, 0.074];
  push(roundCone(palmA, palmB, 0.030, 0.034, [0, 1, 0], 0.40), 0.012, 0, palmA, palmB, 0.016, 0.016);
  var wristPts = [[0.013, 0.002, 0.016], [0.004, 0.003, 0.014], [-0.006, 0.002, 0.016], [-0.015, 0.0, 0.02]];
  FINGERS.forEach(function (f, i) {
    push(roundCone(wristPts[i], add(f.base, [0, -0.001, -0.004]), 0.0085, 0.0098, [0, 1, 0], 0.78), 0.011, 0,
      wristPts[i], f.base, 0.009, 0.009);
    // The knuckle itself.
    push(ellipsoid(add(f.base, [0, 0.0012, -0.004]), [f.r[0] * 0.95, f.r[0] * 0.85, f.r[0] * 1.05]), 0.006);
  });
  // The fleshy pads either side of the palm.
  var t = thumbChain(THUMB, pose.thumb), tj = t.joints;
  function along(f) {
    return add(tj[0], add(tj[1], tj[0], -1), f);
  }
  // The ball of the thumb, and the web of muscle from it to the index finger's side of the palm.
  push(roundCone(add(along(0.12), [-0.006, -0.002, 0]), add(along(0.72), [-0.006, -0.001, 0]), 0.0125, 0.0110), 0.014);
  push(roundCone(along(0.55), [0.021, -0.003, 0.066], 0.0085, 0.0080), 0.016);
  push(ellipsoid([-0.025, -0.006, 0.050], [0.0115, 0.0115, 0.034], [1, 0, 0], [0, 1, 0]), 0.012);
  push(ellipsoid([0.000, -0.009, 0.082], [0.034, 0.008, 0.012]), 0.010);

  FINGERS.forEach(function (f, i) {
    var c = fingerChain(f, pose.fingers[i]);
    for (var j = 0; j < 3; j++) {
      var a = c.joints[j], b = c.joints[j + 1];
      push(roundCone(a, b, f.r[j], f.r[j + 1], c.ups[j], 0.86), j === 0 ? 0.007 : 0.0025, 1 + 3 * i + j, a, b,
        f.r[j], f.r[j + 1]);
    }
  });
  for (var j = 0; j < 3; j++) {
    var a = t.joints[j], b = t.joints[j + 1];
    push(roundCone(a, b, THUMB.r[j], THUMB.r[j + 1], t.ups[j], 0.84), j === 0 ? 0.012 : 0.003, 13 + j, a, b,
      THUMB.r[j], THUMB.r[j + 1]);
  }
  return { prims: prims, segs: segs };
}

// The forearm from the wrist back toward the elbow, `length` long, for the glove. Wider than it is deep.
export function forearmPrims(length) {
  var a = [0, 0, -0.010], m = [0, -0.002, -0.150], e = [0, 0.001, -length];
  var p1 = roundCone(a, m, 0.0285, 0.0375, [0, 1, 0], 0.68);
  var p2 = roundCone(m, e, 0.0375, 0.0350, [0, 1, 0], 0.74);
  p1.k = p2.k = 0.02;
  return {
    prims: [p1, p2],
    segs: [{ a: a, b: m, ra: 0.022, rb: 0.03, bone: 0 }, { a: m, b: e, ra: 0.03, rb: 0.028, bone: 0 }]
  };
}

// The whole arm, wrist to shoulder, in the same frame: elbow at z = -0.27, shoulder at z = -0.57. With the
// palm turned up (as the sleeve's wearer holds the weight) -y faces up, so the biceps is on the -y side.
export var ARM = { elbow: -0.272, shoulder: -0.575 };
export function armPrims() {
  var P = [];
  function push(p, k) {
    p.k = k;
    P.push(p);
  }
  var w = [0, 0, -0.010], belly = [0, -0.004, -0.165], el = [0, 0.004, ARM.elbow];
  push(roundCone(w, belly, 0.0285, 0.0395, [0, 1, 0], 0.70), 0.02);
  push(roundCone(belly, el, 0.0395, 0.0355, [0, 1, 0], 0.80), 0.02);
  // The elbow's point and the bones either side of it.
  push(ellipsoid([0, 0.026, ARM.elbow - 0.006], [0.013, 0.011, 0.016]), 0.012);
  push(ellipsoid([0.031, 0.008, ARM.elbow], [0.010, 0.010, 0.012]), 0.012);
  push(ellipsoid([-0.032, 0.008, ARM.elbow], [0.011, 0.010, 0.012]), 0.012);
  // Upper arm, with the biceps in front and the triceps behind.
  var sh = [0, 0.004, ARM.shoulder + 0.03];
  push(roundCone(el, sh, 0.034, 0.042, [1, 0, 0], 0.92), 0.025);
  push(ellipsoid([0, -0.020, -0.400], [0.029, 0.021, 0.088]), 0.03);
  push(ellipsoid([0, 0.019, -0.440], [0.031, 0.021, 0.092]), 0.03);
  // The shoulder cap.
  push(ellipsoid([0, 0.002, ARM.shoulder + 0.01], [0.050, 0.048, 0.058]), 0.03);
  return P;
}

// Where a sleeve, a strap or a board sits on the arm: the surface point at distance z along the arm and at
// angle deg around it, measured from the back of the hand (+y) toward the thumb side (+x).
export function aroundArm(deg) {
  return [Math.sin(deg * D), Math.cos(deg * D), 0];
}
