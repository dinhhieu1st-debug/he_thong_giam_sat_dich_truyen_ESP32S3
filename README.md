# Hệ thống giám sát nhỏ giọt ESP32-S3

Dự án IoT theo dõi quá trình truyền dịch bằng ESP32-S3, cảm biến giọt, load cell/HX711, cảm biến nhịp tim–SpO2 và OLED. Thiết bị đánh giá trạng thái tại chỗ, phát cảnh báo LED/còi và gửi telemetry thời gian thực tới máy chủ .NET 8 qua TCP. Máy chủ lưu dữ liệu MySQL và cung cấp dashboard web qua SignalR.

> Đây là nguyên mẫu nghiên cứu, không phải thiết bị y tế đã được chứng nhận. Không sử dụng làm nguồn quyết định lâm sàng duy nhất.

## Thành phần

- Firmware PlatformIO/Arduino cho `esp32-s3-devkitc-1`.
- Cảm biến giọt số, HX711/load cell, DFRobot Blood Oxygen và OLED SSD1306.
- Bộ đánh giá cảnh báo và mô hình dự báo chạy trên ESP32-S3.
- Máy chủ ASP.NET Core 8, MySQL, TCP ingestion và dashboard responsive.
- Môi trường mô phỏng riêng, không trộn dữ liệu giả vào firmware thực.

## Cấu trúc

```text
.
├── include/                 Khai báo module và cấu hình firmware
├── lib/vitals_ai/           Thuật toán xử lý sinh hiệu độc lập nền tảng
├── src/                     Firmware ESP32-S3
├── server/                  Máy chủ .NET 8 và dashboard web
│   ├── src/HisServer/       Mã nguồn server (tên namespace được giữ để tương thích)
│   └── tests/               Kiểm thử server khi có trong nhánh phát triển
├── docs/                    Tài liệu kỹ thuật và kiểm thử
├── platformio.ini           Môi trường build firmware
└── start-drip-monitoring.ps1 Công cụ khởi động hệ thống trên Raspberry Pi
```

## Bắt đầu nhanh

1. Sao chép `include/wifi_config.example.h` thành `include/wifi_config.h`.
2. Điền Wi-Fi, địa chỉ server, mã giường và phòng.
3. Chạy `pio run -e esp32-s3` để build firmware thật.
4. Chạy `dotnet build server/HisServer.sln -c Release` để build server.
5. Xem [hướng dẫn cài đặt](docs/INSTALLATION.md) và [bảng GPIO](docs/HARDWARE.md).

## Tài liệu

- [Kiến trúc và luồng dữ liệu](docs/ARCHITECTURE.md)
- [Phần cứng và GPIO](docs/HARDWARE.md)
- [Cấu trúc phần mềm](docs/SOFTWARE.md)
- [Cài đặt, build và triển khai](docs/INSTALLATION.md)
- [Mô phỏng](docs/SIMULATION.md)
- [Kiểm thử và trạng thái xác minh](docs/TESTING.md)
- [Khắc phục sự cố](docs/TROUBLESHOOTING.md)
- [Các thay đổi chuẩn hóa](docs/CHANGELOG_STANDARDIZATION.md)

## Tương thích

GPIO, địa chỉ I²C, chu kỳ lấy mẫu, ngưỡng cảnh báo, cổng TCP/HTTP, schema JSON và API hiện hữu không bị thay đổi. Tên nội bộ `HisServer`, cookie `his_session`, service `smartiv-his.service` và namespace Preferences `smart-iv` được giữ lại vì thay đổi chúng có thể làm hỏng phiên đăng nhập, cấu hình hoặc triển khai hiện hữu.
