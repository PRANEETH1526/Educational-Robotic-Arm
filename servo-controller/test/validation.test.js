"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { validateServo, validateAngle, clampAngle } = require("../validation");

// =====================================================
// These tests guard the EXACT bug from Task 1: a servo
// number outside the configured count must be rejected,
// and the boundary (== count) must be accepted.
// =====================================================

test("validateServo accepts every servo within the configured count", () => {
    const count = 6;
    for (let servo = 1; servo <= count; servo++) {
        const result = validateServo(servo, count);
        assert.equal(result.ok, true, `servo ${servo} should be valid`);
        assert.equal(result.value, servo);
    }
});

test("validateServo REJECTS a servo just past the configured count (Task 1 guard)", () => {
    // With 6 configured servos, asking for servo 7 must fail.
    const result = validateServo(7, 6);
    assert.equal(result.ok, false);
    assert.match(result.error, /between 1 and 6/);
});

test("validateServo rejects zero, negatives, and non-integers", () => {
    for (const bad of [0, -1, 1.5, NaN, "abc", null, undefined, {}]) {
        assert.equal(validateServo(bad, 6).ok, false, `${bad} should be invalid`);
    }
});

test("validateServo tracks the count if it changes (future-proofing)", () => {
    // If a future rig has 8 servos, servo 8 becomes valid and 9 does not.
    assert.equal(validateServo(8, 8).ok, true);
    assert.equal(validateServo(9, 8).ok, false);
});

// =====================================================
// Angle validation + safety
// =====================================================

test("validateAngle accepts values inside the safe range and rounds them", () => {
    assert.deepEqual(validateAngle(90, 0, 180), { ok: true, value: 90 });
    assert.deepEqual(validateAngle(90.4, 0, 180), { ok: true, value: 90 });
    assert.deepEqual(validateAngle(0, 0, 180), { ok: true, value: 0 });
    assert.deepEqual(validateAngle(180, 0, 180), { ok: true, value: 180 });
});

test("validateAngle rejects values outside the safe range", () => {
    assert.equal(validateAngle(-1, 0, 180).ok, false);
    assert.equal(validateAngle(181, 0, 180).ok, false);
    assert.equal(validateAngle("hot", 0, 180).ok, false);
    assert.equal(validateAngle(Infinity, 0, 180).ok, false);
});

test("validateAngle honours a NARROWED safe range", () => {
    // A deployment that restricts travel to 30..150 for safety.
    assert.equal(validateAngle(20, 30, 150).ok, false);
    assert.equal(validateAngle(160, 30, 150).ok, false);
    assert.equal(validateAngle(90, 30, 150).ok, true);
});

test("clampAngle can never return a value outside the safe range", () => {
    assert.equal(clampAngle(999, 0, 180), 180);
    assert.equal(clampAngle(-999, 0, 180), 0);
    assert.equal(clampAngle(90, 30, 150), 90);
    assert.equal(clampAngle(200, 30, 150), 150);
    assert.equal(clampAngle(NaN, 30, 150), 30);
});
