#include "drop_sensor.h"
#include "config.h"

namespace {
portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;
volatile uint32_t pulseStartUs, lastDrop, lastInterval, lastAcceptedWidthUs, lastRawWidthUs, drops, rejectedPulses, transitions;
volatile uint32_t blankUntilMs, minDropGapMs = 200;
volatile bool pulseActive;
volatile uint32_t intervals[20];
volatile uint8_t intervalCountValue, intervalHead;
bool idleHigh = true, isCalibrated = false;
uint32_t calibrationStart, highs, lows;
}

DropSensor dropSensor;

void DropSensor::begin() {
  pinMode(Config::DROP_PIN, INPUT);
  calibrationStart = millis();
  attachInterrupt(digitalPinToInterrupt(Config::DROP_PIN), edgeIsr, CHANGE);
}

void DropSensor::beginSimulation() {
  idleHigh=true;
  isCalibrated=true;
  calibrationStart=millis();
  highs=lows=0;
}

void DropSensor::acceptPulse(uint32_t width, uint32_t nowMs) {
  transitions+=2;
  lastRawWidthUs=width;
  if (width < Config::DROP_MIN_PULSE_US || width > Config::DROP_MAX_PULSE_US) {
    rejectedPulses++;
    return;
  }
  portENTER_CRITICAL(&mux);
  uint32_t gap=nowMs-lastDrop;
  if (!lastDrop || gap>=minDropGapMs) {
    drops++;
    lastAcceptedWidthUs=width;
    if (lastDrop) {
      lastInterval=gap;
      intervals[intervalHead]=gap;
      intervalHead=(intervalHead+1)%20;
      if (intervalCountValue<20) intervalCountValue++;
    }
    lastDrop=nowMs;
  } else rejectedPulses++;
  portEXIT_CRITICAL(&mux);
}

void DropSensor::injectPulse(uint32_t widthUs, uint32_t atMs) {
  if (!isCalibrated || (int32_t)(atMs-blankUntilMs)<0) return;
  acceptPulse(widthUs,atMs);
}

void DropSensor::poll() {
  uint32_t now = millis();
  if ((int32_t)(now - blankUntilMs) < 0) { pulseActive=false; return; }
  if (isCalibrated) return;
  digitalRead(Config::DROP_PIN) ? highs++ : lows++;
  if (millis() - calibrationStart >= 1000) {
    idleHigh = highs >= lows;
    isCalibrated = true;
  }
}

void IRAM_ATTR DropSensor::edgeIsr() {
  if (!isCalibrated) return;
  bool level = digitalRead(Config::DROP_PIN);
  uint32_t nowUs = micros(), nowMs = millis();
  if ((int32_t)(nowMs - blankUntilMs) < 0) { pulseActive=false; return; }
  transitions++;
  if (level != idleHigh) {
    pulseStartUs = nowUs; pulseActive = true; return;
  }
  if (!pulseActive) return;
  pulseActive = false;
  uint32_t width = nowUs - pulseStartUs;
  lastRawWidthUs = width;
  if (width < Config::DROP_MIN_PULSE_US || width > Config::DROP_MAX_PULSE_US) { rejectedPulses++; return; }
  portENTER_CRITICAL_ISR(&mux);
  uint32_t gap = nowMs - lastDrop;
  if (!lastDrop || gap >= minDropGapMs) {
    drops++;
    lastAcceptedWidthUs = width;
    if (lastDrop) {
      lastInterval = gap;
      intervals[intervalHead] = gap;
      intervalHead = (intervalHead + 1) % 20;
      if (intervalCountValue < 20) intervalCountValue++;
    }
    lastDrop = nowMs;
  } else rejectedPulses++;
  portEXIT_CRITICAL_ISR(&mux);
}

void DropSensor::reset() { portENTER_CRITICAL(&mux); drops=lastDrop=lastInterval=0; intervalCountValue=intervalHead=0; portEXIT_CRITICAL(&mux); }
void DropSensor::blankUntil(uint32_t timeMs) { portENTER_CRITICAL(&mux); blankUntilMs=timeMs; pulseActive=false; portEXIT_CRITICAL(&mux); }
void DropSensor::setMinGapMs(uint32_t valueMs) { if(valueMs<200)valueMs=200;if(valueMs>800)valueMs=800;portENTER_CRITICAL(&mux);minDropGapMs=valueMs;portEXIT_CRITICAL(&mux); }
uint32_t DropSensor::count() const { portENTER_CRITICAL(&mux);uint32_t v=drops;portEXIT_CRITICAL(&mux);return v; }
uint32_t DropSensor::lastDropMs() const { portENTER_CRITICAL(&mux);uint32_t v=lastDrop;portEXIT_CRITICAL(&mux);return v; }
uint32_t DropSensor::lastIntervalMs() const { portENTER_CRITICAL(&mux);uint32_t v=lastInterval;portEXIT_CRITICAL(&mux);return v; }
uint32_t DropSensor::lastPulseWidthUs() const { portENTER_CRITICAL(&mux);uint32_t v=lastAcceptedWidthUs;portEXIT_CRITICAL(&mux);return v; }
uint32_t DropSensor::lastRawPulseWidthUs() const { portENTER_CRITICAL(&mux);uint32_t v=lastRawWidthUs;portEXIT_CRITICAL(&mux);return v; }
uint32_t DropSensor::rejectedCount() const { portENTER_CRITICAL(&mux);uint32_t v=rejectedPulses;portEXIT_CRITICAL(&mux);return v; }
uint32_t DropSensor::transitionCount() const { portENTER_CRITICAL(&mux);uint32_t v=transitions;portEXIT_CRITICAL(&mux);return v; }
uint8_t DropSensor::intervalCount() const { portENTER_CRITICAL(&mux);uint8_t v=intervalCountValue;portEXIT_CRITICAL(&mux);return v; }
bool DropSensor::calibrated() const { return isCalibrated; }
float DropSensor::medianIntervalMs() const {
  uint32_t snapshot[20];uint8_t available,head;
  portENTER_CRITICAL(&mux);available=intervalCountValue;head=intervalHead;for(uint8_t i=0;i<20;i++)snapshot[i]=intervals[i];portEXIT_CRITICAL(&mux);
  uint8_t n = available < 9 ? available : 9; if (!n) return 0;
  uint32_t a[9];
  for (uint8_t i=0;i<n;i++) a[i]=snapshot[(head+20-1-i)%20];
  for(uint8_t i=1;i<n;i++){uint32_t v=a[i];int j=i-1;while(j>=0&&a[j]>v){a[j+1]=a[j];j--;}a[j+1]=v;}
  // A missed optical pulse produces a 2x/3x/... interval. On the installed
  // chamber missed pulses can dominate a short window, so even the lower
  // quartile can alias the rate down by 2. Average the shortest third: the
  // 30 ms pulse-width gate and target-derived minimum gap have already removed
  // electrical chatter, while this estimator ignores any number of long gaps.
  // Keep the median while the window is still too small for a robust estimate.
  if(n<5)return n&1U?a[n/2U]:(a[n/2U-1U]+a[n/2U])/2.0f;
  uint8_t baseCount=max<uint8_t>(2,n/3U);
  uint32_t sum=0;for(uint8_t i=0;i<baseCount;i++)sum+=a[i];
  return (float)sum/baseCount;
}

