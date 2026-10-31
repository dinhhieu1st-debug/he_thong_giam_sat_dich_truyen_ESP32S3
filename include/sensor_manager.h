#pragma once
class SensorManager {
 public:
  void begin();
  void update();
  bool tare();
  void resetVitals();
  bool setSimulationScenario(const char *name);
  const char *simulationScenario() const;
};
extern SensorManager sensors;

