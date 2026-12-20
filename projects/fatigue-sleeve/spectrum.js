// The spectrum figure: the EMG's spectrum twice a second, newest in front, so that a tiring muscle shows as
// ridges that grow, redden and lean toward the low frequencies. It reads the raw EMG of the simulation that
// demo.js runs, over the predictor's own 2048-sample window, and skips the mains the same way.
var fig = document.getElementById("demo-spectrum");
var api = window.SleeveDemo;
if (fig && api) run();

function run() {
  var canvas = fig.querySelector(".fsSpectrum");
  var ctx = canvas.getContext("2d");
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var ROWS = 46, ROW_US = 0.5e6, POINTS = 110, HZ_MAX = 220;
  var N = 1024, WINDOW = 2048, FS = 1e6 / 750;

  var colors = {}, ramp = [];
  function rgb(text) {
    ctx.fillStyle = "#000";
    ctx.fillStyle = text;
    var v = parseInt(ctx.fillStyle.slice(1), 16);
    return [v >> 16, (v >> 8) & 255, v & 255];
  }
  function readColors() {
    var cs = getComputedStyle(fig);
    ["--d-bg", "--d-ink", "--d-muted", "--d-faint", "--fs-score", "--fs-y", "--fs-set"].forEach(function (k) {
      colors[k] = cs.getPropertyValue(k).trim();
    });
    ramp = [rgb(colors["--fs-score"]), rgb(colors["--fs-y"]), rgb(colors["--fs-set"])];
  }
  readColors();
  new MutationObserver(function () {
    readColors();
    draw();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  // Green, yellow, red with the wearer's fatigue, like the sleeve's light.
  function shade(f) {
    var x = Math.max(0, Math.min(1, f)) * 2, a = ramp[x < 1 ? 0 : 1], b = ramp[x < 1 ? 1 : 2], u = x < 1 ? x : x - 1;
    return "rgb(" + a.map(function (v, i) {
      return Math.round(v + (b[i] - v) * u);
    }).join(",") + ")";
  }

  // ---- one spectrum: three half-overlapping 1024-point FFTs averaged, then smoothed ----
  var hann = new Float32Array(N), re = new Float32Array(N), im = new Float32Array(N);
  for (var i = 0; i < N; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  function fft() {
    for (var i = 1, j = 0; i < N; i++) {
      var bit = N >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        var s = re[i];
        re[i] = re[j];
        re[j] = s;
      }
    }
    for (var len = 2; len <= N; len <<= 1) {
      for (var k = 0; k < len / 2; k++) {
        var c = Math.cos((2 * Math.PI * k) / len), d = -Math.sin((2 * Math.PI * k) / len);
        for (var p = k; p < N; p += len) {
          var q = p + len / 2, x = re[q] * c - im[q] * d, y = re[q] * d + im[q] * c;
          re[q] = re[p] - x;
          im[q] = im[p] - y;
          re[p] += x;
          im[p] += y;
        }
      }
    }
  }
  function mains(hz) {
    return Math.abs(hz - 60 * Math.round(hz / 60)) <= 2 || Math.abs(hz - 100 * Math.round(hz / 100)) <= 1.5;
  }
  var power = new Float32Array(N / 2);
  function spectrum() {
    var tr = api.sim.traces().emg;
    if (tr.n < WINDOW) return null;
    power.fill(0);
    for (var seg = 0; seg < 3; seg++) {
      var first = tr.head - WINDOW + seg * (N / 2) + tr.cap, mean = 0, i;
      for (i = 0; i < N; i++) mean += tr.v[((first + i) % tr.cap) * tr.w] / N;
      for (i = 0; i < N; i++) {
        re[i] = (tr.v[((first + i) % tr.cap) * tr.w] - mean) * hann[i];
        im[i] = 0;
      }
      fft();
      for (i = 0; i < N / 2; i++) power[i] += (re[i] * re[i] + im[i] * im[i]) / 3;
    }
    var sum = 0, weighted = 0, out = new Float32Array(POINTS);
    for (var k = 1; k < N / 2; k++) {
      var hz = (k * FS) / N;
      if (hz < 20 || hz > 400 || mains(hz)) continue;
      sum += power[k];
      weighted += power[k] * hz;
    }
    for (var p = 0; p < POINTS; p++) {
      var at = (p / (POINTS - 1)) * HZ_MAX, w = 0, v = 0;
      for (k = Math.max(1, Math.floor(((at - 18) * N) / FS)); k <= ((at + 18) * N) / FS; k++) {
        hz = (k * FS) / N;
        if (mains(hz)) continue;
        var g = Math.exp(-0.5 * Math.pow((hz - at) / 6.5, 2));
        w += g;
        v += g * power[k];
      }
      out[p] = w ? Math.sqrt(v / w) : 0;
    }
    return { v: out, mean: sum ? weighted / sum : 0 };
  }

  // ---- a row every half second ----
  var rows = [], lastRow = -1;
  for (i = 0; i < ROWS; i++) rows.push({ v: new Float32Array(POINTS), mean: 0, fatigue: 0, holding: false });
  function collect(s) {
    var now = api.sim.micros();
    if (now < lastRow) lastRow = -1;
    if (lastRow >= 0 && now - lastRow < ROW_US) return;
    var sp = spectrum();
    if (!sp) return;
    var before = rows[rows.length - 1], holding = s.theta > 45;
    if (before.holding && holding) {
      for (var p = 0; p < POINTS; p++) sp.v[p] = 0.3 * sp.v[p] + 0.7 * before.v[p];
      sp.mean = 0.2 * sp.mean + 0.8 * before.mean;
    }
    rows.push({ v: sp.v, mean: sp.mean, fatigue: s.fatigue, holding: holding });
    rows.shift();
    lastRow = lastRow >= 0 && now - lastRow < 2 * ROW_US ? lastRow + ROW_US : now;
  }

  // ---- drawing: back to front, each ridge hiding what is behind it ----
  // A spent arm holding 4 kg peaks near 12,500. The power sharpens the ridges, and the knee keeps a heavier
  // dumbbell from running off the top.
  function height(v) {
    var x = Math.pow(v / 12500, 1.4);
    return x < 0.8 ? x : 0.8 + 0.4 * (1 - Math.exp((0.8 - x) / 0.4));
  }
  function draw() {
    var W = canvas.clientWidth;
    if (!W) return;
    var H = W >= 620 ? 400 : 340;
    if (canvas.style.height !== H + "px") canvas.style.height = H + "px";
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    var peak = H * 0.3, back = peak + 6, front = H - 30, frac = 0;
    if (!reduce && lastRow >= 0) frac = Math.max(0, Math.min(1, (api.sim.micros() - lastRow) / ROW_US));

    ctx.lineJoin = "round";
    for (var r = 0; r < ROWS; r++) {
      var row = rows[r], depth = Math.max(0, (r + 1 - frac) / ROWS); // 0 at the back, 1 in front
      var y = back + (front - back) * depth, half = W * (0.34 + 0.13 * depth), x0 = W / 2 - half;
      var lift = peak * (0.6 + 0.4 * depth), top = y;
      ctx.beginPath();
      for (var p = 0; p < POINTS; p++) {
        var v = height(row.v[p]) * lift;
        if (p) ctx.lineTo(x0 + (2 * half * p) / (POINTS - 1), y - v);
        else ctx.moveTo(x0, y - v);
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = colors["--d-bg"];
      ctx.fill();
      ctx.globalAlpha = Math.min(1, 0.15 + depth * 1.1);
      ctx.strokeStyle = row.holding ? shade(row.fatigue) : colors["--d-muted"];
      ctx.lineWidth = row.holding ? 1.2 + 0.7 * depth : 0.9;
      ctx.stroke();
      if (row.holding) {
        var at = Math.max(0, Math.min(POINTS - 1, Math.round((row.mean / HZ_MAX) * (POINTS - 1))));
        top = y - height(row.v[at]) * lift;
        ctx.fillStyle = colors["--d-ink"];
        ctx.beginPath();
        ctx.arc(x0 + (2 * half * row.mean) / HZ_MAX, top, 1.2 + 1.3 * depth, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    ctx.font = "12px Roboto, Arial, sans-serif";
    ctx.fillStyle = colors["--d-muted"];
    ctx.textAlign = "center";
    [0, 50, 100, 150, 200].forEach(function (hz) {
      ctx.fillText(hz + (hz === 200 ? " Hz" : ""), W / 2 + W * 0.47 * ((2 * hz) / HZ_MAX - 1), H - 8);
    });
    ctx.textAlign = "left";
  }

  var count = 0;
  api.drawSpectrum = function (s, shown) {
    collect(s);
    if (shown && (!reduce || count++ % 6 === 0)) draw();
  };
  new ResizeObserver(draw).observe(canvas);
  if (api.watch) api.watch(fig);
  fig.classList.add("ready");
  draw();
}
