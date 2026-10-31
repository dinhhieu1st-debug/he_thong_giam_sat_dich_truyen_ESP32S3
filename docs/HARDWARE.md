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

Ngưỡng xung giọt hiện tại là 0,3–100 ms. Hệ số HX711 hiện tại là `460417.6 count/kg`. Cần đo và hiệu chuẩn lại khi thay cảm biến, buồng nhỏ giọt, load cell hoặc cơ cấu treo.

## Lắp đặt để phép đo ổn định

### Nhịp tim và SpO₂

- Module đang dùng là DFRobot Fermion SEN0344 V2.0, có bộ xử lý thuật toán riêng và chỉ cập nhật kết quả khoảng 4 giây một lần. Không xem các lần đọc lặp trong khoảng này là những mẫu độc lập.
- Cố định mặt cảm biến sát phần thịt đầu ngón tay bằng đai mềm. Không để người dùng tự giữ bằng tay và không siết thay đổi áp lực trong lúc đo, vì thay đổi áp lực và chuyển động tạo nhiễu quang PPG.
- Che cảm biến khỏi ánh sáng trực tiếp. Giữ ngón tay yên ít nhất 8 giây để có hai kết quả độc lập, nhất quán trước khi sử dụng số đo.
- Giá trị hiển thị là trung vị/giá trị bền vững của một cửa sổ năm kết quả; đây không phải thiết bị y tế và không dùng để chẩn đoán.

### Cảm biến giọt

- Thuật toán đọc xung được chuyển thể riêng từ `xg26v1/firmware/drop_sensor.c` của https://github.com/dinhhieu1st-debug/He-thong-AI-Chuan-det; không nhập các phần AI, cảnh báo, Zigbee, cân hoặc sinh hiệu của dự án tham chiếu.
- LED và bộ thu phải đối diện nhau, vuông góc với buồng và đặt tại vị trí mọi giọt đều đi qua tia sáng. Kẹp phải giữ nguyên vị trí, không để buồng lắc.
- Tránh bọt khí, giọt bám trên thành buồng và ánh sáng mạnh chiếu trực tiếp vào bộ thu. Các hiện tượng này có thể tạo xung giả hoặc che mất xung thật.
- Firmware chỉ chấp nhận xung chắn tia 0,3–100 ms, áp dụng thời gian chết thích nghi bằng một phần ba chu kỳ mục tiêu (giới hạn 200–800 ms) và tính tốc độ từ trung vị bảy chu kỳ gần nhất.
- Khi thay loại dây truyền hoặc buồng nhỏ giọt, phải ghi lại tối thiểu 100 giọt thật để kiểm tra lại dải độ rộng xung. Không thay ngưỡng chỉ dựa trên vài xung quan sát được.

Tài liệu tham chiếu kỹ thuật:

- DFRobot SEN0344 V2.0: https://wiki.dfrobot.com/sen0344/
- Ví dụ chính thức SEN0344, chu kỳ cập nhật 4 giây: https://wiki.dfrobot.com/sen0344/docs/20426
- Hướng dẫn đo SpO₂ của Analog Devices: https://www.analog.com/en/resources/technical-articles/guidelines-for-spo2-measurement--maxim-integrated.html
- DripOMeter, thiết kế cảm biến quang cho buồng nhỏ giọt: https://pmc.ncbi.nlm.nih.gov/articles/PMC9418544/
