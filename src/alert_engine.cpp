#include "alert_engine.h"
#include "config.h"
#include "system_state.h"
#include "drop_sensor.h"
#include "vitals_ai_port.h"

namespace {
// Tốc độ giọt chỉ được đánh giá khi có giọt mới; giữ hai khoảng bất thường để
// không làm chậm cảnh báo ở tốc độ truyền thấp. Sinh hiệu cập nhật khoảng
// 500 ms/lần nên dùng bốn mẫu riêng, tương đương khoảng hai giây, nhằm loại
// cảnh báo chớp tắt một giây. Ngưỡng nguy hiểm tuyệt đối vẫn được fuse() xử lý
// trực tiếp và không bị trì hoãn bởi bộ lọc này.
constexpr uint8_t ABNORMAL_REQUIRED=2, RECOVERY_REQUIRED=3;
constexpr uint8_t VITALS_CHANGE_REQUIRED=4, FORECAST_WINDOW=20;
vitals_ai_result_t ai{};
uint32_t lastDropSeen, lastBuzzerToggle;
uint32_t selfTestStarted;
uint8_t abnormalStreak, recoveryStreak, pendingPhysical=1, previousBaselineSamples, previousTestMode;
uint8_t vitalsCandidateLevel=1,vitalsCandidateStreak;
bool buzzerOn;
float rateHistory[FORECAST_WINDOW]; uint32_t timeHistory[FORECAST_WINDOW];
uint8_t forecastCount, forecastHead;

void outputsOff(){digitalWrite(Config::LED_GREEN_PIN,LOW);digitalWrite(Config::LED_YELLOW_PIN,LOW);digitalWrite(Config::LED_RED_PIN,LOW);digitalWrite(Config::BUZZER_PIN,LOW);buzzerOn=false;}
void setBuzzer(bool on){
  if(buzzerOn==on)return;
  digitalWrite(Config::BUZZER_PIN,on?HIGH:LOW);
  buzzerOn=on;
}
uint8_t intervalLevel(uint32_t target,uint32_t actual){if(!target||!actual)return 1;float ratio=fabsf((float)actual-(float)target)/(float)target;return ratio>Config::DROP_CRITICAL_RATIO?3:(ratio>Config::DROP_WARNING_RATIO?2:1);}
uint8_t absoluteVitalsLevel(int16_t heartRate,int16_t spo2){
  if(heartRate<40||heartRate>150||spo2<85)return 3;
  if(heartRate<50||heartRate>120||spo2<94)return 2;
  return 1;
}
uint8_t stableVitalsLevel(uint8_t candidate){
  candidate=constrain(candidate,1,3);
  if(candidate==state.vitalsLevel){vitalsCandidateLevel=candidate;vitalsCandidateStreak=0;return state.vitalsLevel;}
  if(candidate!=vitalsCandidateLevel){vitalsCandidateLevel=candidate;vitalsCandidateStreak=1;}
  else if(vitalsCandidateStreak<255)vitalsCandidateStreak++;
  // Yêu cầu tối thiểu bốn kết quả liên tiếp cho thay đổi do mô hình/sinh hiệu
  // thông thường. Ngưỡng tuyệt đối nguy hiểm vẫn được fuse() kiểm tra trực tiếp
  // bằng hardVitals, nên việc tăng bộ lọc không che mất tình trạng khẩn cấp.
  const uint8_t required=VITALS_CHANGE_REQUIRED;
  if(vitalsCandidateStreak>=required){state.vitalsLevel=candidate;vitalsCandidateStreak=0;}
  return state.vitalsLevel;
}
void refreshDropLevel(){state.serverDripLevel=max(state.physicalDripLevel,state.aiDripLevel);}
void updatePhysical(uint32_t target,uint32_t actual){uint8_t next=intervalLevel(target,actual);if(next==1){abnormalStreak=0;pendingPhysical=1;if(state.physicalDripLevel==1){recoveryStreak=0;return;}if(++recoveryStreak<RECOVERY_REQUIRED)return;recoveryStreak=0;}else{recoveryStreak=0;if(state.physicalDripLevel==1){abnormalStreak++;if(next>pendingPhysical)pendingPhysical=next;if(abnormalStreak<ABNORMAL_REQUIRED)return;next=pendingPhysical;}abnormalStreak=0;pendingPhysical=1;}state.physicalDripLevel=next;refreshDropLevel();}
void resetForecast(){forecastCount=forecastHead=0;state.dropsForecast16s=state.dropsTrendDpmPerMin=0;state.dropsForecastTrusted=false;}
void updateForecast(uint32_t now,uint32_t interval){if(!interval)return;rateHistory[forecastHead]=60000.0f/interval;timeHistory[forecastHead]=now;forecastHead=(forecastHead+1)%FORECAST_WINDOW;if(forecastCount<FORECAST_WINDOW)forecastCount++;if(forecastCount<FORECAST_WINDOW){state.dropsForecastTrusted=false;return;}uint8_t oldest=forecastHead;uint32_t origin=timeHistory[oldest];float sx=0,sy=0,sxx=0,sxy=0;for(uint8_t i=0;i<FORECAST_WINDOW;i++){uint8_t k=(oldest+i)%FORECAST_WINDOW;float x=(timeHistory[k]-origin)/1000.0f,y=rateHistory[k];sx+=x;sy+=y;sxx+=x*x;sxy+=x*y;}float n=FORECAST_WINDOW,den=n*sxx-sx*sx,slope=fabsf(den)>0.001f?(n*sxy-sx*sy)/den:0;slope=constrain(slope,-2.0f,2.0f);float latest=rateHistory[(forecastHead+FORECAST_WINDOW-1)%FORECAST_WINDOW];state.dropsTrendDpmPerMin=slope*60;state.dropsForecast16s=constrain(latest+slope*16,0.0f,240.0f);state.dropsForecastTrusted=state.physicalDripLevel==1;}
void fuse(){
  bool hardVitals=state.heartSignal&&(state.heartRate<40||state.heartRate>160||state.spo2<85);
  bool critical=(state.alarmCauseMask&(CAUSE_LINE_BLOCKED|CAUSE_VITALS_DISCONNECTED|CAUSE_FINGER_ABSENT))||hardVitals||state.vitalsLevel==3||state.serverDripLevel==3;
  bool warning=state.alarmCauseMask!=CAUSE_NONE||state.vitalsLevel>1||state.serverDripLevel>1;
  state.finalLevel=critical?3:(warning?2:1);
}
}

AlertEngine alertEngine;
void AlertEngine::begin(){vitals_ai_init();selfTestStarted=millis();pinMode(Config::LED_GREEN_PIN,OUTPUT);pinMode(Config::LED_YELLOW_PIN,OUTPUT);pinMode(Config::LED_RED_PIN,OUTPUT);pinMode(Config::BUZZER_PIN,OUTPUT);outputsOff();}
void AlertEngine::resetTraining(){vitals_ai_reset();ai={};ai.level=1;previousBaselineSamples=0;vitalsCandidateLevel=1;vitalsCandidateStreak=0;uint32_t target=state.targetDropsPerMinute?60000UL/state.targetDropsPerMinute:0;dropSensor.setMinGapMs(target/3);dropSensor.reset();resetForecast();lastDropSeen=0;state.dropTrainingSamples=state.vitalsTrainingSamples=0;state.alertsArmed=state.lineBlocked=false;state.finalLevel=state.vitalsLevel=state.physicalDripLevel=state.aiDripLevel=state.serverDripLevel=1;abnormalStreak=recoveryStreak=0;pendingPhysical=1;state.monitoringStartMs=millis();outputsOff();}
void AlertEngine::recalibrateBaseline(){vitals_ai_begin_baseline_recalibration();}

void AlertEngine::update(){
  uint32_t now=millis(),target=state.targetDropsPerMinute?60000UL/state.targetDropsPerMinute:0;
  if(state.vitalsTestMode!=previousTestMode){if(previousTestMode==0&&state.vitalsTestMode!=0)vitals_ai_begin_test();else if(previousTestMode!=0&&state.vitalsTestMode==0)vitals_ai_end_test(&ai);previousTestMode=state.vitalsTestMode;}
  refreshDropLevel();
  static uint32_t lastVitalsFed;
  if(state.monitoring&&state.heartSignal&&state.lastVitalsGoodMs!=lastVitalsFed){lastVitalsFed=state.lastVitalsGoodMs;int16_t h=state.heartRate,o=state.spo2;if(ai.baseline_samples>=20){if(state.vitalsTestMode==2){h=45;o=93;}else if(state.vitalsTestMode==3){h=35;o=82;}}state.aiHeartRate=h;state.aiSpo2=o;vitals_ai_step(h,o,true,&ai);state.vitalsTrainingSamples=ai.history_samples;state.vitalsLevel=stableVitalsLevel(max<uint8_t>(ai.level,absoluteVitalsLevel(h,o)));state.hrBaseline=ai.hr_baseline;state.spo2Baseline=ai.spo2_baseline;state.hrForecast16s=ai.hr_forecast_16s;state.spo2Forecast16s=ai.spo2_forecast_16s;state.anomalyScoreX100=ai.anomaly_score_x100;state.baselineSamples=ai.baseline_samples;state.tsReady=ai.history_ready;state.tsAnomaly=ai.ai_anomaly;state.hrForecastTrusted=ai.history_ready&&!ai.ai_anomaly;state.heartRateAbnormal=state.vitalsLevel>1&&(h<50||h>120);state.spo2Low=state.vitalsLevel>1&&o<94;if(previousBaselineSamples<20&&ai.baseline_samples>=20){state.baselineEventCount++;state.baselineJustCompleted=true;}previousBaselineSamples=ai.baseline_samples;if(vitals_ai_take_baseline_recalibration_completed()){state.baselineEventCount++;state.baselineJustCompleted=true;}}
  static uint32_t lastAiLogMs;
  if(state.monitoring&&state.heartSignal&&state.lastVitalsGoodMs==lastVitalsFed&&lastVitalsFed!=lastAiLogMs){
    lastAiLogMs=lastVitalsFed;
    const bool baselineEligible=state.aiHeartRate>=51&&state.aiHeartRate<=100&&state.aiSpo2>=95;
    Serial.printf("[AI] HR=%d SpO2=%d history=%u/20 baseline=%u/20 baseline_eligible=%s level=%u\n",
      state.aiHeartRate,state.aiSpo2,state.vitalsTrainingSamples,state.baselineSamples,
      baselineEligible?"YES":"NO",state.vitalsLevel);
  }
  state.baselineRecalibrating=vitals_ai_baseline_recalibrating();
  if(state.monitoring&&state.dropCount!=lastDropSeen&&state.dropCount>=2&&state.dropRateIntervalMs){lastDropSeen=state.dropCount;state.dropTrainingSamples=min<uint8_t>(20,state.dropCount-1);updatePhysical(target,state.dropRateIntervalMs);updateForecast(now,state.dropRateIntervalMs);}
  uint32_t elapsed=state.monitoring&&state.monitoringStartMs?now-state.monitoringStartMs:0;
  uint32_t reference=state.lastDropMs?state.lastDropMs:state.monitoringStartMs;uint32_t baseInterval=state.dropRateIntervalMs?state.dropRateIntervalMs:target;uint32_t dropTimeout=max<uint32_t>(Config::DROP_FLOW_TIMEOUT_MIN_MS,baseInterval*4+500);bool timedOut=state.monitoring&&target&&reference&&(int32_t)(now-reference)>=0&&now-reference>=dropTimeout;
  // The scale remains available for display and volume estimation, but an
  // empty/light bag is not an alarm source. Flow safety is decided by drops.
  state.bagEmpty=false;
  state.scaleFault=state.monitoring&&elapsed>=Config::TRAINING_TIMEOUT_MS&&!state.tareInProgress&&!state.loadCellSignal;
  state.dropSensorFault=millis()-selfTestStarted>=Config::SELF_TEST_MS&&!state.dropSensorReady;
  state.fingerAbsent=state.monitoring&&elapsed>=Config::VITALS_MISSING_ALARM_MS&&state.vitalsSensorConnected&&!state.heartSignal;
  state.lineBlocked=timedOut;
  if(state.lineBlocked){state.physicalDripLevel=3;abnormalStreak=recoveryStreak=0;pendingPhysical=1;refreshDropLevel();}
  if(timedOut||elapsed>=Config::TRAINING_TIMEOUT_MS)state.alertsArmed=true;
  state.alarmCauseMask=CAUSE_NONE;
  if(state.lineBlocked)state.alarmCauseMask|=CAUSE_LINE_BLOCKED;
  if(state.scaleFault)state.alarmCauseMask|=CAUSE_SCALE_FAULT;
  if(state.dropSensorFault)state.alarmCauseMask|=CAUSE_DROP_SENSOR_FAULT;
  if(state.monitoring&&elapsed>=Config::VITALS_MISSING_ALARM_MS&&!state.vitalsSensorConnected)state.alarmCauseMask|=CAUSE_VITALS_DISCONNECTED;
  else if(state.fingerAbsent)state.alarmCauseMask|=CAUSE_FINGER_ABSENT;
  bool hardVitals=state.heartSignal&&absoluteVitalsLevel(state.heartRate,state.spo2)==3;
  if(hardVitals||state.vitalsLevel>1)state.alarmCauseMask|=CAUSE_VITALS_ABNORMAL;
  if(state.serverDripLevel>1)state.alarmCauseMask|=CAUSE_DROP_RATE;
  state.dripAnomaly=state.serverDripLevel>1;state.vitalsAnomaly=state.vitalsLevel>1;state.lineBranch=state.lineBlocked||state.dripAnomaly;state.patientBranch=!state.heartSignal||!state.spo2Signal||state.vitalsAnomaly||hardVitals||state.spo2Low||state.heartRateAbnormal;
  if(!state.monitoring){state.alertsArmed=false;state.alarmCauseMask=CAUSE_NONE;state.finalLevel=1;state.lineBranch=state.patientBranch=state.dripAnomaly=state.vitalsAnomaly=false;if(now-selfTestStarted<Config::SELF_TEST_MS){state.operatingMode=OperatingMode::SELF_TEST;uint8_t phase=(now-selfTestStarted)/1000;digitalWrite(Config::LED_GREEN_PIN,phase==0);digitalWrite(Config::LED_YELLOW_PIN,phase==1);digitalWrite(Config::LED_RED_PIN,phase>=2);setBuzzer(false);}else{state.operatingMode=OperatingMode::STANDBY;outputsOff();}return;}if(!state.alertsArmed&&(state.dropTrainingSamples>=20||state.vitalsLevel>1))state.alertsArmed=true;if(!state.alertsArmed){state.operatingMode=OperatingMode::TRAINING;state.finalLevel=1;outputsOff();return;}fuse();
  if(state.finalLevel==3)state.operatingMode=OperatingMode::CRITICAL;else if(state.finalLevel==2&&(state.scaleFault||state.dropSensorFault))state.operatingMode=OperatingMode::SENSOR_FAULT;else if(state.finalLevel==2)state.operatingMode=OperatingMode::WARNING;else state.operatingMode=OperatingMode::MONITORING;
  if(state.finalLevel==1){digitalWrite(Config::LED_GREEN_PIN,HIGH);digitalWrite(Config::LED_YELLOW_PIN,LOW);digitalWrite(Config::LED_RED_PIN,LOW);setBuzzer(false);return;}
  digitalWrite(Config::LED_GREEN_PIN,LOW);
  digitalWrite(Config::LED_YELLOW_PIN,state.finalLevel==2?HIGH:LOW);
  uint32_t phase=state.finalLevel==2?(buzzerOn?500:3000):250;
  if(now-lastBuzzerToggle>=phase){lastBuzzerToggle=now;setBuzzer(!buzzerOn);}
  digitalWrite(Config::LED_RED_PIN,state.finalLevel==3&&buzzerOn?HIGH:LOW);
}
