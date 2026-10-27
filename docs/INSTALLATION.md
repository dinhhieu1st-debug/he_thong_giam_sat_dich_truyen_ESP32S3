# Cài đặt, biên dịch và triển khai

## Firmware

Yêu cầu: VS Code + PlatformIO hoặc PlatformIO Core, cáp USB dữ liệu và driver phù hợp.

```powershell
Copy-Item include/wifi_config.example.h include/wifi_config.h
pio run -e esp32-s3
pio run -e esp32-s3 -t upload --upload-port COMx
pio device monitor -b 115200 --port COMx
```

Sửa `wifi_config.h` bằng thông tin mạng thật và không commit tệp này. Cấu hình cũ dùng `HIS_SERVER_HOST/PORT` vẫn build nhờ lớp tương thích; cấu hình mới dùng `MONITORING_SERVER_HOST/PORT`.

## Server phát triển

Yêu cầu: .NET SDK 8 và MySQL/MariaDB. Cấp connection string qua biến môi trường hoặc `/etc/smartiv/his.env`, không ghi bí mật vào repository.

```powershell
dotnet restore server/HisServer.sln
dotnet build server/HisServer.sln -c Release
dotnet run --project server/src/HisServer/HisServer.csproj
```

Dashboard mặc định ở `http://localhost:3000`, TCP ingestion ở cổng `5000`.

## Raspberry Pi ARM64

```powershell
dotnet publish server/src/HisServer/HisServer.csproj -c Release -r linux-arm64 --self-contained true -o .deploy/drip-monitor-server
```

Sao lưu `/opt/smartiv/his-server` trước khi đồng bộ bản publish. Service hiện hữu `smartiv-his.service` được giữ để tương thích. Sau triển khai, kiểm tra `systemctl status`, `/healthz`, đăng nhập và cổng 5000.

```powershell
.\start-drip-monitoring.ps1 -PiHost 192.168.137.227 -PiPassword '<password>'
```
