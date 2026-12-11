// three.js side of the 3D project figures: a small viewer, meshes from the implicit surfaces in sdf.js, a
// skinned hand, wires that lie along a surface, and the loader for the packed CAD parts.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { surfaceNets, field, skinWeights, project, normalAt } from "./sdf.js";
import { handPrims, fingerChain, thumbChain, FINGERS, THUMB } from "./body-parts.js";

export { THREE };

// ---- viewer ----------------------------------------------------------------------------------------------
// A canvas in `host` with a turntable camera. The page's own background shows through it.
export function createViewer(host, opts) {
  opts = opts || {};
  var renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  host.appendChild(renderer.domElement);
  renderer.domElement.style.display = "block";
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";

  var scene = new THREE.Scene();
  var pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  var key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(0.4, 1, 0.6);
  scene.add(key);
  var fill = new THREE.HemisphereLight(0xffffff, 0x445566, 0.5);
  scene.add(fill);

  var camera = new THREE.PerspectiveCamera(opts.fov || 30, 1, 0.01, 10);
  camera.position.fromArray(opts.position || [0.3, 0.3, 0.4]);
  var controls = new OrbitControls(camera, renderer.domElement);
  controls.target.fromArray(opts.target || [0, 0, 0]);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.enablePan = false;
  controls.enableZoom = !!opts.zoom;
  controls.minDistance = opts.minDistance || 0.1;
  controls.maxDistance = opts.maxDistance || 2;
  controls.update();
  var home = { p: camera.position.clone(), t: controls.target.clone() };

  function resize() {
    var w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(host);
  resize();

  return {
    renderer: renderer,
    scene: scene,
    camera: camera,
    controls: controls,
    key: key,
    resetView: function () {
      camera.position.copy(home.p);
      controls.target.copy(home.t);
      controls.update();
    },
    render: function () {
      controls.update();
      renderer.render(scene, camera);
    }
  };
}

// ---- materials -------------------------------------------------------------------------------------------
export function skinMaterial(color) {
  return new THREE.MeshPhysicalMaterial({
    color: color || 0xd9a37f,
    roughness: 0.62,
    sheen: 0.4,
    sheenColor: new THREE.Color(0xffd8c4),
    sheenRoughness: 0.6
  });
}
export function fabricMaterial(color, opts) {
  return new THREE.MeshPhysicalMaterial(Object.assign({
    color: color,
    roughness: 0.92,
    sheen: 0.8,
    sheenColor: new THREE.Color(0x6a6a72),
    sheenRoughness: 0.5
  }, opts || {}));
}
export function plastic(color, roughness) {
  return new THREE.MeshStandardMaterial({ color: color, roughness: roughness === undefined ? 0.45 : roughness });
}
export function metal(color) {
  return new THREE.MeshStandardMaterial({ color: color || 0xcfd3d6, roughness: 0.3, metalness: 0.9 });
}

// ---- implicit surfaces into meshes -----------------------------------------------------------------------
export function geometryFrom(net) {
  var g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(net.positions, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(net.normals, 3));
  g.setIndex(new THREE.BufferAttribute(net.indices, 1));
  g.computeBoundingSphere();
  return g;
}

export function meshField(f, min, max, cell) {
  return geometryFrom(surfaceNets(f, min, max, cell));
}

// ---- the skinned hand ------------------------------------------------------------------------------------
// A right hand (and, if given, forearm primitives) meshed in a relaxed pose with straight-ish fingers and
// bound to a skeleton: bone 0 is the palm, 1 + 3 * finger + joint the fingers, 13 to 15 the thumb. pose()
// then bends each joint by an angle in degrees, toward the palm.
export function skinnedHand(material, extra, bounds, cell) {
  var REST = { fingers: [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], thumb: [0, 0, 0] };
  var h = handPrims(REST);
  var prims = h.prims.concat(extra ? extra.prims : []);
  var segs = h.segs.concat(extra ? extra.segs : []);
  var net = surfaceNets(field(prims, 0.01), bounds.min, bounds.max, cell || 0.0022);
  var sw = skinWeights(net.positions, segs, 0.0028);
  var geo = geometryFrom(net);
  geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(sw.index, 4));
  geo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(sw.weight, 4));

  // Bones: each sits at its joint; its parent is the previous joint (or the palm).
  var bones = [], axes = [];
  var root = new THREE.Bone();
  bones.push(root);
  axes.push(null);
  function chain(c) {
    var parent = root, parentPos = new THREE.Vector3();
    for (var j = 0; j < 3; j++) {
      var b = new THREE.Bone();
      var p = new THREE.Vector3().fromArray(c.joints[j]);
      b.position.copy(p).sub(parentPos);
      parent.add(b);
      bones.push(b);
      axes.push(new THREE.Vector3().fromArray(c.axis));
      parent = b;
      parentPos = p;
    }
  }
  FINGERS.forEach(function (f) {
    chain(fingerChain(f, [0, 0, 0]));
  });
  chain(thumbChain(THUMB, [0, 0, 0]));
  var mesh = new THREE.SkinnedMesh(geo, material);
  mesh.add(root);
  // Bind before the mesh is placed anywhere, so the hand's frame is the world frame at rest.
  mesh.updateMatrixWorld(true);
  var skeleton = new THREE.Skeleton(bones);
  mesh.bind(skeleton);

  var q = new THREE.Quaternion();
  // Every bone's axis is given in the hand's frame; the bones never twist, so each joint's rotation is
  // about the same axis expressed in its parent's frame, which is unchanged by bending the same axis.
  function pose(angles) {
    for (var i = 1; i < bones.length; i++) {
      bones[i].quaternion.copy(q.setFromAxisAngle(axes[i], (angles[i] || 0) * Math.PI / 180));
    }
  }
  // Where a point fixed to bone i (given in the hand's frame at rest) is now.
  var tmp = new THREE.Vector3();
  function pointOn(i, rest, out) {
    mesh.updateMatrixWorld(true);
    var b = bones[i];
    tmp.fromArray(rest).applyMatrix4(skeleton.boneInverses[i]).applyMatrix4(b.matrixWorld);
    return (out || new THREE.Vector3()).copy(tmp);
  }
  return { mesh: mesh, bones: bones, pose: pose, pointOn: pointOn, skeleton: skeleton };
}

// ---- wires -----------------------------------------------------------------------------------------------
// A cable through the given points as a smooth tube.
export function tube(points, radius, material, segments) {
  var curve = new THREE.CatmullRomCurve3(points.map(function (p) {
    return p.isVector3 ? p : new THREE.Vector3().fromArray(p);
  }), false, "centripetal");
  var g = new THREE.TubeGeometry(curve, segments || Math.max(24, points.length * 12), radius, 8, false);
  return new THREE.Mesh(g, material);
}

// Points from a to b that hug the surface f at `lift` above it: straight-line samples pulled onto the
// surface. a and b are arrays in the field's frame; bulge pushes the middle out a little.
export function alongSurface(f, a, b, lift, n, bulge) {
  var pts = [];
  n = n || 12;
  for (var i = 0; i <= n; i++) {
    var t = i / n;
    var p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    var q = project(f, p, lift + (bulge || 0) * Math.sin(Math.PI * t));
    pts.push(new THREE.Vector3().fromArray(q));
  }
  return pts;
}

// Places object o on the surface f at point p (already on it), its +y along the surface normal and its +z
// as close as possible to `along`.
export function placeOn(o, f, p, along, lift) {
  var n = new THREE.Vector3().fromArray(normalAt(f, p));
  var z = new THREE.Vector3().fromArray(along || [0, 0, 1]);
  z.sub(n.clone().multiplyScalar(z.dot(n))).normalize();
  var x = new THREE.Vector3().crossVectors(n, z);
  var m = new THREE.Matrix4().makeBasis(x, n, z);
  o.quaternion.setFromRotationMatrix(m);
  o.position.fromArray(p).addScaledVector(n, lift || 0);
  return { normal: n, along: z, across: x };
}

// ---- packed CAD parts ------------------------------------------------------------------------------------
// The format written by the packing script: "NODE", a JSON header, then per group its int16 positions (in
// header.scale millimetres), sRGB vertex colours and triangle indices. Returns { name: BufferGeometry } in
// metres, ready for flat shading.
export function loadPacked(url) {
  return fetch(url).then(function (r) {
    if (!r.ok) throw new Error(url + ": " + r.status);
    return r.arrayBuffer();
  }).then(function (buf) {
    var dv = new DataView(buf);
    var hl = dv.getUint32(4, true);
    var meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl)));
    var off = 8 + hl, out = {}, c = new THREE.Color();
    function blob() {
      var n = dv.getUint32(off, true);
      var start = off + 4;
      off = start + n + ((4 - (n % 4)) % 4);
      return { start: start, n: n };
    }
    Object.keys(meta.groups).forEach(function (name) {
      var gi = meta.groups[name];
      var pb = blob(), cb = blob(), ib = blob();
      var raw = new Int16Array(buf, pb.start, pb.n / 2);
      var pos = new Float32Array(raw.length), s = meta.scale / 1000;
      for (var i = 0; i < raw.length; i++) pos[i] = raw[i] * s;
      var cr = new Uint8Array(buf, cb.start, cb.n), col = new Float32Array(cr.length);
      for (i = 0; i < cr.length; i += 3) {
        c.setRGB(cr[i] / 255, cr[i + 1] / 255, cr[i + 2] / 255, THREE.SRGBColorSpace);
        col[i] = c.r;
        col[i + 1] = c.g;
        col[i + 2] = c.b;
      }
      var idx = gi.index32 ? new Uint32Array(buf.slice(ib.start, ib.start + ib.n)) :
        new Uint16Array(buf.slice(ib.start, ib.start + ib.n));
      var g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      g.computeBoundingSphere();
      out[name] = g;
    });
    return out;
  });
}

// Pointer helpers: the canvas-space position of a pointer event, -1 to 1.
export function ndc(e, el) {
  var r = el.getBoundingClientRect();
  return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
}
