// The ParkinSims figure: the five servo commands over the last second, the wearer's controls and the phone
// dashboard, all run by the ported boards in boards.js. The glove itself is drawn in 3D by glove3d.js, which
// this loop calls every frame.
(function () {
  "use strict";
  // The poster: where the browser has no PDF viewer of its own (most phones), show its picture instead.
  var poster = document.querySelector(".psPoster object");
  if (poster && navigator.pdfViewerEnabled === false) poster.replaceWith.apply(poster, poster.childNodes);

  var fig = document.getElementById("demo-parkinsims");
  if (!fig || !window.ParkinSimsBoards) return;
  var NS = "http://www.w3.org/2000/svg";
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function el(tag, attrs, parent) {
    var n = document.createElementNS(NS, tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  function f1(x) {
    return x.toFixed(1);
  }

  // ---- the wearer ----------------------------------------------------------------------------------------
  var pointerRaw = 0;
  var phoneRaw = 0;
  var autoRaw = 0;
  var body = {
    bpm: 95,
    gsr: 1750,
    finger: true,
    movementRaw: function () {
      return Math.max(pointerRaw, phoneRaw, autoRaw);
    }
  };
  var boards = window.ParkinSimsBoards.create(body);
  // The dashboard frame finds the sensor board here.
  window.ParkinSimsDemo = { boards: boards };

  // ---- the traces ----------------------------------------------------------------------------------------
  var scope = fig.querySelector(".psScope");
  var SX0 = 36, SX1 = 374, SY0 = 8, SY1 = 112, LO = 78, HI = 102, WINDOW_MS = 1000;
  function sy(deg) {
    return SY1 - ((deg - LO) / (HI - LO)) * (SY1 - SY0);
  }
  [80, 90, 100].forEach(function (v) {
    el("line", { class: v === 90 ? "psGridMid" : "psGrid", x1: SX0, x2: SX1, y1: sy(v), y2: sy(v) }, scope);
    var t = el("text", { class: "psAxis", x: SX0 - 6, y: sy(v) + 4, "text-anchor": "end" }, scope);
    t.textContent = v + "°";
  });
  var tl = el("text", { class: "psAxis", x: SX0, y: 132 }, scope);
  tl.textContent = "1 s ago";
  var tr = el("text", { class: "psAxis", x: SX1, y: 132, "text-anchor": "end" }, scope);
  tr.textContent = "now";
  var offText = el("text", { class: "psAxis psOff", x: (SX0 + SX1) / 2, y: sy(90) - 8, "text-anchor": "middle" }, scope);
  // Thumb first, so the four fingers draw over it.
  var traceOrder = [4, 0, 1, 2, 3];
  var traces = [];
  traceOrder.forEach(function (ch) {
    traces[ch] = el("path", { class: "psTrace psTrace" + ch }, scope);
  });

  var history = []; // [{ t, angles }] over the last second
  boards.onTick(function (t, angles) {
    history.push({ t: t, angles: angles.slice() });
    while (history.length && history[0].t < t - WINDOW_MS - 40) history.shift();
  });

  function drawTraces() {
    var now = boards.millis();
    var pathData = ["", "", "", "", ""];
    var pen = [false, false, false, false, false];
    var tel = boards.telemetry();
    if (reduce && tel.running) {
      // Still: one second of the command as it stands, drawn from the formula rather than scrolled past.
      for (var ch = 0; ch < 5; ch++) {
        var dd = "";
        for (var k = 0; k <= 100; k++) {
          var tt = k / 100;
          var ang = boards.model.servoAngle(ch, 2 * Math.PI * tel.frequency * tt, tel.amplitude, tel.frequency);
          dd += (k ? " L" : "M") + f1(SX0 + tt * (SX1 - SX0)) + "," + f1(sy(ang));
        }
        pathData[ch] = dd;
      }
    } else {
      for (var i = 0; i < history.length; i++) {
        var h = history[i];
        var x = SX1 - ((now - h.t) / WINDOW_MS) * (SX1 - SX0);
        if (x < SX0 - 1) continue;
        for (var c = 0; c < 5; c++) {
          var v = h.angles[c];
          if (v === null) {
            pen[c] = false;
            continue;
          }
          pathData[c] += (pen[c] ? " L" : " M") + f1(x) + "," + f1(sy(v));
          pen[c] = true;
        }
      }
    }
    for (var n = 0; n < 5; n++) traces[n].setAttribute("d", pathData[n]);
    offText.textContent = tel.running ? "" : "No servo pulses: the PWM is off";
  }

  // ---- readouts and controls -----------------------------------------------------------------------------
  var readout = fig.querySelector(".psReadout");
  var meter = fig.querySelector(".psMeter i");
  var meterText = fig.querySelector(".psMoveValue");

  var autoBox = fig.querySelector('input[name="auto"]');
  // Anything the visitor does to the glove or the wearer takes over from the autopilot.
  function interrupt() {
    if (autoBox) autoBox.checked = false;
    autoRaw = 0;
    window.ParkinSimsDemo.autoOffset = null;
  }
  window.ParkinSimsDemo.interrupt = interrupt;

  function bindRange(name, unit, apply) {
    var input = fig.querySelector('input[name="' + name + '"]');
    var out = fig.querySelector('output[for="' + input.id + '"]');
    function update() {
      var v = Number(input.value);
      apply(v);
      out.textContent = v + unit;
    }
    input.addEventListener("input", function () {
      interrupt();
      update();
    });
    update();
    // The autopilot moves the slider as the wearer's state changes.
    return function (v) {
      input.value = v;
      update();
    };
  }
  var setBpm = bindRange("bpm", " BPM", function (v) {
    body.bpm = v;
  });
  var setGsr = bindRange("gsr", "", function (v) {
    body.gsr = v;
  });
  var fingerBox = fig.querySelector('input[name="finger"]');
  fingerBox.addEventListener("change", function () {
    interrupt();
    body.finger = fingerBox.checked;
  });
  body.finger = fingerBox.checked;

  var activatedThisBoot = false;
  fig.querySelector(".psReset").addEventListener("click", function () {
    boards.reset();
    history = [];
    activatedThisBoot = false;
  });

  // ---- it runs itself: switched on from the phone, and a wearer who gets anxious, calms down and now and
  // then reaches for something, until the visitor takes over ----
  var REACH = [0.03, 0.022, -0.012]; // where a reach takes the hand, in metres
  function autopilot() {
    if (!autoBox || !autoBox.checked) return;
    // "Set active" on the phone, once each time the board starts, so the visitor can still switch it off.
    if (!activatedThisBoot && boards.sensorOnline()) {
      boards.request("POST", "/api/active", "active=true");
      activatedThisBoot = true;
    }
    var t = boards.millis() / 1000;
    // Stress rises and falls over 40 s: the heart rate leads, the sweat follows.
    var a = 0.5 - 0.5 * Math.cos(2 * Math.PI * t / 40);
    var b = 0.5 - 0.5 * Math.cos(2 * Math.PI * (t - 4) / 40);
    var bpm = Math.round(82 + 42 * a), gsr = Math.round((1580 + 620 * b) / 10) * 10;
    if (bpm !== body.bpm) setBpm(bpm);
    if (gsr !== body.gsr) setGsr(gsr);
    // A reach every 13 s, there and back in 2.4 s. Moving on purpose calms the tremor.
    var ph = (t % 13) - 8, g = ph / 2.4;
    if (g > 0 && g < 1) {
      var sw = Math.sin(Math.PI * g);
      window.ParkinSimsDemo.autoOffset = REACH.map(function (v) {
        return v * sw * sw;
      });
      autoRaw = 2.2 * Math.abs(Math.sin(2 * Math.PI * g)) + 0.6 * sw;
    } else {
      window.ParkinSimsDemo.autoOffset = null;
      autoRaw = 0;
    }
  }

  var lastReadout = "";
  function stateText(t) {
    if (!boards.sensorOnline()) return "Starting up.";
    switch (t.mode) {
      case "waiting":
        return "Waiting for the sensor board.";
      case "inactive":
        return "Off. “Set active” on the phone starts it.";
      case "fallback":
        return "No fresh vitals: a steady tremor.";
      case "adaptive":
        return "Shaking at " + t.frequency.toFixed(1) + " Hz.";
      default:
        return "Stopped.";
    }
  }

  function drawReadouts() {
    var t = boards.telemetry();
    var s = stateText(t);
    if (s !== lastReadout) {
      readout.textContent = s;
      lastReadout = s;
    }
    meter.style.width = Math.min(100, (t.movement / 3) * 100).toFixed(1) + "%";
    meterText.textContent = "M = " + t.movement.toFixed(2);
  }

  // ---- movement: dragging the hand, or the phone itself -------------------------------------------------
  // On a computer, dragging the hand in the 3D view stands in for the IMU: moving it by half the view's width
  // a second reads as M = 1, enough to halve the tremor. glove3d.js reports the distance here.
  var pointerDist = 0;
  window.ParkinSimsDemo.addTravel = function (widths) {
    pointerDist += widths;
  };

  // On a phone, the phone's own motion sensor can be the IMU, with the firmware's own formula:
  // M = sqrt((dynamic acceleration / 0.15 g)^2 + (rotation rate / 60 deg/s)^2).
  var motionBtn = fig.querySelector(".psMotion");
  var usingMotion = false, lastMotion = 0, gravity = null;
  function onMotion(e) {
    var t = performance.now();
    var dt = lastMotion ? Math.min(0.1, (t - lastMotion) / 1000) : 0.016;
    lastMotion = t;
    var a = e.acceleration, dyn = 0;
    if (a && a.x !== null) {
      dyn = Math.hypot(a.x, a.y, a.z) / 9.80665;
    } else if (e.accelerationIncludingGravity && e.accelerationIncludingGravity.x !== null) {
      // No gravity-free reading: take gravity out the way the firmware does, with a 0.5 s low-pass.
      var g = e.accelerationIncludingGravity;
      if (!gravity) gravity = [g.x, g.y, g.z];
      var alpha = dt / (0.5 + dt);
      gravity[0] += alpha * (g.x - gravity[0]);
      gravity[1] += alpha * (g.y - gravity[1]);
      gravity[2] += alpha * (g.z - gravity[2]);
      dyn = Math.hypot(g.x - gravity[0], g.y - gravity[1], g.z - gravity[2]) / 9.80665;
    }
    var r = e.rotationRate;
    var gyro = r && r.alpha !== null ? Math.hypot(r.alpha, r.beta, r.gamma) : 0;
    phoneRaw = Math.min(1000, Math.hypot(dyn / 0.15, gyro / 60));
  }
  if (motionBtn) {
    if (window.touchOnly && "DeviceMotionEvent" in window) {
      motionBtn.hidden = false;
      motionBtn.addEventListener("click", function () {
        interrupt();
        if (usingMotion) {
          window.removeEventListener("devicemotion", onMotion);
          usingMotion = false;
          phoneRaw = 0;
          motionBtn.textContent = "Use this phone as the IMU";
          return;
        }
        var start = function () {
          window.addEventListener("devicemotion", onMotion);
          usingMotion = true;
          motionBtn.textContent = "Stop using the phone";
        };
        if (typeof DeviceMotionEvent.requestPermission === "function") {
          DeviceMotionEvent.requestPermission().then(function (state) {
            if (state === "granted") start();
          }).catch(function () {});
        } else {
          start();
        }
      });
    }
  }

  // ---- loop ----------------------------------------------------------------------------------------------
  var raf = 0, last = 0, visible = false;
  function frame(t) {
    raf = 0;
    var dt = last ? Math.min(t - last, 100) : 16;
    last = t;
    // Pointer travel since the last frame becomes a speed, in drawing widths per second.
    pointerRaw = dt > 0 ? (pointerDist / (dt / 1000)) / 0.5 : 0;
    pointerDist = 0;
    if (usingMotion && performance.now() - lastMotion > 250) phoneRaw = 0;
    autopilot();
    boards.advance(dt);
    if (window.ParkinSimsDemo.render3d) window.ParkinSimsDemo.render3d(dt);
    drawTraces();
    drawReadouts();
    if (visible) raf = requestAnimationFrame(frame);
  }
  function kick() {
    if (!raf && visible) {
      last = 0;
      raf = requestAnimationFrame(frame);
    }
  }

  var iframe = fig.querySelector(".psPhone iframe");
  new IntersectionObserver(function (entries) {
    visible = entries[0].isIntersecting;
    if (visible && !iframe.getAttribute("src")) iframe.setAttribute("src", iframe.getAttribute("data-src"));
    kick();
  }, { threshold: 0.05 }).observe(fig);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) kick();
  });

  drawTraces();
  drawReadouts();
  fig.classList.add("ready");
})();
