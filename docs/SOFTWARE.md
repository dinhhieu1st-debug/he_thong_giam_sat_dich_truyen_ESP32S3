# Cấu trúc phần mềm

| Module | Trách nhiệm |
|---|---|
| `config.h` | GPIO, địa chỉ bus, chu kỳ, ngưỡng và hệ số hiệu chuẩn |
| `sensor_manager` | I²C, HX711, đọc/lọc cảm biến và mô phỏng acquisition |
| `drop_sensor` | Ngắt, xác thực độ rộng xung, đếm giọt và median khoảng thời gian |
| `vitals_ai` | Baseline, cửa sổ lịch sử, dự báo và phân loại sinh hiệu |
| `alert_engine` | Máy trạng thái, hysteresis, hợp nhất cảnh báo và LED/buzzer |
| `control_commands` | Queue lệnh giữa task giao tiếp và vòng lặp cảm biến |
| `communication_service` | Wi-Fi, TCP, JSON telemetry và nhận lệnh |
| `oled_display` | Hiển thị trạng thái cục bộ |
| `main.cpp` | Khởi tạo, bus recovery, task và điều phối vòng lặp |
| `server/src/HisServer` | Ingestion, domain, persistence, API, SignalR và web UI |

Quy ước: biến/hàm C++ dùng `camelCase`, hằng cấu hình dùng `UPPER_SNAKE_CASE`, type dùng `PascalCase`. Không đặt mật khẩu thật trong Git. Firmware thật và firmware mô phỏng là hai environment riêng.

Tên namespace server `HisServer` còn tồn tại vì là định danh kỹ thuật tương thích. Thương hiệu hiển thị đã đổi sang ESP32 Drip Monitor; đổi namespace/executable cần là migration riêng kèm cập nhật systemd, cookie và pipeline triển khai.
