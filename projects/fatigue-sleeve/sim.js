// The sleeve in the browser: a port of the RP2350 firmware (test_sensors.c on the first core, core1.c and
// predictive.c on the second) wired to a simulated wearer who holds a weight out at arm's length.
//
// The firmware parts follow the C: the same button state machine, light, buzzer, slide potentiometer,
// sample rates, frames to the second core and fatigue predictor. The wearer is a model, not a recording: their
// fatigue grows while they hold the weight and fades while they rest, and the signals the sensors read from
// them (EMG, the IMU on the upper arm and the optical pulse) change with it the way the recordings did, so
// the predictor has something real to learn from.
import { createPredictor, UPDATE_US, UNAVAILABLE } from "./predictive.js";

var REST_US = 4800000; // CORE1_CALIBRATION_REST_US
var EMG_US = 750, IMU_US = 10000, PPG_US = 10000, FSM_US = 10000, POT_US = 10000, LED_US = 100000;
var WRAPVAL = 255;

// Endurance holding the weight out from fresh, in seconds, for a given load in kilograms.
export function endurance(kg) {
  return 75 * Math.pow(3 / kg, 1.5);
}

function gauss(rand) {
  var u = 1 - rand(), v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
function mulberry(seed) {
  return function () {
    seed = (seed + 0x6d2b79f5) | 0;
    var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A ring buffer of [time, values...] rows for the plots.
function trace(capacity, width) {
  return { t: new Float64Array(capacity), v: new Float32Array(capacity * width), w: width, n: 0, head: 0, cap: capacity };
}
function pushTrace(tr, t, a, b, c) {
  var i = tr.head;
  tr.t[i] = t;
  tr.v[i * tr.w] = a;
  if (tr.w > 1) tr.v[i * tr.w + 1] = b;
  if (tr.w > 2) tr.v[i * tr.w + 2] = c;
  tr.head = (i + 1) % tr.cap;
  if (tr.n < tr.cap) tr.n++;
}

export function createSleeve(options) {
  options = options || {};
  var rand = mulberry(options.seed || 1234567);
  var now = 0;
  var pred, c1, c0, wearer, hw, sched, traces, events;

  // ---- the wearer -----------------------------------------------------------------------------------------
  function newWearer(keep) {
    return {
      load: keep ? keep.load : 4, // kg
      F: 0, // fatigue: 0 fresh, 1 gives out
      failed: false,
      wantUp: false,
      theta: 0, // shoulder elevation in degrees: 0 hanging, 90 held straight out
      omega: 0,
      tremor: [0, 0, 0].map(function () {
        return { ph: rand() * 6.28, f: 0 };
      }),
      tremorAngle: 0, tremorAccel: 0, tremorRate: 0,
      hr: 70, pulsePhase: 0, drift: 0,
      emgState: [0, 0, 0, 0], hp: [0, 0], env: 0, hum: 0,
      reactAt: 0
    };
  }

  // ---- boot -------------------------------------------------------------------------------------------------
  function boot() {
    now = 0;
    pred = createPredictor();
    c1 = {
      state: 0, generation: 0, phaseStart: 0, nextUpdate: 0, resting: false, calibrated: false,
      latest: (0 << 8) | 0xff, latestTime: 0, core0State: 0, core0Generation: 0, lastCal: null
    };
    c0 = {
      state: 0, pressPending: false, prevPress: -1e9, sinceExercisePress: 0, calStarted: 0,
      fatigueSetpoint: 50, activeSetpoint: 100, fatiguePercent: -1, color: 0, prevColor: 0, pendingBuzzes: 0,
      buzzOn: false, buzzUntil: 0, buzzBusy: false, potRaw: 2048
    };
    // The light starts green until the light thread first runs.
    hw = { r: 0, g: WRAPVAL, b: 0, buzzer: false };
    sched = { emg: 0, imu: 0, ppg: 0, fsm: FSM_US, pot: 0, led: LED_US };
    traces = {
      emg: trace(4096, 2), // raw, signal
      imu: trace(1024, 3), // accel x, y, z (g)
      gyro: trace(1024, 3),
      ppg: trace(1024, 2), // red, ir
      score: trace(1200, 3) // score (or -1), true fatigue x100, setpoint
    };
    events = [];
  }

  // ---- core 1 (core1.c) ---------------------------------------------------------------------------------
  function core1OnState(next, generation, t) {
    if (c1.state === 2 && next === 3) {
      var hold = t - c1.phaseStart;
      if (!c1.resting && pred.finishCalibration(hold)) {
        c1.calibrated = true;
        c1.lastCal = { ok: true, hold: hold, windows: pred.trainingWindows(), optical: pred.ppgTrainingWindows() };
      } else {
        c1.lastCal = { ok: false, hold: c1.resting ? 0 : hold, why: c1.resting ? "rest" : pred.failure() };
      }
      events.push({ kind: "calibration", data: c1.lastCal });
    }
    c1.state = next;
    c1.generation = generation;
    c1.phaseStart = t;
    c1.nextUpdate = t + UPDATE_US;
    c1.resting = next === 2;
    if (c1.resting) pred.beginRest();
    else if (next === 4) pred.beginHold(false);
    else if (next === 0) c1.calibrated = false;
  }

  function core1SetState(state, t) {
    if (state > 5) return false;
    if (state !== c1.core0State) {
      c1.core0Generation = (c1.core0Generation + 1) & 0xffffff;
      c1.core0State = state;
      core1OnState(state, c1.core0Generation, t);
    }
    return true;
  }

  function publish(generation, t, score) {
    var code = score < 0 ? 0xff : score;
    c1.latestTime = t;
    c1.latest = (generation << 8) | code;
  }

  function core1Event(kind, t, a, b) {
    if (c1.core0State !== 2 && c1.core0State !== 4) return;
    if ((c1.state !== 2 && c1.state !== 4) || t - c1.phaseStart < 0) return;
    if (c1.resting && t - c1.phaseStart >= REST_US) {
      c1.phaseStart += REST_US;
      c1.nextUpdate = c1.phaseStart + UPDATE_US;
      c1.resting = false;
      pred.beginHold(true);
    }
    if (kind === "E") {
      if (!c1.resting) pred.addEmg(t, a & 0x0fff);
    } else if (kind === "I") {
      pred.addImu(t, a, b);
      if (t - c1.nextUpdate >= 0) {
        var skipped = Math.floor((t - c1.nextUpdate) / UPDATE_US);
        c1.nextUpdate += (skipped + 1) * UPDATE_US;
        if (c1.state === 2) {
          pred.update(t, t - c1.phaseStart);
        } else if (c1.calibrated) {
          pred.update(t, t - c1.phaseStart);
          publish(c1.generation, t, pred.ppgScore());
        }
      }
    } else if (kind === "P") {
      if (!c1.resting) pred.addPpg(t, a, b);
    }
  }

  function isCalibrated() {
    return c1.core0State !== 0 && c1.calibrated;
  }

  function readFatigue() {
    if (c1.core0State !== 4) return -1;
    var code = c1.latest & 0xff;
    if ((c1.latest >>> 8) !== c1.core0Generation || code > 100 || now - c1.latestTime >= 2 * UPDATE_US) return -1;
    return code;
  }

  // ---- core 0 (test_sensors.c) --------------------------------------------------------------------------
  function setState(s) {
    c0.state = s;
    events.push({ kind: "state", data: s });
  }

  function fsm() {
    switch (c0.state) {
      case 0:
        if (c0.pressPending) {
          c0.pressPending = false;
          setState(1);
          core1SetState(1, now);
          c0.sinceExercisePress = now;
        }
        break;
      case 1: {
        var elapsed = now - c0.sinceExercisePress;
        if (c0.pressPending && elapsed < 500000) {
          c0.pressPending = false;
          setState(2);
          c0.calStarted = now;
          core1SetState(2, c0.calStarted);
        } else if (elapsed >= 500000) {
          c0.pressPending = false;
          if (isCalibrated()) {
            c0.activeSetpoint = c0.fatigueSetpoint;
            c0.fatiguePercent = -1;
            setState(4);
          } else {
            setState(0);
          }
          core1SetState(c0.state, now);
        }
        break;
      }
      case 2:
        if (c0.pressPending) {
          setState(3);
          core1SetState(3, now);
          c0.pressPending = false;
        }
        break;
      case 3:
        if (c0.pressPending) {
          setState(1);
          core1SetState(1, now);
          c0.pressPending = false;
          c0.sinceExercisePress = now;
        }
        break;
      case 4:
        if (readFatigue() >= c0.activeSetpoint) {
          setState(5);
          core1SetState(5, now);
        }
        break;
      case 5:
        if (c0.pressPending) {
          c0.pressPending = false;
          setState(3);
          core1SetState(3, now);
        }
        break;
    }
  }

  function led() {
    var g, r, b;
    if (c0.state !== 4) {
      c0.fatiguePercent = -1;
    } else {
      var s = readFatigue();
      if (s >= 0) c0.fatiguePercent = s;
    }
    if (c0.fatiguePercent === -1) {
      g = 0;
      r = 0;
      c0.color = 0;
    } else if (c0.fatiguePercent < c0.activeSetpoint / 2) {
      g = WRAPVAL;
      r = 0;
      c0.color = 1;
    } else if (c0.fatiguePercent < c0.activeSetpoint) {
      g = WRAPVAL;
      r = WRAPVAL;
      c0.color = 2;
    } else {
      g = 0;
      r = WRAPVAL;
      c0.color = 3;
    }
    b = c0.state === 2 && now - c0.calStarted < REST_US ? WRAPVAL : 0;
    if (c0.state === 5) {
      r = WRAPVAL;
      b = 0;
      g = 0;
      c0.color = 3;
    }
    hw.r = r;
    hw.g = g;
    hw.b = b;
    if (c0.color !== c0.prevColor) {
      c0.pendingBuzzes += c0.color;
      c0.prevColor = c0.color;
    }
  }

  // 120 ms on, 120 ms off, once per pending buzz.
  function buzzer() {
    if (c0.buzzBusy) {
      if (now >= c0.buzzUntil) {
        if (c0.buzzOn) {
          c0.buzzOn = false;
          hw.buzzer = false;
          c0.buzzUntil = now + 120000;
        } else {
          c0.buzzBusy = false;
        }
      }
      return;
    }
    if (c0.pendingBuzzes > 0) {
      c0.pendingBuzzes--;
      c0.buzzBusy = true;
      c0.buzzOn = true;
      hw.buzzer = true;
      c0.buzzUntil = now + 120000;
      events.push({ kind: "beep" });
    }
  }

  function pot() {
    c0.fatigueSetpoint = Math.floor((c0.potRaw * 100 + 2047) / 4095);
  }

  // ---- the wearer, every 10 ms ----------------------------------------------------------------------------
  function wearerStep() {
    var w = wearer, dt = IMU_US / 1e6;
    // What they are doing: lifting once the blue light goes out during a calibration, or as an exercise
    // starts; lowering when told to stop, or when they give out.
    var shouldHold = false;
    if (c0.state === 2) shouldHold = now - c0.calStarted >= REST_US + 300000;
    else if (c0.state === 4) shouldHold = true;
    // A new try clears giving out: an exercise once they have got some strength back, or a calibration's rest.
    if (w.failed && ((w.F < 0.6 && c0.state === 4) || (c0.state === 2 && now - c0.calStarted < REST_US))) {
      w.failed = false;
    }
    w.wantUp = shouldHold && !w.failed;
    var holding = w.theta > 45;
    var T = endurance(w.load);
    if (holding) {
      w.F += dt / T;
      if (w.F >= 1 && !w.failed) {
        w.failed = true;
        events.push({ kind: "failed" });
      }
    } else {
      w.F -= (w.F / 40) * dt;
    }
    w.F = Math.max(0, Math.min(1.05, w.F));
    // The arm: driven toward its target, sagging as they tire.
    var sag = 14 * Math.pow(Math.min(w.F, 1), 3);
    var target = w.wantUp ? 90 - sag : 0;
    var k = w.wantUp ? 22 : 14, c = 2 * Math.sqrt(k) * 1.05;
    w.omega += (k * (target - w.theta) - c * w.omega) * dt;
    w.theta += w.omega * dt;
    // Tremor: three wandering components near 8 to 11 Hz, larger as they tire and with more load.
    var amp = holding ? (0.03 + 0.05 * (w.load / 4)) * (0.35 + 2.2 * w.F * w.F) : 0.012;
    var ang = 0, acc = 0, rate = 0;
    for (var i = 0; i < 3; i++) {
      var tc = w.tremor[i];
      tc.f = (10.4 - 2.2 * w.F) * (0.88 + 0.12 * i) + 0.25 * gauss(rand);
      tc.ph += 2 * Math.PI * tc.f * dt;
      var om = 2 * Math.PI * tc.f, a = amp * [0.6, 0.3, 0.2][i];
      ang += a * Math.sin(tc.ph);
      rate += a * om * Math.cos(tc.ph);
      acc += -a * om * om * Math.sin(tc.ph);
    }
    w.tremorAngle = ang;
    w.tremorRate = rate;
    w.tremorAccel = acc;
    // Heart rate rises while holding and settles after.
    var hrTarget = 68 + (holding ? 10 + 6 * (w.load / 4) + 34 * w.F : 0);
    w.hr += (hrTarget - w.hr) * (dt / 8);
    w.drift += 0.002 * gauss(rand) - 0.0005 * w.drift;
  }

  // The MPU6050 on the biceps, x down the arm, z out of the muscle: it reads gravity's direction as the
  // arm rises, plus the tremor. Quantised as the driver's fixed point would be.
  function imuSample() {
    var w = wearer, th = (w.theta + w.tremorAngle) * Math.PI / 180, r = 0.15;
    var tang = (r * w.tremorAccel * Math.PI / 180) / 9.80665;
    var ax = -Math.cos(th) + 0.004 * gauss(rand);
    var ay = 0.02 * Math.sin(now / 1.7e6) * (w.theta > 45 ? 1 : 0.2) + 0.004 * gauss(rand);
    var az = Math.sin(th) + tang + 0.004 * gauss(rand);
    var gx = 0.06 * gauss(rand) + 0.15 * w.tremorRate * 0.2;
    var hf = 0.08 + 0.9 * w.F * (w.theta > 45 ? 1 : 0);
    var gy = w.omega + w.tremorRate + hf * gauss(rand);
    var gz = 0.06 * gauss(rand) + 0.1 * w.tremorRate;
    var q = function (v, s) {
      return Math.round(v * s) / s;
    };
    return [[q(ax, 16384), q(ay, 16384), q(az, 16384)], [q(gx, 131.072), q(gy, 131.072), q(gz, 131.072)]];
  }

  // The MyoWare's raw output, centred on half the ADC's range: band-limited noise whose size grows with the
  // effort and the fatigue, and whose spectrum slides down as the muscle tires, plus a little mains hum.
  function emgSample() {
    var w = wearer, fs = 1e6 / EMG_US, holding = w.theta > 45;
    var effort = holding ? Math.pow(w.load / 4, 0.7) : Math.max(0, w.theta / 90) * 0.4;
    var rms = 6 + 70 * effort * (1 + 1.1 * w.F);
    var fc = 95 * (1 - 0.3 * Math.min(w.F, 1)), Q = 0.75;
    // Band-pass biquad (constant 0 dB peak), normalised for unit-variance noise in.
    var w0 = 2 * Math.PI * fc / fs, alpha = Math.sin(w0) / (2 * Q), a0 = 1 + alpha;
    var b0 = alpha / a0, a1 = (-2 * Math.cos(w0)) / a0, a2 = (1 - alpha) / a0;
    var s = w.emgState, x = gauss(rand);
    var y = b0 * x - b0 * s[1] - a1 * s[2] - a2 * s[3];
    s[1] = s[0];
    s[0] = x;
    s[3] = s[2];
    s[2] = y;
    var gain = 1 / Math.sqrt(2 * (fc / Q) / fs * 0.5);
    w.hum += 2 * Math.PI * 60 / fs;
    var raw = 2048 + rms * gain * y + 11 * Math.sin(w.hum) + 3 * Math.sin(3 * w.hum + 0.4) + 25 * w.drift;
    raw = Math.max(0, Math.min(4095, Math.round(raw)));
    // The envelope pin: rectified and smoothed.
    w.env += (Math.abs(raw - 2048) - w.env) * (EMG_US / 40000);
    var sig = Math.max(0, Math.min(4095, Math.round(60 + 3.2 * w.env)));
    return [raw, sig];
  }

  // The MAX30102 under the biceps, at 100 samples a second: red and infrared counts, dipping with each beat,
  // the beat's share of the light falling as the muscle squeezes the vessels under it.
  function ppgSample() {
    var w = wearer, dt = PPG_US / 1e6;
    w.pulsePhase += 2 * Math.PI * (w.hr / 60) * dt;
    var p = w.pulsePhase, beat = -(Math.sin(p) + 0.4 * Math.sin(2 * p - 0.6) + 0.12 * Math.sin(3 * p - 1.1)) / 1.3;
    var squeeze = (1 - 0.4 * Math.min(w.F, 1)) * (w.theta > 45 ? 0.85 : 1);
    var motion = 1800 * (w.tremorAccel * 0.15 * Math.PI / 180) / 9.80665;
    var red = 92000 * (1 + 0.006 * squeeze * beat) + 300 * w.drift + motion + 25 * gauss(rand);
    var ir = 118000 * (1 + 0.010 * squeeze * beat) + 420 * w.drift + 1.3 * motion + 25 * gauss(rand);
    return [Math.max(0, Math.round(red)), Math.max(0, Math.round(ir))];
  }

  // ---- the scheduler --------------------------------------------------------------------------------------
  function runUntil(target) {
    for (;;) {
      var next = Math.min(sched.emg, sched.imu, sched.ppg, sched.fsm, sched.pot, sched.led);
      if (c0.buzzBusy) next = Math.min(next, c0.buzzUntil);
      if (next > target) break;
      now = next;
      if (sched.imu === now) {
        wearerStep();
        var s = imuSample();
        core1Event("I", now, s[0], s[1]);
        pushTrace(traces.imu, now, s[0][0], s[0][1], s[0][2]);
        pushTrace(traces.gyro, now, s[1][0], s[1][1], s[1][2]);
        sched.imu += IMU_US;
      }
      if (sched.emg === now) {
        var e = emgSample();
        core1Event("E", now, e[0]);
        pushTrace(traces.emg, now, e[0], e[1]);
        sched.emg += EMG_US;
      }
      if (sched.ppg === now) {
        var pp = ppgSample();
        core1Event("P", now, pp[0], pp[1]);
        pushTrace(traces.ppg, now, pp[0], pp[1]);
        sched.ppg += PPG_US;
      }
      if (sched.pot === now) {
        pot();
        sched.pot += POT_US;
      }
      if (sched.fsm === now) {
        fsm();
        sched.fsm += FSM_US;
      }
      if (sched.led === now) {
        led();
        var sc = c0.state === 4 ? readFatigue() : -1;
        pushTrace(traces.score, now, sc, Math.min(1, wearer.F) * 100, c0.state === 4 || c0.state === 5 ? c0.activeSetpoint : -1);
        sched.led += LED_US;
      }
      buzzer();
    }
    now = target;
  }

  wearer = newWearer();
  boot();

  return {
    advance: function (ms) {
      runUntil(now + Math.round(ms * 1000));
    },
    // Presses of the exercise button, debounced as the interrupt does.
    press: function () {
      if (now - c0.prevPress > 10000) {
        c0.pressPending = true;
        c0.prevPress = now;
      }
    },
    setPot: function (fraction) {
      c0.potRaw = Math.max(0, Math.min(4095, Math.round(fraction * 4095)));
    },
    setLoad: function (kg) {
      wearer.load = kg;
    },
    // The wearer rests until fresh, as after a long break. The board is left as it is.
    recover: function () {
      wearer = newWearer(wearer);
    },
    reset: function () {
      wearer = newWearer(wearer);
      var pot0 = c0 ? c0.potRaw : 2048;
      boot();
      c0.potRaw = pot0;
    },
    takeEvents: function () {
      var e = events;
      events = [];
      return e;
    },
    micros: function () {
      return now;
    },
    status: function () {
      return {
        state: c0.state,
        resting: c0.state === 2 && now - c0.calStarted < REST_US,
        calElapsed: c0.state === 2 ? now - c0.calStarted : 0,
        exerciseElapsed: c1.state === 4 ? now - c1.phaseStart : 0,
        score: c0.state === 4 ? readFatigue() : -1,
        setpoint: c0.fatigueSetpoint,
        activeSetpoint: c0.activeSetpoint,
        calibrated: c1.calibrated,
        lastCal: c1.lastCal,
        windows: pred.trainingWindows(),
        reason: pred.report.reason,
        ppgUsed: pred.ppgUsed(),
        led: [hw.r, hw.g, hw.b],
        buzzer: hw.buzzer,
        fatigue: wearer.F,
        failed: wearer.failed,
        theta: wearer.theta,
        tremor: wearer.tremorAngle,
        hr: wearer.hr,
        load: wearer.load,
        endurance: endurance(wearer.load)
      };
    },
    traces: function () {
      return traces;
    },
    predictor: function () {
      return pred;
    }
  };
}
