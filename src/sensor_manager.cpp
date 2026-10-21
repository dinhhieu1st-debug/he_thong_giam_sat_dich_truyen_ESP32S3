#include "sensor_manager.h"
#include "config.h"
#include "system_state.h"
#include "drop_sensor.h"
#include <Wire.h>
#include <DFRobot_BloodOxygen_S.h>
#include <HX711.h>

namespace {
DFRobot_BloodOxygen_S_I2C max30102(&Wire, Config::MAX30102_ADDRESS);
HX711 scale;
bool maxReady=false, scaleReady=false, scaleTared=false;
uint32_t lastSample;
int16_t hr[Config::FILTER_SAMPLES], oxygen[Config::FILTER_SAMPLES];
float weights[Config::FILTER_SAMPLES];
uint8_t sampleCount;
uint8_t heartCount, oxygenCount, weightCount;
// Adapt the proven XG26 five-result pulse filter to the DFRobot module's
// already-calculated frames. The optical/FIFO algorithm itself is deliberately
// not copied because this module exposes results rather than raw RED/IR FIFO.
constexpr uint8_t VITALS_SMOOTH_SAMPLES=5;
constexpr uint32_t VITALS_FRAME_MS=4000;
int16_t stableHeart[VITALS_SMOOTH_SAMPLES],stableOxygen[VITALS_SMOOTH_SAMPLES];
uint8_t stableVitalsCount,stableVitalsHead;
uint8_t invalidVitalsFrames;
uint32_t lastVitalsPoll;
uint32_t lastMaxProbe;
uint32_t lastMaxStart;
uint32_t lastScaleProbe;
uint32_t lastDiagnostic;
uint32_t lastLoggedDrop;
int lastRawHeart, lastRawSpo2;
int64_t tareAccum;
uint8_t tareSamples;
uint32_t tareReadyAt, lastTareSample;
bool startupTare;

bool addressPresent(uint8_t address){ Wire.beginTransmission(address); return Wire.endTransmission()==0; }
template<typename T> T average(const T *v,uint8_t n){T sum=0;for(uint8_t i=0;i<n;i++)sum+=v[i];return n?sum/n:0;}
template<size_t N> int16_t median(const int16_t (&v)[N],uint8_t n){
  int16_t a[N];
  if(!n)return 0;
  if(n>N)n=N;
  for(uint8_t i=0;i<n;i++)a[i]=v[i];
  for(uint8_t i=1;i<n;i++){
    int16_t x=a[i];int8_t j=(int8_t)i-1;
    while(j>=0&&a[(uint8_t)j]>x){a[(uint8_t)(j+1)]=a[(uint8_t)j];j--;}
    a[(uint8_t)(j+1)]=x;
  }
  return n&1?a[n/2]:(int16_t)(((int32_t)a[n/2-1]+a[n/2])/2);
}
}

SensorManager sensors;

void SensorManager::begin() {
  // DFRobot_BloodOxygen_S_I2C::begin() only calls Wire.begin() and pings 0x57;
  // it does not configure the sensor. Avoid that second bus initialization:
  // the shared Wire instance is already configured and the ACK is sufficient.
  maxReady=addressPresent(Config::MAX30102_ADDRESS);
  if(maxReady){max30102.sensorStartCollect();lastMaxStart=millis();}
  // doReset=false is essential: HX711::reset() performs an unbounded read().
  // With no module attached that would freeze setup forever.
  scale.begin(Config::HX711_DOUT_PIN,Config::HX711_SCK_PIN,false,false);
  scale.set_scale(Config::HX711_SCALE);
  scaleReady=scale.wait_ready_timeout(20);
  if(scaleReady){startupTare=true;tareReadyAt=millis()+10000;state.tareInProgress=true;state.tareSecondsRemaining=10;}
  dropSensor.begin();
  state.vitalsSensorConnected=maxReady;
}

bool SensorManager::tare() {
  if(!scaleReady)return false;
  tareAccum=0;tareSamples=0;lastTareSample=0;tareReadyAt=millis();startupTare=false;
  state.tareInProgress=true;state.tareSecondsRemaining=0;return true;
}

void SensorManager::update() {
  uint32_t now=millis();
  dropSensor.poll();
  state.dropSensorReady=dropSensor.calibrated();
  state.dropCount=dropSensor.count();state.dropIntervalMs=dropSensor.lastIntervalMs();state.lastDropMs=dropSensor.lastDropMs();
  if(state.dropCount!=lastLoggedDrop){lastLoggedDrop=state.dropCount;Serial.printf("[DROP] n=%lu interval_ms=%lu pulse_us=%lu\n",(unsigned long)state.dropCount,(unsigned long)state.dropIntervalMs,(unsigned long)dropSensor.lastPulseWidthUs());}
  float stable=dropSensor.medianIntervalMs();state.dropRateIntervalMs=stable>0?(uint32_t)lroundf(stable):0;uint32_t targetMs=state.targetDropsPerMinute?60000UL/state.targetDropsPerMinute:0;
  uint32_t flowTimeout=max<uint32_t>(Config::DROP_FLOW_TIMEOUT_MIN_MS,max<uint32_t>(2*targetMs+200,state.dropRateIntervalMs*3));
  bool flowCurrent=state.lastDropMs&&(int32_t)(millis()-state.lastDropMs)>=0&&millis()-state.lastDropMs<flowTimeout;
  state.dropSignal=state.dropSensorReady&&flowCurrent;
  state.dropsPerMinute=flowCurrent&&stable>0?60000.0f/stable:0;
  if(state.monitoring)state.dropTrainingSamples=min<uint8_t>(20,dropSensor.intervalCount());
  else state.dropTrainingSamples=0;
  if(millis()-lastSample<Config::SENSOR_SAMPLE_MS)return;lastSample=millis();
  if(!maxReady&&millis()-lastMaxProbe>=2000){lastMaxProbe=millis();maxReady=addressPresent(Config::MAX30102_ADDRESS);if(maxReady){max30102.sensorStartCollect();lastMaxStart=millis();}}
  if(maxReady&&now-lastVitalsPoll>=VITALS_FRAME_MS){
    lastVitalsPoll=now;
    if(addressPresent(Config::MAX30102_ADDRESS)){
      max30102.getHeartbeatSPO2();int h=max30102._sHeartbeatSPO2.Heartbeat,o=max30102._sHeartbeatSPO2.SPO2;
      lastRawHeart=h;lastRawSpo2=o;
      // Match the trusted XG26 output acceptance range. Unlike the XG26 code,
      // never manufacture a default SpO2 value while its filter converges.
      if(h>=45&&h<=180&&o>=80&&o<=100){
        invalidVitalsFrames=0;
        stableHeart[stableVitalsHead]=h;stableOxygen[stableVitalsHead]=o;
        stableVitalsHead=(stableVitalsHead+1)%VITALS_SMOOTH_SAMPLES;
        if(stableVitalsCount<VITALS_SMOOTH_SAMPLES)stableVitalsCount++;
        int16_t middle=median(stableHeart,stableVitalsCount);
        int32_t sum=0;int16_t low=32767,high=0;uint8_t inliers=0;
        for(uint8_t i=0;i<stableVitalsCount;i++)if(abs(stableHeart[i]-middle)<=18){sum+=stableHeart[i];low=min(low,stableHeart[i]);high=max(high,stableHeart[i]);inliers++;}
        bool preliminary=stableVitalsCount>=2&&inliers>=2&&(high-low)<=22;
        bool stable=stableVitalsCount>=4&&inliers>=3&&(high-low)<=25;
        if(preliminary){
          int16_t frameHeart=(int16_t)((sum+inliers/2)/inliers);
          if(state.heartRate<=0||abs(frameHeart-state.heartRate)>20)state.heartRate=frameHeart;
          else {int16_t step=(int16_t)lroundf(.35f*(frameHeart-state.heartRate));step=constrain(step,-4,4);state.heartRate+=step;}
          state.spo2=o;
          state.lastVitalsGoodMs=now;
          Serial.printf("[HR] real_frame hr=%d spo2=%d median5=%d inliers=%u spread=%d state=%s -> hr=%d spo2=%d\n",h,o,middle,inliers,high-low,stable?"TRACKING":"PRELIM",state.heartRate,state.spo2);
        }else Serial.printf("[HR] acquiring XG26 filter %u/%u: hr=%d spo2=%d median=%d inliers=%u spread=%d\n",stableVitalsCount,VITALS_SMOOTH_SAMPLES,h,o,middle,inliers,high-low);
      }else{
        if(invalidVitalsFrames<255)invalidVitalsFrames++;
        Serial.printf("[HR] no valid frame %u/2: raw_hr=%d raw_spo2=%d\n",invalidVitalsFrames,h,o);
        if(invalidVitalsFrames>=2){stableVitalsCount=stableVitalsHead=0;state.lastVitalsGoodMs=0;state.heartRate=state.spo2=0;}
      }
    }else maxReady=false;
  }
  state.vitalsSensorConnected=maxReady;
  if(!scaleReady&&now-lastScaleProbe>=2000){lastScaleProbe=now;if(scale.wait_ready_timeout(10)){scaleReady=true;startupTare=true;tareReadyAt=max<uint32_t>(now+1500,10000);state.tareInProgress=true;}}
  if(state.tareInProgress){
    if((int32_t)(tareReadyAt-now)>0){state.tareSecondsRemaining=(uint8_t)((tareReadyAt-now+999)/1000);}
    else if(now-lastTareSample>=110&&scale.wait_ready_timeout(10)){lastTareSample=now;tareAccum+=(int32_t)scale.read();if(++tareSamples>=10){scale.set_offset((int32_t)(tareAccum/tareSamples));scaleReady=scaleTared=true;state.tareInProgress=false;state.tareSecondsRemaining=0;state.tareJustCompleted=true;state.tareEventCount++;startupTare=false;}}
  }else if(scaleTared&&scale.wait_ready_timeout(10)){
    // Match the reference firmware: (raw - tare offset) / calibrated factor.
    // The reference exposes only non-negative bag weight, so tiny negative
    // drift after tare must not become a false "empty bag" measurement.
    float w=scale.get_units(1);
    if(w>-10&&w<10&&weightCount<Config::FILTER_SAMPLES)weights[weightCount++]=w>0?w:0;
    scaleReady=true;
  }
  sampleCount++;
  if(sampleCount<Config::FILTER_SAMPLES)return;
  state.heartSignal=state.spo2Signal=state.lastVitalsGoodMs&&millis()-state.lastVitalsGoodMs<=Config::VITALS_HOLD_MS;
  if(!state.heartSignal){state.heartRate=state.spo2=0;state.lastVitalsGoodMs=0;}
  if(weightCount)state.weightKg=average(weights,weightCount);
  state.loadCellSignal=scaleReady&&scaleTared;sampleCount=heartCount=oxygenCount=weightCount=0;
  if(millis()-lastDiagnostic>=2000){lastDiagnostic=millis();Serial.printf("[SENS] HR_I2C=%s raw_hr=%d raw_spo2=%d valid=%s DROP_GPIO=%d calibrated=%s drops=%lu interval=%lu accepted_us=%lu raw_us=%lu rejected=%lu edges=%lu HX711=%s\n",maxReady?"OK":"NO",lastRawHeart,lastRawSpo2,state.heartSignal?"YES":"NO",digitalRead(Config::DROP_PIN),dropSensor.calibrated()?"YES":"NO",(unsigned long)state.dropCount,(unsigned long)state.dropIntervalMs,(unsigned long)dropSensor.lastPulseWidthUs(),(unsigned long)dropSensor.lastRawPulseWidthUs(),(unsigned long)dropSensor.rejectedCount(),(unsigned long)dropSensor.transitionCount(),state.loadCellSignal?"OK":"NO");}
}

