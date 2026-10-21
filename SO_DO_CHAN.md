# Sơ đồ chân ESP32-S3 DevKitC-1

Đây là pin map chính thức của firmware. Còi được tách khỏi cụm dây cảm biến để giảm ghép nhiễu vào DO và HX711.

## Pin map đã chọn

| Thiết bị | Chân thiết bị | ESP32-S3 | Lý do chọn |
|---|---|---:|---|
| DFRobot_BloodOxygen_S | SDA | GPIO8 | GPIO thường, phù hợp I2C |
| DFRobot_BloodOxygen_S | SCL | GPIO9 | GPIO thường, phù hợp I2C |
| OLED SSD1306 | SDA | GPIO8 | Dùng chung I2C, địa chỉ khác cảm biến |
| OLED SSD1306 | SCL | GPIO9 | Dùng chung I2C |
| Cảm biến giọt | DO | GPIO10 | Ngắt số tốt; có ADC1_CH9 nếu sau này dùng AO |
| HX711 | DT/DOUT | GPIO11 | GPIO số thường |
| HX711 | SCK/CLK | GPIO12 | GPIO số thường |
| LED xanh | Anode qua 220–330 Ω | GPIO4 | GPIO output thường |
| LED vàng | Anode qua 220–330 Ω | GPIO5 | GPIO output thường |
| LED đỏ | Anode qua 220–330 Ω | GPIO6 | GPIO output thường |
| Buzzer 3 chân | I/O hoặc SIG qua 1 kΩ | **GPIO21** | Tách khỏi GPIO8–12; không phải chân strap/USB/UART/flash |

## Sơ đồ rút gọn

```text
ESP32-S3 DevKitC-1
├── GPIO4  ── 220–330 Ω ── LED xanh
├── GPIO5  ── 220–330 Ω ── LED vàng
├── GPIO6  ── 220–330 Ω ── LED đỏ
├── GPIO8  ── SDA ──┬── DFRobot_BloodOxygen_S (0x57)
│                   └── OLED SSD1306 (0x3C)
├── GPIO9  ── SCL ──┬── DFRobot_BloodOxygen_S (0x57)
│                   └── OLED SSD1306 (0x3C)
├── GPIO10 ── DO cảm biến giọt
├── GPIO11 ── DT/DOUT HX711
├── GPIO12 ── SCK/CLK HX711
└── GPIO21 ── 1 kΩ ── SIG buzzer 3 chân
```

## Cấp nguồn và chống nhiễu còi

```text
Nguồn ngoài +5V ───────────── VCC buzzer
Nguồn ngoài GND ─────┬─────── GND buzzer
                     └─────── GND ESP32 tại một điểm duy nhất
GPIO21 ── 1 kΩ ────────────── SIG buzzer

Đặt sát buzzer:
VCC buzzer ── 470 µF ── GND   (đúng cực)
VCC buzzer ── 100 nF ── GND
```

- Không cấp buzzer từ đường 3V3 của cảm biến.
- Dây buzzer không đi song song hoặc chung bó với DO, I2C và HX711.
- Xoắn cặp `SIG buzzer + GND` và cặp `DO + GND` riêng biệt.
- Nếu vẫn nhiễu khi dùng nguồn riêng chung GND, dùng optocoupler để cách ly hoàn toàn buzzer.

## Cảm biến giọt

```text
DO ── 2,2 kΩ ── GPIO10
GPIO10 ── 100 nF ── GND
```

Mạng RC 2,2 kΩ/100 nF có hằng số thời gian khoảng 220 µs: đủ chặn nhiễu đã đo ở 4–86 µs nhưng vẫn giữ xung giọt thật khoảng 9 ms. Không tự gắn điện trở kéo lên hoặc kéo xuống khi chưa xác định loại ngõ ra của module. Nhiều module comparator đã có điện trở kéo trên bo; mắc thêm sai hướng có thể làm DO chập chờn. Không để GPIO10 nhận mức 5 V.

Nếu module có AO và DO vẫn quá nhiễu, GPIO10 có ADC1_CH9 nên có thể chuyển sang AO và xử lý ngưỡng/hysteresis bằng firmware mà không phải đổi chân lần nữa.

## Loadcell nối HX711

| HX711 | Chức năng |
|---|---|
| E+ | Nguồn kích dương loadcell |
| E− | Nguồn kích âm loadcell |
| A+ | Tín hiệu dương |
| A− | Tín hiệu âm |

Màu dây loadcell thay đổi theo nhà sản xuất. Nếu tăng tải nhưng số đo giảm, đổi chéo A+ và A− hoặc đổi dấu hệ số hiệu chuẩn.

## Những chân cố ý tránh

- GPIO0, GPIO3, GPIO45, GPIO46: chân strapping, có thể ảnh hưởng khởi động.
- GPIO19, GPIO20: USB Serial/JTAG.
- GPIO43, GPIO44: UART0 dùng cho nạp và log.
- GPIO26–GPIO37: có thể liên quan flash/PSRAM tùy module.
- GPIO48: LED RGB tích hợp trên nhiều bản DevKitC-1.

Sau khi chuyển dây còi từ GPIO7 sang GPIO21, build và nạp lại firmware trước khi thử cảnh báo.
