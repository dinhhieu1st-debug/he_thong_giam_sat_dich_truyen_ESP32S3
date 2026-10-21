#pragma once
#include <Arduino.h>

enum class ControlCommandType : uint8_t {
  SetTargetDrops, SetTargetFlow, SetMonitoring, SetAiDripLevel,
  ResetTare, RecalibrateBaseline, SetVitalsTestMode
};

struct ControlCommand { ControlCommandType type; int32_t value; };

class ControlCommands {
 public:
  bool begin();
  bool enqueue(ControlCommandType type, int32_t value=0);
  void process();
};
extern ControlCommands controlCommands;
