# Khắc phục sự cố

| Hiện tượng | Kiểm tra |
|---|---|
| Không build được firmware | Có `wifi_config.h`; đúng environment; dependency đã tải |
| OLED/SpO2 không thấy | Chung GND, SDA GPIO8, SCL GPIO9, địa chỉ 0x3C/0x57 và log I²C |
| Đếm giọt khi còi kêu | Tách dây/nguồn buzzer, thêm tụ, kiểm tra RC và mức GPIO10 |
| HX711 không ổn định | Cơ khí, nguồn, dây A+/A−, tare và hệ số hiệu chuẩn |
| ESP32 không nối server | Wi-Fi, host/port 5000, firewall và log Serial |
| Web không mở | Service, MariaDB, `/healthz`, cổng 3000 và journalctl |
| Web không cập nhật | SignalR, TCP 5000, gán bed/device và telemetry cuối |
| Đăng nhập lặp lại | Cookie, data-protection keys và đồng hồ hệ thống |

Khi báo lỗi, luôn kèm commit, log Serial, `journalctl -u smartiv-his.service`, sơ đồ dây thực tế và bước tái hiện.
