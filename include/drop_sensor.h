#pragma once
#include <Arduino.h>

class DropSensor {
 public:
  void begin();
  void poll();
  void reset();
  void blankUntil(uint32_t timeMs);
  void setMinGapMs(uint32_t valueMs);
  uint32_t count() const;
  uint32_t lastDropMs() const;
  uint32_t lastIntervalMs() const;
  uint32_t lastPulseWidthUs() const;
  uint32_t lastRawPulseWidthUs() const;
  uint32_t rejectedCount() const;
  uint32_t transitionCount() const;
  uint8_t intervalCount() const;
  float medianIntervalMs() const;
  bool calibrated() const;
 private:
  static void IRAM_ATTR edgeIsr();
};
extern DropSensor dropSensor;

