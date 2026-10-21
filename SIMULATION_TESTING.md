# Raw sensor simulation and demo testing

The normal `esp32-s3` environment always reads the physical sensors. The
separate `esp32-s3-sim` environment replaces only the acquisition boundary:

- drop pulses have realistic 7–12 ms widths, timing jitter, and injected
  0.45–2.35 ms electrical glitches;
- heart-rate/SpO2 frames enter the same five-frame filter used for the real
  DFRobot module;
- load-cell values include raw-like noise and decrease from the prescribed
  flow rate.

All downstream code is unchanged: filtering, AI, alarm state machine, OLED,
LED/buzzer, Wi-Fi/TCP ingestion, MySQL persistence, SignalR, and dashboard.

Build and upload the demo image:

```powershell
platformio run -e esp32-s3-sim -t upload --upload-port COM16
```

At 115200 baud, the simulation image accepts these newline-terminated commands:

```text
TARGET 60
START
SIM NORMAL
SIM SLOW
SIM BLOCKED
SIM FREEFLOW
SIM SPO2_LOW
SIM NO_FINGER
SIM SENSOR_FAULT
STOP
```

Always return a demo device to `SIM NORMAL` after fault injection. Never ship
the simulation image as clinical firmware; build `esp32-s3` for real sensors.
