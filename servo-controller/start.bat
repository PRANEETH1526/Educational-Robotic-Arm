@echo off
REM =====================================================
REM  Servo Controller launcher for Windows classrooms.
REM
REM  Double-click this file to start the controller.
REM  If the program ever crashes, this window waits a few
REM  seconds and restarts it automatically, so the rig
REM  keeps working with no developer present.
REM
REM  To change which COM port / how many servos, edit the
REM  SET lines below (see README.md for all options).
REM  Close this window to stop the controller.
REM =====================================================

cd /d "%~dp0"

REM --- Configuration (edit these for your rig) ---
REM  Leave a line commented (REM) to use the default.
SET ARDUINO_PORT=COM5
SET SERVO_COUNT=6
REM SET SERVO_ANGLE_MIN=0
REM SET SERVO_ANGLE_MAX=180

:loop
echo.
echo Starting Servo Controller...  (close this window to stop)
node server.js
echo.
echo Controller stopped (exit code %ERRORLEVEL%). Restarting in 5 seconds...
timeout /t 5 /nobreak >nul
goto loop
