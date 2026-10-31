#include "sensor_manager.h"
#include "config.h"
#include "system_state.h"
#include "drop_sensor.h"
#include <Wire.h>
#include <DFRobot_BloodOxygen_S.h>
#include <HX711.h>
#include <Preferences.h>

namespace {
DFRobot_BloodOxygen_S_I2C max30102(&Wire, Config::MAX30102_ADDRESS);
HX711 scale;
Preferences scalePrefs;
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
// SEN0344 V2.0 has its own algorithm MCU and only publishes a new computed
// HR/SpO2 result every four seconds. Polling twice inside that period feeds a
// duplicate result into our filter and makes a single artefact look like two
// independent measurements. A small margin avoids reading on the update edge.
constexpr uint32_t VITALS_FRAME_MS=4100;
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

#ifdef DRIP_MONITOR_SIMULATION
enum class SimScenario : uint8_t { Normal, Slow, Blocked, FreeFlow, Spo2Low, NoFinger, SensorFault };
SimScenario simScenario=SimScenario::Normal;
uint32_t simNextDropMs,simLastNoiseMs;
float simWeightKg=1.000f;
uint32_t simLastWeightMs;
#endif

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

int16_t trackedBaseHr = 0;
uint8_t harmonicCount = 0;
uint32_t lastHarmonicSampleMs = 0;

void resetHarmonicTracking() {
  trackedBaseHr = 0;
  harmonicCount = 0;
  lastHarmonicSampleMs = 0;
}

int16_t filterHarmonicHeartRate(int16_t rawHr, int16_t rawSpo2) {
  if (rawHr < 30 || rawHr > 220 || rawSpo2 < 70) {
    return rawHr;
  }

  uint32_t nowMs = millis();
  if (lastHarmonicSampleMs && (nowMs - lastHarmonicSampleMs > 15000)) {
    resetHarmonicTracking();
  }
  lastHarmonicSampleMs = nowMs;

  // Khoi tao nhip co so ban dau
  if (trackedBaseHr == 0) {
    if (rawHr >= 108 && rawHr <= 145 && rawSpo2 >= 96) {
      trackedBaseHr = (int16_t)lroundf(rawHr / 1.5f);
      Serial.printf("[HR-FILTER] Khoi tao khu song hai 1.5x: doc=%d -> nhip co so=%d\n", rawHr, trackedBaseHr);
      return trackedBaseHr;
    }
    trackedBaseHr = rawHr;
    return rawHr;
  }

  // Dai nhip tim sinh ly nguoi nghi ngoi (45 - 100 bpm) tu cap nhat nhip co so
  if (rawHr >= 45 && rawHr <= 100) {
    trackedBaseHr = (int16_t)lroundf(0.80f * trackedBaseHr + 0.20f * rawHr);
    harmonicCount = 0;
    return rawHr;
  }

  // Khi nhip doc duoc > 100 bpm, kiem tra co phai bi nhay do dem song hai (dicrotic notch)
  float ratio = (float)rawHr / (float)trackedBaseHr;

  // Song hai 1.5x (ti le 3:2 tu dinh dicrotic notch, thuong gap dicrotic peak o 1.35x - 1.68x)
  if (ratio >= 1.35f && ratio <= 1.68f && rawSpo2 >= 95) {
    if (++harmonicCount <= 8) { // Cho phep toi da 8 khung (~32s) truoc khi cho theo nhip cao that
      int16_t corrected = (int16_t)lroundf(rawHr / 1.5f);
      Serial.printf("[HR-FILTER] Khu song hai 1.5x (dicrotic notch): doc=%d, base=%d -> nhip thuc=%d (lan=%u/8)\n",
                    rawHr, trackedBaseHr, corrected, harmonicCount);
      return corrected;
    }
  }
  // Song hai 2.0x (dem doi hoan toan, ti le 1.85x - 2.18x)
  else if (ratio >= 1.85f && ratio <= 2.18f && rawSpo2 >= 95) {
    if (++harmonicCount <= 8) {
      int16_t corrected = (int16_t)lroundf(rawHr / 2.0f);
      Serial.printf("[HR-FILTER] Khu dem doi 2.0x: doc=%d, base=%d -> nhip thuc=%d (lan=%u/8)\n",
                    rawHr, trackedBaseHr, corrected, harmonicCount);
      return corrected;
    }
  } else {
    harmonicCount = 0;
  }

  // Neu nhip tim cao keo dai tren 32 giay hoac khong thuoc ti le song hai, theo nhip thuc te
  trackedBaseHr = (int16_t)lroundf(0.85f * trackedBaseHr + 0.15f * rawHr);
  return rawHr;
}

void processVitalsFrame(int rawH,int o,uint32_t now){
  lastRawHeart=rawH;lastRawSpo2=o;
  int h = filterHarmonicHeartRate((int16_t)rawH, (int16_t)o);
  // Do not reject a physiologically dangerous value merely because it is
  // outside the normal band. Two mutually consistent extreme frames are a
  // fast-path alarm; an isolated extreme frame is still rejected as noise.
  if(h>=30&&h<=220&&o>=70&&o<=100){
    invalidVitalsFrames=0;
    stableHeart[stableVitalsHead]=h;stableOxygen[stableVitalsHead]=o;
    stableVitalsHead=(stableVitalsHead+1)%VITALS_SMOOTH_SAMPLES;
    if(stableVitalsCount<VITALS_SMOOTH_SAMPLES)stableVitalsCount++;
    const int16_t middleHeart=median(stableHeart,stableVitalsCount);
    const int16_t middleOxygen=median(stableOxygen,stableVitalsCount);
    int16_t deviations[VITALS_SMOOTH_SAMPLES];
    for(uint8_t i=0;i<stableVitalsCount;i++)deviations[i]=abs(stableHeart[i]-middleHeart);
    const int16_t mad=median(deviations,stableVitalsCount);
    const int16_t heartTolerance=min<int16_t>(20,max<int16_t>(8,3*mad));
    int32_t heartSum=0;int16_t oxygenInliers[VITALS_SMOOTH_SAMPLES];uint8_t inliers=0;
    for(uint8_t i=0;i<stableVitalsCount;i++){
      // HR and SpO2 belong to the same PPG solution. Accept them as a pair so
      // a plausible HR cannot validate a motion-corrupted oxygen value (or
      // vice versa). Median/MAD resists one isolated contact artefact.
      if(abs(stableHeart[i]-middleHeart)<=heartTolerance
          &&abs(stableOxygen[i]-middleOxygen)<=2){
        heartSum+=stableHeart[i];oxygenInliers[inliers++]=stableOxygen[i];
      }
    }
    const uint8_t newest=(stableVitalsHead+VITALS_SMOOTH_SAMPLES-1)%VITALS_SMOOTH_SAMPLES;
    const uint8_t previous=(stableVitalsHead+VITALS_SMOOTH_SAMPLES-2)%VITALS_SMOOTH_SAMPLES;
    const bool criticalOxygenPair=stableVitalsCount>=2
      &&stableOxygen[newest]<85&&stableOxygen[previous]<85
      &&abs(stableOxygen[newest]-stableOxygen[previous])<=2;
    const bool criticalLowHeartPair=stableVitalsCount>=2
      &&stableHeart[newest]<40&&stableHeart[previous]<40
      &&abs(stableHeart[newest]-stableHeart[previous])<=12;
    const bool criticalHighHeartPair=stableVitalsCount>=2
      &&stableHeart[newest]>160&&stableHeart[previous]>160
      &&abs(stableHeart[newest]-stableHeart[previous])<=12;
    const bool criticalHeartPair=criticalLowHeartPair||criticalHighHeartPair;
    const bool criticalPair=criticalOxygenPair||criticalHeartPair;
    const bool criticalCandidate=criticalPair||middleHeart<40||middleHeart>160||middleOxygen<85;
    // Hai kết quả độc lập, nhất quán đã đủ để bắt đầu. SEN0344 tự xử lý PPG
    // bên trong nên chờ ba kết quả chỉ tăng thêm khoảng 4 giây mà không cải
    // thiện đáng kể khả năng loại một nhiễu đơn (nhiễu đơn vẫn không đủ cặp).
    bool preliminary=criticalPair||(stableVitalsCount>=2&&inliers>=2);
    bool stable=stableVitalsCount>=4&&inliers>=4;
    if(preliminary){
      const int16_t robustHeart=inliers
        ?(int16_t)((heartSum+inliers/2)/inliers):middleHeart;
      const int16_t robustOxygen=inliers
        ?median(oxygenInliers,inliers):middleOxygen;
      int16_t frameHeart=criticalHeartPair
        ?(stableHeart[newest]+stableHeart[previous])/2
        :robustHeart;
      int16_t frameOxygen=criticalOxygenPair
        ?(stableOxygen[newest]+stableOxygen[previous])/2
        :robustOxygen;
      if(state.heartRate<=0||criticalCandidate)state.heartRate=frameHeart;
      else {
        // MAX30102 occasionally emits a single motion/contact artefact tens of
        // bpm away from the preceding value. Never copy that jump directly to
        // telemetry. The five-frame robust mean above supplies the direction;
        // this physiological slew limit prevents one bad frame becoming a
        // false chart spike while still following a sustained real change.
        int16_t step=(int16_t)lroundf(.45f*(frameHeart-state.heartRate));
        step=constrain(step,-5,5);
        state.heartRate+=step;
      }
      // SpO2 changes slowly in physiology but isolated optical artefacts can
      // jump abruptly. Use the paired-window median, not the newest raw frame.
      state.spo2=frameOxygen;state.lastVitalsGoodMs=now;
      Serial.printf("[HR] doc=%d nhip=%d raw_spo2=%d median_hr=%d median_spo2=%d mad=%d inliers=%u state=%s -> hr=%d spo2=%d\n",rawH,h,o,middleHeart,middleOxygen,mad,inliers,stable?"TRACKING":"PRELIM",state.heartRate,state.spo2);
    }
  }else{
    if(invalidVitalsFrames<255)invalidVitalsFrames++;
    if(invalidVitalsFrames>=3){stableVitalsCount=stableVitalsHead=0;resetHarmonicTracking();state.lastVitalsGoodMs=0;state.heartRate=state.spo2=0;}
  }
}
}

SensorManager sensors;

void SensorManager::resetVitals() {
  resetHarmonicTracking();
}

void SensorManager::begin() {
  resetHarmonicTracking();
#ifdef DRIP_MONITOR_SIMULATION
  maxReady=scaleReady=scaleTared=true;
  dropSensor.beginSimulation();
  state.vitalsSensorConnected=true;
  state.tareInProgress=false;
  state.tareJustCompleted=true;
  state.tareEventCount++;
  simLastWeightMs=millis();
  Serial.println("[SIM] Raw sensor simulation enabled; scenario=NORMAL");
  return;
#endif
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
  scalePrefs.begin("smart-iv-scale",false);
  if(scaleReady&&scalePrefs.getBool("tareValid",false)){
    scale.set_offset(scalePrefs.getLong("tareOffset",0));
    scaleTared=true;
    Serial.printf("[SCALE] restored tare offset=%ld\n",(long)scale.get_offset());
  }else if(scaleReady){
    startupTare=true;tareReadyAt=millis()+10000;state.tareInProgress=true;state.tareSecondsRemaining=10;
    Serial.println("[SCALE] no saved tare; remove load for first calibration");
  }
  dropSensor.begin();
  state.vitalsSensorConnected=maxReady;
}

bool SensorManager::tare() {
#ifdef DRIP_MONITOR_SIMULATION
  simWeightKg=1.000f;state.weightKg=simWeightKg;state.tareJustCompleted=true;state.tareEventCount++;return true;
#endif
  if(!scaleReady)return false;
  tareAccum=0;tareSamples=0;lastTareSample=0;tareReadyAt=millis();startupTare=false;
  state.tareInProgress=true;state.tareSecondsRemaining=0;return true;
}

void SensorManager::update() {
  uint32_t now=millis();
#ifdef DRIP_MONITOR_SIMULATION
  uint16_t dpm=state.targetDropsPerMinute?state.targetDropsPerMinute:20;
  if(simScenario==SimScenario::Slow)dpm=max<uint16_t>(1,dpm/2);
  else if(simScenario==SimScenario::Blocked)dpm=0;
  else if(simScenario==SimScenario::FreeFlow)dpm=min<uint16_t>(240,dpm*2);
  if(dpm&&(!simNextDropMs||(int32_t)(now-simNextDropMs)>=0)){
    int32_t jitter=(int32_t)(esp_random()%121)-60;
    uint32_t interval=max<int32_t>(220,60000/(int32_t)dpm+jitter);
    // Match the imported G26 reader's accepted 0.3..100 ms pulse window.
    uint32_t width=40000+(esp_random()%50000);
    dropSensor.injectPulse(width,now);
    simNextDropMs=now+interval;
  }
  // Conducted/RF glitches observed on the real installation: these must be rejected.
  if(now-simLastNoiseMs>=1379){simLastNoiseMs=now;dropSensor.injectPulse(450+(esp_random()%1900),now);}
  if(now-simLastWeightMs>=500){
    float hours=(now-simLastWeightMs)/3600000.0f;
    float flow=state.targetFlowMlH;
    if(simScenario==SimScenario::Blocked)flow=0;
    else if(simScenario==SimScenario::FreeFlow)flow*=2;
    simWeightKg=max(0.0f,simWeightKg-flow*hours/1000.0f);
    simLastWeightMs=now;
  }
#endif
  dropSensor.poll();
  state.dropSensorReady=dropSensor.calibrated();
  state.dropCount=dropSensor.count();state.dropIntervalMs=dropSensor.lastIntervalMs();state.lastDropMs=dropSensor.lastDropMs();
  if(state.dropCount!=lastLoggedDrop){lastLoggedDrop=state.dropCount;Serial.printf("[DROP] n=%lu interval_ms=%lu pulse_us=%lu\n",(unsigned long)state.dropCount,(unsigned long)state.dropIntervalMs,(unsigned long)dropSensor.lastPulseWidthUs());}
  float stable=dropSensor.medianIntervalMs();state.dropRateIntervalMs=stable>0?(uint32_t)lroundf(stable):0;uint32_t targetMs=state.targetDropsPerMinute?60000UL/state.targetDropsPerMinute:0;
  uint32_t flowTimeout=Config::DROP_FLOW_TIMEOUT_CYCLES*targetMs+Config::DROP_FLOW_TIMEOUT_MARGIN_MS;
  bool flowCurrent=state.lastDropMs&&(int32_t)(millis()-state.lastDropMs)>=0&&millis()-state.lastDropMs<flowTimeout;
  state.dropSignal=state.dropSensorReady&&flowCurrent;
  state.dropsPerMinute=flowCurrent&&stable>0?60000.0f/stable:0;
  if(state.monitoring)state.dropTrainingSamples=min<uint8_t>(20,dropSensor.intervalCount());
  else state.dropTrainingSamples=0;
  if(millis()-lastSample<Config::SENSOR_SAMPLE_MS)return;lastSample=millis();
  #ifndef DRIP_MONITOR_SIMULATION
  if(!maxReady&&millis()-lastMaxProbe>=2000){lastMaxProbe=millis();maxReady=addressPresent(Config::MAX30102_ADDRESS);if(maxReady){max30102.sensorStartCollect();lastMaxStart=millis();}}
  #endif
  if(maxReady&&now-lastVitalsPoll>=VITALS_FRAME_MS){
    lastVitalsPoll=now;
#ifdef DRIP_MONITOR_SIMULATION
    int h=78+(int)(esp_random()%5)-2,o=98;
    if(simScenario==SimScenario::Spo2Low)o=83+(esp_random()%2);
    if(simScenario==SimScenario::NoFinger){h=-1;o=-1;}
    if(simScenario==SimScenario::SensorFault){maxReady=false;h=-1;o=-1;}
    processVitalsFrame(h,o,now);
#else
    if(addressPresent(Config::MAX30102_ADDRESS)){
      max30102.getHeartbeatSPO2();int h=max30102._sHeartbeatSPO2.Heartbeat,o=max30102._sHeartbeatSPO2.SPO2;
      processVitalsFrame(h,o,now);
    }else maxReady=false;
#endif
  }
  state.vitalsSensorConnected=maxReady;
#ifndef DRIP_MONITOR_SIMULATION
  if(!scaleReady&&now-lastScaleProbe>=2000){lastScaleProbe=now;if(scale.wait_ready_timeout(10)){scaleReady=true;startupTare=true;tareReadyAt=max<uint32_t>(now+1500,10000);state.tareInProgress=true;}}
  if(state.tareInProgress){
    if((int32_t)(tareReadyAt-now)>0){state.tareSecondsRemaining=(uint8_t)((tareReadyAt-now+999)/1000);}
    else if(now-lastTareSample>=110&&scale.wait_ready_timeout(10)){lastTareSample=now;tareAccum+=(int32_t)scale.read();if(++tareSamples>=10){scale.set_offset((int32_t)(tareAccum/tareSamples));scalePrefs.putLong("tareOffset",scale.get_offset());scalePrefs.putBool("tareValid",true);scaleReady=scaleTared=true;state.tareInProgress=false;state.tareSecondsRemaining=0;state.tareJustCompleted=true;state.tareEventCount++;startupTare=false;Serial.printf("[SCALE] tare saved offset=%ld\n",(long)scale.get_offset());}}
  }else if(scaleTared&&scale.wait_ready_timeout(10)){
    // Match the reference firmware: (raw - tare offset) / calibrated factor.
    // The reference exposes only non-negative bag weight, so tiny negative
    // drift after tare must not become a false "empty bag" measurement.
    float w=scale.get_units(1);
    if(w>-10&&w<10&&weightCount<Config::FILTER_SAMPLES)weights[weightCount++]=w>0?w:0;
    scaleReady=true;
  }
  #else
  if(weightCount<Config::FILTER_SAMPLES){float noise=((int)(esp_random()%9)-4)/10000.0f;weights[weightCount++]=max(0.0f,simWeightKg+noise);}
  #endif
  sampleCount++;
  if(sampleCount<Config::FILTER_SAMPLES)return;
  state.heartSignal=state.spo2Signal=state.lastVitalsGoodMs&&millis()-state.lastVitalsGoodMs<=Config::VITALS_HOLD_MS;
  if(!state.heartSignal){state.heartRate=state.spo2=0;state.lastVitalsGoodMs=0;}
  if(weightCount)state.weightKg=average(weights,weightCount);
  state.loadCellSignal=scaleReady&&scaleTared;sampleCount=heartCount=oxygenCount=weightCount=0;
  if(millis()-lastDiagnostic>=2000){lastDiagnostic=millis();Serial.printf("[SENS] HR_I2C=%s raw_hr=%d raw_spo2=%d valid=%s DROP_GPIO=%d calibrated=%s drops=%lu interval=%lu accepted_us=%lu raw_us=%lu rejected=%lu edges=%lu HX711=%s\n",maxReady?"OK":"NO",lastRawHeart,lastRawSpo2,state.heartSignal?"YES":"NO",digitalRead(Config::DROP_PIN),dropSensor.calibrated()?"YES":"NO",(unsigned long)state.dropCount,(unsigned long)state.dropIntervalMs,(unsigned long)dropSensor.lastPulseWidthUs(),(unsigned long)dropSensor.lastRawPulseWidthUs(),(unsigned long)dropSensor.rejectedCount(),(unsigned long)dropSensor.transitionCount(),state.loadCellSignal?"OK":"NO");}
}

bool SensorManager::setSimulationScenario(const char *name){
#ifdef DRIP_MONITOR_SIMULATION
  if(!name)return false;
  String s(name);s.trim();s.toUpperCase();
  if(s=="NORMAL")simScenario=SimScenario::Normal;
  else if(s=="SLOW")simScenario=SimScenario::Slow;
  else if(s=="BLOCKED")simScenario=SimScenario::Blocked;
  else if(s=="FREEFLOW")simScenario=SimScenario::FreeFlow;
  else if(s=="SPO2_LOW")simScenario=SimScenario::Spo2Low;
  else if(s=="NO_FINGER")simScenario=SimScenario::NoFinger;
  else if(s=="SENSOR_FAULT")simScenario=SimScenario::SensorFault;
  else return false;
  if(simScenario!=SimScenario::SensorFault)maxReady=true;
  if(simScenario==SimScenario::Normal){stableVitalsCount=stableVitalsHead=invalidVitalsFrames=0;state.lastVitalsGoodMs=0;}
  Serial.printf("[SIM] scenario=%s\n",s.c_str());
  return true;
#else
  (void)name;return false;
#endif
}

const char *SensorManager::simulationScenario() const{
#ifdef DRIP_MONITOR_SIMULATION
  static const char *names[]={"NORMAL","SLOW","BLOCKED","FREEFLOW","SPO2_LOW","NO_FINGER","SENSOR_FAULT"};
  return names[(uint8_t)simScenario];
#else
  return "DISABLED";
#endif
}

