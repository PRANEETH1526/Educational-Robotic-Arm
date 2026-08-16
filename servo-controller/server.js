"use strict";

const express = require("express");
const path = require("path");

const { SerialPort } = require("serialport");
const { ReadlineParser } = require("@serialport/parser-readline");

const { buildConfig, ConfigError } = require("./config");
const { validateServo, validateAngle, clampAngle } = require("./validation");
const { createLogger } = require("./logger");


// =====================================================
// Load configuration (single source of truth)
//
// If configuration is invalid we FAIL LOUDLY here rather
// than boot a classroom rig with silently-wrong settings.
// =====================================================

let config;
try {
    config = buildConfig(process.env);
} catch (err) {
    if (err instanceof ConfigError) {
        console.error("\nConfiguration error:\n  " + err.message + "\n");
        console.error("Fix the environment variable and start again.\n");
        process.exit(1);
    }
    throw err;
}

const log = createLogger({
    logToFile: config.logToFile,
    logFile: config.logFile,
    logMaxBytes: config.logMaxBytes
});

const app = express();


// =====================================================
// Serial connection manager
// =====================================================

let arduino = null;
let parser = null;
let reconnectTimer = null;
let isConnecting = false;

const state = {
    connected: false,
    connecting: false,
    lastError: null,
    lastConnectedAt: null,
    lastDisconnectedAt: null,
    // Reported by the firmware at boot; lets us detect a
    // firmware/server servo-count mismatch (see Task 1).
    firmwareServoCount: null,
    // Whether the Arduino has confirmed the PCA9685 servo driver
    // is up. null = unknown yet, true = ready, false = missing.
    // If this is false/null, servos physically cannot move even
    // though commands are accepted.
    hardwareReady: null,
    // Last few raw lines from the Arduino, for live debugging.
    recentMessages: []
};

function recordArduinoMessage(text) {
    state.recentMessages.push(`${new Date().toISOString()} ${text}`);
    while (state.recentMessages.length > 15) {
        state.recentMessages.shift();
    }
}

function scheduleReconnect() {
    if (reconnectTimer) {
        return;
    }

    log.info(`[Serial] Retrying in ${config.reconnectDelayMs / 1000}s...`);

    reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connectArduino();
    }, config.reconnectDelayMs);
}

function connectArduino() {
    // Avoid multiple simultaneous open attempts.
    if (isConnecting || (arduino && arduino.isOpen)) {
        return;
    }

    isConnecting = true;
    state.connecting = true;

    log.info(`[Serial] Connecting to ${config.arduinoPort}...`);

    const port = new SerialPort({
        path: config.arduinoPort,
        baudRate: config.baudRate,
        autoOpen: false
    });

    port.on("error", (error) => {
        state.lastError = error.message;
        log.error(`[Serial] Error: ${error.message}`);
    });

    port.on("close", () => {
        const wasConnected = state.connected;

        state.connected = false;
        state.connecting = false;
        state.lastDisconnectedAt = new Date().toISOString();
        state.firmwareServoCount = null;
        state.hardwareReady = null;

        if (arduino === port) {
            arduino = null;
            parser = null;
        }

        // A dropped link means any queued moves are now stale
        // and, worse, might fire at the wrong moment on reconnect.
        pendingTargets.clear();

        // Defensive: if a write was in flight when the port died,
        // make sure the queue is never left permanently "busy".
        writing = false;

        if (wasConnected) {
            log.event("[Serial] Disconnected");
        }

        scheduleReconnect();
    });

    port.open((error) => {
        isConnecting = false;

        if (error) {
            state.connecting = false;
            state.lastError = error.message;

            log.error(
                `[Serial] Could not open ${config.arduinoPort}: ${error.message}`
            );

            // The single most common classroom failure: the
            // Arduino IDE Serial Monitor is holding the port.
            if (/access denied|resource busy/i.test(error.message)) {
                log.warn(
                    "[Serial] Port is busy. Close the Arduino IDE Serial Monitor " +
                    "(or any other program using the port) and it will reconnect."
                );
            }

            scheduleReconnect();
            return;
        }

        arduino = port;
        state.connected = true;
        state.connecting = false;
        state.lastError = null;
        state.lastConnectedAt = new Date().toISOString();

        log.event(`[Serial] Connected on ${config.arduinoPort}`);

        // Opening the port resets the Uno (auto-reset via DTR),
        // so the board re-runs setup() and re-homes its servos.
        parser = arduino.pipe(
            new ReadlineParser({ delimiter: "\r\n" })
        );

        parser.on("data", handleArduinoLine);
    });
}

// Interpret a line coming back from the firmware.
function handleArduinoLine(line) {
    const text = String(line).trim();

    if (text.length === 0) {
        return;
    }

    recordArduinoMessage(text);

    // The firmware announces its configured servo count at boot.
    // If it disagrees with ours, that is exactly the Task 1 bug
    // reappearing across the USB boundary — make it loud.
    const match = text.match(/^NUM_SERVOS=(\d+)$/);
    if (match) {
        const firmwareCount = Number(match[1]);
        state.firmwareServoCount = firmwareCount;

        if (firmwareCount !== config.servoCount) {
            log.warn(
                `[Config] MISMATCH: firmware reports ${firmwareCount} servos but ` +
                `server is configured for ${config.servoCount}. Set SERVO_COUNT=${firmwareCount} ` +
                `(or reflash the firmware) so they agree.`
            );
        } else {
            log.event(`[Config] Firmware servo count matches server (${firmwareCount})`);
        }
        return;
    }

    // The PCA9685 servo driver came up (or recovered). Until this
    // happens, servos cannot move. Worth persisting to the log.
    if (/PCA9685 ready|Recovered PCA9685/i.test(text)) {
        state.hardwareReady = true;
        log.event(`[Arduino] ${text}`);
        return;
    }

    // The driver is missing / not ready — servos are dead until
    // the I2C wiring is fixed. Make it loud and durable.
    if (/not found|not ready/i.test(text)) {
        state.hardwareReady = false;
        log.warn(`[Arduino] ${text}`);
        return;
    }

    // Any other ERR (bad command etc.)
    if (/^ERR/i.test(text)) {
        log.warn(`[Arduino] ${text}`);
        return;
    }

    log.info(`[Arduino] ${text}`);
}


// =====================================================
// Latest-value-wins serial write queue
//
// One command is in flight on the serial link at a time
// (so bytes never interleave into a corrupted stream),
// but instead of a FIFO that replays every stale
// intermediate value, we keep only the MOST RECENT target
// angle per servo. If a servo is dragged faster than the
// link can keep up, older positions for that servo are
// dropped and only the freshest one is sent. This keeps
// the robot tracking the GUI in real time instead of
// slowly grinding through a backlog.
//
// Map insertion order is preserved and updating an existing
// key keeps its place, so servos are served fairly
// round-robin with their latest angle.
// =====================================================

const pendingTargets = new Map(); // servo (1..servoCount) -> angle
let writing = false;

// Queue a servo target. Returns false if the link is down.
function queueServo(servo, angle) {
    if (!arduino || !arduino.isOpen) {
        return false;
    }

    pendingTargets.set(servo, angle);
    processQueue();
    return true;
}

function processQueue() {
    if (writing || pendingTargets.size === 0) {
        return;
    }

    if (!arduino || !arduino.isOpen) {
        pendingTargets.clear();
        return;
    }

    // Take the oldest-waiting servo, but with its freshest angle.
    const { value: entry } = pendingTargets.entries().next();
    const [servo, angle] = entry;
    pendingTargets.delete(servo);

    writing = true;

    const port = arduino;
    const command = `${servo},${angle}\n`;

    port.write(command, (error) => {
        if (error) {
            log.error(`[Serial] Write failed: ${error.message}`);
            writing = false;
            processQueue();
            return;
        }

        port.drain(() => {
            writing = false;
            processQueue();
        });
    });
}


// =====================================================
// Express middleware
// =====================================================

// Small body limit — these requests are tiny JSON objects.
app.use(express.json({ limit: "4kb" }));

app.use(express.static(path.join(__dirname, "public")));


// =====================================================
// Config endpoint — lets the GUI render the RIGHT number
// of servo controls (and the safe range) without ever
// hardcoding it. This is the fix for Task 1's root cause.
// =====================================================

app.get("/api/config", (req, res) => {
    res.json({
        servoCount: config.servoCount,
        angleMin: config.angleMin,
        angleMax: config.angleMax,
        homeAngle: config.homeAngle
    });
});


// =====================================================
// Connection status
// =====================================================

app.get("/api/status", (req, res) => {
    res.json({
        connected: state.connected,
        connecting: state.connecting,
        port: config.arduinoPort,
        baudRate: config.baudRate,
        servoCount: config.servoCount,
        firmwareServoCount: state.firmwareServoCount,
        hardwareReady: state.hardwareReady,
        recentMessages: state.recentMessages,
        lastError: state.lastError,
        lastConnectedAt: state.lastConnectedAt,
        lastDisconnectedAt: state.lastDisconnectedAt
    });
});


// =====================================================
// Move one servo
// =====================================================

app.post("/api/servo", (req, res) => {
    const body = req.body || {};
    const servoCheck = validateServo(body.servo, config.servoCount);
    if (!servoCheck.ok) {
        log.warn(`[Reject] /api/servo servo=${body.servo}: ${servoCheck.error}`);
        return res.status(400).json({ error: servoCheck.error });
    }

    const angleCheck = validateAngle(body.angle, config.angleMin, config.angleMax);
    if (!angleCheck.ok) {
        log.warn(`[Reject] /api/servo angle=${body.angle}: ${angleCheck.error}`);
        return res.status(400).json({ error: angleCheck.error });
    }

    if (!arduino || !arduino.isOpen) {
        return res.status(503).json({ error: "Arduino is not connected" });
    }

    // Backstop clamp: even if validation were ever bypassed,
    // the hardware can never be commanded outside the safe range.
    const servo = servoCheck.value;
    const angle = clampAngle(angleCheck.value, config.angleMin, config.angleMax);

    if (!queueServo(servo, angle)) {
        return res.status(503).json({ error: "Arduino is not connected" });
    }

    log.info(`Servo ${servo} -> ${angle}°`);
    res.json({ success: true, servo, angle });
});


// =====================================================
// Move all servos to the same angle
// =====================================================

app.post("/api/all", (req, res) => {
    const body = req.body || {};
    const angleCheck = validateAngle(body.angle, config.angleMin, config.angleMax);
    if (!angleCheck.ok) {
        log.warn(`[Reject] /api/all angle=${body.angle}: ${angleCheck.error}`);
        return res.status(400).json({ error: angleCheck.error });
    }

    if (!arduino || !arduino.isOpen) {
        return res.status(503).json({ error: "Arduino is not connected" });
    }

    const angle = clampAngle(angleCheck.value, config.angleMin, config.angleMax);

    let queued = false;
    for (let servo = 1; servo <= config.servoCount; servo++) {
        queued = queueServo(servo, angle) || queued;
    }

    if (!queued) {
        return res.status(503).json({ error: "Arduino is not connected" });
    }

    log.info(`All servos -> ${angle}°`);
    res.json({ success: true, angle });
});


// =====================================================
// Error + fallback handlers
// =====================================================

// Malformed JSON body (e.g. a truncated request) lands here.
app.use((err, req, res, next) => {
    if (err && err.type === "entity.parse.failed") {
        return res.status(400).json({ error: "Invalid JSON in request body" });
    }
    if (err && err.type === "entity.too.large") {
        return res.status(413).json({ error: "Request body too large" });
    }
    log.error(`[HTTP] Unhandled request error: ${err && err.message}`);
    res.status(500).json({ error: "Internal server error" });
});


// =====================================================
// Start server
// =====================================================

const httpServer = app.listen(config.httpPort, () => {
    log.event("======================================");
    log.event(`${config.servoCount}-SERVO CONTROLLER started`);
    log.event(`GUI:          http://localhost:${config.httpPort}`);
    log.event(`Arduino port: ${config.arduinoPort} @ ${config.baudRate} baud`);
    log.event(`Safe range:   ${config.angleMin}–${config.angleMax}° (home ${config.homeAngle}°)`);
    if (log.logFilePath) {
        log.event(`Log file:     ${log.logFilePath}`);
    }
    log.event("======================================");

    connectArduino();
});


// =====================================================
// Graceful shutdown + last-resort crash handling
//
// Unattended in a classroom, the process must (a) release
// the serial port cleanly on shutdown and (b) leave a clear
// record if it ever crashes. Pair with start.bat (or a
// service manager) so a crash auto-restarts.
// =====================================================

let shuttingDown = false;

function shutdown(signal) {
    if (shuttingDown) {
        return;
    }
    shuttingDown = true;

    log.event(`[Shutdown] Received ${signal}, closing serial port...`);

    const done = () => process.exit(0);

    try {
        if (arduino && arduino.isOpen) {
            arduino.close(done);
        } else {
            done();
        }
    } catch (err) {
        log.error(`[Shutdown] ${err.message}`);
        done();
    }

    // Never hang on shutdown.
    setTimeout(done, 2000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

process.on("unhandledRejection", (reason) => {
    // Usually a failed async op (e.g. a serial write); log and
    // keep serving rather than killing hardware control.
    log.error(`[Fatal] Unhandled promise rejection: ${reason}`);
});

process.on("uncaughtException", (err) => {
    // State may be corrupt — record it and exit so a supervisor
    // can restart from a clean slate.
    log.error(`[Fatal] Uncaught exception: ${err && err.stack ? err.stack : err}`);
    shutdown("uncaughtException");
    setTimeout(() => process.exit(1), 500).unref();
});

module.exports = { app, httpServer, config };
