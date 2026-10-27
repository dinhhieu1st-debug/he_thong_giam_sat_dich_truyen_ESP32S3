# Báo cáo chuẩn hóa

## Trước

- Không có README tổng thể; tài liệu nằm rải rác ở thư mục gốc.
- Thương hiệu giao diện còn dùng “HIS Server”, “Smart IV” và tên đơn vị cũ.
- Tên cấu hình firmware gắn với HIS; tệp build/log tạm xuất hiện trong workspace.
- Tài liệu kiểm thử có ngưỡng xung cũ không khớp `config.h`.

## Sau

- Tài liệu gom vào `docs/`, có kiến trúc, GPIO, phần mềm, cài đặt, kiểm thử và troubleshooting.
- Giao diện dùng “ESP32 Drip Monitor / Hệ thống giám sát nhỏ giọt”.
- Cấu hình mới dùng `MONITORING_SERVER_HOST/PORT`; có shim cho thiết bị cũ.
- Environment mô phỏng dùng `DRIP_MONITOR_SIMULATION` và tách firmware thật.
- Launcher đổi thành `start-drip-monitoring.ps1` nhưng vẫn gọi service cũ để không phá triển khai.
- GPIO, I²C, chu kỳ, thuật toán, schema, API, database và ngưỡng vận hành được giữ nguyên.

## Rủi ro còn lại

- Namespace/executable/service/cookie còn tên kỹ thuật cũ vì đổi đồng thời có nguy cơ gián đoạn.
- TCP thiết bị chưa có TLS/xác thực mạnh; chỉ nên chạy trong mạng cách ly tin cậy.
- Giá trị hiệu chuẩn và ngưỡng phải được xác minh lại trên từng bộ phần cứng.
- Chưa có chứng nhận thiết bị y tế, EMC, an toàn điện hoặc thử nghiệm lâm sàng.
- Web phụ thuộc font ngoài; khi mất Internet sẽ dùng font hệ thống.
- Server ổn định từ `main` dùng mã cảnh báo tổng quát `CRITICAL`; nếu ứng dụng tích hợp cần mã nguyên nhân chi tiết thì phải thiết kế migration tương thích riêng.
