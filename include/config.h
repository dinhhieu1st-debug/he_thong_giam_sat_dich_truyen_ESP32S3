#pragma once
#include <Arduino.h>
#include "wifi_config.h"

// Tương thích với wifi_config.h của các thiết bị đã triển khai trước đây.
// Cấu hình mới nên dùng tên MONITORING_SERVER_*.
#if !defined(MONITORING_SERVER_HOST) && defined(HIS_SERVER_HOST)
#define MONITORING_SERVER_HOST HIS_SERVER_HOST
#endif
#if !defined(MONITORING_SERVER_PORT) && defined(HIS_SERVER_PORT)
#define MONITORING_SERVER_PORT HIS_SERVER_PORT
#endif

namespace Config {
constexpr uint8_t SDA_PIN = 8;
constexpr uint8_t SCL_PIN = 9;
constexpr uint8_t DROP_PIN = 10;
constexpr uint8_t HX711_DOUT_PIN = 11;
constexpr uint8_t HX711_SCK_PIN = 12;
constexpr uint8_t LED_GREEN_PIN = 4;
constexpr uint8_t LED_YELLOW_PIN = 5;
constexpr uint8_t LED_RED_PIN = 6;
// Keep the noisy buzzer control away from the GPIO8..12 sensor bundle.
// GPIO21 is not a strap, USB, UART, flash or PSRAM pin on this board.
constexpr uint8_t BUZZER_PIN = 21;
constexpr uint8_t MAX30102_ADDRESS = 0x57;
constexpr uint8_t OLED_ADDRESS = 0x3C;
// The proven ESP32-S3 firmware uses 50 kHz for the shared OLED/DFRobot bus.
// Keep this deliberately below the usual 100 kHz: the installed module and
// wiring were stable at this speed.
constexpr uint32_t I2C_CLOCK_HZ = 50000;
// Field calibration for this ESP32-S3/load-cell assembly:
// the GitHub factor reported 1328 g while the bag contained 1000 ml.
// 346700 count/kg * (1328 / 1000) = 460417.6 count/kg. With saline-like IV
// fluid, the resulting gram reading is used as the remaining volume in ml.
constexpr float HX711_SCALE = 460417.6f;
// Known-good firmware: one sample every 0.5 s, four samples per 2 s result.
constexpr uint32_t SENSOR_SAMPLE_MS = 500;
constexpr uint8_t FILTER_SAMPLES = 4;
constexpr uint8_t TRAINING_SAMPLES = 20;
// The DFRobot module can skip several result frames while a finger is still
// present. Keep the last validated, filtered value through a short dropout.
// SEN0344 publishes one processed result about every 4 s. Keep one missed
// update from becoming a false disconnect, but do not hold stale values long
// enough to hide a genuinely removed finger.
constexpr uint32_t VITALS_HOLD_MS = 9500;
constexpr uint32_t DROP_FLOW_TIMEOUT_CYCLES = 2;
constexpr uint32_t DROP_FLOW_TIMEOUT_MARGIN_MS = 200;
constexpr uint32_t SELF_TEST_MS = 3000;
constexpr uint32_t TRAINING_TIMEOUT_MS = 30000;
constexpr uint32_t VITALS_MISSING_ALARM_MS = 12000;
constexpr float BAG_EMPTY_GRAMS = 50.0f;
constexpr uint32_t DROP_WARNING_DEVIATION_MS = 200;
constexpr uint32_t DROP_CRITICAL_DEVIATION_MS = 800;
// Imported from the approved G26 drop-reader reference. Shorter edges are
// electrical chatter; a beam obstruction beyond 100 ms is not one falling drop.
constexpr uint32_t DROP_MIN_PULSE_US = 300;
constexpr uint32_t DROP_MAX_PULSE_US = 100000;
constexpr uint32_t TELEMETRY_MS = 500;
constexpr uint32_t WIFI_RETRY_MS = 10000;
constexpr uint32_t SERVER_RETRY_MS = 5000;
}

