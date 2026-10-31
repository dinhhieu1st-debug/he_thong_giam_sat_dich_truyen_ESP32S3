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
// Font mac dinh cua SSD1306 khong co dau tieng Viet, vi vay dung chu Viet
// khong dau de thong bao tren OLED van doc duoc va khong bi ky tu rac.
String causeText(){uint16_t c=state.alarmCauseMask;if(c&CAUSE_LINE_BLOCKED)return "TAC DAY TRUYEN";if(c&CAUSE_VITALS_DISCONNECTED)return "MAT CAM BIEN SINH HIEU";if(c&CAUSE_FINGER_ABSENT)return "MAT TIN HIEU NGON TAY";if(c&CAUSE_SCALE_FAULT)return "LOI CAM BIEN CAN";if(c&CAUSE_DROP_SENSOR_FAULT)return "LOI CAM BIEN GIOT";if(c&CAUSE_VITALS_ABNORMAL)return "SINH HIEU BAT THUONG";if(c&CAUSE_DROP_RATE)return "SAI TOC DO GIOT";return "KIEM TRA HE THONG";}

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
  if (now-lastDraw < 250) return;
  lastDraw=now;
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);

  // Three-panel monitor layout and state rules for the ESP32-S3 system.
  smallText(1,0,"NT"); smallText(66,0,"O2");
  const bool showVitals=state.vitalsTestActive()||(state.heartSignal&&state.spo2Signal);
  largeValue(18,0,showVitals?String(state.displayedHeartRate()):String("--"));
  largeValue(84,0,showVitals?String(state.displayedSpo2()):String("--"));
  if(showVitals)smallText(120,8,"%");

  smallText(1,16,"G/P"); smallText(66,16,"TG");
  largeValue(18,16,state.dropsPerMinute>0?String(state.dropsPerMinute,0):String("--"));
  // Hiển thị khoảng giọt đã lọc thay vì khoảng thô gần nhất. Một xung quang
  // bị bỏ sót làm khoảng thô tăng thành 2x/3x và khiến OLED nhảy dù tốc độ
  // truyền thực tế không đổi. Chỉ hiện sau khi có đủ cửa sổ tối thiểu để tránh
  // một vài giọt đầu quyết định toàn bộ giá trị.
  String gap="--";
  if(state.dropTrainingSamples>=5&&state.dropRateIntervalMs){
    float seconds=state.dropRateIntervalMs/1000.0f;
    gap=seconds<10?String(seconds,1):String(seconds,0);
  }
  largeValue(84,16,gap);

  smallText(1,32,"KG"); smallText(66,32,"MUC");
  largeValue(15,32,state.loadCellSignal?String(state.weightKg,state.weightKg>=10?1:2):String("--"));
  largeValue(84,32,String(state.targetDropsPerMinute));

  for(int16_t y=0;y<48;y+=2)display.drawPixel(63,y,SSD1306_WHITE);
  display.drawFastHLine(0,48,128,SSD1306_WHITE);
  if(state.tareInProgress&&state.tareSecondsRemaining){centered(50,"KHONG TREO TUI");centered(57,"CAN 0 SAU "+String(state.tareSecondsRemaining)+" GIAY");}
  else if(state.tareInProgress){centered(50,"DANG CAN BANG 0");centered(57,"GIU NGUYEN TRANG THAI AI");}
  else if(state.baselineRecalibrating){centered(50,"MOC CO SO "+String(state.baselineSamples)+"/20");centered(57,"GIU NGUYEN TRANG THAI AI");}
  else if(state.operatingMode==OperatingMode::SELF_TEST){centered(50,"TU KIEM TRA");centered(57,"KIEM TRA LED+CAM BIEN");}
  else if(!state.monitoring){centered(50,"DAT TOC DO TREN WEB");centered(57,!state.wifiConnected?"MAT KET NOI WIFI":(!state.serverConnected?"MAT KET NOI MAY CHU":"DANG CHO"));}
  else if(!state.alertsArmed){centered(50,"GIOT "+String(state.dropTrainingSamples)+"/20 CHUA BAO");centered(57,"NT+O2 "+String(state.vitalsTrainingSamples)+"/20");}
  else if(state.finalLevel==1){centered(50,"BINH THUONG");centered(57,"DANG GIAM SAT");}
  else if(state.finalLevel==2){centered(50,"MUC 2: CHU Y");centered(57,causeText());}
  else{centered(50,"MUC 3: NGUY CAP");centered(57,causeText());}
  display.display();
}
