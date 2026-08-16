#include <Wire.h>
#include <Adafruit_PWMServoDriver.h>

// =====================================================
// 6-SERVO CONTROLLER FIRMWARE (PCA9685)
// =====================================================
//
// Reads simple "servo,angle" lines over serial and drives
// the matching servo on a PCA9685 board.
//
//   Example:  3,120   -> move servo 3 to 120 degrees
//
// SAFETY / RELIABILITY notes for whoever maintains this:
//   * NUM_SERVOS is the ONE place the servo count is set.
//     It MUST match SERVO_COUNT on the server (default 6).
//     The board prints "NUM_SERVOS=6" at boot so the server
//     can detect a mismatch.
//   * If the PCA9685 is missing (e.g. a loose I2C wire) the
//     board NO LONGER hangs forever. It keeps retrying and
//     recovers automatically once the wiring is restored.
//   * angle is constrained to [ANGLE_MIN, ANGLE_MAX] here as
//     a hardware backstop, independent of the server.
// =====================================================


// ---- The single source of truth for servo count --------
const uint8_t NUM_SERVOS = 6;

// PCA9685 channel wired to each servo (index 0 = servo 1).
const uint8_t SERVO_CHANNELS[NUM_SERVOS] = {
  0, 1, 2, 3, 4, 5
};

// Remembered position of each servo.
int servoAngle[NUM_SERVOS];

// Angle limits enforced on the board itself (hardware backstop).
const int ANGLE_MIN = 0;
const int ANGLE_MAX = 180;
const int HOME_ANGLE = 90;

const uint16_t SERVO_FREQ = 50;

// Adjust these if your servo needs a different pulse range.
const uint16_t SERVO_MIN_US = 500;
const uint16_t SERVO_MAX_US = 2500;

// How often to re-scan for the PCA9685 while it is missing.
const unsigned long SCAN_INTERVAL_MS = 2000;


Adafruit_PWMServoDriver *pwm = nullptr;
uint8_t detectedAddress = 0;
bool pcaReady = false;              // true once the driver is up
unsigned long lastScanMs = 0;


// =====================================================
// Find the PCA9685 on the I2C bus
// =====================================================
bool findPCA9685()
{
  for (uint8_t address = 0x40; address <= 0x7F; address++)
  {
    Wire.beginTransmission(address);

    if (Wire.endTransmission() == 0)
    {
      detectedAddress = address;
      return true;
    }
  }

  return false;
}


// =====================================================
// Set ONE servo (1..NUM_SERVOS)
// =====================================================
void setServoAngle(uint8_t servoNumber, int angle)
{
  uint8_t index = servoNumber - 1;
  uint8_t channel = SERVO_CHANNELS[index];

  // Hardware safety backstop: never drive beyond the limits,
  // regardless of what arrived over serial.
  angle = constrain(angle, ANGLE_MIN, ANGLE_MAX);

  uint16_t pulse_us = map(angle, 0, 180, SERVO_MIN_US, SERVO_MAX_US);
  uint16_t pulse = (uint32_t)pulse_us * 4096UL / 20000UL;

  // Only this servo's channel changes.
  pwm->setPWM(channel, 0, pulse);

  servoAngle[index] = angle;
}


// =====================================================
// Home every servo to the safe centre position
// =====================================================
void homeAllServos()
{
  for (uint8_t i = 0; i < NUM_SERVOS; i++)
  {
    setServoAngle(i + 1, HOME_ANGLE);
    delay(80); // stagger the current draw at startup
  }
}


// =====================================================
// Try to bring the PCA9685 up. Safe to call repeatedly.
// Sets pcaReady on success.
// =====================================================
bool initPCA9685()
{
  lastScanMs = millis();

  if (!findPCA9685())
  {
    pcaReady = false;
    return false;
  }

  // Create the driver once; reuse it on later recoveries.
  if (pwm == nullptr)
  {
    pwm = new Adafruit_PWMServoDriver(detectedAddress);
  }

  pwm->begin();
  pwm->setPWMFreq(SERVO_FREQ);
  delay(10);

  homeAllServos();

  pcaReady = true;
  Serial.print("PCA9685 ready at 0x");
  Serial.println(detectedAddress, HEX);
  return true;
}


// =====================================================
// SETUP
// =====================================================
void setup()
{
  Serial.begin(9600);

  // Default Stream timeout is 1000 ms. If a command ever arrives
  // fragmented, readStringUntil() would block the loop for a full
  // second waiting for '\n'. A short timeout keeps it responsive.
  Serial.setTimeout(30);

  for (uint8_t i = 0; i < NUM_SERVOS; i++)
  {
    servoAngle[i] = HOME_ANGLE;
  }

  delay(1000);

  Serial.println();
  Serial.println("==============================");
  Serial.println("PCA9685 SERVO CONTROLLER");
  Serial.println("==============================");

  // Announce our servo count so the server can catch a mismatch.
  Serial.print("NUM_SERVOS=");
  Serial.println(NUM_SERVOS);

  Wire.begin();

  if (!initPCA9685())
  {
    // Do NOT hang. loop() will keep retrying and recover on its own.
    Serial.println("ERR PCA9685 not found, will keep retrying...");
  }

  Serial.println("Ready. Send: servo,angle  (e.g. 3,120)");
}


// =====================================================
// LOOP
// =====================================================
void loop()
{
  // If the driver is down, retry on an interval so a loose wire
  // heals itself without anyone touching the board.
  if (!pcaReady && (millis() - lastScanMs >= SCAN_INTERVAL_MS))
  {
    if (initPCA9685())
    {
      Serial.println("Recovered PCA9685.");
    }
  }

  // Always drain the serial buffer, even when not ready, so
  // commands can't pile up and RX never overflows.
  while (Serial.available())
  {
    String command = Serial.readStringUntil('\n');
    command.trim();

    if (command.length() == 0)
      continue;

    int comma = command.indexOf(',');
    if (comma == -1)
    {
      Serial.println("ERR format");
      continue;
    }

    int servoNumber = command.substring(0, comma).toInt();
    int angle = command.substring(comma + 1).toInt();

    if (servoNumber < 1 || servoNumber > NUM_SERVOS)
    {
      Serial.println("ERR servo");
      continue;
    }

    if (angle < ANGLE_MIN || angle > ANGLE_MAX)
    {
      Serial.println("ERR angle");
      continue;
    }

    if (!pcaReady)
    {
      // Accept and acknowledge nothing we can't actually do.
      Serial.println("ERR not ready");
      continue;
    }

    setServoAngle(servoNumber, angle);

    // Minimal echo (kept tiny on purpose: a long reply blocks the
    // loop transmitting and re-introduces input-to-motion lag).
    Serial.print(servoNumber);
    Serial.print(',');
    Serial.println(angle);
  }
}
