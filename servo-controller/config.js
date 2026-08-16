"use strict";

// =====================================================
// Configuration — the SINGLE SOURCE OF TRUTH
// =====================================================
//
// Every part of the web stack (HTTP server, validation,
// and the browser GUI via /api/config) reads the servo
// count and safe angle range from HERE. Nothing else is
// allowed to hardcode "how many servos" or "how far they
// may move". That is what prevents the class of bug where
// the GUI showed 7 controls for 6 physical servos.
//
// Everything is overridable with environment variables so
// a school can adapt a deployment WITHOUT editing code:
//
//   PowerShell:  $env:SERVO_COUNT="6"; node server.js
//   cmd.exe:     set SERVO_COUNT=6 && node server.js
//
// NOTE: the Arduino firmware has its own NUM_SERVOS constant
// (it is a separate program on a separate chip and cannot
// read this file). It MUST match SERVO_COUNT here. The
// firmware prints "NUM_SERVOS=<n>" at boot and the server
// logs it, so a mismatch is visible in the logs.
// =====================================================

// Hard physical limits of a hobby servo. These are the
// absolute bounds; a deployment's *safe* range lives inside
// them and can be narrowed (never widened) via env vars.
const HARD_ANGLE_MIN = 0;
const HARD_ANGLE_MAX = 180;

// The PCA9685 driver has 16 channels, so that is the most
// servos this hardware could ever address.
const MAX_SUPPORTED_SERVOS = 16;

class ConfigError extends Error {}

function readInt(env, name, fallback) {
    const raw = env[name];

    if (raw === undefined || raw === null || raw === "") {
        return fallback;
    }

    const value = Number(raw);

    if (!Number.isInteger(value)) {
        throw new ConfigError(
            `${name} must be a whole number (got "${raw}")`
        );
    }

    return value;
}

function readBool(env, name, fallback) {
    const raw = env[name];

    if (raw === undefined || raw === null || raw === "") {
        return fallback;
    }

    return raw.toLowerCase() !== "false" && raw !== "0";
}

// Build a validated, frozen config object. Throws ConfigError
// on anything that would be unsafe or nonsensical, so the
// server fails LOUDLY at startup instead of running a
// classroom rig with silently-wrong settings.
function buildConfig(env = process.env) {
    const servoCount = readInt(env, "SERVO_COUNT", 6);
    const angleMin = readInt(env, "SERVO_ANGLE_MIN", HARD_ANGLE_MIN);
    const angleMax = readInt(env, "SERVO_ANGLE_MAX", HARD_ANGLE_MAX);
    const homeAngle = readInt(env, "SERVO_HOME_ANGLE", 90);

    if (servoCount < 1 || servoCount > MAX_SUPPORTED_SERVOS) {
        throw new ConfigError(
            `SERVO_COUNT must be between 1 and ${MAX_SUPPORTED_SERVOS} (got ${servoCount})`
        );
    }

    if (angleMin < HARD_ANGLE_MIN || angleMax > HARD_ANGLE_MAX) {
        throw new ConfigError(
            `Safe angle range must stay within ${HARD_ANGLE_MIN}–${HARD_ANGLE_MAX}° ` +
            `(got ${angleMin}–${angleMax})`
        );
    }

    if (angleMin >= angleMax) {
        throw new ConfigError(
            `SERVO_ANGLE_MIN (${angleMin}) must be less than SERVO_ANGLE_MAX (${angleMax})`
        );
    }

    if (homeAngle < angleMin || homeAngle > angleMax) {
        throw new ConfigError(
            `SERVO_HOME_ANGLE (${homeAngle}) must be within the safe range ${angleMin}–${angleMax}`
        );
    }

    return Object.freeze({
        // HTTP
        httpPort: readInt(env, "PORT", 3000),

        // Serial link
        arduinoPort: env.ARDUINO_PORT || "COM5",
        baudRate: readInt(env, "ARDUINO_BAUD", 9600),
        reconnectDelayMs: readInt(env, "RECONNECT_DELAY_MS", 3000),

        // Servos — the single source of truth
        servoCount,
        angleMin,
        angleMax,
        homeAngle,

        // Hardware absolute limits (informational / backstop)
        hardAngleMin: HARD_ANGLE_MIN,
        hardAngleMax: HARD_ANGLE_MAX,

        // Logging
        logToFile: readBool(env, "LOG_TO_FILE", true),
        logFile: env.LOG_FILE || "logs/servo-controller.log",
        logMaxBytes: readInt(env, "LOG_MAX_BYTES", 2 * 1024 * 1024)
    });
}

module.exports = {
    buildConfig,
    ConfigError,
    HARD_ANGLE_MIN,
    HARD_ANGLE_MAX,
    MAX_SUPPORTED_SERVOS
};
