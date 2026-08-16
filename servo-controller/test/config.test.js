"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { buildConfig, ConfigError } = require("../config");
const { validateServo } = require("../validation");

// buildConfig reads from an env object we pass in, so these
// tests never touch the real process environment.

test("default config has 6 servos and full safe range", () => {
    const config = buildConfig({});
    assert.equal(config.servoCount, 6);
    assert.equal(config.angleMin, 0);
    assert.equal(config.angleMax, 180);
    assert.equal(config.homeAngle, 90);
});

test("SERVO_COUNT env var overrides the servo count", () => {
    const config = buildConfig({ SERVO_COUNT: "4" });
    assert.equal(config.servoCount, 4);
});

test("server validation is DERIVED from config, not hardcoded (Task 1 guard)", () => {
    // The whole point of the fix: whatever the config says, the
    // validator agrees. This test fails if anyone reintroduces a
    // hardcoded servo limit that disagrees with the config.
    const config = buildConfig({ SERVO_COUNT: "6" });
    assert.equal(validateServo(config.servoCount, config.servoCount).ok, true);
    assert.equal(validateServo(config.servoCount + 1, config.servoCount).ok, false);
});

test("config rejects an out-of-hardware-range safe window", () => {
    assert.throws(() => buildConfig({ SERVO_ANGLE_MAX: "200" }), ConfigError);
    assert.throws(() => buildConfig({ SERVO_ANGLE_MIN: "-10" }), ConfigError);
});

test("config rejects a min >= max safe window", () => {
    assert.throws(
        () => buildConfig({ SERVO_ANGLE_MIN: "150", SERVO_ANGLE_MAX: "100" }),
        ConfigError
    );
});

test("config rejects a home angle outside the safe window", () => {
    assert.throws(
        () => buildConfig({ SERVO_ANGLE_MIN: "80", SERVO_ANGLE_MAX: "100", SERVO_HOME_ANGLE: "10" }),
        ConfigError
    );
});

test("config rejects a servo count the hardware can't address", () => {
    assert.throws(() => buildConfig({ SERVO_COUNT: "0" }), ConfigError);
    assert.throws(() => buildConfig({ SERVO_COUNT: "17" }), ConfigError);
});

test("config rejects non-integer numeric env vars", () => {
    assert.throws(() => buildConfig({ SERVO_COUNT: "six" }), ConfigError);
});

test("a narrowed safe range is accepted and preserved", () => {
    const config = buildConfig({ SERVO_ANGLE_MIN: "30", SERVO_ANGLE_MAX: "150" });
    assert.equal(config.angleMin, 30);
    assert.equal(config.angleMax, 150);
});
