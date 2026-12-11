// The two ESP32 boards of ParkinSims, ported from their firmware so the phone dashboard on the page has
// something real to talk to.
//
// The sensor board (FeatherVitals.ino and StressModel.h) reads the pulse and skin response, hosts the
// Wi-Fi hotspot and serves the dashboard and its /api/ routes. The actuator board (FeatherServo.ino and
// MotionModel.h) asks it for the latest readings twice a second, reads its own IMU, works out the tremor and
// drives five servos through a PCA9685. Everything below keeps the firmware's names, limits, timeouts and
// formulas; what is simulated is only what the boards would otherwise read from the world: a heartbeat, a
// skin response, a finger on the pulse sensor, and how much the wearer is moving.
//
// Time is the boards' own millis(), which only runs while the figure is on screen: off screen, both boards
// stand still together, so nothing goes stale just because nobody was looking.
(function () {
  "use strict";

  // ---- MotionModel.h ---------------------------------------------------------------------------------
  var CENTER_DEG = 90;
  var HARD_MIN_DEG = 40;
  var HARD_MAX_DEG = 140;
  var MAX_AMPLITUDE_DEG = 10; // Original 80..100 degree range.
  var FALLBACK_FREQUENCY_HZ = 5;
  var FALLBACK_AMPLITUDE_DEG = 10;
  var PI_F = Math.PI;
  var TAU_F = 2 * Math.PI;
  // A negative phase delays each next finger, so peaks roll 1 -> 2 -> 3 -> 4.
  var PHASE_DEG = [0, -10, -20, -30, 180];
  var WAITING = "waiting", INACTIVE = "inactive", LOCAL_STOP = "local_stop", PCA_FAULT = "pca_fault",
    ADAPTIVE = "adaptive", FALLBACK = "fallback";

  function clampRange(x, low, high) {
    return x < low ? low : x > high ? high : x;
  }
  function frequencyFraction(hz) {
    return clampRange((hz - 4) / 2, 0, 1);
  }
  function lowerLimit(hz) {
    return HARD_MIN_DEG + 5 * frequencyFraction(hz);
  }
  function upperLimit(hz) {
    return HARD_MAX_DEG - 5 * frequencyFraction(hz);
  }
  function adaptiveAmplitude(stress, movement, hz) {
    if (!isFinite(stress) || !isFinite(movement) || !isFinite(hz)) return 0;
    var maximum = MAX_AMPLITUDE_DEG * (1 - 0.2 * frequencyFraction(hz));
    return maximum * clampRange(stress, 0, 1) / (1 + Math.max(0, movement));
  }
  function servoAngle(channel, phase, amplitude, hz) {
    var radians = PHASE_DEG[channel] * PI_F / 180;
    return clampRange(CENTER_DEG + amplitude * Math.sin(phase + radians), lowerLimit(hz), upperLimit(hz));
  }
  function planMotion(input) {
    var result = { running: false, fallback: false, frequency: FALLBACK_FREQUENCY_HZ, amplitude: 0 };
    result.running = input.hardwareReady && input.localEnabled && input.seenCommand && input.active;
    result.fallback = result.running && (!input.vitalsFresh || !input.imuFresh);
    result.frequency = result.fallback ? FALLBACK_FREQUENCY_HZ : input.frequency;
    result.amplitude = !result.running ? 0 : result.fallback ? FALLBACK_AMPLITUDE_DEG :
      adaptiveAmplitude(input.stress, input.movement, result.frequency);
    return result;
  }

  // ---- StressModel.h ---------------------------------------------------------------------------------
  // Experimental 0..1 score, NOT a validated stress measurement.
  function clampUnit(value) {
    return value < 0 ? 0 : value > 1 ? 1 : value;
  }
  function calibrationValid(heartRest, heartLimit, sweatRest, sweatLimit, below) {
    return isFinite(heartRest) && isFinite(heartLimit) &&
      isFinite(sweatRest) && isFinite(sweatLimit) &&
      heartRest >= 20 && heartRest <= 249 && heartLimit <= 250 &&
      heartLimit - heartRest >= 1 && sweatRest >= 0 && sweatRest <= 4095 &&
      sweatLimit >= 0 && sweatLimit <= 4095 &&
      (below ? sweatRest - sweatLimit >= 1 : sweatLimit - sweatRest >= 1);
  }
  function estimateStress(heart, sweat, heartRest, heartLimit, sweatRest, sweatLimit) {
    var h = clampUnit((heart - heartRest) / (heartLimit - heartRest));
    // Negative denominator automatically handles the below-threshold direction.
    var g = clampUnit((sweat - sweatRest) / (sweatLimit - sweatRest));
    return 0.5 * h + 0.5 * g;
  }

  // Arduino's String(value, decimals).
  function fixed(value, decimals) {
    return Number(value).toFixed(decimals);
  }

  // strtof, as the firmware's parseNumber uses it: the whole argument must be a finite number.
  function parseNumber(text) {
    if (text.length === 0 || text.length > 16) return null;
    if (!/^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(text)) return null;
    var result = parseFloat(text);
    return isFinite(result) ? result : null;
  }

  // ---- the two boards --------------------------------------------------------------------------------
  // `body` is the wearer, as the page's controls set it: { bpm, gsr, finger, movementRaw() }.
  function create(body) {
    var now = 0; // millis(), shared by both boards: they were switched on together

    // ======== FeatherVitals: the sensor board =========================================================
    var FINGER_THRESHOLD = 50000;
    var SAMPLE_MS = 10; // 400 Hz / averaging 4 = 100 Hz.
    var BOOT_MS = 900; // setup(): the serial delay, then the hotspot coming up

    var vitals = {
      online: false,
      bootAt: 0,
      // Settings are saved in flash, so they outlive a reset. The frequency is not: a new one each boot.
      heartThreshold: 120,
      sweatThreshold: 2000,
      sweatBelow: false,
      heartRest: 70,
      sweatRest: 1500,
      active: false,
      frequencyHz: 5,
      s: null,
      controller: null
    };

    // The sensor task's own variables.
    var WINDOW = 4;
    var rates, rateIndex, sampleNumber, previousBeatSample, fingerSince, haveBeat, filteredGsr;
    var nextSensorTick, nextBeatAt;

    function bootVitals() {
      vitals.online = false;
      vitals.bootAt = now;
      vitals.active = false;
      vitals.frequencyHz = (400 + Math.floor(Math.random() * 201)) / 100;
      vitals.s = { found: true, finger: false, ir: 0, sampleAt: 0, beatAt: 0, gsrAt: 0, sweat: 0, bpm: 0, rateCount: 0 };
      vitals.controller = { received: false, receivedAt: 0, movement: 0, amplitude: 0, frequency: 0, imuOk: false,
        pcaOk: false, running: false, status: "offline" };
      rates = [0, 0, 0, 0];
      rateIndex = 0;
      sampleNumber = 0;
      previousBeatSample = 0;
      fingerSince = now;
      haveBeat = false;
      filteredGsr = gsrReading();
      nextSensorTick = now + 300;
      nextBeatAt = now + 400;
    }

    // What the ADC reads off the Grove GSR board: the wearer's skin response, plus a little noise.
    function gsrReading() {
      return clampRange(body.gsr + (Math.random() - 0.5) * 16, 0, 4095);
    }

    function sensorTick() {
      var s = vitals.s;
      filteredGsr += 0.1 * (gsrReading() - filteredGsr);
      s.sweat = Math.round(filteredGsr);
      s.gsrAt = now;

      // One sample from the MAX30101. The heart keeps beating whether or not a finger is on the sensor;
      // the sensor only sees it when one is.
      var beat = false;
      if (now >= nextBeatAt) {
        beat = true;
        nextBeatAt += (60000 / clampRange(body.bpm, 30, 220)) * (1 + (Math.random() - 0.5) * 0.04);
        if (nextBeatAt <= now) nextBeatAt = now + 60000 / clampRange(body.bpm, 30, 220);
      }
      s.ir = body.finger ? Math.round(108000 + (beat ? 2400 : 0) + Math.random() * 600) : Math.round(1800 + Math.random() * 300);
      sampleNumber++;
      s.sampleAt = now;

      var finger = s.ir >= FINGER_THRESHOLD;
      if (finger !== s.finger) {
        s.finger = finger;
        fingerSince = now;
        haveBeat = false;
        s.rateCount = 0;
        s.bpm = 0;
        s.beatAt = 0;
        rateIndex = 0;
      }

      if (finger && now - fingerSince >= 2500 && beat) {
        if (haveBeat) {
          // Use sensor sample spacing, not HTTP or task scheduling time.
          var interval = (sampleNumber - previousBeatSample) * SAMPLE_MS;
          var candidate = interval ? 60000 / interval : 0;
          if (candidate > 20 && candidate < 255) {
            rates[rateIndex] = candidate;
            rateIndex = (rateIndex + 1) % WINDOW;
            if (s.rateCount < WINDOW) s.rateCount++;
            var sum = 0;
            for (var i = 0; i < s.rateCount; i++) sum += rates[i];
            s.bpm = sum / s.rateCount;
            s.beatAt = now;
          }
        }
        previousBeatSample = sampleNumber;
        haveBeat = true;
      }

      if (s.beatAt && now - s.beatAt > 3500) {
        s.bpm = 0;
        s.rateCount = 0;
        s.beatAt = 0;
        haveBeat = false;
        rateIndex = 0;
      }
    }

    function json(code, text) {
      return { status: code, body: text };
    }

    function handleData() {
      var s = vitals.s;
      var fresh = s.sampleAt && now - s.sampleAt < 1000;
      var validHeart = s.found && fresh && s.finger && s.rateCount >= 2 && s.beatAt && now - s.beatAt < 3500;
      var validSweat = s.gsrAt && now - s.gsrAt < 1000;
      var heartAlert = vitals.active && validHeart && s.bpm >= vitals.heartThreshold;
      var sweatAlert = vitals.active && validSweat &&
        (vitals.sweatBelow ? s.sweat <= vitals.sweatThreshold : s.sweat >= vitals.sweatThreshold);
      var validStress = validHeart && validSweat &&
        calibrationValid(vitals.heartRest, vitals.heartThreshold, vitals.sweatRest, vitals.sweatThreshold, vitals.sweatBelow);
      var stress = validStress ? estimateStress(s.bpm, s.sweat, vitals.heartRest, vitals.heartThreshold,
        vitals.sweatRest, vitals.sweatThreshold) : 0;
      var c = vitals.controller;
      var controllerOnline = c.received && now - c.receivedAt < 2500;

      var heartStatus = !s.found ? "Sensor not found; check wiring and restart" :
        !fresh ? "No fresh sensor data" : !s.finger ? "Place finger on sensor" :
        !validHeart ? "Finding pulse; hold still" : "Tracking pulse";

      var b = "{\"protocol_version\":2,\"heart_rate_bpm\":";
      b += validHeart ? fixed(s.bpm, 1) : "null";
      b += ",\"heart_rate_valid\":" + (validHeart ? "true" : "false");
      b += ",\"heart_status\":\"" + heartStatus + "\"";
      b += ",\"sweat_raw\":" + (validSweat ? String(s.sweat) : "null");
      b += ",\"sweat_valid\":" + (validSweat ? "true" : "false");
      b += ",\"ir_raw\":" + String(s.ir);
      b += ",\"active\":" + (vitals.active ? "true" : "false");
      b += ",\"heart_threshold\":" + fixed(vitals.heartThreshold, 1);
      b += ",\"sweat_threshold\":" + String(vitals.sweatThreshold);
      b += ",\"sweat_direction\":\"" + (vitals.sweatBelow ? "below" : "above") + "\"";
      b += ",\"heart_rest\":" + fixed(vitals.heartRest, 1);
      b += ",\"sweat_rest\":" + String(vitals.sweatRest);
      b += ",\"frequency_hz\":" + fixed(vitals.frequencyHz, 2);
      b += ",\"stress_valid\":" + (validStress ? "true" : "false");
      b += ",\"stress_level\":" + (validStress ? fixed(stress, 4) : "null");
      b += ",\"controller_online\":" + (controllerOnline ? "true" : "false");
      b += ",\"controller_status\":\"" + (controllerOnline ? c.status : "offline") + "\"";
      b += ",\"controller_imu_ok\":" + (controllerOnline && c.imuOk ? "true" : "false");
      b += ",\"controller_pca_ok\":" + (controllerOnline && c.pcaOk ? "true" : "false");
      b += ",\"controller_running\":" + (controllerOnline && c.running ? "true" : "false");
      b += ",\"movement\":" + (controllerOnline ? fixed(c.movement, 3) : "null");
      b += ",\"amplitude_deg\":" + (controllerOnline ? fixed(c.amplitude, 3) : "null");
      b += ",\"actual_frequency_hz\":" + (controllerOnline ? fixed(c.frequency, 2) : "null");
      b += ",\"heart_alert\":" + (heartAlert ? "true" : "false");
      b += ",\"sweat_alert\":" + (sweatAlert ? "true" : "false");
      b += ",\"alert\":" + (heartAlert || sweatAlert ? "true" : "false");
      b += ",\"uptime_ms\":" + String(Math.floor(now - vitals.bootAt));
      b += "}";
      return json(200, b);
    }

    function handleSettings(args) {
      var arg = function (k) {
        return args.has(k) ? args.get(k) : "";
      };
      var heart = parseNumber(arg("heart_threshold"));
      var sweat = parseNumber(arg("sweat_threshold"));
      var direction = arg("sweat_direction");
      if (heart === null || heart < 20 || heart > 250 ||
        sweat === null || sweat < 0 || sweat > 4095 ||
        Math.floor(sweat) !== sweat || (direction !== "above" && direction !== "below")) {
        return json(400, "{\"error\":\"Use heart 20-250 BPM, integer sweat 0-4095, and direction above/below\"}");
      }
      var baseHeart = vitals.heartRest, baseSweat = vitals.sweatRest, freq = vitals.frequencyHz, bad = false;
      if (args.has("heart_rest")) {
        baseHeart = parseNumber(args.get("heart_rest"));
        bad = bad || baseHeart === null;
      }
      if (args.has("sweat_rest")) {
        baseSweat = parseNumber(args.get("sweat_rest"));
        bad = bad || baseSweat === null;
      }
      if (args.has("frequency_hz")) {
        freq = parseNumber(args.get("frequency_hz"));
        bad = bad || freq === null;
      }
      if (bad || Math.floor(baseSweat) !== baseSweat || freq < 4 || freq > 6 ||
        !calibrationValid(baseHeart, heart, baseSweat, sweat, direction === "below")) {
        return json(400, "{\"error\":\"Frequency must be 4-6 Hz. Heart threshold must exceed resting BPM by at least 1. GSR threshold must be above/below its baseline in the selected direction.\"}");
      }
      // Saved in tenths of a BPM, as the flash record holds them.
      vitals.heartThreshold = Math.round(heart * 10) / 10;
      vitals.sweatThreshold = sweat;
      vitals.sweatBelow = direction === "below";
      vitals.heartRest = Math.round(baseHeart * 10) / 10;
      vitals.sweatRest = baseSweat;
      vitals.frequencyHz = Math.round(freq * 100) / 100;
      return handleData();
    }

    function handleController(args) {
      var arg = function (k) {
        return args.has(k) ? args.get(k) : "";
      };
      var movement = parseNumber(arg("movement"));
      var amplitude = parseNumber(arg("amplitude"));
      var freq = parseNumber(arg("frequency"));
      var imu = arg("imu_ok"), pca = arg("pca_ok"), running = arg("running"), status = arg("status");
      var validStatus = [ADAPTIVE, FALLBACK, INACTIVE, LOCAL_STOP, WAITING, PCA_FAULT].indexOf(status) >= 0;
      if (movement === null || movement < 0 || movement > 1000 ||
        amplitude === null || amplitude < 0 || amplitude > 50 ||
        freq === null || freq < 4 || freq > 6 ||
        (imu !== "true" && imu !== "false") || (pca !== "true" && pca !== "false") ||
        (running !== "true" && running !== "false") || !validStatus) {
        return json(400, "{\"error\":\"Invalid controller telemetry\"}");
      }
      var c = vitals.controller;
      c.received = true;
      c.receivedAt = now;
      c.movement = movement;
      c.amplitude = amplitude;
      c.frequency = freq;
      c.imuOk = imu === "true";
      c.pcaOk = pca === "true";
      c.running = running === "true";
      c.status = status;
      return json(200, "{\"ok\":true}");
    }

    function handleActive(args) {
      var value = args.has("active") ? args.get("active") : "";
      if (value !== "true" && value !== "false") {
        return json(400, "{\"error\":\"active must be true or false\"}");
      }
      // Explicit set rather than toggle, so retrying a request is safe.
      vitals.active = value === "true";
      return handleData();
    }

    // The web server's routes. Returns null when the board is not answering at all (still booting), which
    // the caller turns into a failed request.
    function request(method, path, form) {
      if (!vitals.online) return null;
      var args = new URLSearchParams(form || "");
      if (method === "GET" && path === "/api/data") return handleData();
      if (method === "POST" && path === "/api/settings") return handleSettings(args);
      if (method === "POST" && path === "/api/active") return handleActive(args);
      if (method === "POST" && path === "/api/controller") return handleController(args);
      if (method === "GET" && path === "/favicon.ico") return { status: 204, body: "" };
      return json(404, "{\"error\":\"Not found\"}");
    }

    // ======== FeatherServo: the actuator board ========================================================
    var UPDATE_MS = 20;
    var DATA_TIMEOUT_MS = 2500;
    var IMU_SETTLE_MS = 1500;
    var JOIN_MS = 2500; // from the hotspot coming up to this board being back on it

    var servo = {
      remote: null,
      telemetry: null,
      localEnabled: true,
      pcaReady: true,
      pwmEnabled: false,
      wasRunning: false,
      runStarted: 0,
      lastUpdate: 0,
      imuStarted: 0,
      phase: 0,
      movement: 0,
      angles: [null, null, null, null, null],
      lastPoll: 0,
      bootAt: 0
    };

    function bootServo() {
      servo.remote = { seen: false, active: false, stressValid: false, stress: 0, frequency: 5, receivedAt: 0 };
      servo.telemetry = { movement: 0, amplitude: 0, frequency: 5, imuOk: false, pcaOk: false, running: false, mode: WAITING };
      servo.localEnabled = true;
      servo.pcaReady = true;
      servo.pwmEnabled = false;
      servo.wasRunning = false;
      servo.runStarted = 0;
      servo.lastUpdate = now + 300;
      servo.imuStarted = now + 300;
      servo.phase = 0;
      servo.movement = 0;
      servo.angles = [null, null, null, null, null];
      servo.lastPoll = now;
      servo.bootAt = now;
    }

    function wifiConnected() {
      return vitals.online && now - vitals.bootAt >= BOOT_MS + JOIN_MS && now - servo.bootAt >= JOIN_MS;
    }

    // One pass of the network task: fetch the readings, then report back.
    function networkPoll() {
      if (!wifiConnected()) {
        servo.remote.stressValid = false; // Last known active state is retained.
        return;
      }
      var accepted = false;
      var reply = request("GET", "/api/data");
      if (reply && reply.status === 200) {
        var doc = null;
        try {
          doc = JSON.parse(reply.body);
        } catch (e) {}
        if (doc && reply.body.length <= 4096 && doc.protocol_version === 2 &&
          typeof doc.active === "boolean" && typeof doc.frequency_hz === "number" &&
          typeof doc.stress_valid === "boolean") {
          var hz = doc.frequency_hz;
          var valid = doc.stress_valid;
          var stress = typeof doc.stress_level === "number" ? doc.stress_level : NaN;
          if (isFinite(hz) && hz >= 4 && hz <= 6) {
            var update = { seen: true, active: doc.active, frequency: hz, stressValid: false, stress: 0, receivedAt: now };
            update.stressValid = valid && doc.heart_rate_valid === true && doc.sweat_valid === true &&
              isFinite(stress) && stress >= 0 && stress <= 1;
            update.stress = update.stressValid ? stress : 0;
            servo.remote = update;
            accepted = true;
          }
        }
      }
      if (!accepted) servo.remote.stressValid = false;

      var t = servo.telemetry;
      var form = "movement=" + fixed(t.movement, 3) + "&amplitude=" + fixed(t.amplitude, 3) +
        "&frequency=" + fixed(t.frequency, 2) + "&imu_ok=" + (t.imuOk ? "true" : "false") +
        "&pca_ok=" + (t.pcaOk ? "true" : "false") + "&running=" + (t.running ? "true" : "false") +
        "&status=" + t.mode;
      request("POST", "/api/controller", form);
    }

    // The IMU's movement measure. The firmware gets dynamic acceleration and gyro speed from the LSM6DS3;
    // here the page supplies the same dimensionless figure from the pointer or the phone's own sensors.
    function updateMovement(dt) {
      var raw = Math.min(1000, Math.max(0, body.movementRaw()));
      servo.movement += (dt / (0.2 + dt)) * (raw - servo.movement);
      return now - servo.imuStarted >= IMU_SETTLE_MS;
    }

    function servoLoop(dt) {
      var imuOk = updateMovement(dt);
      var remote = servo.remote;
      var fresh = remote.seen && remote.stressValid && now - remote.receivedAt < DATA_TIMEOUT_MS;
      var plan = planMotion({
        hardwareReady: servo.pcaReady, localEnabled: servo.localEnabled, seenCommand: remote.seen,
        active: remote.active, vitalsFresh: fresh, imuFresh: imuOk, stress: remote.stress,
        movement: servo.movement, frequency: remote.frequency
      });
      var amplitude = plan.amplitude;
      if (plan.running) {
        if (!servo.wasRunning) servo.runStarted = now;
        // 0.5 s start-up ramp. Steady-state adaptive amplitude follows the formula.
        amplitude *= Math.min(1, (now - servo.runStarted) / 500);
        servo.phase = (servo.phase + TAU_F * plan.frequency * dt) % TAU_F;
        for (var ch = 0; ch < 5; ch++) {
          // setServoAngle clamps once more before turning it into a pulse width.
          servo.angles[ch] = clampRange(servoAngle(ch, servo.phase, amplitude, plan.frequency),
            lowerLimit(plan.frequency), upperLimit(plan.frequency));
        }
        servo.pwmEnabled = true;
      } else {
        // PWM off: no commanded holding torque, not a commanded neutral pose.
        for (var c = 0; c < 5; c++) servo.angles[c] = null;
        servo.pwmEnabled = false;
      }
      servo.wasRunning = plan.running;

      servo.telemetry = {
        movement: servo.movement,
        amplitude: amplitude,
        frequency: plan.frequency,
        imuOk: imuOk,
        pcaOk: servo.pcaReady,
        running: plan.running,
        mode: !servo.pcaReady ? PCA_FAULT : !servo.localEnabled ? LOCAL_STOP : !remote.seen ? WAITING :
          !remote.active ? INACTIVE : plan.fallback ? FALLBACK : ADAPTIVE
      };
    }

    // ---- running both ------------------------------------------------------------------------------
    var nextNetwork = 0;
    var onTick = null; // called after every servo update, with the time and the five angles

    function reset() {
      bootVitals();
      bootServo();
      nextNetwork = now + 500;
    }

    function advance(ms) {
      var end = now + ms;
      while (true) {
        var next = Math.min(nextSensorTick, servo.lastUpdate + UPDATE_MS, nextNetwork);
        if (next > end) break;
        now = next;
        if (!vitals.online && now - vitals.bootAt >= BOOT_MS) vitals.online = true;
        if (now >= nextSensorTick) {
          sensorTick();
          nextSensorTick += SAMPLE_MS;
        }
        if (now >= servo.lastUpdate + UPDATE_MS) {
          var dt = Math.min((now - servo.lastUpdate) / 1000, 0.1);
          servo.lastUpdate = now;
          servoLoop(dt);
          if (onTick) onTick(now, servo.angles);
        }
        if (now >= nextNetwork) {
          networkPoll();
          nextNetwork = now + 500;
        }
      }
      now = end;
    }

    reset();

    return {
      advance: advance,
      reset: reset,
      request: request,
      onTick: function (fn) {
        onTick = fn;
      },
      millis: function () {
        return now;
      },
      angles: function () {
        return servo.angles;
      },
      telemetry: function () {
        return servo.telemetry;
      },
      sensorOnline: function () {
        return vitals.online;
      },
      model: {
        CENTER_DEG: CENTER_DEG,
        PHASE_DEG: PHASE_DEG,
        servoAngle: servoAngle,
        lowerLimit: lowerLimit,
        upperLimit: upperLimit
      }
    };
  }

  window.ParkinSimsBoards = { create: create };
})();
