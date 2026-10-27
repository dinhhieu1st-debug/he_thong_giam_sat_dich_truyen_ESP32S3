#include <Arduino.h>
#include "system_state.h"
#include "sensor_manager.h"
#include "alert_engine.h"
#include "communication_service.h"
#include "oled_display.h"
#include "config.h"
#include "control_commands.h"
#include <Wire.h>

SystemState state;

namespace {
void releaseI2cBus() {
  // Start from a known peripheral/GPIO state. This also clears a controller
  // left busy by a reset in the middle of an I2C transaction.
  Wire.end();
  pinMode(Config::SDA_PIN,INPUT_PULLUP);
  pinMode(Config::SCL_PIN,INPUT_PULLUP);
  delay(2);
  int sdaBefore=digitalRead(Config::SDA_PIN);
  int sclBefore=digitalRead(Config::SCL_PIN);

  // UM10204 bus-clear procedure: a slave may be waiting to finish one byte.
  // Clock it to an idle state, but only when SDA is actually held low.
  if(!sdaBefore) {
    pinMode(Config::SCL_PIN,OUTPUT_OPEN_DRAIN);
    digitalWrite(Config::SCL_PIN,HIGH);
    for(uint8_t i=0;i<9&&!digitalRead(Config::SDA_PIN);i++) {
      digitalWrite(Config::SCL_PIN,LOW);delayMicroseconds(10);
      digitalWrite(Config::SCL_PIN,HIGH);delayMicroseconds(10);
    }
  }

  // Generate a STOP (SDA low-to-high while SCL is high), then release both.
  pinMode(Config::SCL_PIN,OUTPUT_OPEN_DRAIN);
  pinMode(Config::SDA_PIN,OUTPUT_OPEN_DRAIN);
  digitalWrite(Config::SCL_PIN,HIGH);
  digitalWrite(Config::SDA_PIN,LOW);delayMicroseconds(10);
  digitalWrite(Config::SDA_PIN,HIGH);delayMicroseconds(10);
  pinMode(Config::SDA_PIN,INPUT_PULLUP);
  pinMode(Config::SCL_PIN,INPUT_PULLUP);
  delay(2);
  Serial.printf("[I2C-CLEAR] before SDA=%d SCL=%d; after SDA=%d SCL=%d\n",
                sdaBefore,sclBefore,digitalRead(Config::SDA_PIN),
                digitalRead(Config::SCL_PIN));
}

uint8_t i2cProbe(uint8_t address) {
  Wire.beginTransmission(address);
  return Wire.endTransmission();
}

void logI2cElectricalState() {
  delay(20);
  uint8_t oledError=i2cProbe(Config::OLED_ADDRESS);
  uint8_t vitalsError=i2cProbe(Config::MAX30102_ADDRESS);
  Serial.printf("[I2C] SDA(GPIO%u)=%d SCL(GPIO%u)=%d OLED_0x3C=%u HR_0x57=%u clock=%luHz\n",
                Config::SDA_PIN,digitalRead(Config::SDA_PIN),
                Config::SCL_PIN,digitalRead(Config::SCL_PIN),
                oledError,vitalsError,(unsigned long)Config::I2C_CLOCK_HZ);
}

void communicationTask(void *) {
  for (;;) {
    communication.update();
    vTaskDelay(pdMS_TO_TICKS(10));
  }
}

void processSerialTestCommand(){
  static String line;
  while(Serial.available()){
    char c=(char)Serial.read();
    if(c=='\n'){
      line.trim();
      if(line.startsWith("SIM ")){
#ifdef DRIP_MONITOR_SIMULATION
        bool ok=sensors.setSimulationScenario(line.substring(4).c_str());
        Serial.printf("[SIM] command %s; active=%s\n",ok?"OK":"INVALID",sensors.simulationScenario());
#else
        Serial.println("[CMD] SIM unavailable in production firmware");
#endif
      }else if(line=="SIM?")Serial.printf("[SIM] active=%s\n",sensors.simulationScenario());
      else if(line=="START"){controlCommands.enqueue(ControlCommandType::SetMonitoring,1);Serial.println("[CMD] monitoring=START");}
      else if(line=="STOP"){controlCommands.enqueue(ControlCommandType::SetMonitoring,0);Serial.println("[CMD] monitoring=STOP");}
      else if(line=="TARE"){controlCommands.enqueue(ControlCommandType::ResetTare);Serial.println("[CMD] tare requested");}
      else if(line.startsWith("TARGET ")){
        int value=line.substring(7).toInt();
        if(value>=1&&value<=240){controlCommands.enqueue(ControlCommandType::SetTargetDrops,value);Serial.printf("[CMD] target_dpm=%d; monitoring=START\n",value);}
        else Serial.println("[CMD] target must be 1..240 dpm");
      }else if(line=="STATUS"){
        Serial.printf("[STATUS] monitoring=%s target=%u dpm=%.1f weight_g=%.0f hr=%d spo2=%d level=%u armed=%s causes=%lu wifi=%s server=%s\n",
          state.monitoring?"YES":"NO",state.targetDropsPerMinute,state.dropsPerMinute,state.weightKg*1000.0f,
          state.heartRate,state.spo2,state.finalLevel,state.alertsArmed?"YES":"NO",
          (unsigned long)state.alarmCauseMask,state.wifiConnected?"OK":"NO",state.serverConnected?"OK":"NO");
      }
      line="";
    }else if(c!='\r'&&line.length()<64)line+=c;
  }
}
}

void setup(){Serial.begin(115200);delay(500);state.operatingMode=OperatingMode::BOOT;releaseI2cBus();Wire.begin(Config::SDA_PIN,Config::SCL_PIN);Wire.setClock(Config::I2C_CLOCK_HZ);Wire.setTimeOut(150);logI2cElectricalState();oled.begin();sensors.begin();if(state.vitalsSensorConnected)delay(4000);controlCommands.begin();alertEngine.begin();communication.begin();xTaskCreatePinnedToCore(communicationTask,"communication",6144,nullptr,1,nullptr,0);enableLoopWDT();state.operatingMode=OperatingMode::SELF_TEST;Serial.printf("ESP32-S3 drip monitoring ready; reset_reason=%d (real sensors, no fake data).\n",(int)esp_reset_reason());}
void loop(){processSerialTestCommand();controlCommands.process();sensors.update();alertEngine.update();oled.update();delay(1);}

