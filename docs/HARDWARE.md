# Phần cứng và bảng GPIO

Nguồn sự thật của bảng này là `include/config.h`. Không đổi chân nếu chưa kiểm tra lại mạch thật.

| Thành phần | Chân module | ESP32-S3 | Giao thức/ghi chú |
|---|---|---:|---|
| DFRobot Blood Oxygen | SDA | GPIO8 | I²C, địa chỉ `0x57` |
| DFRobot Blood Oxygen | SCL | GPIO9 | I²C 50 kHz |
| OLED SSD1306 | SDA | GPIO8 | I²C dùng chung, địa chỉ `0x3C` |
| OLED SSD1306 | SCL | GPIO9 | I²C dùng chung |
| Cảm biến giọt | DO | GPIO10 | Ngõ vào số/ngắt |
| HX711 | DOUT/DT | GPIO11 | Giao tiếp HX711 |
| HX711 | SCK/CLK | GPIO12 | Giao tiếp HX711 |
| LED xanh | Anode qua 220–330 Ω | GPIO4 | Trạng thái bình thường |
| LED vàng | Anode qua 220–330 Ω | GPIO5 | Cảnh báo |
| LED đỏ | Anode qua 220–330 Ω | GPIO6 | Nguy cấp |
| Buzzer | SIG qua 1 kΩ | GPIO21 | Tách khỏi bó dây cảm biến |

```text
ESP32-S3 DevKitC-1
├── GPIO4  ── 220–330 Ω ── LED xanh
├── GPIO5  ── 220–330 Ω ── LED vàng
├── GPIO6  ── 220–330 Ω ── LED đỏ
├── GPIO8  ── SDA ──┬── DFRobot Blood Oxygen (0x57)
│                   └── OLED SSD1306 (0x3C)
├── GPIO9  ── SCL ──┬── DFRobot Blood Oxygen (0x57)
│                   └── OLED SSD1306 (0x3C)
├── GPIO10 ── DO cảm biến giọt
├── GPIO11 ── DOUT HX711
├── GPIO12 ── SCK HX711
└── GPIO21 ── 1 kΩ ── SIG buzzer
```

Tất cả module phải chung GND. Không đưa mức 5 V trực tiếp vào GPIO. Buzzer nên dùng nguồn phù hợp riêng, chung GND tại một điểm, kèm tụ 470 µF và 100 nF gần module. Dây buzzer không đi song song với I²C, DO cảm biến giọt hoặc HX711.

Ngưỡng xung giọt hiện tại là 20–200 ms. Hệ số HX711 hiện tại là `460417.6 count/kg`. Cần đo và hiệu chuẩn lại khi thay cảm biến, buồng nhỏ giọt, load cell hoặc cơ cấu treo.
