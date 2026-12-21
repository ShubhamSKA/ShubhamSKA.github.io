// The score figure: the exercise the arm above is doing, as the sleeve scores it. The clock, the network's
// reading and the fatigue score it makes of the two, one point for each of the predictor's updates. demo.js
// runs the simulation and calls drawScore() every frame; the points are the trail predictive.js keeps.
import { UPDATE_US } from "./predictive.js";

var fig = document.getElementById("demo-score");
var api = window.SleeveDemo;
if (fig && api) run();

function run() {
  var V_MAX = 0.8, SHORT = 0.75; // the scale's top, and the time axis unless an exercise outlasts it
  var stage = fig.querySelector(".fsScoreStage"), word = fig.querySelector(".fsScoreWord");
  var plot = fig.querySelector(".fsScorePlot"), tip = fig.querySelector(".fsScoreTip");
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(v, lo));
  }
  // The trail's columns.
  var CLOCK = 0, NET = 1, SCORE = 2;

  var NS = "http://www.w3.org/2000/svg";
  function el(name, attrs, parent, text) {
    var n = document.createElementNS(NS, name);
    Object.keys(attrs).forEach(function (k) {
      n.setAttribute(k, attrs[k]);
    });
    if (text !== undefined) n.textContent = text;
    if (parent) parent.appendChild(n);
    return n;
  }
  // A smooth line through every point that never overshoots one (a monotone cubic).
  function curve(pts) {
    var n = pts.length, slope = [], m = [], i;
    var d = "M" + pts[0].join(",");
    if (n < 2) return d;
    for (i = 0; i < n - 1; i++) slope.push((pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]));
    for (i = 0; i < n; i++) {
      var a = slope[Math.max(0, i - 1)], b = slope[Math.min(n - 2, i)];
      m.push(a * b <= 0 ? 0 : (2 * a * b) / (a + b));
    }
    for (i = 0; i < n - 1; i++) {
      var h = (pts[i + 1][0] - pts[i][0]) / 3;
      d += "C" + [pts[i][0] + h, pts[i][1] + m[i] * h, pts[i + 1][0] - h, pts[i + 1][1] - m[i + 1] * h,
        pts[i + 1][0], pts[i + 1][1]].map(function (v) {
          return v.toFixed(2);
        }).join(",");
    }
    return d;
  }

  // ---- the axes, rebuilt when the width, the time axis or the stop point changes ----
  var W = 0, H = 0, span = SHORT, stop = 0, X, Y, parts = null;
  function build() {
    W = plot.clientWidth;
    if (!W) return;
    var small = W < 480, L = 40, R = small ? 14 : 24, T = 14, B = 46;
    H = small ? 270 : 330;
    X = function (t) {
      return L + ((W - L - R) * t) / span;
    };
    Y = function (v) {
      return H - B - (H - B - T) * (v / V_MAX);
    };
    plot.textContent = "";
    var svg = el("svg", { viewBox: "0 0 " + W + " " + H, height: H, "aria-hidden": "true" }, plot);
    var defs = el("defs", {}, svg);
    // Up the scale, the sleeve's own light: green, yellow from half the stop point, red at it.
    ["Line", "Area"].forEach(function (kind) {
      var g = el("linearGradient", { id: "fsScore" + kind, gradientUnits: "userSpaceOnUse", x1: 0, x2: 0, y1: Y(0), y2: Y(1) }, defs);
      [[0, "go", 0], [stop * 0.42, "go", 0.12], [stop * 0.58, "mid", 0.18], [stop * 0.9, "mid", 0.32],
        [stop, "stop", 0.45]].forEach(function (s) {
        el("stop", { offset: s[0], "class": "fs-" + s[1], "stop-opacity": kind === "Line" ? 1 : s[2] }, g);
      });
    });
    var reveal = el("rect", { x: 0, y: 0, width: 0, height: H - B }, el("clipPath", { id: "fsScoreClip" }, defs));

    [0, 0.2, 0.4, 0.6, 0.8].forEach(function (v) {
      el("line", { "class": "fsGrid", x1: L, x2: W - R, y1: Y(v), y2: Y(v) }, svg);
      el("text", { x: L - 10, y: Y(v) + 4, "text-anchor": "end" }, svg, String(Math.round(v * 100)));
    });
    [0, 0.25, 0.5, 0.75, 1].forEach(function (t) {
      if (t <= span) el("text", { x: X(t), y: H - B + 20, "text-anchor": "middle" }, svg, t * 100 + "%");
    });
    el("text", { x: (L + W - R) / 2, y: H - 6, "text-anchor": "middle" }, svg, "Time held, against the calibration hold");
    el("line", { "class": "fsStop", x1: L, x2: W - R, y1: Y(stop), y2: Y(stop) }, svg);
    el("text", { "class": "fsStopText", x: L + 6, y: Y(stop) - 8 }, svg, "Time to stop");
    var top = Math.min(span, V_MAX);
    el("path", { "class": "fsClock", d: "M" + X(0) + "," + Y(0) + "L" + X(top) + "," + Y(top) }, svg);

    var g = el("g", { "class": "fsRun", "clip-path": "url(#fsScoreClip)" }, svg);
    parts = {
      reveal: reveal,
      area: el("path", { fill: "url(#fsScoreArea)" }, g),
      net: el("path", { "class": "fsNetwork" }, g),
      glow: el("path", { "class": "fsScoreGlow", stroke: "url(#fsScoreLine)" }, g),
      line: el("path", { "class": "fsScoreLine", stroke: "url(#fsScoreLine)" }, g),
      cross: el("line", { "class": "fsCross", y1: Y(V_MAX), y2: Y(0) }, svg),
      netHead: el("circle", { "class": "fsAt fsAt-net", r: 4.5 }, svg),
      head: el("circle", { "class": "fsHead", r: 6.5 }, svg)
    };
    count = -1;
    hover(-1);
  }

  // ---- this exercise's lines ----
  var trail = [], count = -1, since = 0, at = 0;
  function lines() {
    count = trail.length;
    var on = count > 0;
    parts.head.style.display = parts.netHead.style.display = on ? "" : "none";
    if (!on) {
      ["area", "net", "glow", "line"].forEach(function (k) {
        parts[k].removeAttribute("d");
      });
      return;
    }
    function path(col) {
      return curve(trail.map(function (p) {
        return [X(p[CLOCK]), Y(p[col])];
      }));
    }
    var score = path(SCORE);
    parts.line.setAttribute("d", score);
    parts.glow.setAttribute("d", score);
    parts.net.setAttribute("d", path(NET));
    parts.area.setAttribute("d", score + "L" + X(trail[count - 1][CLOCK]) + "," + Y(0) + "L" + X(trail[0][CLOCK]) + "," + Y(0) + "Z");
  }
  // Points come every 0.96 s of the simulation; the line runs on smoothly from one to the next.
  function advance() {
    if (!count) return;
    at = count - 1;
    if (!reduce && count > 1) at += clamp((api.sim.micros() - since) / UPDATE_US, 0, 1) - 1;
    place(at);
  }
  function place(i) {
    var a = trail[Math.floor(i)], b = trail[Math.ceil(i)], u = i - Math.floor(i);
    var x = X(a[CLOCK] + (b[CLOCK] - a[CLOCK]) * u);
    parts.reveal.setAttribute("width", x);
    [[parts.head, SCORE], [parts.netHead, NET]].forEach(function (c) {
      c[0].setAttribute("cx", x);
      c[0].setAttribute("cy", Y(a[c[1]] + (b[c[1]] - a[c[1]]) * u));
    });
  }

  // ---- reading a moment off it ----
  var picked = -1;
  function hover(i) {
    picked = i;
    parts.cross.style.opacity = i < 0 ? 0 : 1;
    tip.classList.toggle("on", i >= 0);
    if (i < 0) return;
    var p = trail[i], x = X(p[CLOCK]);
    parts.cross.setAttribute("x1", x);
    parts.cross.setAttribute("x2", x);
    tip.querySelector("[data-k=score]").textContent = Math.round(p[SCORE] * 100);
    tip.querySelector("[data-k=net]").textContent = Math.round(p[NET] * 100);
    tip.querySelector("[data-k=clock]").textContent = Math.round(p[CLOCK] * 100);
    tip.style.left = (x + 14 + tip.offsetWidth > W ? x - tip.offsetWidth - 14 : x + 14) + "px";
    tip.style.top = Y(0) - tip.offsetHeight - 8 + "px";
  }
  function point(e) {
    if (!parts || !count) return;
    var t = ((e.clientX - plot.getBoundingClientRect().left - X(0)) / (X(span) - X(0))) * span, best = 0;
    for (var i = 1; i <= at; i++) if (Math.abs(trail[i][CLOCK] - t) < Math.abs(trail[best][CLOCK] - t)) best = i;
    hover(best);
  }
  plot.addEventListener("pointermove", point);
  plot.addEventListener("pointerdown", point);
  plot.addEventListener("pointerleave", function () {
    if (parts) hover(-1);
  });

  // ---- every frame ----
  // The last exercise stays up, dimmed, while the arm rests.
  api.drawScore = function (s, mood) {
    if (stage.dataset.state !== mood.state) {
      stage.dataset.state = mood.state;
      word.textContent = mood.text;
    }
    var now = api.sim.predictor().report.trail, last = now[now.length - 1];
    var wantSpan = last && last[CLOCK] > SHORT ? 1 : SHORT;
    var wantStop = (s.state === 4 || s.state === 5 ? s.activeSetpoint : s.setpoint) / 100;
    if (now !== trail && picked >= 0) hover(-1);
    if (now !== trail || now.length !== count) since = api.sim.micros();
    trail = now;
    if (!parts || wantSpan !== span || wantStop !== stop || plot.clientWidth !== W) {
      span = wantSpan;
      stop = wantStop;
      build();
    }
    if (!parts) return;
    if (trail.length !== count) lines();
    advance();
  };

  if (api.watch) api.watch(fig);
  fig.classList.add("ready");
}
