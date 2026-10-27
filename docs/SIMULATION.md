# Mô phỏng cảm biến

Environment `esp32-s3-sim` chỉ thay lớp thu nhận dữ liệu. Lọc, AI, máy trạng thái, OLED, cảnh báo, Wi-Fi, TCP, database và dashboard vẫn dùng cùng đường chạy với firmware thật.

```powershell
pio run -e esp32-s3-sim
pio run -e esp32-s3-sim -t upload --upload-port COMx
```

Các lệnh Serial 115200 baud: `TARGET 60`, `START`, `SIM NORMAL`, `SIM SLOW`, `SIM BLOCKED`, `SIM FREEFLOW`, `SIM SPO2_LOW`, `SIM NO_FINGER`, `SIM SENSOR_FAULT`, `STOP`, `STATUS`.

Không nạp bản mô phỏng lên thiết bị vận hành. Sau thử lỗi luôn đưa thiết bị demo về `SIM NORMAL`.
