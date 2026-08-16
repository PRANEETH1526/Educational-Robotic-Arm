# Servo Controller

A simple web GUI for driving hobby servos through a PCA9685 board on an
Arduino. Move a slider in the browser and the matching servo moves in near
real time. Built to run unattended in classrooms and be operated by students
and teachers, not just developers.

```
Browser (sliders)  ──HTTP──►  Node server  ──USB serial──►  Arduino ──I2C──►  PCA9685 ──►  Servos
```

---

## Quick start (Windows)

1. Plug in the Arduino. Note its COM port (the Arduino IDE shows it, or run
   `node scripts/bt-diagnose.js` to list ports).
2. Make sure **the Arduino IDE Serial Monitor is closed** — only one program
   can use the COM port at a time.
3. Double-click **`start.bat`**.
4. Open **http://localhost:3000** in a browser.

`start.bat` restarts the controller automatically if it ever crashes, so it
keeps working with nobody watching. Close its window to stop.

To run it by hand instead:

```bash
npm install
npm start
```

---

## Configuration

Nothing needs editing to run with the defaults (6 servos on COM5). To change
things, edit the `SET` lines in `start.bat`, or set the environment variables
listed in `.env.example`. The important ones:

| Setting | Default | What it does |
|---|---|---|
| `ARDUINO_PORT` | `COM5` | Which serial port the Arduino is on |
| `SERVO_COUNT` | `6` | **How many servos** — the GUI draws exactly this many sliders |
| `SERVO_ANGLE_MIN` / `SERVO_ANGLE_MAX` | `0` / `180` | Safe travel range (see Safety) |
| `SERVO_HOME_ANGLE` | `90` | Rest / "Center all" position |
| `PORT` | `3000` | Web GUI port |

### Changing the number of servos

`SERVO_COUNT` (server) and `NUM_SERVOS` (in `ArduinoCode/ArduinoCode.ino`) must
**match**. Change both, then re-upload the sketch. The firmware reports its
count at boot and the server **logs a clear warning if the two disagree**, so a
mismatch can't hide. The GUI always draws the number the server reports — it can
never get out of sync on its own.

---

## Safety

This software controls real hardware that moves. Built-in protections:

- **Angle limits.** Every command is validated and clamped to the safe range on
  the server, and clamped again on the Arduino as a hardware backstop. A servo
  can never be driven outside `SERVO_ANGLE_MIN`–`SERVO_ANGLE_MAX`.
- **Narrow the range for a specific rig.** If the full 0–180° sweep lets the arm
  collide with its frame or creates a pinch point, set e.g.
  `SERVO_ANGLE_MIN=30` and `SERVO_ANGLE_MAX=150`. The sliders and buttons
  respect the narrowed range automatically.
- **Fail-safe on disconnect.** If the Arduino is unplugged, the GUI disables all
  controls and says so; queued moves are discarded rather than firing late.
- **Self-healing hardware.** If the PCA9685 wiring drops out, the Arduino keeps
  retrying and recovers on its own instead of freezing.

> **Trade-off worth knowing:** moves are applied immediately (no forced
> slow-motion), which is what makes control feel responsive. If a deployment
> needs gentler motion near people, narrow the angle range and/or brief students
> to move sliders smoothly. The Arduino's own limit stays at the full 0–180°
> hardware maximum; the *policy* range is enforced by the server, which is the
> only thing the GUI can talk to.

---

## Logs

Durable events and errors (startup config, connect/disconnect, rejected
commands, serial errors) are written to `logs/servo-controller.log` with
timestamps, so a problem can be diagnosed after the fact. The file is size-capped
and rotates to `.1`. Per-move chatter goes to the console only, to keep the file
readable.

---

## Tests

```bash
npm test
```

Runs the unit tests (Node's built-in runner, no extra dependencies). They cover
input validation, safe-angle bounds, and specifically guard against the
servo-count bug: if the server's validation ever stops matching the configured
`SERVO_COUNT`, a test fails.

---

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| GUI says **Disconnected** and server log shows `Access denied` | The Arduino IDE Serial Monitor (or another program) is holding the COM port. Close it. |
| GUI says **Disconnected**, log shows `File not found` | Wrong `ARDUINO_PORT`. Run `node scripts/bt-diagnose.js` to find the right one. |
| Servos don't move, log shows `PCA9685 not found` | I2C wiring issue. Check PCA9685 **SDA→A4, SCL→A5, VCC→5V, GND→GND**. The board auto-recovers once fixed. |
| GUI shows the wrong number of sliders | `SERVO_COUNT` doesn't match your hardware. Set it (and `NUM_SERVOS` in the sketch) correctly. |
| Log warns `MISMATCH: firmware reports N` | Server `SERVO_COUNT` and firmware `NUM_SERVOS` differ. Make them equal. |
