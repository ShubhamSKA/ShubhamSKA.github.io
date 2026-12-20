// One actuator housing in 3D, with its base plate cut away: the servo arm swings, and the line it crosses is drawn
// in and let out. The parts are the team's own CAD, the same ones glove3d.js puts on the hand. The swing is the
// most the firmware ever commands, slowed down. The ring at the end can be pulled, and the reel takes it back.
import { THREE, createViewer, loadPacked, metal, ndc } from "/js/body3d.js";

var fig = document.getElementById("demo-housing");
var host = fig && fig.querySelector(".psHousing3d");
var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
var D = Math.PI / 180;
var SWING = 10 * D, PERIOD = 2200;

// The line's path, in millimetres, in the plane it runs in: x toward the exit, y across the housing. It goes
// out of the reel, under the first fixed post, over the rod on the servo's arm, under the second post and out,
// in the grooves the CAD has for it.
var REEL = [14, -4], ROD1 = [29, -2], ROD2 = [50, -2], EXIT = [56.5, 0];
var PIVOT = [31, 8], ARM = [12.45, -8.72], ROD_R = 2.7, TIP_R = 3.2;
var FREE = 24, MAX_PULL = 18, STEP = 1;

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
  // Far enough back to fit the housing and the line, whatever the shape of the figure.
  var away = Math.max(0.15, 0.067 / (Math.tan(15 * D) * (host.clientWidth / host.clientHeight)));
  var look = new THREE.Vector3(-0.16, 0.5, 1).setLength(away).add(new THREE.Vector3(0.033, 0, 0));
  var view = createViewer(host, { fov: 30, position: look.toArray(), target: [0.033, 0, 0], zoom: false });
  host.classList.add("is3d");
  var scene = view.scene, camera = view.camera, canvas = view.renderer.domElement;

  // The CAD's own frame, turned so its open underside faces the viewer and the line leaves to the right.
  var node = new THREE.Group();
  node.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0)));
  scene.add(node);
  var inner = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.45 });
  // The base plate is the last 2 mm toward the viewer.
  view.renderer.localClippingEnabled = true;
  node.add(new THREE.Mesh(parts.shell, new THREE.MeshStandardMaterial({ color: 0xf1f0ec, flatShading: true,
    roughness: 0.62, side: THREE.DoubleSide, clippingPlanes: [new THREE.Plane(new THREE.Vector3(0, 0, -1), 0.0032)] })));
  node.add(new THREE.Mesh(parts.inner, inner));
  var pivot = new THREE.Group();
  pivot.position.set(0.008, 0, -0.031);
  node.add(pivot);
  var horn = new THREE.Mesh(parts.horn, new THREE.MeshStandardMaterial({ color: 0xdfe3e6, flatShading: true,
    roughness: 0.5 }));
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
  var grip = new THREE.Mesh(new THREE.SphereGeometry(0.011, 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
  scene.add(grip);

  var up = new THREE.Vector3(0, 1, 0), from = new THREE.Vector3(), to = new THREE.Vector3(), dir = new THREE.Vector3();
  var turn = new THREE.Quaternion(), size = new THREE.Vector3(), place = new THREE.Matrix4();
  var rest = lengthOf(path(0, 100));
  function drawLine(swing, pull) {
    // What the arm takes up comes from the ring's side.
    var ringX = EXIT[0] + FREE + pull - (lengthOf(path(swing, 100)) - rest);
    var pts = path(swing, ringX), n = 0, seg = pts.length - 1, left = 0;
    // Measured back from the ring, so the colours travel with the line.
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
    grip.position.copy(ring.position);
  }

  // ---- pulling the ring ----
  var ray = new THREE.Raycaster(), plane = new THREE.Plane(), hit = new THREE.Vector3();
  var pull = 0, drag = null;
  function onRing(e) {
    ray.setFromCamera(ndc(e, canvas), camera);
    return ray.intersectObject(grip)[0];
  }
  function reachX(e) {
    ray.setFromCamera(ndc(e, canvas), camera);
    return ray.ray.intersectPlane(plane, hit) ? hit.x * 1000 : null;
  }
  host.addEventListener("pointerdown", function (e) {
    var h = e.button === 0 && onRing(e);
    if (!h) return;
    e.stopPropagation();
    e.preventDefault();
    plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()).negate(), h.point);
    drag = { id: e.pointerId, from: h.point.x * 1000 - pull };
    try {
      host.setPointerCapture(e.pointerId);
    } catch (err) { /* a pointer the browser no longer tracks */ }
    host.classList.add("isGrabbing");
  }, true);
  host.addEventListener("pointermove", function (e) {
    if (drag && e.pointerId === drag.id) {
      var x = reachX(e);
      if (x !== null) pull = Math.max(0, Math.min(MAX_PULL, x - drag.from));
    } else if (e.pointerType === "mouse" && !e.buttons) host.classList.toggle("canGrab", !!onRing(e));
  });
  function release(e) {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    host.classList.remove("isGrabbing");
  }
  host.addEventListener("pointerup", release);
  host.addEventListener("pointercancel", release);
  host.addEventListener("dblclick", view.resetView);

  // ---- every frame, while it is on screen ----
  var raf = 0, last = 0, clock = 0, visible = false;
  function frame(t) {
    raf = 0;
    var dt = last ? Math.min(t - last, 100) : 16;
    last = t;
    clock += dt;
    if (!drag) pull *= Math.exp(-dt / 90);
    var swing = reduce ? 0 : SWING * Math.sin(2 * Math.PI * clock / PERIOD);
    pivot.rotation.y = -swing;
    drawLine(swing, pull);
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
  window.ParkinSimsHousing = { view: view, pulled: function () {
    return pull;
  } };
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
