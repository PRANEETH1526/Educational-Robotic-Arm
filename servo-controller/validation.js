"use strict";

// =====================================================
// Input validation — pure functions, no side effects
// =====================================================
//
// These are deliberately separated from the HTTP/serial
// plumbing so they can be unit-tested in isolation. The
// tests in test/validation.test.js exercise exactly the
// bug class from Task 1: a servo number that is outside
// the configured count must be rejected.
//
// Every function returns { ok, value?, error? } so callers
// never have to guess why something failed.
// =====================================================

// Validate a servo number against the configured count.
// Accepts 1..servoCount only. Rejects non-integers,
// out-of-range values, and junk like NaN / "abc".
function validateServo(input, servoCount) {
    const servo = Number(input);

    if (!Number.isInteger(servo)) {
        return {
            ok: false,
            error: "Servo number must be a whole number"
        };
    }

    if (servo < 1 || servo > servoCount) {
        return {
            ok: false,
            error: `Servo number must be between 1 and ${servoCount}`
        };
    }

    return { ok: true, value: servo };
}

// Validate an angle against the configured SAFE range
// [angleMin, angleMax] (which may be narrower than the
// hardware's 0–180). Rejects non-finite input and anything
// outside the safe range, then rounds to a whole degree.
//
// Rejecting (rather than silently clamping) an out-of-range
// angle is intentional: a request for 200° is a bug in the
// caller, and we want that surfaced, not quietly reinterpreted.
function validateAngle(input, angleMin, angleMax) {
    const angle = Number(input);

    if (!Number.isFinite(angle)) {
        return {
            ok: false,
            error: "Angle must be a number"
        };
    }

    if (angle < angleMin || angle > angleMax) {
        return {
            ok: false,
            error: `Angle must be between ${angleMin} and ${angleMax}`
        };
    }

    return { ok: true, value: Math.round(angle) };
}

// Final safety backstop used just before a value is handed
// to the hardware. Even if validation were bypassed, this
// guarantees the number sent can never exceed the safe range.
function clampAngle(input, angleMin, angleMax) {
    const angle = Number(input);

    if (!Number.isFinite(angle)) {
        return angleMin;
    }

    return Math.min(angleMax, Math.max(angleMin, Math.round(angle)));
}

module.exports = {
    validateServo,
    validateAngle,
    clampAngle
};
