// The network figure: the small network the sleeve above trained on its calibration, drawn as it reads each
// window of an exercise. demo.js runs the simulation and
// calls drawNetwork() every frame; this only draws what the predictor in predictive.js holds.
var fig = document.getElementById("demo-network");
var api = window.SleeveDemo;
if (fig && api) run();

function run() {
  var canvas = fig.querySelector(".fsNet");
  var ctx = canvas.getContext("2d");
  // Inputs 0 to 5 are the readings, 6 to 11 their change since early in the hold, 12 to 17 their recent
  // change, and 18 and 19 the red and infrared pulse. Each has a row and a column.
  var ROWS = ["EMG power", "EMG frequency", "Shake", "Turning, 4–12 Hz", "Turning, 12–25 Hz", "Sag",
    "Pulse, red", "Pulse, infrared"];
  var COLS = ["now", "vs start", "lately"];
  function cell(j) {
    return j < 18 ? [j % 6, Math.floor(j / 6)] : [j - 12, 0];
  }
  // The change inputs enter at 0.35 of their size (normalize() in predictive.js).
  function gain(j) {
    return j >= 6 && j < 18 ? 0.35 : 1;
  }

  var colors = {}, dirty = true;
  function readColors() {
    var cs = getComputedStyle(fig);
    ["--d-ink", "--d-muted", "--d-faint", "--d-bg", "--fs-x", "--fs-z", "--fs-score"].forEach(function (k) {
      colors[k] = cs.getPropertyValue(k).trim();
    });
    dirty = true;
  }
  readColors();
  new MutationObserver(readColors).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  // ---- layout ----
  var W = 0, H = 300;
  function size() {
    var w = canvas.clientWidth;
    if (!w) return false;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(H * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    W = w;
    return true;
  }
  new ResizeObserver(function () {
    dirty = true;
    draw();
  }).observe(canvas);

  function dot(x, y, r, fill, alpha, stroke) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    if (fill && alpha > 0) {
      ctx.globalAlpha = Math.min(1, alpha);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  // Warm for positive, cool for negative; stronger for larger.
  function signed(v) {
    return v >= 0 ? colors["--fs-x"] : colors["--fs-z"];
  }

  // ---- the network ----
  function drawNet(A, model, inputs, live, r) {
    var small = A.w < 430;
    ctx.font = (small ? 11 : 12) + "px Roboto, Arial, sans-serif";
    ctx.textBaseline = "middle";
    var labelW = 0;
    ROWS.forEach(function (t) {
      labelW = Math.max(labelW, ctx.measureText(t).width);
    });
    var colGap = small ? 28 : 44, rIn = small ? 5 : 6, rHid = small ? 8 : 10, rOut = small ? 11 : 13;
    var head = small ? 44 : 30;
    var top = A.y + head + rIn, bottom = A.y + A.h - rIn - 4;
    var step = (bottom - top) / (ROWS.length - 1 + 0.6);
    function rowY(i) {
      return top + (i + (i >= 6 ? 0.6 : 0)) * step;
    }
    function inX(c) {
      return A.x + labelW + 10 + rIn + c * colGap;
    }
    var outX = A.x + A.w - rOut - (small ? 18 : 34);
    var hidX = (inX(2) + rIn + outX - rOut) / 2;
    var hidTop = top + step * 0.4, hidStep = (rowY(7) - step * 0.4 - hidTop) / 5;
    function hidY(h) {
      return hidTop + h * hidStep;
    }
    var outY = (hidY(0) + hidY(5)) / 2;

    // Headings.
    ctx.fillStyle = colors["--d-muted"];
    ctx.textAlign = "center";
    COLS.forEach(function (t, c) {
      if (small) {
        ctx.save();
        ctx.translate(inX(c) + 2, A.y + head - 8);
        ctx.rotate(-Math.PI / 4);
        ctx.textAlign = "left";
        ctx.fillText(t, 0, 0);
        ctx.restore();
      } else {
        ctx.fillText(t, inX(c), A.y + 10);
      }
    });
    ctx.fillText("hidden", hidX, A.y + (small ? head - 14 : 10));
    ctx.fillText("reading", outX, A.y + (small ? head - 14 : 10));
    ctx.textAlign = "right";
    ROWS.forEach(function (t, i) {
      ctx.fillStyle = i >= 6 && inputs < 20 ? colors["--d-faint"] : colors["--d-muted"];
      ctx.fillText(t, inX(0) - rIn - 8, rowY(i));
    });

    // Lines: their width and strength the size of each weight, their colour its sign.
    ctx.lineCap = "round";
    if (model) {
      var wmax = 1e-6, omax = 1e-6, h, j;
      for (h = 0; h < 6; h++) {
        omax = Math.max(omax, Math.abs(model.output[h]));
        for (j = 0; j < inputs; j++) wmax = Math.max(wmax, Math.abs(model.weight[h][j] * gain(j)));
      }
      for (h = 0; h < 6; h++) {
        for (j = 0; j < inputs; j++) {
          var w = model.weight[h][j] * gain(j), a = Math.abs(w) / wmax;
          if (a < 0.05) continue;
          var c = cell(j);
          ctx.globalAlpha = 0.1 + 0.55 * a;
          ctx.strokeStyle = signed(w);
          ctx.lineWidth = 0.4 + 2.2 * a;
          ctx.beginPath();
          ctx.moveTo(inX(c[1]) + rIn, rowY(c[0]));
          ctx.lineTo(hidX - rHid, hidY(h));
          ctx.stroke();
        }
        var o = model.output[h], b = Math.abs(o) / omax;
        ctx.globalAlpha = 0.15 + 0.7 * b;
        ctx.strokeStyle = signed(o);
        ctx.lineWidth = 0.6 + 3.4 * b;
        ctx.beginPath();
        ctx.moveTo(hidX + rHid, hidY(h));
        ctx.lineTo(outX - rOut, outY);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // Nodes: inputs shaded by how far each sits from its calibration average (up to three spreads), hidden
    // units by their output, from -1 to 1.
    for (j = 0; j < 20; j++) {
      var cj = cell(j), x = live ? r.x[j] / (3 * gain(j)) : 0;
      var on = j < inputs;
      dot(inX(cj[1]), rowY(cj[0]), rIn, signed(x), on && live ? Math.abs(x) : 0,
        on ? colors["--d-muted"] : colors["--d-faint"]);
    }
    for (h = 0; h < 6; h++) {
      var hv = live ? r.hidden[h] : 0;
      dot(hidX, hidY(h), rHid, signed(hv), live ? Math.abs(hv) : 0, colors["--d-muted"]);
    }
    dot(outX, outY, rOut, colors["--fs-score"], live ? 0.25 + 0.75 * r.observed : 0, colors["--d-muted"]);
    ctx.textAlign = "center";
    ctx.fillStyle = colors["--d-ink"];
    ctx.fillText(live ? r.observed.toFixed(2) : "–", outX, outY + rOut + 12);
    ctx.textAlign = "left";
  }

  // ---- every frame, drawn only when something has changed ----
  var lastPred = null, lastCount = -1, lastFit = null, lastState = -1, lastTrail = null;
  function draw(s) {
    s = s || api.sim.status();
    var pred = api.sim.predictor(), m = pred.models(), r = pred.report, trail = r.trail;
    if (pred !== lastPred || s.state !== lastState || m.fit !== lastFit || r.count !== lastCount ||
      trail !== lastTrail) dirty = true;
    lastPred = pred;
    lastState = s.state;
    lastFit = m.fit;
    lastCount = r.count;
    lastTrail = trail;
    var live = (s.state === 4 || s.state === 5) && trail.length > 0;
    if (!dirty || !size()) return;
    dirty = false;
    var optical = live ? r.optical : !!m.optical;
    var model = m.fit ? (optical ? m.optical : m.base) : null;
    ctx.clearRect(0, 0, W, H);
    var w = Math.min(W, 720);
    drawNet({ x: (W - w) / 2, y: 0, w: w, h: H }, model, optical ? 20 : 18, live, r);
  }
  api.drawNetwork = draw;
  if (api.watch) api.watch(fig);
  fig.classList.add("ready");
  draw();
}
