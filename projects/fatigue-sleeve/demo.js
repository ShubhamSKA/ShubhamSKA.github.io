// The sleeve figure: the button, the slide potentiometer and the wearer's dumbbell, the board's state, and
// live traces like the team's plot_emg.py, all driven by the port in sim.js. sleeve3d.js draws the arm.
import { createSleeve, endurance } from "./sim.js";

var fig = document.getElementById("demo-sleeve");
if (fig) run();

function run() {
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var sim = createSleeve();
  var potInput = fig.querySelector('input[name="pot"]');
  var api = (window.SleeveDemo = {
    sim: sim,
    potFraction: function () {
      return Number(potInput.value) / 100;
    },
    press: press
  });

  function press() {
    sim.press();
    // Up to the board's next 10 ms tick, so the press is counted before the next frame runs at speed.
    sim.advance(11);
    if (api.onPressed) api.onPressed();
    kick();
  }
  fig.querySelector(".fsPress").addEventListener("click", press);

  // ---- controls ----
  var potOut = fig.querySelector('output[for="fsPot"]');
  function applyPot() {
    sim.setPot(api.potFraction());
  }
  potInput.addEventListener("input", applyPot);
  applyPot();

  var loadInput = fig.querySelector('input[name="load"]');
  var loadOut = fig.querySelector('output[for="fsLoad"]');
  function applyLoad() {
    var kg = Number(loadInput.value);
    sim.setLoad(kg);
    loadOut.textContent = kg + " kg, about " + Math.round(endurance(kg)) + " s from fresh";
  }
  loadInput.addEventListener("input", applyLoad);
  applyLoad();

  var speed = 4;
  fig.querySelectorAll('input[name="speed"]').forEach(function (r) {
    if (r.checked) speed = Number(r.value);
    r.addEventListener("change", function () {
      if (r.checked) speed = Number(r.value);
    });
  });

  fig.querySelector(".fsReset").addEventListener("click", function () {
    sim.reset();
    applyPot();
    applyLoad();
    beeps = 0;
  });

  // ---- the buzzer's sound, at real-world length whatever the speed ----
  var soundBox = fig.querySelector('input[name="sound"]');
  var audio = null, beeps = 0, beepFree = 0;
  function beep() {
    if (!soundBox.checked) return;
    if (!audio) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      audio = new AC();
    }
    var t = Math.max(audio.currentTime, beepFree);
    var o = audio.createOscillator(), g = audio.createGain();
    o.type = "square";
    o.frequency.value = 2700;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.04, t + 0.004);
    g.gain.setValueAtTime(0.04, t + 0.116);
    g.gain.linearRampToValueAtTime(0, t + 0.12);
    o.connect(g).connect(audio.destination);
    o.start(t);
    o.stop(t + 0.13);
    beepFree = t + 0.24;
  }

  // ---- readouts ----
  var readout = fig.querySelector(".fsReadout");
  var hint = fig.querySelector(".fsHint");
  var swatch = fig.querySelector(".fsLed");
  var ledText = fig.querySelector(".fsLedText");
  var scoreOut = fig.querySelector(".fsScore");
  var truth = fig.querySelector(".fsTruth i");
  var truthText = fig.querySelector(".fsTruthValue");
  var holdOut = fig.querySelector(".fsHold");
  var NAMES = ["Not calibrated", "Counting presses", "Calibrating", "Calibrated", "Exercising", "Set point reached"];
  var WHY = {
    short: "it was shorter than the 20 s a calibration needs",
    lift: "the arm was never seen lifting",
    windows: "too few usable windows reach near its end; press soon after the arm gives out",
    rest: "the button was pressed during the rest"
  };
  var lastState = -1;

  function describe(s) {
    switch (s.state) {
      case 0:
        return "Press the button twice, quickly, to calibrate.";
      case 1:
        return "One press: half a second to make it two (calibrate) or leave it at one (exercise).";
      case 2:
        if (s.resting) return "Blue light: the arm rests while the IMU learns where “down” is.";
        if (s.failed) return "The arm has given out. Press the button to end the calibration.";
        return "Holding the dumbbell out until the arm gives out. Then press the button.";
      case 3: {
        var c = s.lastCal, txt = "";
        if (c && c.ok) {
          txt = "Calibrated on a " + (c.hold / 1e6).toFixed(1) + " s hold, from " + c.windows + " windows. ";
        } else if (c) {
          txt = "That calibration was not used: " + WHY[c.why] + ". ";
          txt += s.calibrated ? "The earlier one still stands. " : "";
        }
        return txt + (s.calibrated ? "Press once to exercise, or twice to calibrate again." : "Press twice to calibrate again.");
      }
      case 4:
        if (s.failed) return "The arm gave out before the score reached the set point. The wearer rests, then lifts again.";
        if (s.score < 0) return "Holding the dumbbell out. The first score comes a few seconds in.";
        return "Green below half the set point, yellow up to it, red at it.";
      default:
        return "The light is red. Press the button to stop.";
    }
  }

  var LED_NAMES = { "0,0,0": "off", "0,255,0": "green", "255,255,0": "yellow", "255,0,0": "red", "0,0,255": "blue" };
  function drawReadouts(s) {
    if (s.state !== lastState) {
      readout.textContent = NAMES[s.state];
      lastState = s.state;
    }
    var h = describe(s);
    if (hint.textContent !== h) hint.textContent = h;
    var key = s.led.join(",");
    swatch.style.background = swatch.style.color = key === "0,0,0" ? "" : "rgb(" + key + ")";
    swatch.classList.toggle("on", key !== "0,0,0");
    ledText.textContent = LED_NAMES[key] || "on";
    scoreOut.textContent = s.state === 4 && s.score >= 0 ? s.score + " of " + s.activeSetpoint :
      s.state === 5 ? "at " + s.activeSetpoint : "–";
    potOut.textContent = "set point " + s.setpoint;
    truth.style.width = Math.min(100, s.fatigue * 100).toFixed(1) + "%";
    truthText.textContent = Math.round(Math.min(1, s.fatigue) * 100) + "%";
    var held = s.state === 2 && !s.resting ? s.calElapsed / 1e6 - 4.8 : s.state === 4 ? s.exerciseElapsed / 1e6 : 0;
    holdOut.textContent = held > 0 ? held.toFixed(1) + " s" : "–";
  }

  // ---- traces ----
  var plot = fig.querySelector(".fsPlot");
  var ctx = plot.getContext("2d");
  var STRIPS = [
    { key: "emg", label: "EMG, raw (ADC counts)", window: 2 },
    { key: "imu", label: "Upper-arm acceleration (g)", window: 5 },
    { key: "ppg", label: "Pulse, infrared (change in counts)", window: 5 },
    { key: "score", label: "Fatigue score, set point and the wearer's real fatigue", window: 90 }
  ];
  var colors = {};
  function readColors() {
    var cs = getComputedStyle(fig);
    ["--d-ink", "--d-muted", "--d-faint", "--fs-emg", "--fs-x", "--fs-y", "--fs-z", "--fs-ppg", "--fs-score",
      "--fs-truth", "--fs-set"].forEach(function (k) {
      colors[k] = cs.getPropertyValue(k).trim();
    });
  }
  readColors();
  new MutationObserver(readColors).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  function sizePlot() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = plot.clientWidth, h = plot.clientHeight;
    if (plot.width !== Math.round(w * dpr) || plot.height !== Math.round(h * dpr)) {
      plot.width = Math.round(w * dpr);
      plot.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return [w, h];
  }

  function series(tr, col, from, to, fn) {
    // Visits the rows of a trace between two times, oldest first.
    var start = (tr.head - tr.n + tr.cap) % tr.cap;
    for (var k = 0; k < tr.n; k++) {
      var i = (start + k) % tr.cap, t = tr.t[i];
      if (t < from || t > to) continue;
      fn(t, tr.v[i * tr.w + col]);
    }
  }

  function drawPlot() {
    var size = sizePlot(), W = size[0], H = size[1];
    ctx.clearRect(0, 0, W, H);
    var trs = sim.traces(), now = sim.micros();
    var gap = 10, lh = 16, sh = (H - gap * (STRIPS.length - 1)) / STRIPS.length;
    ctx.font = "12px Roboto, Arial, sans-serif";
    STRIPS.forEach(function (st, n) {
      var y0 = n * (sh + gap), top = y0 + lh, bot = y0 + sh - 2, x0 = 0, x1 = W;
      ctx.fillStyle = colors["--d-muted"];
      ctx.fillText(st.label, 0, y0 + 11);
      ctx.fillText(st.window + " s", W - ctx.measureText(st.window + " s").width, y0 + 11);
      ctx.strokeStyle = colors["--d-faint"];
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x0, bot + 0.5);
      ctx.lineTo(x1, bot + 0.5);
      ctx.stroke();
      var from = now - st.window * 1e6;
      function X(t) {
        return x0 + ((t - from) / (st.window * 1e6)) * (x1 - x0);
      }
      function line(tr, col, lo, hi, color, width, dash, offset) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.setLineDash(dash || []);
        ctx.beginPath();
        var pen = false;
        series(tr, col, from, now, function (t, v) {
          if (v < -0.5 && st.key === "score") {
            pen = false;
            return;
          }
          var y = bot - ((v - (offset || 0) - lo) / (hi - lo)) * (bot - top);
          y = Math.max(top, Math.min(bot, y));
          if (pen) ctx.lineTo(X(t), y);
          else ctx.moveTo(X(t), y);
          pen = true;
        });
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (st.key === "emg") {
        line(trs.emg, 0, 1500, 2600, colors["--fs-emg"], 1);
      } else if (st.key === "imu") {
        line(trs.imu, 0, -1.3, 1.3, colors["--fs-x"], 1.4);
        line(trs.imu, 1, -1.3, 1.3, colors["--fs-y"], 1.4);
        line(trs.imu, 2, -1.3, 1.3, colors["--fs-z"], 1.4);
      } else if (st.key === "ppg") {
        var sum = 0, cnt = 0;
        series(trs.ppg, 1, from, now, function (t, v) {
          sum += v;
          cnt++;
        });
        line(trs.ppg, 1, -2500, 2500, colors["--fs-ppg"], 1.4, null, cnt ? sum / cnt : 0);
      } else {
        line(trs.score, 2, 0, 100, colors["--fs-set"], 1.2, [5, 4]);
        line(trs.score, 1, 0, 100, colors["--fs-truth"], 1.4, [2, 3]);
        line(trs.score, 0, 0, 100, colors["--fs-score"], 2.2);
      }
    });
  }

  // ---- loop ----
  var raf = 0, last = 0, visible = false, frameNo = 0;
  function frame(t) {
    raf = 0;
    var dt = last ? Math.min(t - last, 100) : 16;
    last = t;
    // While the board counts presses it runs at real time, so the half second for a second press is a real
    // half second at any speed.
    sim.advance(dt * (sim.status().state === 1 ? 1 : speed));
    sim.takeEvents().forEach(function (e) {
      if (e.kind === "beep") beep();
    });
    var s = sim.status();
    if (api.render3d) api.render3d(dt);
    drawReadouts(s);
    if (!reduce || frameNo % 6 === 0) drawPlot();
    frameNo++;
    if (visible && !document.hidden) raf = requestAnimationFrame(frame);
  }
  function kick() {
    if (!raf && visible && !document.hidden) {
      last = 0;
      raf = requestAnimationFrame(frame);
    }
  }
  new IntersectionObserver(function (entries) {
    visible = entries[0].isIntersecting;
    kick();
  }, { threshold: 0.05 }).observe(fig);
  document.addEventListener("visibilitychange", kick);
  drawReadouts(sim.status());
  drawPlot();
  fig.classList.add("ready");
}
