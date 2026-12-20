// The ParkinSims figure: the glove, drawn in 3D by glove3d.js, and under it the five servo commands over the
// last second. Both follow the ported boards in boards.js. The wearer reaches for something now and then, and
// grabbing the hand moves it too; either way the tremor eases, as it does on the real glove.
(function () {
  "use strict";
  // The poster: where the browser has no PDF viewer of its own (most phones), show its picture instead.
  var poster = document.querySelector(".psPoster object");
  if (poster && navigator.pdfViewerEnabled === false) poster.replaceWith.apply(poster, poster.childNodes);

  var fig = document.getElementById("demo-parkinsims");
  if (!fig || !window.ParkinSimsBoards) return;
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---- the wearer: stressed enough for a full tremor, and only their movement changes ----
  var pointerRaw = 0, autoRaw = 0;
  var boards = window.ParkinSimsBoards.create({
    bpm: 124,
    gsr: 2200,
    finger: true,
    movementRaw: function () {
      return Math.max(pointerRaw, autoRaw);
    }
  });
  var api = (window.ParkinSimsDemo = { boards: boards });

  // ---- the waves ----
  var scope = fig.querySelector(".psScope");
  var SW = 1000, SH = 100, LO = 78, HI = 102, WINDOW_MS = 1000;
  // Thumb first, so the four fingers draw over it.
  var traces = [];
  [4, 0, 1, 2, 3].forEach(function (ch) {
    var path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("class", "psTrace psTrace" + ch);
    scope.appendChild(path);
    traces[ch] = path;
  });
  function sy(deg) {
    return SH - ((deg - LO) / (HI - LO)) * SH;
  }

  var history = []; // [{ t, angles }] over the last second
  boards.onTick(function (t, angles) {
    history.push({ t: t, angles: angles.slice() });
    while (history.length && history[0].t < t - WINDOW_MS - 40) history.shift();
  });

  function drawWaves() {
    var now = boards.millis(), tel = boards.telemetry();
    for (var ch = 0; ch < 5; ch++) {
      var d = "";
      if (reduce && tel.running) {
        // Still: one second of the command as it stands, rather than scrolled past.
        for (var k = 0; k <= 100; k++) {
          var a = boards.model.servoAngle(ch, 2 * Math.PI * tel.frequency * k / 100, tel.amplitude, tel.frequency);
          d += (k ? " L" : "M") + (k * SW / 100) + "," + sy(a).toFixed(1);
        }
      } else {
        for (var i = 0; i < history.length; i++) {
          // Switched off, the servos get no command: draw them at rest.
          var v = history[i].angles[ch] === null ? 90 : history[i].angles[ch];
          d += (d ? " L" : "M") + (SW - ((now - history[i].t) / WINDOW_MS) * SW).toFixed(1) + "," + sy(v).toFixed(1);
        }
      }
      traces[ch].setAttribute("d", d);
    }
  }

  // ---- on and off ----
  var button = fig.querySelector(".psToggle"), on = true;
  function setActive(value) {
    on = value;
    boards.request("POST", "/api/active", "active=" + on);
    button.textContent = on ? "Stop the tremor" : "Start the tremor";
  }
  button.addEventListener("click", function () {
    setActive(!on);
  });

  // ---- a reach every 9 s, there and back in 2.4 s, unless the visitor has the hand ----
  var REACH = [0.03, 0.022, -0.012]; // where a reach takes the hand, in metres
  var clock = 0, handsOff = 0;
  api.interrupt = function () {
    handsOff = clock + 8;
  };
  function reach(dt) {
    clock += dt / 1000;
    var g = ((clock % 9) - 5) / 2.4;
    if (reduce || clock < handsOff || g <= 0 || g >= 1) {
      api.autoOffset = null;
      autoRaw = 0;
      return;
    }
    var sw = Math.sin(Math.PI * g);
    api.autoOffset = REACH.map(function (v) {
      return v * sw * sw;
    });
    autoRaw = 2.2 * Math.abs(Math.sin(2 * Math.PI * g)) + 0.6 * sw;
  }

  // Dragging the hand stands in for the IMU: moving it by half the view's width a second reads as M = 1,
  // enough to halve the tremor. glove3d.js reports the distance here.
  var pointerDist = 0;
  api.addTravel = function (widths) {
    pointerDist += widths;
    api.interrupt();
  };

  // ---- loop ----
  var raf = 0, last = 0, visible = false;
  function frame(t) {
    raf = 0;
    var dt = last ? Math.min(t - last, 100) : 16;
    last = t;
    pointerRaw = dt > 0 ? (pointerDist / (dt / 1000)) / 0.5 : 0;
    pointerDist = 0;
    reach(dt);
    boards.advance(dt);
    if (api.render3d) api.render3d(dt);
    drawWaves();
    if (visible) raf = requestAnimationFrame(frame);
  }
  function kick() {
    if (!raf && visible) {
      last = 0;
      raf = requestAnimationFrame(frame);
    }
  }
  new IntersectionObserver(function (entries) {
    visible = entries[entries.length - 1].isIntersecting;
    kick();
  }, { threshold: 0.05 }).observe(fig);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) kick();
  });

  // Both boards have started, found each other and settled before anyone looks.
  boards.advance(2000);
  setActive(true);
  boards.advance(10000);
  drawWaves();
  fig.classList.add("ready");
})();
