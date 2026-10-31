#include "communication_service.h"
#include "config.h"
#include "system_state.h"
#include "control_commands.h"
#include <WiFi.h>
#include <Preferences.h>

namespace {WiFiClient client;Preferences prefs;String deviceId,rx;uint32_t lastWifi,lastServer,lastPublish;uint8_t lastPublishedAlert=255;int valueOf(const String&s){int k=s.indexOf("\"value\"");return k<0?0:s.substring(s.indexOf(':',k)+1).toInt();}}
CommunicationService communication;

void CommunicationService::begin(){prefs.begin("smart-iv",false);state.monitoring=false;state.targetDropsPerMinute=prefs.getUShort("targetDpm",20);state.targetFlowMlH=prefs.getUShort("targetFlow",100);prefs.putBool("monitoring",false);WiFi.mode(WIFI_STA);WiFi.setSleep(false);WiFi.setAutoReconnect(true);WiFi.begin(WIFI_SSID,WIFI_PASSWORD);deviceId="ESP32S3-"+WiFi.macAddress();deviceId.replace(":","");}
bool CommunicationService::connected()const{return client.connected();}
void CommunicationService::connect(){uint32_t now=millis();state.wifiConnected=WiFi.status()==WL_CONNECTED;if(!state.wifiConnected){client.stop();state.serverConnected=false;if(now-lastWifi>=Config::WIFI_RETRY_MS){lastWifi=now;WiFi.disconnect();WiFi.begin(WIFI_SSID,WIFI_PASSWORD);}return;}if(!client.connected()&&now-lastServer>=Config::SERVER_RETRY_MS){lastServer=now;client.stop();if(client.connect(MONITORING_SERVER_HOST,MONITORING_SERVER_PORT,2000))client.setNoDelay(true);}state.serverConnected=client.connected();}
void CommunicationService::command(const String&s){if(s.indexOf("set_target_drops_per_min")>=0){int v=valueOf(s);if(v>=1&&v<=240){controlCommands.enqueue(ControlCommandType::SetTargetDrops,v);prefs.putUShort("targetDpm",v);}}else if(s.indexOf("set_target_flow_ml_h")>=0){int v=valueOf(s);if(v>0&&v<=5000){controlCommands.enqueue(ControlCommandType::SetTargetFlow,v);prefs.putUShort("targetFlow",v);}}else if(s.indexOf("set_monitoring")>=0){controlCommands.enqueue(ControlCommandType::SetMonitoring,valueOf(s)!=0);prefs.putBool("monitoring",false);}else if(s.indexOf("set_ai_drip_level")>=0){int v=valueOf(s);if(v>=1&&v<=3)controlCommands.enqueue(ControlCommandType::SetAiDripLevel,v);}else if(s.indexOf("reset_tare")>=0)controlCommands.enqueue(ControlCommandType::ResetTare);else if(s.indexOf("recalibrate_hr_baseline")>=0)controlCommands.enqueue(ControlCommandType::RecalibrateBaseline);else if(s.indexOf("set_vitals_test_mode")>=0){int v=valueOf(s);if(v==0||v==2||v==3)controlCommands.enqueue(ControlCommandType::SetVitalsTestMode,v);}}
void CommunicationService::update(){connect();while(client.connected()&&client.available()){char c=client.read();if(c=='\n'){command(rx);rx="";}else if(c!='\r'&&rx.length()<1024)rx+=c;}uint32_t now=millis();bool alertChanged=state.finalLevel!=lastPublishedAlert;if(client.connected()&&(alertChanged||now-lastPublish>=Config::TELEMETRY_MS)){lastPublish=now;publish();if(client.connected())lastPublishedAlert=state.finalLevel;}}
void CommunicationService::publish(){int dpm=lroundf(state.dropsPerMinute),weight=state.loadCellSignal?lroundf(state.weightKg*1000):-1,ratio=state.targetDropsPerMinute?dpm*100/state.targetDropsPerMinute:0,remain=weight>=0?weight:-1;const bool presentedSignal=state.vitalsTestActive()||(state.heartSignal&&state.spo2Signal);const int16_t presentedHeartRate=state.displayedHeartRate(),presentedSpo2=state.displayedSpo2();float actualFlowMlH=(dpm>0&&state.targetDropsPerMinute>0)?state.targetFlowMlH*(float)dpm/state.targetDropsPerMinute:0;int minutes=remain>=0&&actualFlowMlH>0?lroundf(remain*60.0f/actualFlowMlH):-1;String j;j.reserve(2700);j="{\"bedId\":\"" BED_ID "\",\"room\":\"" ROOM_ID "\",\"deviceId\":\""+deviceId+"\"";j+=",\"heart_rate\":"+String(presentedHeartRate)+",\"spo2\":"+String(presentedSpo2)+",\"raw_heart_rate\":"+String(state.heartRate)+",\"raw_spo2\":"+String(state.spo2)+",\"drop_rate\":"+String(ratio)+",\"drops_per_min\":"+String(dpm)+",\"weight_g\":"+String(weight);j+=",\"target_flow_ml_h\":"+String(state.targetFlowMlH)+",\"target_drops_per_min\":"+String(state.targetDropsPerMinute)+",\"hr_signal\":"+String(presentedSignal?"true":"false")+",\"spo2_signal\":"+String(presentedSignal?"true":"false")+",\"flow_signal\":"+String(state.loadCellSignal?"true":"false")+",\"drops_signal\":"+String(state.dropSignal?"true":"false");j+=",\"line_blocked\":"+String(state.lineBlocked?"true":"false")+",\"bag_empty\":"+String(state.bagEmpty?"true":"false")+",\"scale_fault\":"+String(state.scaleFault?"true":"false")+",\"drop_sensor_fault\":"+String(state.dropSensorFault?"true":"false")+",\"finger_absent\":"+String(state.fingerAbsent?"true":"false")+",\"vitals_sensor_connected\":"+String(state.vitalsSensorConnected?"true":"false")+",\"alarm_cause_mask\":"+String(state.alarmCauseMask)+",\"operating_state\":"+String((uint8_t)state.operatingMode)+",\"monitoring\":"+String(state.monitoring?"true":"false")+",\"alerts_armed\":"+String(state.alertsArmed?"true":"false")+",\"drop_training_samples\":"+String(state.dropTrainingSamples)+",\"vitals_training_samples\":"+String(state.vitalsTrainingSamples);j+=",\"tare_in_progress\":"+String(state.tareInProgress?"true":"false")+",\"tare_just_completed\":"+String(state.tareJustCompleted?"true":"false")+",\"tare_event_count\":"+String(state.tareEventCount)+",\"hr_baseline_just_completed\":"+String(state.baselineJustCompleted?"true":"false")+",\"hr_baseline_event_count\":"+String(state.baselineEventCount)+",\"hr_baseline_bpm\":"+String(lroundf(state.hrBaseline))+",\"hr_baseline_seconds_remaining\":"+String(state.baselineSamples<20?20-state.baselineSamples:0);j+=",\"ai_input_heart_rate\":"+String(state.aiHeartRate)+",\"ai_input_spo2\":"+String(state.aiSpo2)+",\"vitals_level\":"+String(state.vitalsLevel)+",\"server_drop_level\":"+String(state.serverDripLevel)+",\"final_alert_level\":"+String(state.finalLevel)+",\"alert_level\":"+String(state.finalLevel);j+=",\"ts_ready\":"+String(state.tsReady?"true":"false")+",\"ts_anomaly\":"+String(state.tsAnomaly?"true":"false")+",\"ts_early_warning\":false,\"ts_anomaly_score\":"+String(lroundf(state.anomalyScoreX100))+",\"hr_forecast_16s\":"+String(lroundf(state.hrForecast16s))+",\"spo2_forecast_16s\":"+String(lroundf(state.spo2Forecast16s))+",\"hr_forecast_trusted\":"+String(state.hrForecastTrusted?"true":"false");j+=",\"drops_forecast_16s\":"+String(lroundf(state.dropsForecast16s))+",\"drops_trend_dpm_per_min\":"+String(lroundf(state.dropsTrendDpmPerMin))+",\"drops_forecast_trusted\":"+String(state.dropsForecastTrusted?"true":"false")+",\"line_branch\":"+String(state.lineBranch?"true":"false")+",\"patient_branch\":"+String(state.patientBranch?"true":"false")+",\"drip_anomaly\":"+String(state.dripAnomaly?"true":"false")+",\"vitals_anomaly\":"+String(state.vitalsAnomaly?"true":"false");j+=",\"spo2_low\":"+String(state.spo2Low?"true":"false")+",\"heart_rate_abnormal\":"+String(state.heartRateAbnormal?"true":"false")+",\"remaining_ml\":"+String(remain)+",\"remaining_min\":"+String(minutes)+",\"drop_interval_ms\":"+String(state.dropIntervalMs)+",\"vitals_test_mode\":"+String(state.vitalsTestMode)+",\"linkquality\":"+String(WiFi.RSSI())+"}";j+='\n';

  // connected() can remain true for a half-open TCP socket. Always inspect
  // the write result: otherwise the OLED says "server OK" while the ward UI
  // has already timed the bed out. Stopping the failed socket lets update()
  // reconnect on its next pass.
  const size_t expected=j.length();
  size_t sent=0;
  uint32_t writeStart=millis();
  while(sent<expected && client.connected() && millis()-writeStart<200){
    size_t n = client.write((const uint8_t*)j.c_str()+sent, expected-sent);
    if(n>0) sent += n;
    else delay(5);
  }
  if(sent!=expected){
    Serial.printf("[NET] Telemetry send failed (%u/%u); reconnecting\n",
                  (unsigned)sent,(unsigned)expected);
    client.stop();
    state.serverConnected=false;
    return;
  }

  // Edge-triggered events must survive a failed transmission so they are
  // delivered once the connection comes back.
  state.tareJustCompleted=state.baselineJustCompleted=false;
}

