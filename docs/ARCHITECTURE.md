# Kiến trúc hệ thống

```text
Cảm biến ──> ESP32-S3 ──TCP/JSON:5000──> ASP.NET Core ──> MySQL
   │             │                              │
   │             ├── OLED/LED/Buzzer            └── SignalR/API ──> Dashboard
   │             └── xử lý cảnh báo cục bộ
   └── giọt, cân, nhịp tim, SpO2
```

Firmware lấy mẫu theo lịch `millis()`, lọc dữ liệu, cập nhật máy trạng thái và xuất telemetry mỗi 500 ms. Task giao tiếp chạy riêng trên FreeRTOS; lệnh từ server đi qua queue trước khi tác động tới cảm biến/thuật toán.

Luồng trạng thái chính: `BOOT → SELF_TEST → STANDBY → TRAINING → MONITORING`. Tùy dữ liệu, hệ thống chuyển sang `WARNING`, `CRITICAL` hoặc `SENSOR_FAULT`. Khi mất mạng, cảnh báo cục bộ vẫn tiếp tục; client TCP tự kết nối lại.

Telemetry dùng một JSON object trên mỗi dòng. Các khóa và endpoint hiện có được giữ nguyên để tương thích firmware, server, database và dashboard. Dashboard chỉ hiển thị quyết định của firmware/server; dữ liệu không có tín hiệu phải được biểu diễn là thiếu dữ liệu, không biến thành số đo 0 hợp lệ.
