#pragma once
#include <Arduino.h>

enum class OperatingMode : uint8_t { BOOT, SELF_TEST, STANDBY, TRAINING, MONITORING, WARNING, CRITICAL, SENSOR_FAULT };
enum AlarmCause : uint16_t {
  CAUSE_NONE=0, CAUSE_LINE_BLOCKED=1<<0, CAUSE_BAG_EMPTY=1<<1,
  CAUSE_SCALE_FAULT=1<<2, CAUSE_DROP_SENSOR_FAULT=1<<3,
  CAUSE_VITALS_DISCONNECTED=1<<4, CAUSE_FINGER_ABSENT=1<<5,
  CAUSE_VITALS_ABNORMAL=1<<6, CAUSE_DROP_RATE=1<<7
};

struct SystemState {
  int16_t heartRate = 0, spo2 = 0;
  int16_t aiHeartRate = 0, aiSpo2 = 0;
  float weightKg = 0, dropsPerMinute = 0;
  float dropsForecast16s = 0, dropsTrendDpmPerMin = 0;
  float hrBaseline = 0, spo2Baseline = 0;
  float hrForecast16s = 0, spo2Forecast16s = 0, anomalyScoreX100 = 0;
  uint32_t dropCount = 0, dropIntervalMs = 0, dropRateIntervalMs = 0, lastDropMs = 0;
  uint16_t targetDropsPerMinute = 20, targetFlowMlH = 100;
  uint8_t dropTrainingSamples = 0, vitalsTrainingSamples = 0;
  uint8_t vitalsLevel = 1, physicalDripLevel = 1, aiDripLevel = 1, serverDripLevel = 1, finalLevel = 1;
  uint8_t vitalsTestMode = 0, tareEventCount = 0, baselineEventCount = 0;

  // Mot cap gia tri duy nhat duoc dung cho AI, OLED va du lieu gui len web
  // trong che do kiem tra. Gia tri cam bien that van nam trong heartRate/spo2
  // va duoc dung lai ngay khi vitalsTestMode tro ve 0.
  bool vitalsTestActive() const { return vitalsTestMode == 2 || vitalsTestMode == 3; }
  int16_t displayedHeartRate() const {
    return vitalsTestMode == 2 ? 45 : (vitalsTestMode == 3 ? 35 : heartRate);
  }
  int16_t displayedSpo2() const {
    return vitalsTestMode == 2 ? 93 : (vitalsTestMode == 3 ? 82 : spo2);
  }
  bool heartSignal = false, spo2Signal = false, loadCellSignal = false, dropSignal = false;
  bool vitalsSensorConnected = false, dropSensorReady = false;
  bool bagEmpty = false, scaleFault = false, dropSensorFault = false;
  bool fingerAbsent = false, wifiConnected = false, serverConnected = false;
  bool monitoring = false, alertsArmed = false, lineBlocked = false;
  bool dropsForecastTrusted = false;
  bool tsReady = false, tsAnomaly = false, hrForecastTrusted = false;
  bool lineBranch = false, patientBranch = false, dripAnomaly = false, vitalsAnomaly = false;
  bool spo2Low = false, heartRateAbnormal = false, baselineRecalibrating = false;
  bool tareInProgress = false, tareJustCompleted = false, baselineJustCompleted = false;
  uint32_t lastVitalsGoodMs = 0;
  uint32_t monitoringStartMs = 0;
  uint8_t baselineSamples = 0, tareSecondsRemaining = 0;
  OperatingMode operatingMode = OperatingMode::BOOT;
  uint16_t alarmCauseMask = CAUSE_NONE;
};

extern SystemState state;

