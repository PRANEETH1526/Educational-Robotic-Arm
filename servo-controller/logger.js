"use strict";

const fs = require("fs");
const path = require("path");

// =====================================================
// Logger — timestamped console output plus a durable file
// =====================================================
//
// Designed for a machine that runs unattended in a
// classroom. When something goes wrong days later, the log
// file is the evidence: what was configured, when the
// Arduino connected/dropped, and every error.
//
// Two levels of destination:
//   - info()  -> console only (per-command chatter; useful
//                live, but would bury the file in noise)
//   - event() / warn() / error() -> console AND file
//                (the durable audit trail worth keeping)
//
// All file I/O is best-effort and wrapped in try/catch: a
// full disk or permissions problem must never take down the
// hardware controller.
// =====================================================

function createLogger(options = {}) {
    const logToFile = options.logToFile !== false;
    const logFile = options.logFile
        ? path.resolve(options.logFile)
        : null;
    const maxBytes = options.logMaxBytes || 2 * 1024 * 1024;

    let fileBroken = false; // stop retrying if the FS keeps failing

    function ensureDir() {
        if (!logFile) {
            return;
        }
        const dir = path.dirname(logFile);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
    }

    // Keep the log from growing without bound: when it passes
    // maxBytes, rename it to ".1" (overwriting any previous
    // ".1") and start fresh. One generation of history is
    // plenty for classroom debugging.
    function rotateIfNeeded() {
        if (!logFile) {
            return;
        }
        try {
            const stats = fs.statSync(logFile);
            if (stats.size >= maxBytes) {
                fs.renameSync(logFile, `${logFile}.1`);
            }
        } catch (err) {
            if (err.code !== "ENOENT") {
                throw err;
            }
        }
    }

    function writeToFile(line) {
        if (!logToFile || !logFile || fileBroken) {
            return;
        }
        try {
            ensureDir();
            rotateIfNeeded();
            fs.appendFileSync(logFile, line + "\n");
        } catch (err) {
            // Never let logging crash the app. Disable file
            // logging after the first failure and say so once.
            fileBroken = true;
            console.error(
                `[${timestamp()}] [WARN] File logging disabled: ${err.message}`
            );
        }
    }

    function timestamp() {
        return new Date().toISOString();
    }

    function format(level, args) {
        const message = args
            .map((a) => (typeof a === "string" ? a : JSON.stringify(a)))
            .join(" ");
        return `[${timestamp()}] [${level}] ${message}`;
    }

    return {
        // Live-only chatter (per-command). Console, not file.
        info(...args) {
            console.log(format("INFO", args));
        },

        // Durable, noteworthy events. Console + file.
        event(...args) {
            const line = format("EVENT", args);
            console.log(line);
            writeToFile(line);
        },

        warn(...args) {
            const line = format("WARN", args);
            console.warn(line);
            writeToFile(line);
        },

        error(...args) {
            const line = format("ERROR", args);
            console.error(line);
            writeToFile(line);
        },

        // Only advertise a file we will actually write to.
        logFilePath: logToFile ? logFile : null
    };
}

module.exports = { createLogger };
