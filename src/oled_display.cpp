#include "oled_display.h"
#include "config.h"
#include "system_state.h"
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <WiFi.h>

namespace {
// Keep the shared bus at the proven 50 kHz both during and after an OLED
// transfer. Adafruit defaults to 400 kHz/100 kHz and would otherwise rewrite
// the clock on every frame while the DFRobot sensor is using the same Wire.
Adafruit_SSD1306 display(128,64,&Wire,-1,
                        Config::I2C_CLOCK_HZ,Config::I2C_CLOCK_HZ);
bool ready;
uint8_t oledAddress;
uint32_t lastDraw, lastProbe;

void smallText(int16_t x,int16_t y,const char *text){display.setTextSize(1);display.setCursor(x,y);display.print(text);}
void largeValue(int16_t x,int16_t y,const String &text){display.setTextSize(2);display.setCursor(x,y);display.print(text);}
void centered(int16_t y,const String &text){display.setTextSize(1);int16_t x=(128-(int16_t)text.length()*6)/2;if(x<0)x=0;display.setCursor(x,y);display.print(text);}
String causeText(){uint16_t c=state.alarmCauseMask;if(c&CAUSE_BAG_EMPTY)return "BAG EMPTY";if(c&CAUSE_LINE_BLOCKED)return "LINE BLOCKED";if(c&CAUSE_VITALS_DISCONNECTED)return "VITALS SENSOR OFF";if(c&CAUSE_FINGER_ABSENT)return "FINGER/SIGNAL LOST";if(c&CAUSE_SCALE_FAULT)return "SCALE FAULT";if(c&CAUSE_DROP_SENSOR_FAULT)return "DROP SENSOR FAULT";if(c&CAUSE_VITALS_ABNORMAL)return "VITALS ABNORMAL";if(c&CAUSE_DROP_RATE)return "DROP RATE ERROR";return "CHECK SYSTEM";}

bool i2cPresent(uint8_t address) {
  Wire.beginTransmission(address);
  return Wire.endTransmission() == 0;
}

bool tryStartDisplay() {
  // The installed OLED and the known-good firmware both use fixed address 0x3C.
  const uint8_t address=Config::OLED_ADDRESS;
    if (!i2cPresent(address)) return false;
    // Wire was initialized explicitly in main. Do not let this library call
    // Wire.begin() again on the bus shared with the blood-oxygen sensor.
    if (!display.begin(SSD1306_SWITCHCAPVCC,address,true,false)) return false;
    oledAddress=address;
    display.clearDisplay();
    display.setTextColor(SSD1306_WHITE);
    display.setTextSize(1);
    display.setCursor(0,0);
    display.println("SMART IV ESP32-S3");
    display.printf("OLED: 0x%02X\n", oledAddress);
    display.println("Dang khoi dong...");
    display.display();
    Serial.printf("[OLED] Ready at 0x%02X on SDA=%u SCL=%u\n",
                  oledAddress, Config::SDA_PIN, Config::SCL_PIN);
    return true;
}

bool detectAndStart() {
  if (tryStartDisplay()) return true;
  Serial.println("[OLED] Not found at 0x3C");
  return false;
}
}

OledDisplay oled;

void OledDisplay::begin() {
  ready = detectAndStart();
  lastProbe = millis();
}

void OledDisplay::update() {
  uint32_t now = millis();
  // The reference firmware initializes the OLED once. Periodic I2C probes and
  // begin() retries reset the bus shared with DFRobot_BloodOxygen_S and were
  // the cause of the alternating Ready/Disconnected state.
  if (!ready) return;
  if (now-lastDraw < 500) return;
  lastDraw=now;
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);

  // Three-panel monitor layout and state rules for the ESP32-S3 system.
  smallText(1,0,"HR"); smallText(66,0,"O2");
  largeValue(18,0,state.heartSignal?String(state.heartRate):String("--"));
  largeValue(84,0,state.spo2Signal?String(state.spo2):String("--"));
  if(state.spo2Signal)smallText(120,8,"%");

  smallText(1,16,"DR"); smallText(66,16,"GP");
  largeValue(18,16,state.dropsPerMinute>0?String(state.dropsPerMinute,0):String("--"));
  String gap="--";if(state.dropIntervalMs){float seconds=state.dropIntervalMs/1000.0f;gap=seconds<10?String(seconds,1):String(seconds,0);}
  largeValue(84,16,gap);

  smallText(1,32,"BG"); smallText(66,32,"ST");
  largeValue(15,32,state.loadCellSignal?String(state.weightKg,state.weightKg>=10?1:2):String("--"));
  largeValue(84,32,String(state.targetDropsPerMinute));

  for(int16_t y=0;y<48;y+=2)display.drawPixel(63,y,SSD1306_WHITE);
  display.drawFastHLine(0,48,128,SSD1306_WHITE);
  if(state.tareInProgress&&state.tareSecondsRemaining){centered(50,"DO NOT HANG BAG");centered(57,"TARE IN "+String(state.tareSecondsRemaining)+" SEC");}
  else if(state.tareInProgress){centered(50,"TARING SCALE");centered(57,"AI STATE KEPT");}
  else if(state.baselineRecalibrating){centered(50,"BASELINE "+String(state.baselineSamples)+"/20");centered(57,"AI STATE KEPT");}
  else if(state.operatingMode==OperatingMode::SELF_TEST){centered(50,"SELF TEST");centered(57,"CHECK LED+SENSORS");}
  else if(!state.monitoring){centered(50,"SET DROP ON WEB");centered(57,!state.wifiConnected?"WIFI DISCONNECTED":(!state.serverConnected?"SERVER DISCONNECTED":"STANDBY"));}
  else if(!state.alertsArmed){centered(50,"DROP "+String(state.dropTrainingSamples)+"/20 ALARM OFF");centered(57,"HR+O2 "+String(state.vitalsTrainingSamples)+"/20");}
  else if(state.finalLevel==1){centered(50,"NORMAL");centered(57,"MONITORING ON");}
  else if(state.finalLevel==2){centered(50,"L2: CAUTION");centered(57,causeText());}
  else{centered(50,"L3 CRITICAL");centered(57,causeText());}
  display.display();
}
