// The ParkinSims glove in 3D: a right hand with the five actuator nodes (the team's own CAD, from the
// poster) wrapped over the top of the wrist on a padded brace, a line from each servo horn to a band on its
// finger, and the IMU behind them. demo.js runs the boards and calls render3d() every frame.
//
// The servo horns turn by exactly the commanded angle. The fingers follow at 1.25 degrees per degree of
// servo travel, an estimate from the horn's 15 mm arm and the line's 12 mm lever about the knuckle.
import { THREE, createViewer, skinnedHand, skinMaterial, fabricMaterial, plastic, metal, tube, alongSurface,
  placeOn, loadPacked, ndc, meshField } from "/js/body3d.js";
import { field, trace, normalAt, roundCone, gradient } from "/js/sdf.js";
import { forearmPrims, handPrims, FINGERS, THUMB, fingerChain, thumbChain } from "/js/body-parts.js";

var fig = document.getElementById("demo-parkinsims");
var host = fig && fig.querySelector(".psHand3d");
var api = window.ParkinSimsDemo;
var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

var REST = { mcp: 18, pip: 24, dip: 12 }; // a relaxed hand, palm down
var FINGER_PER_DEG = 1.25;
var THUMB_REST = [6, 16, 14];

function webgl() {
  try {
    var c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch (e) {
    return false;
  }
}

if (host && api && webgl()) build().catch(function (e) {
  host.classList.remove("is3d");
  console.error(e);
});

async function build() {
  // Let the page paint before the hand is meshed.
  await new Promise(function (r) {
    requestAnimationFrame(function () {
      setTimeout(r, 0);
    });
  });
  var parts = await loadPacked("/projects/parkinsims/node.bin");

  var view = createViewer(host, {
    fov: 30,
    position: [0.25, 0.332, 0.367],
    target: [0.0, -0.008, 0.035],
    zoom: true,
    minDistance: 0.1,
    maxDistance: 0.8
  });
  host.classList.add("is3d");
  api.view = view;
  var scene = view.scene, camera = view.camera, canvas = view.renderer.domElement;
  var arm = new THREE.Group();
  scene.add(arm);

  // ---- the hand and forearm, skinned to its finger bones ----
  var fa = forearmPrims(0.27);
  var hand = skinnedHand(skinMaterial(0xd6a07c), fa,
    { min: [-0.058, -0.058, -0.28], max: [0.098, 0.042, 0.205] }, 0.0023);
  arm.add(hand.mesh);

  // The forearm on its own, for things that sit on it.
  var wrist = roundCone([0, 0, -0.014], [0, 0.001, 0.016], 0.0285, 0.0290, [0, 1, 0], 0.64);
  wrist.k = 0.012;
  var armF = field([wrist].concat(fa.prims), 0.012);

  // ---- the padded brace the nodes are strapped to ----
  var Z0 = -0.100, Z1 = -0.004;
  function braceF(x, y, z) {
    return Math.max(armF(x, y, z) - 0.0065, Math.max(Z0 - z, z - Z1));
  }
  var brace = new THREE.Mesh(meshField(braceF, [-0.06, -0.05, Z0 - 0.004], [0.06, 0.05, Z1 + 0.004], 0.002),
    fabricMaterial(0x26282c));
  arm.add(brace);

  // Five nodes side by side over the top of the wrist, by arc length around the brace, centred on the back
  // of the wrist: thumb on the thumb side, then index, middle, ring and little finger.
  var ZC = -0.052, STEP = 0.0372;
  var ring = [];
  for (var a = -180; a < 180; a += 1) {
    var r = a * Math.PI / 180, dir = [Math.sin(r), Math.cos(r), 0];
    var hit = trace(braceF, [dir[0] * 0.12, dir[1] * 0.12, ZC], [-dir[0], -dir[1], 0], 0.2);
    ring.push({ a: a, p: hit });
  }
  var arc = [0], zero = 180;
  for (var i = 1; i < ring.length; i++) {
    var p0 = ring[i - 1].p, p1 = ring[i].p;
    arc.push(arc[i - 1] + Math.hypot(p1[0] - p0[0], p1[1] - p0[1]));
  }
  function atArc(s) {
    var want = arc[zero] + s;
    for (var k = 1; k < arc.length; k++) {
      if (arc[k] >= want) {
        var t = (want - arc[k - 1]) / (arc[k] - arc[k - 1]);
        var q0 = ring[k - 1].p, q1 = ring[k].p;
        return [q0[0] + (q1[0] - q0[0]) * t, q0[1] + (q1[1] - q0[1]) * t, ZC];
      }
    }
    return ring[ring.length - 1].p;
  }
  // Channels 0 to 3 are fingers 1 to 4 (index to little), channel 4 the thumb.
  var SLOT = [1, 0, -1, -2, 2];

  // The CAD colours the shell grey; the printed ones are white.
  var shellMat = new THREE.MeshStandardMaterial({ color: 0xf1f0ec, flatShading: true, roughness: 0.62, transparent: true });
  var innerMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.45 });
  var lineMat = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.4 });
  var leadMats = [plastic(0x6b3f1d, 0.5), plastic(0xc8302a, 0.5), plastic(0xf0a020, 0.5)];
  var bandMat = fabricMaterial(0x161616, { side: THREE.DoubleSide });
  var steel = metal();

  var nodes = [];
  for (var ch = 0; ch < 5; ch++) {
    var holder = new THREE.Group();
    var node = new THREE.Group();
    // Model origin: the housing's middle, on its skin side (the bottom plate is 5.3 mm below the CAD origin).
    node.position.set(0, 0.0053, 0.017);
    holder.add(node);
    node.add(new THREE.Mesh(parts.shell, shellMat));
    node.add(new THREE.Mesh(parts.inner, innerMat));
    var pivot = new THREE.Group();
    pivot.position.set(0.008, 0, -0.031);
    node.add(pivot);
    var horn = new THREE.Mesh(parts.horn, innerMat);
    horn.position.set(-0.008, 0, 0.031);
    pivot.add(horn);
    var tip = new THREE.Object3D();
    tip.position.set(-0.0007, 0.0006, -0.0434);
    horn.add(tip);
    var exit = new THREE.Object3D();
    exit.position.set(0, 0.002, -0.0565);
    node.add(exit);
    var reel = new THREE.Object3D();
    reel.position.set(0, 0.001, 0);
    node.add(reel);
    var at = atArc(SLOT[ch] * STEP);
    placeOn(holder, braceF, at, [0, 0, -1], 0);
    arm.add(holder);
    nodes.push({ holder: holder, node: node, pivot: pivot, tip: tip, exit: exit, reel: reel, at: at });
  }

  // ---- the servo leads, off up the forearm ----
  scene.updateMatrixWorld(true);
  var v = new THREE.Vector3();
  // Up out of the servo, back over the housing's lid, down off its far end and along the forearm,
  // following the skin closely enough not to cut through where the arm swells.
  nodes.forEach(function (n) {
    var theta = Math.atan2(n.at[0], n.at[1]), middle = Math.abs(theta) < 0.1;
    [-1, 0, 1].forEach(function (o, k) {
      var x = o * 0.0012;
      var pts = [
        [0.008 + x, 0.0285, -0.0196],
        [0.007 + x, 0.034, -0.010],
        [0.004 + x, 0.024, 0.028],
        [(middle ? 0.009 : 0.002) + x, 0.012, 0.047]
      ].map(function (q) {
        return n.holder.localToWorld(v.set(q[0], q[1], q[2])).toArray();
      });
      for (var j = 0; j <= 16; j++) {
        // The middle one goes round the IMU's board.
        var z = -0.112 - 0.158 * j / 16;
        var ang = (middle ? -0.55 + 0.3 * j / 16 : theta * (0.88 - 0.48 * j / 16)) + o * 0.03;
        var h = trace(armF, [Math.sin(ang) * 0.12, Math.cos(ang) * 0.12, z], [-Math.sin(ang), -Math.cos(ang), 0], 0.2);
        var nn = normalAt(armF, h);
        pts.push([h[0] + nn[0] * 0.0015, h[1] + nn[1] * 0.0015, h[2] + nn[2] * 0.0015]);
      }
      arm.add(tube(pts, 0.00055, leadMats[k], 120));
    });
  });

  // ---- the IMU, on the forearm behind the brace ----
  var imu = new THREE.Group();
  var pcb = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.0016, 0.020), plastic(0x2a2f8c, 0.6));
  pcb.position.y = 0.0008;
  var chip = new THREE.Mesh(new THREE.BoxGeometry(0.0035, 0.001, 0.003), plastic(0x111111, 0.4));
  chip.position.set(0, 0.0021, 0.002);
  imu.add(pcb, chip);
  var imuAt = trace(armF, [0, 0.12, -0.122], [0, -1, 0], 0.2);
  placeOn(imu, armF, imuAt, [0, 0, 1], 0.0006);
  arm.add(imu);
  var imuLeads = [0x111111, 0xc8302a, 0x2f6fd6, 0xe2c021];
  imuLeads.forEach(function (c, k) {
    var o = (k - 1.5) * 0.0013;
    var pts = alongSurface(armF, [o, 0.03, -0.132], [o * 1.5, 0.03, -0.27], 0.0016, 10);
    arm.add(tube(pts, 0.0005, plastic(c, 0.5), 48));
  });

  // ---- a band on each finger, with an eyelet the line ties to ----
  var eyelets = [];
  function band(boneIndex, joint, dir, up, rr, at) {
    var bone = hand.bones[boneIndex];
    var g = new THREE.Group();
    var centre = [joint[0] + dir[0] * at, joint[1] + dir[1] * at, joint[2] + dir[2] * at];
    g.position.set(centre[0] - joint[0], centre[1] - joint[1], centre[2] - joint[2]);
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3().fromArray(dir));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(rr + 0.0011, rr + 0.0011, 0.009, 28, 1, true), bandMat));
    // The eyelet on the back of the band, standing up so the line runs through it along the finger.
    var upL = new THREE.Vector3().fromArray(up).applyQuaternion(g.quaternion.clone().invert());
    var eye = new THREE.Mesh(new THREE.TorusGeometry(0.0017, 0.0005, 8, 16), steel);
    eye.position.copy(upL).multiplyScalar(rr * 0.9 + 0.0028);
    eye.rotation.x = Math.PI / 2;
    g.add(eye);
    var tie = new THREE.Object3D();
    tie.position.copy(upL).multiplyScalar(rr * 0.9 + 0.0042);
    g.add(tie);
    bone.add(g);
    return tie;
  }
  FINGERS.forEach(function (f, i) {
    var c = fingerChain(f, [0, 0, 0]);
    eyelets[i] = band(1 + 3 * i, c.joints[0], c.dirs[0], c.ups[0], (f.r[0] + f.r[1]) / 2, f.len[0] * 0.58);
  });
  var tc = thumbChain(THUMB, [0, 0, 0]);
  eyelets[4] = band(14, tc.joints[1], tc.dirs[1], tc.ups[1], (THUMB.r[1] + THUMB.r[2]) / 2, THUMB.len[1] * 0.5);

  // ---- the lines: to the horn and the reel inside the housing, and over the hand to the ring outside ----
  var lineGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
  function strand(r) {
    var m = new THREE.Mesh(lineGeo, lineMat);
    m.userData.r = r;
    arm.add(m);
    return m;
  }
  var A = new THREE.Vector3(), Bv = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  function stretch(m, a, b) {
    m.position.copy(a).add(b).multiplyScalar(0.5);
    var d = Bv.copy(b).sub(a), len = d.length();
    m.quaternion.setFromUnitVectors(Y, d.divideScalar(len || 1));
    m.scale.set(m.userData.r, len, m.userData.r);
  }
  var strands = nodes.map(function () {
    return { toHorn: strand(0.0003), toReel: strand(0.0003) };
  });
  // Outside, each line runs taut from its housing to its ring, over the hand rather than through it: a chain of
  // points pulled straight and then pushed clear of the skin, starting each frame from where it last lay.
  var LINKS = 22, CLEAR = 0.0011;
  var outside = new THREE.InstancedMesh(lineGeo, lineMat, 5 * LINKS);
  outside.frustumCulled = false;
  arm.add(outside);
  var paths = nodes.map(function () {
    return null;
  });
  var unit = new THREE.Vector3(), mid = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3();
  var place = new THREE.Matrix4(), LINE_R = 0.00035;
  function drape(c, from, to, f) {
    var p = paths[c], fresh = !p, i, k;
    if (fresh) {
      p = paths[c] = [];
      for (i = 0; i <= LINKS; i++) p.push([0, 1, 2].map(function (a) {
        return from[a] + (to[a] - from[a]) * i / LINKS;
      }));
    }
    p[0] = from;
    p[LINKS] = to;
    for (var pass = fresh ? 160 : 10; pass > 0; pass--) {
      for (i = 1; i < LINKS; i++) {
        var q = p[i], a = p[i - 1], b = p[i + 1];
        for (k = 0; k < 3; k++) q[k] = (a[k] + b[k]) / 2;
        var d = f(q[0], q[1], q[2]) - CLEAR;
        if (d >= 0) continue;
        var g = gradient(f, q[0], q[1], q[2]), g2 = (g[0] * g[0] + g[1] * g[1] + g[2] * g[2]) / 2e-4;
        if (g2) for (k = 0; k < 3; k++) q[k] -= g[k] * d / g2;
      }
    }
    for (i = 0; i < LINKS; i++) {
      A.fromArray(p[i]);
      unit.fromArray(p[i + 1]).sub(A);
      mid.copy(A).addScaledVector(unit, 0.5);
      var len = unit.length();
      turn.setFromUnitVectors(Y, unit.divideScalar(len || 1));
      outside.setMatrixAt(c * LINKS + i, place.compose(mid, turn, size.set(LINE_R, len * 1.04, LINE_R)));
    }
  }
  function local(o, out) {
    o.getWorldPosition(out);
    return arm.worldToLocal(out);
  }

  // The housings are see-through, to show each horn pulling its line against the reel.
  shellMat.opacity = 0.22;
  shellMat.depthWrite = false;
  shellMat.needsUpdate = true;
  host.addEventListener("dblclick", view.resetView);

  // ---- grabbing the hand moves it, which the IMU reads ----
  var grabbable = [hand.mesh, brace].concat(nodes.map(function (n) {
    return n.holder;
  }));
  var ray = new THREE.Raycaster(), plane = new THREE.Plane(), hitP = new THREE.Vector3();
  var drag = null, offset = new THREE.Vector3(), vel = new THREE.Vector3();
  function pick(e) {
    ray.setFromCamera(ndc(e, canvas), camera);
    return ray.intersectObjects(grabbable, true)[0];
  }
  host.addEventListener("pointerdown", function (e) {
    if (e.button !== 0) return;
    var h = pick(e);
    if (!h) return;
    e.stopPropagation();
    e.preventDefault();
    if (api.interrupt) api.interrupt();
    plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()).negate(), h.point);
    drag = { id: e.pointerId, from: h.point.clone().sub(arm.position), x: e.clientX, y: e.clientY };
    try {
      host.setPointerCapture(e.pointerId);
    } catch (err) { /* a pointer the browser no longer tracks */ }
    host.classList.add("isGrabbing");
  }, true);
  var lastHover = 0;
  host.addEventListener("pointermove", function (e) {
    if (drag && e.pointerId === drag.id) {
      api.addTravel(Math.hypot(e.clientX - drag.x, e.clientY - drag.y) / (canvas.clientWidth || 1));
      drag.x = e.clientX;
      drag.y = e.clientY;
      ray.setFromCamera(ndc(e, canvas), camera);
      if (ray.ray.intersectPlane(plane, hitP)) {
        offset.copy(hitP).sub(drag.from);
        if (offset.length() > 0.04) offset.setLength(0.04);
      }
      return;
    }
    var now = performance.now();
    if (e.pointerType === "mouse" && now - lastHover > 120) {
      lastHover = now;
      host.classList.toggle("canGrab", !!pick(e));
    }
  });
  function release(e) {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    host.classList.remove("isGrabbing");
  }
  host.addEventListener("pointerup", release);
  host.addEventListener("pointercancel", release);

  // ---- every frame ----
  var angles = new Array(16).fill(0);
  var P = new THREE.Vector3(), Q = new THREE.Vector3(), R = new THREE.Vector3();
  api.render3d = function (dt) {
    var cmd = api.boards.angles();
    for (var c = 0; c < 5; c++) {
      var dev = reduce || cmd[c] === null ? 0 : cmd[c] - 90;
      nodes[c].pivot.rotation.y = dev * Math.PI / 180;
      var pull = FINGER_PER_DEG * dev;
      if (c < 4) {
        angles[1 + 3 * c] = REST.mcp - pull;
        angles[2 + 3 * c] = REST.pip - 0.25 * pull;
        angles[3 + 3 * c] = REST.dip;
      } else {
        angles[13] = THUMB_REST[0] - 0.4 * pull;
        angles[14] = THUMB_REST[1] - 0.8 * pull;
        angles[15] = THUMB_REST[2];
      }
    }
    hand.pose(angles);
    // The hand springs back to where it was once let go.
    var s = Math.min(dt, 50) / 1000;
    if (drag) {
      vel.copy(offset).sub(arm.position).divideScalar(Math.max(s, 1e-3));
      arm.position.copy(offset);
    } else {
      // It springs toward where the autopilot's wearer is reaching, or home.
      var aim = api.autoOffset;
      if (aim) P.fromArray(aim).sub(arm.position).negate();
      else P.copy(arm.position);
      vel.addScaledVector(P, -900 * s).multiplyScalar(Math.exp(-14 * s));
      arm.position.addScaledVector(vel, s);
      offset.copy(arm.position);
    }
    arm.updateMatrixWorld(true);
    var skinNow = field(handPrims({
      fingers: [0, 1, 2, 3].map(function (i) {
        return angles.slice(1 + 3 * i, 4 + 3 * i);
      }),
      thumb: angles.slice(13)
    }).prims, 0.01);
    function solid(x, y, z) {
      return Math.min(skinNow(x, y, z), braceF(x, y, z));
    }
    for (c = 0; c < 5; c++) {
      var n = nodes[c], st = strands[c];
      local(eyelets[c], P);
      local(n.exit, Q);
      drape(c, Q.toArray(), P.toArray(), solid);
      if (st.toHorn.visible) {
        local(n.tip, R);
        stretch(st.toHorn, Q, R);
        local(n.reel, P);
        stretch(st.toReel, R, P);
      }
    }
    outside.instanceMatrix.needsUpdate = true;
    view.render();
  };
  fig.classList.add("has3d");
}
