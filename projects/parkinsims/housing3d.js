// One actuator housing in 3D, seen from straight above with its base plate cut away: the servo arm swings, and the
// line it crosses is drawn in and let out. The parts are the team's own CAD, the same ones glove3d.js puts on the
// hand. Left alone, the arm swings as far as the firmware ever commands, slowed down. It can also be dragged.
import { THREE, createViewer, loadPacked, metal, ndc } from "/js/body3d.js";

var fig = document.getElementById("demo-housing");
var host = fig && fig.querySelector(".psHousing3d");
var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
var D = Math.PI / 180;
var SWING = 10 * D, PERIOD = 2200;
// How far it can be dragged before it would touch a post or the wall.
var LEAST = -30 * D, MOST_TURN = 40 * D;

// The line's path, in millimetres, in the plane it runs in: x toward the exit, y across the housing. It goes
// out of the middle of the reel's near edge, under the first fixed post, over the rod on the servo's arm, under
// the second post and out, in the grooves the CAD has for it.
var REEL = [19.5, 0], ROD1 = [29, -2], ROD2 = [50, -2], EXIT = [56.5, 0];
var PIVOT = [31, 8], ARM = [12.45, -8.72], ROD_R = 2.7, TIP_R = 3.2;
var FREE = 21, STEP = 1;
// Of the line the arm takes up, how much comes from the ring's side. The reel pays out the rest.
var FROM_RING = 0.6;

function path(swing, ringX) {
  var c = Math.cos(swing), s = Math.sin(swing);
  var tip = [PIVOT[0] + ARM[0] * c - ARM[1] * s, PIVOT[1] + ARM[0] * s + ARM[1] * c];
  // Each stop is a circle the line touches on its upper (+1) or lower (-1) side.
  var stops = [[REEL, 0], [ROD1, -ROD_R], [tip, TIP_R], [ROD2, -ROD_R], [EXIT, 0], [[ringX, 0], 0]];
  var pts = [], arrive = 0;
  for (var i = 0; i < stops.length; i++) {
    var p = stops[i][0], r = stops[i][1], leave = arrive;
    if (i < stops.length - 1) {
      var q = stops[i + 1][0], dx = q[0] - p[0], dy = q[1] - p[1];
      leave = Math.atan2(dy, dx) + Math.PI / 2 - Math.asin((r - stops[i + 1][1]) / Math.hypot(dx, dy));
    }
    if (!i) arrive = leave;
    for (var k = 0; k <= (r ? 6 : 0); k++) {
      var a = arrive + (leave - arrive) * k / 6;
      pts.push([p[0] + Math.cos(a) * r, p[1] + Math.sin(a) * r]);
    }
    arrive = leave;
  }
  return pts;
}
function lengthOf(pts) {
  var n = 0;
  for (var i = 1; i < pts.length; i++) n += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return n;
}

async function build() {
  var parts = await loadPacked("/projects/parkinsims/node.bin");
  var view = createViewer(host, { fov: 20, position: [0.0357, 0, 0.17], target: [0.0357, 0, 0] });
  // The view never turns, so a touch that misses the arm scrolls the page.
  view.controls.enabled = false;
  view.controls.dispose();
  view.renderer.domElement.style.touchAction = "pan-y";
  host.classList.add("is3d");
  var scene = view.scene, camera = view.camera, canvas = view.renderer.domElement;

  // The CAD's own frame, turned so its open underside faces the viewer and the line leaves to the right.
  var node = new THREE.Group();
  node.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0)));
  scene.add(node);
  var inner = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.45 });
  // The base plate is the last 2 mm toward the viewer. The shell is greyer than the print, to set off the arm.
  view.renderer.localClippingEnabled = true;
  node.add(new THREE.Mesh(parts.shell, new THREE.MeshStandardMaterial({ color: 0x9aa0a6, flatShading: true,
    roughness: 0.62, side: THREE.DoubleSide, clippingPlanes: [new THREE.Plane(new THREE.Vector3(0, 0, -1), 0.0032)] })));
  node.add(new THREE.Mesh(parts.inner, inner));
  var pivot = new THREE.Group();
  pivot.position.set(0.008, 0, -0.031);
  node.add(pivot);
  var armLook = new THREE.MeshStandardMaterial({ color: 0xffffff, flatShading: true, roughness: 0.5,
    emissive: 0xf0a63c, emissiveIntensity: 0 });
  var horn = new THREE.Mesh(parts.horn, armLook);
  horn.position.set(-0.008, 0, 0.031);
  pivot.add(horn);

  // ---- the line, in short lengths of two colours so that its travel shows, and the ring on its end ----
  var LINE_Z = 0.0006;
  var MOST = 140;
  var line = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.00055, 0.00055, 1, 8), new THREE.MeshStandardMaterial({
    roughness: 0.6 }), MOST);
  line.frustumCulled = false;
  var light = new THREE.Color(0xf0a63c), dark = new THREE.Color(0xa8521a);
  for (var i = 0; i < MOST; i++) line.setColorAt(i, i % 8 < 4 ? light : dark);
  scene.add(line);
  var ring = new THREE.Mesh(new THREE.TorusGeometry(0.0052, 0.0009, 12, 36), metal());
  scene.add(ring);

  var up = new THREE.Vector3(0, 1, 0), from = new THREE.Vector3(), to = new THREE.Vector3(), dir = new THREE.Vector3();
  var turn = new THREE.Quaternion(), size = new THREE.Vector3(), place = new THREE.Matrix4();
  var rest = lengthOf(path(0, 100));
  function drawLine(swing) {
    var ringX = EXIT[0] + FREE - FROM_RING * (lengthOf(path(swing, 100)) - rest);
    var pts = path(swing, ringX), n = 0, seg = pts.length - 1, left = 0;
    // Measured back from the ring, so the colours travel with the line, and come out of the reel as it pays out.
    from.set(pts[seg][0], pts[seg][1], 0);
    while (seg > 0 && n < MOST) {
      var need = STEP, x = from.x, y = from.y;
      while (seg > 0) {
        var ex = pts[seg - 1][0] - x, ey = pts[seg - 1][1] - y;
        left = Math.hypot(ex, ey);
        if (left > need) {
          x += ex / left * need;
          y += ey / left * need;
          break;
        }
        need -= left;
        x = pts[seg - 1][0];
        y = pts[seg - 1][1];
        seg--;
      }
      to.set(x, y, 0);
      dir.subVectors(to, from);
      var len = dir.length() || 1e-6;
      turn.setFromUnitVectors(up, dir.divideScalar(len));
      from.add(to).multiplyScalar(0.0005).setZ(LINE_Z);
      line.setMatrixAt(n++, place.compose(from, turn, size.set(1, len * 1.15 / 1000, 1)));
      from.copy(to);
    }
    line.count = n;
    line.instanceMatrix.needsUpdate = true;
    ring.position.set(ringX / 1000 + 0.0052, 0, LINE_Z);
  }

  // ---- dragging the arm ----
  var ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), hit = new THREE.Vector3();
  var swing = 0, off = 0, drag = null;
  var armLength = Math.hypot(ARM[0], ARM[1]), armRest = Math.atan2(ARM[1], ARM[0]);
  // The pointer from the servo's shaft, in millimetres.
  function reach(e) {
    ray.setFromCamera(ndc(e, canvas), camera);
    return ray.ray.intersectPlane(plane, hit) ? [hit.x * 1000 - PIVOT[0], hit.y * 1000 - PIVOT[1]] : null;
  }
  function onArm(e, slack) {
    var p = reach(e);
    if (!p) return false;
    var a = armRest + swing, along = p[0] * Math.cos(a) + p[1] * Math.sin(a), across = p[1] * Math.cos(a) - p[0] * Math.sin(a);
    return along > 2 && along < armLength + slack && Math.abs(across) < slack;
  }
  function wrap(a) {
    return Math.atan2(Math.sin(a), Math.cos(a));
  }
  function lit(on) {
    armLook.emissiveIntensity = on ? 0.35 : 0;
  }
  canvas.addEventListener("touchstart", function (e) {
    if (e.touches.length === 1 && onArm(e.touches[0], 8)) e.preventDefault();
  }, { passive: false });
  canvas.addEventListener("pointerdown", function (e) {
    if (drag || e.button !== 0 || !onArm(e, e.pointerType === "mouse" ? 4.5 : 8)) return;
    e.preventDefault();
    var p = reach(e);
    drag = { id: e.pointerId, from: Math.atan2(p[1], p[0]) - swing };
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch (err) { /* a pointer the browser no longer tracks */ }
    host.classList.add("isGrabbing");
    lit(true);
  });
  canvas.addEventListener("pointermove", function (e) {
    if (drag && e.pointerId === drag.id) {
      var p = reach(e);
      if (p && Math.hypot(p[0], p[1]) > 2) {
        swing = Math.max(LEAST, Math.min(MOST_TURN, wrap(Math.atan2(p[1], p[0]) - drag.from)));
      }
    } else if (!drag && e.pointerType === "mouse") {
      var over = onArm(e, 4.5);
      host.classList.toggle("canGrab", over);
      lit(over);
    }
  });
  function release(e) {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    off = swing - own();
    host.classList.remove("isGrabbing");
    lit(false);
  }
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("pointerleave", function () {
    if (!drag) lit(false);
  });

  // ---- every frame, while it is on screen ----
  var raf = 0, last = 0, clock = 0, visible = false, shape = 0;
  function own() {
    return reduce ? 0 : SWING * Math.sin(2 * Math.PI * clock / PERIOD);
  }
  function frame(t) {
    raf = 0;
    var dt = last ? Math.min(t - last, 100) : 16;
    last = t;
    if (!drag) {
      // Let go, it eases back into its own swing.
      clock += dt;
      off *= Math.exp(-dt / 180);
      swing = own() + off;
    }
    pivot.rotation.y = -swing;
    drawLine(swing);
    if (camera.aspect !== shape) {
      // Far enough back to fit the housing and the line.
      shape = camera.aspect;
      camera.position.z = 0.0625 / (Math.tan(10 * D) * shape);
    }
    view.render();
    if (visible) raf = requestAnimationFrame(frame);
  }
  new IntersectionObserver(function (entries) {
    visible = entries[entries.length - 1].isIntersecting;
    if (visible && !raf) {
      last = 0;
      raf = requestAnimationFrame(frame);
    }
  }).observe(host);
  window.ParkinSimsHousing = { view: view, angle: function () {
    return swing / D;
  }, ring: ring };
}

// Built when it is about to be seen. Without WebGL, the picture stays.
if (host) {
  fig.classList.add("ready");
  var near = new IntersectionObserver(function (entries) {
    if (!entries.some(function (e) {
      return e.isIntersecting;
    })) return;
    near.disconnect();
    build().catch(function (e) {
      host.classList.remove("is3d");
      console.error(e);
    });
  }, { rootMargin: "600px" });
  near.observe(host);
}
