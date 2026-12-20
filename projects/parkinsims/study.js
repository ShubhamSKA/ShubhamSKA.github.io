// The study figure: the report's water-transfer task, replayed. Twelve people each moved five spoonfuls, and
// each glass is one of them, filling at their own pace to the level they reached, first with the tremor off
// and then with it on. (In the study the tremor came first.)
//
// [seconds taken, percent of five full spoonfuls moved], participants 1 to 12. The amounts are the report's;
// the times are read off its Fig. 5, to about 0.1 s. Together they give back its means: 68.3% and 49.2%
// moved, 3.56 and 2.08 %/s, and an average loss of 42.1% in rate.
(function () {
  var OFF = [[24.7, 100], [19.9, 80], [22.5, 80], [28.6, 80], [17.2, 50], [17.0, 60],
    [15.0, 70], [13.0, 40], [15.0, 30], [20.0, 70], [15.6, 70], [22.2, 90]];
  var ON = [[27.3, 70], [34.0, 80], [26.2, 80], [39.9, 30], [18.7, 40], [28.8, 30],
    [14.96, 40], [15.5, 30], [18.2, 20], [21.4, 50], [17.9, 50], [32.4, 70]];
  var PACE = 3; // study seconds per second of animation
  var SPOONS = 5;

  var fig = document.getElementById("demo-study");
  if (!fig) return;
  var canvas = fig.querySelector(".psStudy");
  var ctx = canvas.getContext("2d");
  var statusEl = fig.querySelector(".psStudyStatus");
  var clockEl = fig.querySelector(".psStudyClock");
  var buttons = fig.querySelectorAll("button[data-tremor]");
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var colors = {};
  function readColors() {
    var cs = getComputedStyle(fig);
    ["--d-bg", "--d-ink", "--d-muted", "--d-faint", "--ps-water", "--ps-lost", "--ps-steel"].forEach(function (k) {
      colors[k] = cs.getPropertyValue(k).trim();
    });
  }
  readColors();
  new MutationObserver(function () {
    readColors();
    draw();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  // ---- the run ----
  var tremor = false, t = 0, wall = 0, looping = true, rest = 0, drops = [];
  function data() {
    return tremor ? ON : OFF;
  }
  function length() {
    return Math.max.apply(null, data().map(function (d) {
      return d[0];
    }));
  }
  function start(on) {
    tremor = on;
    t = reduce ? 1000 : 0;
    rest = 0;
    drops = [];
    buttons.forEach(function (b) {
      b.setAttribute("aria-pressed", String((b.dataset.tremor === "on") === on));
    });
    say();
  }
  function say() {
    var done = t >= length();
    var text = !tremor ? "Tremor off" : done ? "Tremor on: 42% less water a second, on average" : "Tremor on";
    if (statusEl.textContent !== text) statusEl.textContent = text;
    clockEl.textContent = Math.min(t, length()).toFixed(1) + " s";
  }
  buttons.forEach(function (b) {
    b.addEventListener("click", function () {
      looping = false;
      start(b.dataset.tremor === "on");
      draw();
      kick();
    });
  });

  // ---- layout ----
  var W = 0, H = 0, cols = 6, CW = 0, CH = 168;
  function size() {
    var w = canvas.clientWidth;
    if (!w) return false;
    cols = w >= 620 ? 6 : w >= 400 ? 4 : 3;
    CH = w >= 620 ? 176 : 152;
    var h = CH * Math.ceil(OFF.length / cols);
    if (canvas.style.height !== h + "px") canvas.style.height = h + "px";
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    W = w;
    H = h;
    CW = W / cols;
    return true;
  }
  new ResizeObserver(function () {
    draw();
  }).observe(canvas);

  function ease(x) {
    x = Math.max(0, Math.min(1, x));
    return x * x * (3 - 2 * x);
  }

  // Where one person is: spoonfuls poured (with the pour under way) and the spoon's place in its trip.
  function progress(i) {
    var d = data()[i], trips = Math.min(SPOONS, (t / d[0]) * SPOONS);
    var k = Math.min(SPOONS - 1, Math.floor(trips)), p = trips - k;
    return { done: t >= d[0], p: p, poured: k + ease((p - 0.6) / 0.18), since: t - d[0], amount: d[1] };
  }

  // ---- drawing ----
  function glassPath(x, y, w, h) {
    var lean = w * 0.1;
    ctx.beginPath();
    ctx.moveTo(x - w / 2, y - h);
    ctx.lineTo(x - w / 2 + lean, y - 5);
    ctx.quadraticCurveTo(x - w / 2 + lean + 1, y, x - w / 2 + lean + 6, y);
    ctx.lineTo(x + w / 2 - lean - 6, y);
    ctx.quadraticCurveTo(x + w / 2 - lean - 1, y, x + w / 2 - lean, y - 5);
    ctx.lineTo(x + w / 2, y - h);
  }

  function spoon(x, y, angle, load) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    if (load > 0) {
      ctx.fillStyle = colors["--ps-water"];
      ctx.beginPath();
      ctx.ellipse(0, 0, 8.5, 4.5 * load, 0, Math.PI, 0);
      ctx.fill();
    }
    ctx.strokeStyle = colors["--ps-steel"];
    ctx.fillStyle = colors["--ps-steel"];
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.ellipse(0, 0, 9.5, 5.5, 0, 0, Math.PI);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-9, 1);
    ctx.quadraticCurveTo(-18, -3, -34, -13);
    ctx.stroke();
    ctx.restore();
  }

  function person(i) {
    var cx = (i % cols + 0.5) * CW, base = (Math.floor(i / cols) + 1) * CH - 30;
    var gw = Math.min(72, CW * 0.54), gh = CH * 0.5, full = gh * 0.86;
    var s = progress(i), level = full * (s.amount / 100) * (s.poured / SPOONS);
    var ref = full * OFF[i][1] / 100;

    // The water, with a small ripple after each pour.
    ctx.save();
    glassPath(cx, base, gw, gh);
    ctx.closePath();
    ctx.clip();
    if (tremor && s.done && ref > level + 0.5) {
      // What the tremor cost, once they have finished.
      ctx.globalAlpha = 0.5 * (reduce ? 1 : ease(s.since / 3));
      ctx.fillStyle = colors["--ps-lost"];
      ctx.fillRect(cx - gw, base - ref, gw * 2, ref - level);
      ctx.globalAlpha = 1;
    }
    if (level > 0.3) {
      var amp = s.done ? 0.5 : 1.3 + (s.p > 0.6 ? 1.6 * (1 - ease((s.p - 0.6) / 0.4)) : 0);
      ctx.fillStyle = colors["--ps-water"];
      ctx.beginPath();
      ctx.moveTo(cx - gw, base + 2);
      for (var x = -gw / 2; x <= gw / 2; x += 3) {
        ctx.lineTo(cx + x, base - level + amp * Math.sin(x * 0.22 + wall * 5 + i));
      }
      ctx.lineTo(cx + gw, base + 2);
      ctx.fill();
    }
    ctx.restore();

    // The level without the tremor.
    if (tremor) {
      ctx.strokeStyle = colors["--d-ink"];
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(cx - gw / 2 - 5, base - ref);
      ctx.lineTo(cx + gw / 2 + 5, base - ref);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.strokeStyle = colors["--d-muted"];
    ctx.lineWidth = 1.8;
    ctx.lineJoin = "round";
    glassPath(cx, base, gw, gh);
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.font = "13px Roboto, Arial, sans-serif";
    ctx.fillStyle = s.done ? colors["--d-ink"] : colors["--d-muted"];
    ctx.fillText(Math.round(s.amount * s.poured / SPOONS) + "%", cx, base + 19);

    // The spoon: in from the left, over the glass, a tip, and back for more.
    if (s.done) return;
    var out = s.p < 0.55 ? ease(s.p / 0.55) : s.p < 0.8 ? 1 : 1 - ease((s.p - 0.8) / 0.2);
    var reach = Math.min(CW * 0.3, CW / 2 - 38), sx = cx - reach * (1 - out), sy = base - gh - 15 - 13 * Math.sin(out * Math.PI);
    var tip = s.p > 0.55 && s.p < 0.82 ? Math.sin(((s.p - 0.55) / 0.27) * Math.PI) : 0;
    var load = s.p < 0.6 ? 1 : 1 - ease((s.p - 0.6) / 0.18), shake = 0;
    if (tremor) {
      shake = Math.sin(wall * 2 * Math.PI * 5 + i * 1.7);
      load *= 0.35 + 0.65 * ON[i][1] / OFF[i][1];
    }
    if (tremor && s.p > 0.08 && s.p < 0.55 && Math.random() < 0.28 * (1 - ON[i][1] / OFF[i][1])) {
      drops.push({ x: sx + (Math.random() - 0.5) * 12, y: sy + 4, vx: shake * 26, vy: -20, end: base });
    }
    if (s.p > 0.6 && s.p < 0.78) {
      // The pour itself, down to the water.
      ctx.strokeStyle = colors["--ps-water"];
      ctx.lineWidth = 3 * Math.sin(((s.p - 0.6) / 0.18) * Math.PI);
      ctx.beginPath();
      ctx.moveTo(sx + 8, sy + 6);
      ctx.quadraticCurveTo(sx + 11, sy + 14, sx + 11, base - level);
      ctx.stroke();
    }
    spoon(sx + shake * 3.2, sy + shake * 1.8, tip * 0.75 + shake * 0.16, load);
  }

  function draw() {
    if (!size()) return;
    ctx.clearRect(0, 0, W, H);
    for (var i = 0; i < OFF.length; i++) person(i);
    ctx.fillStyle = colors["--ps-water"];
    drops.forEach(function (d) {
      ctx.beginPath();
      ctx.arc(d.x, d.y, 1.9, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // ---- loop, only while on screen ----
  var raf = 0, last = 0, visible = false;
  function frame(now) {
    raf = 0;
    var dt = last ? Math.min(now - last, 100) / 1000 : 0.016;
    last = now;
    wall += dt;
    t += dt * PACE;
    drops = drops.filter(function (d) {
      d.vy += 420 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      return d.y < d.end;
    });
    if (looping && t >= length()) {
      rest += dt;
      if (rest > (tremor ? 6 : 1.6)) start(!tremor);
    }
    say();
    draw();
    kick();
  }
  function kick() {
    if (!raf && visible && !document.hidden && !reduce) raf = requestAnimationFrame(frame);
  }
  new IntersectionObserver(function (entries) {
    visible = entries[entries.length - 1].isIntersecting;
    last = 0;
    kick();
  }, { threshold: 0.15 }).observe(fig);
  document.addEventListener("visibilitychange", function () {
    last = 0;
    kick();
  });

  fig.classList.add("ready");
  start(reduce);
  draw();
})();
