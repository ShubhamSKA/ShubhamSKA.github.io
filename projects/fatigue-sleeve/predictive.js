// A port of predictive.c, the sleeve's fatigue predictor, which runs on the RP2350's second core. Same
// windows, features, network, training and scoring, with FATIGUE_ENABLE_PPG and FATIGUE_ENABLE_TRENDS on as
// in the firmware. Arrays that are float in C are Float32Arrays here; times are microseconds.

export var EMG_PERIOD_US = 750;
export var IMU_PERIOD_US = 10000;
export var PPG_PERIOD_US = 10000;
export var UPDATE_US = 960000;
export var UNAVAILABLE = -1;

var EMG_SAMPLES = 2048, IMU_SAMPLES = 128, SETTLE_US = 3 * UPDATE_US;
var SENSOR_FEATURES = 6, BASE_FEATURES = SENSOR_FEATURES * 3, FEATURES = BASE_FEATURES + 2, HIDDEN = 6;
var TRAIN_WINDOWS = 128, TRAIN_EPOCHS = 80, MIN_TRAIN_WINDOWS = 12, REFERENCE_WINDOWS = 4, REFERENCE_LIMIT_US = 12000000;
var PPG_DECIMATION = 4, PPG_SAMPLES = IMU_SAMPLES;
var IDLE = 0, REST = 1, CALIBRATION_HOLD = 2, EXERCISE_HOLD = 3;
var TAU = 6.28318530718;

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(v, lo));
}
function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
// C's remainderf: the remainder after rounding the quotient to the nearest integer (ties to even).
function remainder(x, y) {
  var q = x / y, n = Math.round(q);
  if (Math.abs(q - Math.trunc(q)) === 0.5) n = 2 * Math.round(q / 2);
  return x - n * y;
}

function newRing() {
  return { next: 0, count: 0, last: 0 };
}
function newModel() {
  var w = [];
  for (var i = 0; i < HIDDEN; i++) w.push(new Float32Array(FEATURES));
  return {
    center: new Float32Array(FEATURES), scale: new Float32Array(FEATURES), weight: w,
    bias: new Float32Array(HIDDEN), output: new Float32Array(HIDDEN), intercept: 0,
    rest: new Float32Array(3), lift: new Float32Array(3), early: new Float32Array(SENSOR_FEATURES), duration: 0
  };
}
function newHold() {
  return {
    reference: new Float32Array(SENSOR_FEATURES), recent: new Float32Array(SENSOR_FEATURES),
    slow: new Float32Array(SENSOR_FEATURES), referenceCount: 0, last: 0, initialized: false
  };
}

export function createPredictor() {
  var P = {
    phase: IDLE, emgRing: newRing(), imuRing: newRing(),
    emg: new Uint16Array(EMG_SAMPLES), axes: [], emgHann: new Float32Array(EMG_SAMPLES),
    imuHann: new Float32Array(IMU_SAMPLES), cosine: new Float32Array(EMG_SAMPLES / 2),
    sine: new Float32Array(EMG_SAMPLES / 2), real: new Float32Array(EMG_SAMPLES), imag: new Float32Array(EMG_SAMPLES),
    emgBins: new Uint8Array(EMG_SAMPLES / 2), training: [], trainingCount: 0, stride: 1, candidates: 0,
    restSum: [0, 0, 0], lift: [0, 0, 0], rest: [0, 0, 0], restCount: 0, liftCount: 0,
    model: newModel(), hold: newHold(), baseFilter: { smoothed: 0, have: false },
    ppgRing: newRing(), ppg: [new Uint32Array(PPG_SAMPLES), new Uint32Array(PPG_SAMPLES)], ppgSum: [0, 0], ppgLast: 0,
    ppgPartial: 0, ppgTrainingWindows: 0, opticalModel: newModel(), opticalFilter: { smoothed: 0, have: false },
    opticalScore: UNAVAILABLE, usedPpg: false
  };
  var i, k;
  for (i = 0; i < 6; i++) P.axes.push(new Float32Array(IMU_SAMPLES));
  for (i = 0; i < TRAIN_WINDOWS; i++) P.training.push({ values: new Float32Array(FEATURES), elapsed: 0, havePpg: false });
  for (i = 0; i < EMG_SAMPLES; i++) P.emgHann[i] = 0.5 - 0.5 * Math.cos((TAU * i) / EMG_SAMPLES);
  for (i = 0; i < IMU_SAMPLES; i++) P.imuHann[i] = 0.5 - 0.5 * Math.cos((TAU * i) / IMU_SAMPLES);
  for (k = 0; k < EMG_SAMPLES / 2; k++) {
    P.cosine[k] = Math.cos((TAU * k) / EMG_SAMPLES);
    P.sine[k] = -Math.sin((TAU * k) / EMG_SAMPLES);
    var hz = k * (1000000 / (EMG_PERIOD_US * EMG_SAMPLES));
    if (hz >= 20 && hz <= 400) {
      // The recordings also contain stationary peaks near 100 Hz multiples.
      var interference = Math.abs(remainder(hz, 60)) <= 2 || Math.abs(remainder(hz, 100)) <= 1.5;
      P.emgBins[k] = interference ? 1 : 2;
    }
  }

  function resetWindows() {
    P.emgRing = newRing();
    P.imuRing = newRing();
    P.hold = newHold();
    P.baseFilter = { smoothed: 0, have: false };
    P.ppgRing = newRing();
    P.ppgPartial = 0;
    P.opticalFilter = { smoothed: 0, have: false };
    P.opticalScore = UNAVAILABLE;
    P.usedPpg = false;
  }

  function beginRest() {
    resetWindows();
    P.phase = REST;
    P.restCount = 0;
    P.restSum = [0, 0, 0];
  }

  function beginHold(calibrating) {
    resetWindows();
    P.phase = calibrating ? CALIBRATION_HOLD : EXERCISE_HOLD;
    if (calibrating) {
      P.trainingCount = 0;
      P.candidates = 0;
      P.stride = 1;
      P.liftCount = 0;
      for (var a = 0; a < 3; a++) {
        P.rest[a] = P.restCount ? P.restSum[a] / P.restCount : 0;
        P.lift[a] = 0;
      }
    } else {
      lastReport.trail = [];
    }
  }

  function ringInsert(ring, t, capacity, period) {
    var spacing = t - ring.last;
    if (ring.count && (spacing < period / 2 || spacing > period + period / 2)) ring.count = 0;
    ring.last = t;
    var index = ring.next;
    ring.next = (index + 1) & (capacity - 1);
    if (ring.count < capacity) ring.count++;
    return index;
  }

  function addEmg(t, raw) {
    P.emg[ringInsert(P.emgRing, t, EMG_SAMPLES, EMG_PERIOD_US)] = raw;
  }

  function addImu(t, accel, gyro) {
    var index = ringInsert(P.imuRing, t, IMU_SAMPLES, IMU_PERIOD_US);
    for (var a = 0; a < 3; a++) {
      P.axes[a][index] = accel[a];
      P.axes[a + 3][index] = gyro[a];
    }
  }

  function addPpg(t, red, ir) {
    var spacing = t - P.ppgLast;
    P.ppgLast = t;
    if (spacing < PPG_PERIOD_US / 2 || spacing > 2 * PPG_PERIOD_US) {
      P.ppgRing.count = 0;
      P.ppgPartial = 0;
    }
    if (red < 512 || ir < 512 || red >= 262112 || ir >= 262112) {
      P.ppgRing.count = 0;
      P.ppgPartial = 0;
      return;
    }
    if (P.ppgPartial === 0) P.ppgSum = [0, 0];
    P.ppgSum[0] += red;
    P.ppgSum[1] += ir;
    if (++P.ppgPartial === PPG_DECIMATION) {
      var ring = P.ppgRing, index = ring.next;
      P.ppg[0][index] = Math.floor(P.ppgSum[0] / PPG_DECIMATION);
      P.ppg[1][index] = Math.floor(P.ppgSum[1] / PPG_DECIMATION);
      ring.next = (index + 1) & (PPG_SAMPLES - 1);
      ring.last = t;
      if (ring.count < PPG_SAMPLES) ring.count++;
      P.ppgPartial = 0;
    }
  }

  function fft(size) {
    var real = P.real, imag = P.imag, i, rev = 0;
    for (i = 1; i < size; i++) {
      var bit = size >> 1;
      while (rev & bit) {
        rev ^= bit;
        bit >>= 1;
      }
      rev ^= bit;
      if (i < rev) {
        var sw = real[i];
        real[i] = real[rev];
        real[rev] = sw;
      }
    }
    imag.fill(0, 0, size);
    for (var width = 2; width <= size; width *= 2) {
      var half = width / 2, step = EMG_SAMPLES / width;
      for (var base = 0; base < size; base += width) {
        for (var j = 0; j < half; j++) {
          var a = base + j, b = a + half;
          var c = P.cosine[j * step], s = P.sine[j * step];
          var r = c * real[b] - s * imag[b];
          var v = c * imag[b] + s * real[b];
          real[b] = real[a] - r;
          imag[b] = imag[a] - v;
          real[a] += r;
          imag[a] += v;
        }
      }
    }
  }
  function binPower(k) {
    return P.real[k] * P.real[k] + P.imag[k] * P.imag[k];
  }

  function ppgFeatures(updateUs, values, offset) {
    var n = PPG_SAMPLES;
    if (P.ppgRing.count < n || updateUs - P.ppgRing.last > 7 * PPG_PERIOD_US) return false;
    var binHz = 1000000 / (PPG_PERIOD_US * PPG_DECIMATION * n);
    var norm = 2 / (0.375 * n * n);
    for (var ch = 0; ch < 2; ch++) {
      var readings = P.ppg[ch], sum = 0, i;
      for (i = 0; i < n; i++) sum += readings[i];
      var mean = sum / n;
      for (i = 0; i < n; i++) P.real[i] = (readings[(P.ppgRing.next + i) & (n - 1)] - mean) * P.imuHann[i];
      fft(n);
      var band = 0, total = 0;
      for (var k = 1; k * binHz <= 8; k++) {
        var power = binPower(k);
        total += power;
        if (k * binHz >= 0.75 && k * binHz <= 3) band += power;
      }
      // Reject flat signals and windows dominated by drift or out-of-band motion.
      if (band * norm < 1 || band < 0.08 * total) return false;
      values[offset + ch] = Math.log(Math.sqrt(band * norm) / mean);
    }
    return true;
  }

  function emgFeatures(values) {
    var n = EMG_SAMPLES, sum = 0, clipped = 0, i;
    for (i = 0; i < n; i++) {
      var raw = P.emg[i];
      sum += raw;
      if (raw < 8 || raw > 4087) clipped++;
    }
    if (clipped * 100 > n) return false;
    var mean = sum / n;
    for (i = 0; i < n; i++) P.real[i] = (P.emg[(P.emgRing.next + i) & (n - 1)] - mean) * P.emgHann[i];
    fft(n);
    var clean = 0, line = 0, moment = 0;
    for (var k = 1; k < n / 2; k++) {
      if (P.emgBins[k] === 2) {
        var power = binPower(k);
        clean += power;
        moment += k * power;
      } else if (P.emgBins[k] === 1) {
        line += binPower(k);
      }
    }
    // One-sided mean square after accounting for periodic Hann window power.
    var bandPower = clean * (2 / (0.375 * n * n));
    if (bandPower < 1 || clean < 0.2 * (clean + line)) return false;
    values[0] = Math.log(bandPower);
    values[1] = Math.log((moment / clean) * (1000000 / (EMG_PERIOD_US * n)));
    return true;
  }

  function meanAcceleration(accel) {
    for (var a = 0; a < 3; a++) {
      var sum = 0;
      for (var i = 0; i < IMU_SAMPLES; i++) sum += P.axes[a][i];
      accel[a] = sum / IMU_SAMPLES;
    }
    var m2 = dot3(accel, accel);
    return m2 >= 0.6 * 0.6 && m2 <= 1.35 * 1.35;
  }

  function imuFeatures(values, accel) {
    var n = IMU_SAMPLES, binHz = 1000000 / (IMU_PERIOD_US * n), power = [0, 0, 0];
    for (var axis = 0; axis < 6; axis++) {
      var samples = P.axes[axis], mean = 0, i;
      if (axis < 3) {
        mean = accel[axis];
      } else {
        for (i = 0; i < n; i++) mean += samples[i];
        mean /= n;
      }
      for (i = 0; i < n; i++) P.real[i] = (samples[(P.imuRing.next + i) & (n - 1)] - mean) * P.imuHann[i];
      fft(n);
      for (var k = 1; k < n / 2 && k * binHz <= 25; k++) {
        var hz = k * binHz;
        if (hz >= 4 && hz < 12) power[axis < 3 ? 0 : 1] += binPower(k);
        else if (hz >= 12 && axis >= 3) power[2] += binPower(k);
      }
    }
    var norm = 2 / (0.375 * n * n);
    values[2] = Math.log(power[0] * norm + 1e-5);
    values[3] = Math.log(power[1] * norm + 0.05);
    values[4] = Math.log(power[2] * norm + 0.05);
  }

  function liftFraction(accel, rest, lift) {
    var rel = [accel[0] - rest[0], accel[1] - rest[1], accel[2] - rest[2]];
    return dot3(rel, lift) / Math.max(dot3(lift, lift), 0.01);
  }

  function withinHoldFeatures(values, elapsed, training) {
    var h = P.hold, j;
    var restart = !h.initialized || elapsed - h.last > 3 * UPDATE_US;
    if (elapsed <= REFERENCE_LIMIT_US && h.referenceCount < REFERENCE_WINDOWS) {
      h.referenceCount++;
      for (j = 0; j < SENSOR_FEATURES; j++) h.reference[j] += (values[j] - h.reference[j]) / h.referenceCount;
    } else if (h.referenceCount === 0) {
      var early = training ? values : P.model.early;
      for (j = 0; j < SENSOR_FEATURES; j++) h.reference[j] = early[j];
      h.referenceCount = REFERENCE_WINDOWS;
    }
    for (j = 0; j < SENSOR_FEATURES; j++) {
      var sample = values[j];
      if (restart) {
        h.recent[j] = h.slow[j] = sample;
      } else {
        h.recent[j] += 0.45 * (sample - h.recent[j]);
        h.slow[j] += 0.16 * (sample - h.slow[j]);
      }
      values[SENSOR_FEATURES + j] = h.recent[j] - h.reference[j];
      values[2 * SENSOR_FEATURES + j] = h.recent[j] - h.slow[j];
    }
    h.initialized = true;
    h.last = elapsed;
  }

  function rememberWindow(values, elapsed, havePpg) {
    var index = P.candidates++;
    if (P.trainingCount === TRAIN_WINDOWS) {
      // Compact a long calibration uniformly while retaining its early history.
      for (var i = 0; i < TRAIN_WINDOWS / 2; i++) {
        var from = P.training[2 * i], to = P.training[i];
        to.values.set(from.values);
        to.elapsed = from.elapsed;
        to.havePpg = from.havePpg;
      }
      P.trainingCount /= 2;
      P.stride *= 2;
    }
    if (index % P.stride === 0) {
      var w = P.training[P.trainingCount++];
      w.values.set(values);
      w.elapsed = elapsed;
      w.havePpg = havePpg;
    }
  }

  function normalize(model, values, inputs, havePpg, x) {
    for (var j = 0; j < inputs; j++) {
      x[j] = j < BASE_FEATURES || havePpg ? clamp((values[j] - model.center[j]) * model.scale[j], -3, 3) : 0;
      if (j >= SENSOR_FEATURES && j < BASE_FEATURES) x[j] *= 0.35;
    }
  }

  function network(model, x, inputs, hidden) {
    var out = model.intercept;
    for (var i = 0; i < HIDDEN; i++) {
      var z = model.bias[i], w = model.weight[i];
      for (var j = 0; j < inputs; j++) z += w[j] * x[j];
      hidden[i] = z / (1 + Math.abs(z));
      out += model.output[i] * hidden[i];
    }
    return out;
  }

  var xs = new Float32Array(FEATURES), hs = new Float32Array(HIDDEN);
  function scoreModel(model, inputs, features, elapsed, filter, report) {
    normalize(model, features, inputs, true, xs);
    var progress = elapsed / model.duration;
    var clock = clamp(progress, 0, 1);
    var observed = clamp(network(model, xs, inputs, hs), 0, 1);
    var difference = observed - clock;
    var correction = 0.4 * difference + 0.3 * Math.max(difference, 0);
    // Only extrapolate past the calibrated duration with evidence of fatigue.
    var extrapolation = clamp(progress - 1, 0, 0.2) * clamp((observed - 0.35) / 0.35, 0, 1);
    var estimate = clamp(clock + correction + extrapolation, 0, 1);
    filter.smoothed = filter.have ? 0.65 * estimate + 0.35 * filter.smoothed : estimate;
    filter.have = true;
    if (report) {
      report.clock = clock;
      report.observed = observed;
      // For the page's drawing of the network: its inputs and hidden units for this window.
      report.x.set(xs);
      report.hidden.set(hs);
      report.inputs = inputs;
      report.optical = model === P.opticalModel;
    }
    return Math.floor(100 * filter.smoothed + 0.5);
  }

  var lastReport = { clock: 0, observed: 0, features: new Float32Array(FEATURES), reason: "",
    x: new Float32Array(FEATURES), hidden: new Float32Array(HIDDEN), inputs: 0, optical: false, count: 0, trail: [] };
  var features = new Float32Array(FEATURES), accel = [0, 0, 0];

  function why(reason) {
    lastReport.reason = reason;
    return UNAVAILABLE;
  }

  function update(updateUs, elapsed) {
    P.opticalScore = UNAVAILABLE;
    P.usedPpg = false;
    if (P.phase === IDLE || P.imuRing.count < IMU_SAMPLES || updateUs - P.imuRing.last > 2 * IMU_PERIOD_US) return why("imu");
    if (!meanAcceleration(accel)) return why("accel");
    if (P.phase === REST) {
      for (var a = 0; a < 3; a++) P.restSum[a] += accel[a];
      P.restCount++;
      return why("rest");
    }
    if (elapsed < SETTLE_US || P.emgRing.count < EMG_SAMPLES || updateUs - P.emgRing.last > 2 * EMG_PERIOD_US) return why("settle");
    var training = P.phase === CALIBRATION_HOLD, model = P.model;
    if ((!training && model.duration === 0) || (training && P.restCount < 2)) return why("model");
    features.fill(0);
    if (!emgFeatures(features)) return why("emg");
    if (training && P.liftCount < 4 && elapsed <= 10000000) {
      var cand = [accel[0] - P.rest[0], accel[1] - P.rest[1], accel[2] - P.rest[2]];
      if (dot3(cand, cand) >= 0.16 * 0.16) {
        P.liftCount++;
        for (a = 0; a < 3; a++) P.lift[a] += (cand[a] - P.lift[a]) / P.liftCount;
      }
    }
    if (training && P.liftCount === 0) return why("lift");
    var rest = training ? P.rest : model.rest, lift = training ? P.lift : model.lift;
    var height = liftFraction(accel, rest, lift);
    lastReport.height = height;
    if (height < 0.3) return why("low");
    imuFeatures(features, accel);
    features[5] = 1 - height;
    withinHoldFeatures(features, elapsed, training);
    var havePpg = (training || P.opticalModel.duration > 0) && ppgFeatures(updateUs, features, BASE_FEATURES);
    lastReport.features.set(features);
    lastReport.reason = "";
    if (training) {
      rememberWindow(features, elapsed, havePpg);
      lastReport.windows = P.trainingCount;
      return UNAVAILABLE;
    }
    var base = scoreModel(model, BASE_FEATURES, features, elapsed, P.baseFilter, lastReport);
    P.usedPpg = havePpg;
    if (havePpg) {
      P.opticalScore = scoreModel(P.opticalModel, FEATURES, features, elapsed, P.opticalFilter, lastReport);
    } else {
      P.opticalScore = base;
      P.opticalFilter = { smoothed: P.baseFilter.smoothed, have: P.baseFilter.have };
    }
    // For the page: the clock, the reading the board went on and its score, for each window of this exercise.
    if (lastReport.trail.length < 600) lastReport.trail.push([lastReport.clock, lastReport.observed, P.opticalScore / 100]);
    lastReport.count++;
    return base;
  }

  var SCALE_FLOOR = [0.35, 0.12, 0.6, 0.6, 0.6, 0.12, 0.35, 0.12, 0.6, 0.6, 0.6, 0.12,
    0.25, 0.08, 0.45, 0.45, 0.45, 0.10, 0.35, 0.35];

  function fitModel(fit, inputs, holdUs, count) {
    var i, j, h;
    var fresh = newModel();
    Object.keys(fresh).forEach(function (key) {
      fit[key] = fresh[key];
    });
    fit.duration = holdUs;
    fit.rest.set(P.rest);
    fit.lift.set(P.lift);
    fit.early.set(P.hold.reference);
    for (j = 0; j < inputs; j++) {
      var sum = 0, square = 0, usable = 0;
      for (i = 0; i < count; i++) {
        if (j >= BASE_FEATURES && !P.training[i].havePpg) continue;
        var value = P.training[i].values[j];
        sum += value;
        square += value * value;
        usable++;
      }
      fit.center[j] = sum / usable;
      var variance = square / usable - fit.center[j] * fit.center[j];
      fit.scale[j] = 1 / Math.sqrt(Math.max(variance, SCALE_FLOOR[j] * SCALE_FLOOR[j]));
    }
    fit.intercept = 0.5;
    var seed = 42;
    for (i = 0; i < HIDDEN; i++) {
      for (j = 0; j < SENSOR_FEATURES; j++) {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        fit.weight[i][j] = ((seed >>> 24) / 255 - 0.5) * 0.5;
      }
    }
    // Full-batch gradient descent. Time to the stop press supplies weak labels.
    var l2 = 0.02, step = 0.3 / count;
    var x = new Float32Array(FEATURES), hidden = new Float32Array(HIDDEN);
    for (var epoch = 0; epoch < TRAIN_EPOCHS; epoch++) {
      var dw = [], db = new Float32Array(HIDDEN), dout = new Float32Array(HIDDEN), di = 0;
      for (h = 0; h < HIDDEN; h++) dw.push(new Float32Array(FEATURES));
      for (i = 0; i < count; i++) {
        var win = P.training[i];
        normalize(fit, win.values, inputs, win.havePpg, x);
        var target = win.elapsed / fit.duration;
        var error = clamp(network(fit, x, inputs, hidden) - target, -0.25, 0.25);
        di += error;
        for (h = 0; h < HIDDEN; h++) {
          dout[h] += error * hidden[h];
          var slope = 1 - Math.abs(hidden[h]);
          var g = error * fit.output[h] * slope * slope;
          db[h] += g;
          for (j = 0; j < inputs; j++) dw[h][j] += g * x[j];
        }
      }
      fit.intercept -= step * di;
      for (h = 0; h < HIDDEN; h++) {
        fit.output[h] -= step * dout[h] + 0.3 * l2 * fit.output[h];
        fit.bias[h] -= step * db[h];
        for (j = 0; j < inputs; j++) fit.weight[h][j] -= step * dw[h][j] + 0.3 * l2 * fit.weight[h][j];
      }
    }
  }

  // Ends a calibration at the user's stop press. Returns false (keeping any earlier fit) if it was too short,
  // the arm was never seen lifted, or too few usable windows cover it; `failure` then says which.
  var failure = "";
  function finishCalibration(holdUs) {
    failure = "";
    if (P.phase !== CALIBRATION_HOLD) return false;
    P.phase = IDLE;
    var count = P.trainingCount;
    if (holdUs < 20000000) {
      failure = "short";
      return false;
    }
    if (P.liftCount < 3) {
      failure = "lift";
      return false;
    }
    // Keep the post-failure lowering motion out of the fit.
    while (count > 0 && P.training[count - 1].elapsed > holdUs - 1500000) count--;
    if (count < MIN_TRAIN_WINDOWS || P.training[0].elapsed > 10000000 || P.training[count - 1].elapsed < 0.65 * holdUs) {
      failure = "windows";
      return false;
    }
    fitModel(P.model, BASE_FEATURES, holdUs, count);
    var optical = 0;
    for (var i = 0; i < count; i++) optical += P.training[i].havePpg ? 1 : 0;
    P.ppgTrainingWindows = optical;
    P.opticalModel.duration = 0;
    if (optical >= MIN_TRAIN_WINDOWS) fitModel(P.opticalModel, FEATURES, holdUs, count);
    // Not in the firmware: each training window's reading from the fitted networks, against its label, for
    // the page's plot of what the network learned.
    var x = new Float32Array(FEATURES), hidden = new Float32Array(HIDDEN), points = [];
    for (i = 0; i < count; i++) {
      var win = P.training[i], pt = [win.elapsed / holdUs, 0, NaN];
      normalize(P.model, win.values, BASE_FEATURES, win.havePpg, x);
      pt[1] = network(P.model, x, BASE_FEATURES, hidden);
      if (P.opticalModel.duration > 0 && win.havePpg) {
        normalize(P.opticalModel, win.values, FEATURES, true, x);
        pt[2] = network(P.opticalModel, x, FEATURES, hidden);
      }
      points.push(pt);
    }
    P.fit = { version: (P.fit ? P.fit.version : 0) + 1, hold: holdUs, points: points };
    return true;
  }

  return {
    beginRest: beginRest,
    beginHold: beginHold,
    addEmg: addEmg,
    addImu: addImu,
    addPpg: addPpg,
    update: update,
    finishCalibration: finishCalibration,
    ppgScore: function () {
      return P.opticalScore;
    },
    ppgUsed: function () {
      return P.usedPpg;
    },
    trainingWindows: function () {
      return P.trainingCount;
    },
    ppgTrainingWindows: function () {
      return P.ppgTrainingWindows;
    },
    failure: function () {
      return failure;
    },
    // The fitted networks and how they read their own calibration, for the page.
    models: function () {
      return { base: P.model, optical: P.opticalModel.duration > 0 ? P.opticalModel : null, fit: P.fit || null };
    },
    report: lastReport,
    state: P
  };
}
