# Servo Arm Controller

A web-based controller for a multi-servo robotic arm. You move sliders in a
browser and the servos move in near real time. It is built to run unattended in
classrooms and be operated by students and teachers, not just developers.

```
Browser (sliders) ──HTTP──► Node server ──USB serial──► Arduino ──I2C──► PCA9685 ──► Servos
```

The project has two parts:

| Folder | What it is |
|---|---|
| `ArduinoCode/` | Firmware for the Arduino (drives the PCA9685 servo driver over I2C) |
| `servo-controller/` | Node.js web server + browser GUI that talks to the Arduino over USB serial |

---

## Hardware needed

- Arduino Uno (or compatible)
- PCA9685 16-channel servo driver board
- Servos (default setup uses 6)
- A **dedicated servo power supply** — see [Powering the servos](#powering-the-servos)
- USB cable (Arduino to the computer running the server)

### Wiring

**Arduino → PCA9685 (I2C + logic power):**

| PCA9685 | Arduino |
|---|---|
| SDA | A4 |
| SCL | A5 |
| VCC | 5V |
| GND | GND |

**Servo power (separate from the Arduino):**

- Connect the servo supply to the PCA9685 **V+** and **GND** terminals.
- The servo supply GND **must** also share a ground with the Arduino/PCA9685.
- Servos plug into channels **0–5** (channel 0 = Servo 1, … channel 5 = Servo 6).

---

## Setup

### 1. Upload the firmware

1. Open `ArduinoCode/ArduinoCode.ino` in the Arduino IDE.
2. Select your board and port, then Upload.
3. **Close the Serial Monitor after uploading** — only one program can use the
   COM port at a time, and the server needs it.

### 2. Run the server

```bash
cd servo-controller
npm install
npm start
```

On Windows you can instead double-click **`servo-controller/start.bat`**, which
also restarts the controller automatically if it ever crashes.

### 3. Open the GUI

Go to **http://localhost:3000** in a browser. The top of the page shows the
connection status:

- **Green "Connected"** — ready to use.
- **Amber "servo driver not ready"** — the Arduino is connected but the PCA9685
  isn't responding (check its power and I2C wiring). Recovers automatically once
  fixed.
- **Red "Disconnected"** — the Arduino isn't reachable.

---

## Configuration

Nothing needs editing to run the defaults (6 servos on COM5). To change things,
edit the `SET` lines in `servo-controller/start.bat`, or set the environment
variables listed in `servo-controller/.env.example`. The main ones:

| Setting | Default | Purpose |
|---|---|---|
| `ARDUINO_PORT` | `COM5` | Serial port the Arduino is on |
| `SERVO_COUNT` | `6` | Number of servos — the GUI draws exactly this many sliders |
| `SERVO_ANGLE_MIN` / `SERVO_ANGLE_MAX` | `0` / `180` | Safe travel range (see Safety) |
| `SERVO_HOME_ANGLE` | `90` | Rest / "Center all" position |
| `PORT` | `3000` | Web GUI port |

### Number of servos

`SERVO_COUNT` (server) and `NUM_SERVOS` (in `ArduinoCode/ArduinoCode.ino`) must
**match**. Change both, then re-upload the sketch. The firmware reports its count
at boot and the server logs a clear warning if the two disagree. The GUI always
draws the number the server reports, so it can never get out of sync on its own.

---

## Powering the servos

This is the most common source of trouble. A servo moving freely draws very
little current, but the moment it works against a load (lifting an arm) it can
pull **1.5–2A or more each**.

- Give the PCA9685 **V+** a **dedicated supply that can deliver several amps**
  (for example 6V at 3A+). Do **not** power servos from the Arduino's 5V pin.
- Prefer **6V over 5V** — metal-gear servos like the MG995/MG996R produce
  noticeably more torque at 6V.
- Always share a common ground between the supply, the PCA9685, and the Arduino.

If a servo **buzzes or strains but won't move under load** while moving fine with
no load, it is starved of power or overloaded — see Troubleshooting.

---

## Safety

This software controls hardware that moves. Built-in protections:

- **Angle limits.** Every command is validated and clamped to the safe range on
  the server, and clamped again on the Arduino as a hardware backstop. A servo
  can never be driven outside `SERVO_ANGLE_MIN`–`SERVO_ANGLE_MAX`.
- **Narrow the range for a specific rig.** If the full 0–180° sweep lets the arm
  collide with its own frame or creates a pinch point, set e.g.
  `SERVO_ANGLE_MIN=30` and `SERVO_ANGLE_MAX=150`. The GUI respects it
  automatically.
- **Fail-safe on disconnect.** If the Arduino is unplugged, the GUI disables the
  controls and says so; queued moves are discarded rather than firing late.
- **Self-healing hardware.** If the PCA9685 wiring drops out, the Arduino keeps
  retrying and recovers on its own instead of freezing.
- **Never leave a stalled servo powered.** A servo that buzzes without reaching
  its target is drawing stall current and will overheat — cut its power.

---

## Logs and tests

- The server writes timestamped events and errors to
  `servo-controller/logs/servo-controller.log` for after-the-fact debugging.
- Run the automated tests:

  ```bash
  cd servo-controller
  npm test
  ```

---

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| GUI says **Disconnected**, log shows `Access denied` | The Arduino IDE Serial Monitor (or another program) is holding the COM port. Close it. |
| GUI says **Disconnected**, log shows `File not found` | Wrong `ARDUINO_PORT`. Run `node scripts/bt-diagnose.js` in `servo-controller/` to list ports. |
| GUI says **servo driver not ready** / log shows `PCA9685 not found` | I2C wiring. Check SDA→A4, SCL→A5, VCC→5V, GND→GND. Recovers automatically once fixed. |
| A servo **buzzes and won't lift under load**, but moves fine with the load removed | Not enough torque: the servo supply can't deliver the current, or the joint is overloaded. Use a **6V, 3A+ supply** with common ground; add a spring/counterweight to offset the arm's weight. |
| A servo **buzzes even with no load**, worst at one end of travel | It may be hitting its internal end-stop. Narrow `SERVO_MIN_US` / `SERVO_MAX_US` in the firmware. |
| **Grinding/clicking** noise (not a hum) | A stripped gear — replace the servo. |
| GUI shows the wrong number of sliders | Set `SERVO_COUNT` (and `NUM_SERVOS` in the sketch) to match your hardware. |
