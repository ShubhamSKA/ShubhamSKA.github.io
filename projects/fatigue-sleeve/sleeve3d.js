// The sleeve in 3D: a right arm held out palm up with a dumbbell, in a black compression sleeve carrying the
// RP2350 board, slide potentiometer, button, RGB LED and buzzer on the forearm, the MyoWare beside them, the
// MPU6050 next to the electrodes. The two EMG electrodes on the biceps, the reference at the elbow and the
// MAX30102 under the biceps are inside the sleeve, on the skin, seen through translucent fabric. demo.js runs the simulation and calls render3d() every frame; the arm, the light,
// the buzzer and the slider follow it.
import { THREE, createViewer, skinMaterial, fabricMaterial, plastic, metal, tube, alongSurface, placeOn, ndc,
  meshField } from "/js/body3d.js";
import { field, smin, ellipsoid, project } from "/js/sdf.js";
import { handPrims, armPrims } from "/js/body-parts.js";

var fig = document.getElementById("demo-sleeve");
var host = fig && fig.querySelector(".fsView3d");
var api = window.SleeveDemo;
var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
var D = Math.PI / 180;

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

function canvasTexture(w, h, draw) {
  var c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"), w, h);
  var t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// A box sitting on its base (y = 0 is its underside).
function block(w, h, d, mat) {
  var g = new THREE.BoxGeometry(w, h, d);
  g.translate(0, h / 2, 0);
  return new THREE.Mesh(g, mat);
}
function disc(r, h, mat, seg) {
  var g = new THREE.CylinderGeometry(r, r, h, seg || 24);
  g.translate(0, h / 2, 0);
  return new THREE.Mesh(g, mat);
}

async function build() {
  await new Promise(function (r) {
    requestAnimationFrame(function () {
      setTimeout(r, 0);
    });
  });
  var view = createViewer(host, {
    fov: 30,
    position: [-0.9, 0.14, 1.02],
    target: [0, -0.36, 0],
    zoom: true,
    minDistance: 0.14,
    maxDistance: 2.4
  });
  host.classList.add("is3d");
  api.view = view;
  var scene = view.scene, camera = view.camera, canvas = view.renderer.domElement;

  // The arm turns at the shoulder. rig.rotation.x is 90 degrees less the elevation: hanging at 0, straight
  // out at 90. Inside, the arm's own frame (see body-parts.js) is turned palm up.
  var rig = new THREE.Group();
  scene.add(rig);
  var inner = new THREE.Group();
  inner.rotation.z = Math.PI;
  rig.add(inner);
  var arm = new THREE.Group();
  arm.position.set(0, -0.004, 0.575);
  inner.add(arm);

  // ---- the arm and the fist ----
  // Each finger bends until its bones rest on the handle, and the thumb closes over them.
  var BAR = { r: 0.0135, y: -0.0286, z: 0.092 };
  var FIST = {
    fingers: [[55, 81, 41.5], [62, 83.5, 51], [53.5, 81, 51.5], [34, 58.5, 55]],
    thumb: [[0.017, -0.006, 0.014], [0.034, -0.036, 0.043], [0.028, -0.058, 0.067], [0.010, -0.0655, 0.0855]]
  };
  var hand = handPrims(FIST);
  var bodyF = field(hand.prims.concat(armPrims()), 0.012);
  var skin = skinMaterial(0xc99474);
  // Skin only where the sleeve leaves it showing: the hand, and a band above the sleeve, cut flat.
  arm.add(new THREE.Mesh(meshField(bodyF, [-0.065, -0.09, -0.03], [0.1, 0.05, 0.17], 0.002), skin));
  arm.add(new THREE.Mesh(meshField(function (x, y, z) {
    return Math.max(bodyF(x, y, z), -0.545 - z);
  }, [-0.07, -0.07, -0.555], [0.07, 0.07, -0.48], 0.0025), skin));

  // Where a part sits: the surface f at distance z along the arm, at an angle around it measured from the
  // front of the arm (the palm side, -y) toward the thumb side (+x).
  // The arm's fields overstate distances across its flattened forearm, so a sphere trace can step right
  // through it: march in by a millimetre at a time instead, then bisect.
  function onSurface(f, z, deg) {
    var r = deg * D, dx = Math.sin(r), dy = -Math.cos(r), out = 0.12, t = out;
    for (; t > 0; t -= 0.001) {
      if (f(dx * t, dy * t, z) < 0) break;
      out = t;
    }
    var lo = t, hi = out;
    for (var i = 0; i < 24; i++) {
      var mid = (lo + hi) / 2;
      if (f(dx * mid, dy * mid, z) < 0) lo = mid;
      else hi = mid;
    }
    return [dx * hi, dy * hi, z];
  }
  function onSleeve(z, deg) {
    return onSurface(sleeveF, z, deg);
  }
  var parts = [];
  function part(o, label) {
    o.userData.label = label;
    parts.push(o);
    if (!o.parent) arm.add(o);
    return o;
  }

  // Where the sensors and the strap sit, as on the team's own model of the sleeve: angles from the front of the
  // arm toward the thumb. The strap goes round just above the elbow, over the IMU and the biceps electrodes.
  var AT = {
    mid: [-0.338, 0], end: [-0.31, 0], ref: [-0.272, 86], imu: [-0.325, 42], ppg: [-0.372, 150],
    strap: [-0.356, -0.294], entry: [-0.282, 34], port: [-0.34, 53]
  };

  // ---- the electrodes, on the skin inside the sleeve: two on the biceps and the reference at the elbow ----
  var bumps = [];
  function electrode(z, deg, lead, label) {
    var e = new THREE.Group();
    var basis = placeOn(e, bodyF, onSurface(bodyF, z, deg), [0, 0, -1], 0.0002);
    e.add(disc(0.012, 0.0012, plastic(0xf2f2ee, 0.85), 36));
    var gel = disc(0.004, 0.0002, plastic(0xc9c9c2, 0.6));
    gel.position.y = 0.0012;
    var snap = new THREE.Mesh(new THREE.SphereGeometry(0.0032, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), metal());
    snap.position.y = 0.0012;
    var clip = block(0.007, 0.0026, 0.009, plastic(lead, 0.5));
    clip.position.set(0, 0.002, 0.0035);
    e.add(gel, snap, clip);
    arm.add(e);
    // The sleeve stretches over the snap and the lead's clip: a low, rounded lump in the fabric.
    var c = e.position.clone().addScaledVector(basis.along, 0.0025);
    bumps.push(ellipsoid(c.toArray(), [0.0042, 0.009, 0.012], basis.normal.toArray(), basis.across.toArray()));
    return part(e, label);
  }
  var eMid = electrode(AT.mid[0], AT.mid[1], 0xd23a2a, "EMG electrode, middle of the biceps, inside the sleeve");
  var eEnd = electrode(AT.end[0], AT.end[1], 0x2f6fd6, "EMG electrode, end of the biceps, inside the sleeve");
  var eRef = electrode(AT.ref[0], AT.ref[1], 0x1a1a1a, "Reference electrode, at the elbow, inside the sleeve");

  // ---- the pulse sensor under the biceps, also on the skin: its window faces in, its parts face out ----
  var ppg = new THREE.Group();
  var ppgBasis = placeOn(ppg, bodyF, onSurface(bodyF, AT.ppg[0], AT.ppg[1]), [0, 0, -1], 0.0002);
  ppg.add(block(0.014, 0.0012, 0.016, plastic(0x6a2a8c, 0.5)));
  [[-0.003, -0.004], [0.003, 0.002], [-0.002, 0.005]].forEach(function (q) {
    var c = block(0.0025, 0.0008, 0.002, plastic(0x141414, 0.4));
    c.position.set(q[0], 0.0012, q[1]);
    ppg.add(c);
  });
  arm.add(ppg);
  part(ppg, "MAX30102 pulse sensor, inside the sleeve against the skin");
  bumps.push(ellipsoid(ppg.position.toArray(), [0.0028, 0.0095, 0.0105], ppgBasis.normal.toArray(),
    ppgBasis.across.toArray()));
  // The skin with the electrodes' lumps, which the sleeve follows.
  function underF(x, y, z) {
    var d = bodyF(x, y, z);
    for (var i = 0; i < bumps.length; i++) {
      var b = bumps[i];
      if (x < b.min[0] - 0.012 || y < b.min[1] - 0.012 || z < b.min[2] - 0.012 ||
        x > b.max[0] + 0.012 || y > b.max[1] + 0.012 || z > b.max[2] + 0.012) continue;
      d = smin(d, b.d(x, y, z), 0.006);
    }
    return d;
  }

  // ---- the sleeve, 2 mm proud of the skin from the wrist to high on the upper arm, and its red strap ----
  var Z0 = -0.505, Z1 = -0.004;
  function sleeveF(x, y, z) {
    return Math.max(underF(x, y, z) - 0.002, Math.max(Z0 - z, z - Z1));
  }
  var sleeveMat = fabricMaterial(0x1d1e21);
  arm.add(new THREE.Mesh(meshField(sleeveF, [-0.065, -0.065, Z0 - 0.004], [0.065, 0.065, Z1 + 0.004], 0.0028),
    sleeveMat));
  // Snug round the sleeve, and lifted a little where the IMU is under it.
  var strapF = function (x, y, z) {
    var off = Math.atan2(x, -y) - AT.imu[1] * D, along = (z - AT.imu[0]) / 0.024;
    var lift = 0.0072 + 0.006 * Math.exp(-(along * along + off * off / 0.25));
    return Math.max(bodyF(x, y, z) - lift, AT.strap[0] - z, z - AT.strap[1]);
  };
  var strap = new THREE.Mesh(meshField(strapF, [-0.072, -0.072, AT.strap[0] - 0.006], [0.072, 0.072, AT.strap[1] + 0.006],
    0.0022), fabricMaterial(0xb3171c, { sheenColor: new THREE.Color(0xff7a7a), transparent: true, opacity: 0.5,
    depthWrite: false }));
  strap.userData.label = "Velcro strap";
  arm.add(strap);

  // ---- the forearm board: perfboard, Pico 2, slide potentiometer, button, LED and buzzer ----
  // Board frame: x across the arm, y out of it, z along it toward the elbow.
  var board = new THREE.Group();
  placeOn(board, sleeveF, onSleeve(-0.15, 0), [0, 0, -1], 0.0015);
  arm.add(board);
  var BW = 0.052, BL = 0.072;
  var perfTex = canvasTexture(416, 576, function (g, w, h) {
    g.fillStyle = "#f3f1ea";
    g.fillRect(0, 0, w, h);
    var px = w / (BW / 0.00254), py = h / (BL / 0.00254);
    g.fillStyle = "#b9894c";
    for (var i = 0.5; i < BW / 0.00254; i++) {
      for (var j = 0.5; j < BL / 0.00254; j++) {
        g.beginPath();
        g.arc(i * px, j * py, px * 0.26, 0, 7);
        g.fill();
      }
    }
    g.fillStyle = "#222";
    for (i = 0.5; i < BW / 0.00254; i++) {
      for (j = 0.5; j < BL / 0.00254; j++) {
        g.beginPath();
        g.arc(i * px, j * py, px * 0.12, 0, 7);
        g.fill();
      }
    }
    g.fillStyle = "#d8423a";
    g.fillRect(px * 1.0, 0, 3, h);
    g.fillRect(w - px * 1.0 - 3, 0, 3, h);
    g.fillStyle = "#3a6fd8";
    g.fillRect(px * 2.0, 0, 3, h);
    g.fillRect(w - px * 2.0 - 3, 0, 3, h);
  });
  var perf = block(BW, 0.0016, BL, new THREE.MeshStandardMaterial({ map: perfTex, roughness: 0.7 }));
  board.add(perf);
  part(board, "Perfboard");

  var pico = new THREE.Group();
  pico.position.set(0, 0.0016 + 0.0085, 0.009);
  var picoTex = canvasTexture(168, 408, function (g, w, h) {
    g.fillStyle = "#1f7a3f";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#d9b45a";
    for (var k = 0; k < 20; k++) {
      var y = (k + 0.5) * (h / 20);
      g.beginPath();
      g.arc(7, y, 5, 0, 7);
      g.arc(w - 7, y, 5, 0, 7);
      g.fill();
    }
    g.fillStyle = "#e9efe9";
    g.font = "bold 28px Arial";
    g.save();
    g.translate(w / 2 + 10, h * 0.62);
    g.rotate(-Math.PI / 2);
    g.fillText("Pico 2", 0, 0);
    g.restore();
  });
  pico.add(block(0.021, 0.001, 0.051, new THREE.MeshStandardMaterial({ map: picoTex, roughness: 0.5 })));
  var chip = block(0.007, 0.0009, 0.007, plastic(0x111111, 0.35));
  chip.position.set(0, 0.001, -0.002);
  var usb = block(0.008, 0.0028, 0.006, metal());
  usb.position.set(0, 0.001, 0.0235);
  pico.add(chip, usb);
  // Header strips under it.
  [-0.0089, 0.0089].forEach(function (x) {
    var hd = block(0.0025, 0.0085, 0.05, plastic(0x141414, 0.5));
    hd.position.set(x, -0.0085, 0);
    pico.add(hd);
  });
  board.add(pico);
  part(pico, "Raspberry Pi Pico 2 (RP2350)");

  // Slide potentiometer along the board's edge, its knob set by the set point.
  var pot = new THREE.Group();
  pot.position.set(-0.019, 0.0016, 0.0);
  pot.add(block(0.009, 0.0065, 0.06, plastic(0x2a2b2e, 0.5)));
  var slot = block(0.0018, 0.0002, 0.05, plastic(0x050505, 0.8));
  slot.position.y = 0.0065;
  pot.add(slot);
  var knob = block(0.0095, 0.008, 0.011, plastic(0x8d9196, 0.55));
  knob.position.y = 0.0065;
  pot.add(knob);
  board.add(pot);
  part(pot, "Slide potentiometer: the fatigue set point");

  var button = new THREE.Group();
  button.position.set(0.018, 0.0016, 0.004);
  button.add(block(0.006, 0.0034, 0.006, plastic(0x1a1a1a, 0.5)));
  var cap = disc(0.0018, 0.0016, plastic(0x3b3d42, 0.5));
  cap.position.y = 0.0034;
  button.add(cap);
  board.add(button);
  part(button, "The button: once to exercise, twice to calibrate");

  var led = new THREE.Group();
  led.position.set(0.004, 0.0016, -0.027);
  var ledMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.15, transmission: 0.6, thickness: 0.003,
    emissive: 0x000000, emissiveIntensity: 1 });
  var ledBody = disc(0.0025, 0.005, ledMat);
  var dome = new THREE.Mesh(new THREE.SphereGeometry(0.0025, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), ledMat);
  dome.position.y = 0.005;
  led.add(ledBody, dome);
  var glowTex = canvasTexture(64, 64, function (g, w) {
    var gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    gr.addColorStop(0, "rgba(255,255,255,1)");
    gr.addColorStop(0.25, "rgba(255,255,255,0.45)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, w, w);
  });
  var glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending,
    depthWrite: false, transparent: true, opacity: 0 }));
  glow.position.y = 0.006;
  glow.scale.setScalar(0.03);
  led.add(glow);
  var ledLight = new THREE.PointLight(0xffffff, 0, 0.12, 2);
  ledLight.position.y = 0.008;
  led.add(ledLight);
  board.add(led);
  part(led, "RGB LED");

  var buzz = new THREE.Group();
  buzz.position.set(0.016, 0.0016, -0.024);
  buzz.add(disc(0.006, 0.0095, plastic(0x161616, 0.45), 32));
  var hole = disc(0.0012, 0.0002, plastic(0x000000, 0.9));
  hole.position.y = 0.0095;
  buzz.add(hole);
  var wave = new THREE.Mesh(new THREE.RingGeometry(0.0065, 0.0075, 40),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
  wave.rotation.x = -Math.PI / 2;
  wave.position.y = 0.0097;
  buzz.add(wave);
  board.add(buzz);
  part(buzz, "Buzzer");

  // A few of the jumpers on the board.
  var jumper = [0xd23a2a, 0xf07d1d, 0x1a1a1a, 0x2f9e44, 0x7d4bc4];
  [[[-0.006, 0.019], [0.012, -0.02]], [[0.006, 0.02], [-0.016, -0.03]], [[0.008, -0.016], [0.02, 0.026]],
    [[-0.008, -0.012], [0.004, -0.03]], [[0.009, 0.004], [0.022, 0.03]]].forEach(function (s, i) {
    var a = s[0], b = s[1];
    board.add(tube([[a[0], 0.0018, a[1]], [(a[0] + b[0]) / 2, 0.016, (a[1] + b[1]) / 2], [b[0], 0.0018, b[1]]],
      0.0005, plastic(jumper[i], 0.5), 24));
  });

  // ---- the MyoWare beside the board ----
  var myo = new THREE.Group();
  placeOn(myo, sleeveF, onSleeve(-0.152, 54), [0, 0, -1], 0.0012);
  var myoShape = new THREE.Shape();
  myoShape.absarc(0, 0.016, 0.0095, 0, Math.PI, false);
  myoShape.absarc(0, -0.016, 0.0095, Math.PI, Math.PI * 2, false);
  var myoGeo = new THREE.ExtrudeGeometry(myoShape, { depth: 0.0016, bevelEnabled: false, curveSegments: 20 });
  myoGeo.rotateX(-Math.PI / 2);
  myo.add(new THREE.Mesh(myoGeo, plastic(0xc8252b, 0.45)));
  [-0.014, 0.014].forEach(function (z) {
    var snap = new THREE.Mesh(new THREE.SphereGeometry(0.0042, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), metal());
    snap.position.set(0, 0.0016, z);
    myo.add(snap);
  });
  var jack = block(0.008, 0.006, 0.009, plastic(0x141414, 0.5));
  jack.position.set(0.009, 0.0016, -0.002);
  myo.add(jack);
  arm.add(myo);
  part(myo, "MyoWare EMG sensor");

  // ---- the IMU next to the electrodes, and the pulse sensor under the biceps ----
  var imu = new THREE.Group();
  placeOn(imu, sleeveF, onSleeve(AT.imu[0], AT.imu[1]), [0, 0, -1], 0.0008);
  imu.add(block(0.016, 0.0016, 0.021, plastic(0x1f4fa8, 0.5)));
  var mpu = block(0.004, 0.0009, 0.004, plastic(0x111111, 0.4));
  mpu.position.y = 0.0016;
  imu.add(mpu);
  arm.add(imu);
  part(imu, "MPU6050 IMU, under the strap");


  // ---- cables ----
  scene.updateMatrixWorld(true);
  var v = new THREE.Vector3();
  function at(o, x, y, z) {
    return arm.worldToLocal(o.localToWorld(v.set(x, y, z))).toArray();
  }
  // The MyoWare's three-lead cable, up the outside of the sleeve to just below the elbow, where it goes
  // through the fabric. Inside, it splits to the three electrodes, between the skin and the sleeve.
  var grey = plastic(0x9ea3a8, 0.55);
  var entry = onSleeve(AT.entry[0], AT.entry[1]), under = onSurface(bodyF, AT.entry[0], AT.entry[1]);
  var cablePts = alongSurface(sleeveF, at(myo, 0.013, 0.004, -0.002), entry, 0.004, 20, 0.004);
  cablePts.push(new THREE.Vector3().fromArray(entry), new THREE.Vector3().fromArray(project(bodyF, under, 0.0013)));
  arm.add(tube(cablePts, 0.0016, grey, 80));
  function grommet(p, r, label) {
    var g = new THREE.Group();
    placeOn(g, sleeveF, p, [0, 0, -1], 0.0002);
    var ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.0009, 8, 24), plastic(0x0c0c0d, 0.6));
    ring.rotation.x = Math.PI / 2;
    g.add(ring);
    part(g, label);
  }
  grommet(entry, 0.0028, "The electrode cable goes through the sleeve here");
  grommet(onSleeve(AT.port[0], AT.port[1] + 1), 0.0032, "The pulse sensor's wires go through the sleeve here");
  [[eMid, 0xd23a2a], [eEnd, 0x2f6fd6], [eRef, 0x1a1a1a]].forEach(function (l) {
    // Flat on the skin, well under the fabric 2 mm above it.
    var pts = alongSurface(bodyF, under, at(l[0], 0, 0.0014, 0.009), 0.0007, 14);
    pts.push(new THREE.Vector3().fromArray(at(l[0], 0, 0.0033, 0.006)));
    arm.add(tube(pts, 0.0005, plastic(l[1], 0.5), 48));
  });
  // Power and signal from the board to the MyoWare.
  [[0xd23a2a, -0.004], [0x1a1a1a, 0.0], [0x7d4bc4, 0.004]].forEach(function (l) {
    var a = at(board, 0.024, 0.004, l[1] - 0.01), b = at(myo, -0.006, 0.003, l[1] + 0.012);
    var mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    var lifted = alongSurface(sleeveF, mid, mid, 0.012, 1)[0].toArray();
    arm.add(tube([a, lifted, b], 0.0005, plastic(l[0], 0.5), 24));
  });
  // The I2C wires from the board's elbow end to the IMU, and on to the pulse sensor.
  [0x1a1a1a, 0xd23a2a, 0xe2c021, 0x2f6fd6].forEach(function (c, k) {
    var o = (k - 1.5) * 0.0016;
    var a = at(board, -0.012 + o, 0.002, BL / 2 - 0.004);
    var mid = onSleeve(AT.entry[0], 19 + k * 1.4);
    var b = at(imu, o, 0.002, -0.01);
    var pts = alongSurface(sleeveF, a, mid, 0.0015, 14).concat(alongSurface(sleeveF, mid, b, 0.0015, 10).slice(1));
    arm.add(tube(pts, 0.00045, plastic(c, 0.5), 96));
    // On to the pulse sensor: through the sleeve beside the IMU, then along the skin underneath.
    var out = at(imu, o, 0.002, 0.01), dive = onSleeve(AT.port[0], AT.port[1] + k * 0.6),
      skinAt = onSurface(bodyF, AT.port[0], AT.port[1] + k * 0.6);
    var p2 = alongSurface(sleeveF, out, dive, 0.0015, 6);
    p2.push(new THREE.Vector3().fromArray(project(bodyF, skinAt, 0.0007)));
    p2 = p2.concat(alongSurface(bodyF, skinAt, at(ppg, o, 0.0016, -0.006), 0.0007, 18).slice(1));
    arm.add(tube(p2, 0.00045, plastic(c, 0.5), 90));
  });

  // ---- the dumbbell, in the fist ----
  var bell = new THREE.Group();
  bell.position.set(0.002, BAR.y, BAR.z);
  arm.add(bell);
  var chrome = metal(0xb9bec4);
  var handle = new THREE.Mesh(new THREE.CylinderGeometry(BAR.r, BAR.r, 0.15, 28), chrome);
  handle.rotation.z = Math.PI / 2;
  bell.add(handle);
  var plates = new THREE.Group();
  bell.add(plates);
  var rubber = plastic(0x232427, 0.7);
  var shownLoad = 0;
  function buildPlates(kg) {
    shownLoad = kg;
    plates.clear();
    var r = 0.028 + 0.005 * kg, t = 0.02 + 0.0026 * kg;
    [-1, 1].forEach(function (s) {
      var p = new THREE.Mesh(new THREE.CylinderGeometry(r, r, t, 6), rubber);
      p.rotation.z = Math.PI / 2;
      p.position.x = s * (0.062 + t / 2);
      plates.add(p);
      var cap2 = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.006, 24), chrome);
      cap2.rotation.z = Math.PI / 2;
      cap2.position.x = s * (0.062 + t + 0.003);
      plates.add(cap2);
    });
  }
  buildPlates(api.sim.status().load);
  part(bell, "Dumbbell");

  // ---- labels on hover ----
  var tip = document.createElement("div");
  tip.className = "fsTip";
  host.appendChild(tip);
  var ray = new THREE.Raycaster();
  function pick(e) {
    ray.setFromCamera(ndc(e, canvas), camera);
    var hits = ray.intersectObjects(parts.concat([strap]), true);
    if (!hits.length) return null;
    var o = hits[0].object;
    while (o && !o.userData.label) o = o.parent;
    return o;
  }
  function showTip(o, e) {
    if (!o) {
      tip.classList.remove("on");
      return;
    }
    var r = host.getBoundingClientRect();
    tip.textContent = o.userData.label;
    tip.style.left = Math.min(r.width - 10, e.clientX - r.left + 14) + "px";
    tip.style.top = e.clientY - r.top + 14 + "px";
    tip.classList.add("on");
  }
  var lastHover = 0, down = null, tipTimer = 0;
  host.addEventListener("pointermove", function (e) {
    if (e.pointerType !== "mouse" || e.buttons) return;
    var t = performance.now();
    if (t - lastHover < 90) return;
    lastHover = t;
    var o = pick(e);
    showTip(o, e);
  });
  host.addEventListener("pointerleave", function () {
    tip.classList.remove("on");
  });
  host.addEventListener("pointerdown", function (e) {
    down = [e.clientX, e.clientY];
  });
  host.addEventListener("pointerup", function (e) {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    if (e.pointerType !== "mouse") {
      showTip(pick(e), e);
      clearTimeout(tipTimer);
      tipTimer = setTimeout(function () {
        tip.classList.remove("on");
      }, 2200);
    }
  });
  host.addEventListener("dblclick", function () {
    // The home view is for the arm hanging; carry it to wherever the arm is now.
    view.resetView();
    shift.subVectors(lastFollow, homeFollow);
    view.controls.target.add(shift);
    camera.position.add(shift);
  });

  // ---- see inside: the fabric is translucent over the skin, the electrodes and their leads ----
  arm.add(new THREE.Mesh(meshField(bodyF, [-0.065, -0.065, -0.482], [0.065, 0.065, -0.024], 0.003), skin));
  sleeveMat.transparent = true;
  sleeveMat.opacity = 0.4;
  sleeveMat.depthWrite = false;
  sleeveMat.needsUpdate = true;

  // ---- every frame ----
  var pressedAt = -1e9, wavePhase = 0, col = new THREE.Color();
  var follow = new THREE.Vector3(), shift = new THREE.Vector3();
  var homeFollow = new THREE.Vector3(0, -0.39, 0), smooth = homeFollow.clone(), lastFollow = homeFollow.clone();
  api.onPressed = function () {
    pressedAt = performance.now();
  };
  api.render3d = function (dt) {
    var s = api.sim.status();
    var elev = reduce ? s.theta : s.theta + s.tremor * 3;
    var a = (90 - elev) * D;
    rig.rotation.x = a;
    // The view moves with the middle of the arm as it rises and falls, keeping whatever angle and zoom it was
    // given, so a part zoomed in on stays in view.
    // It follows the arm's held angle, not its tremor, and eases after it.
    var held = (90 - s.theta) * D;
    follow.set(0, -0.36 * Math.sin(held) - 0.03, 0.36 * Math.cos(held));
    smooth.lerp(follow, reduce ? 1 : Math.min(1, dt / 350));
    shift.subVectors(smooth, lastFollow);
    lastFollow.copy(smooth);
    view.controls.target.add(shift);
    camera.position.add(shift);
    if (s.load !== shownLoad) buildPlates(s.load);
    knob.position.z = (0.5 - api.potFraction()) * 0.048;
    cap.position.y = 0.0034 - (performance.now() - pressedAt < 160 ? 0.0007 : 0);
    var on = s.led[0] || s.led[1] || s.led[2];
    col.setRGB(s.led[0] / 255, s.led[1] / 255, s.led[2] / 255);
    ledMat.emissive.copy(col);
    ledMat.emissiveIntensity = on ? 2.2 : 0;
    glow.material.color.copy(col);
    glow.material.opacity = on ? 0.9 : 0;
    ledLight.color.copy(col);
    ledLight.intensity = on ? 0.004 : 0;
    if (s.buzzer && !reduce) {
      wavePhase = (wavePhase + dt / 240) % 1;
      wave.scale.setScalar(1 + wavePhase * 1.6);
      wave.material.opacity = 0.8 * (1 - wavePhase);
    } else {
      wavePhase = 0;
      wave.material.opacity = 0;
    }
    view.render();
  };
  fig.classList.add("has3d");
}
