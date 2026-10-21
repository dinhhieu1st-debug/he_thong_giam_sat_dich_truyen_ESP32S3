#pragma once
class SensorManager {
 public:
  void begin();
  void update();
  bool tare();
};
extern SensorManager sensors;

