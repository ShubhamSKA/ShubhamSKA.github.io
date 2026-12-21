// The sleeve figure: an arm that holds a weight until the sleeve says stop, rests, and goes again, with one bar
// for how close it is. All of it is driven by the port in sim.js. sleeve3d.js draws the arm, and network.js
// and score.js the figures further down the page, which follow the same exercise and keep it running while they show.
import { createSleeve } from "./sim.js";

var fig = document.getElementById("demo-sleeve");
if (fig) run();

function run() {
  var SPEED = 4;
  var SETPOINT = 0.6; // where the slider sits
  var sim = createSleeve();
  sim.setPot(SETPOINT);
  sim.setLoad(4);
  var api = (window.SleeveDemo = {
    sim: sim,
    potFraction: function () {
      return SETPOINT;
    }
  });

  function press() {
    sim.press();
    // Up to the board's next 10 ms tick, so the press is counted before the next frame runs at speed.
    sim.advance(11);
    if (api.onPressed) api.onPressed();
  }

  // ---- it runs itself, pressing the button as a wearer would ----
  // Exercise until the light turns red, stop, rest, and exercise again. Times are the simulation's own.
  var plan = null;
  function autopilot(s) {
    var now = sim.micros();
    if (plan && plan.state !== s.state) plan = null;
    if (!plan) {
      // Calibrated: rest until the arm has mostly recovered, then exercise.
      if (s.state === 3 && s.fatigue <= 0.4) plan = { state: 3, at: now + 2e6 };
      else if (s.state === 5) plan = { state: 5, at: now + 6e6 };
      return;
    }
    if (now < plan.at) return;
    plan = null;
    press();
  }

  // ---- the bar: the sleeve's own score against the point it was set to stop at, coloured by its light ----
  var gauge = fig.querySelector(".fsGauge"), word = fig.querySelector(".fsWord"), bar = fig.querySelector(".fsBar i");
  var level = 0;
  function readMood(s) {
    if (s.state === 5) return { state: "stop", text: "Time to stop", target: 1 };
    if (s.state !== 4) return { state: "rest", text: "Resting", target: 0 };
    var target = Math.min(1, Math.max(0, s.score) / s.activeSetpoint);
    return { state: target < 0.5 ? "fresh" : "tiring", text: target < 0.5 ? "Holding" : "Tiring", target: target };
  }
  function drawGauge(mood, dt) {
    level += (mood.target - level) * Math.min(1, dt / 220);
    bar.style.width = (level * 100).toFixed(1) + "%";
    if (gauge.dataset.state !== mood.state) {
      gauge.dataset.state = mood.state;
      word.textContent = mood.text;
    }
  }

  // ---- loop ----
  var raf = 0, last = 0, visible = false;
  function frame(t) {
    raf = 0;
    var dt = last ? Math.min(t - last, 100) : 16;
    last = t;
    // While the board counts presses it runs at real time, so the half second for a second press is a real
    // half second.
    sim.advance(dt * (sim.status().state === 1 ? 1 : SPEED));
    sim.takeEvents();
    autopilot(sim.status());
    var s = sim.status(), mood = readMood(s);
    if (shown.has(fig)) {
      if (api.render3d) api.render3d(dt);
      drawGauge(mood, dt);
    }
    if (api.drawNetwork) api.drawNetwork(s);
    if (api.drawScore) api.drawScore(s, mood);
    if (visible && !document.hidden) raf = requestAnimationFrame(frame);
  }
  function kick() {
    if (!raf && visible && !document.hidden) {
      last = 0;
      raf = requestAnimationFrame(frame);
    }
  }
  // The simulation runs while this figure, or another that watches it, is on screen.
  var shown = new Set();
  var seen = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (e.isIntersecting) shown.add(e.target);
      else shown.delete(e.target);
    });
    visible = shown.size > 0;
    kick();
  }, { threshold: 0.05 });
  seen.observe(fig);
  api.watch = function (el) {
    seen.observe(el);
  };
  document.addEventListener("visibilitychange", kick);

  // The sleeve starts calibrated: before anyone sees it, the wearer has held the dumbbell out until their arm
  // gave out, the button was pressed, the network trained, and they have rested since.
  (function calibrateFirst() {
    sim.press();
    sim.advance(150);
    sim.press();
    sim.advance(50);
    for (var i = 0; i < 600; i++) {
      var s = sim.status();
      if (s.state !== 2 || (!s.resting && s.failed)) break;
      sim.advance(250);
    }
    sim.advance(1200);
    sim.press();
    sim.advance(1000);
    sim.recover();
    sim.takeEvents();
  })();

  drawGauge(readMood(sim.status()), 16);
  fig.classList.add("ready");
}
