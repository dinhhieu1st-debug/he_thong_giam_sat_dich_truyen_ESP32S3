# Kế hoạch kiểm thử Smart IV ESP32-S3

Firmware chỉ được coi là sẵn sàng thử nghiệm khi tất cả mục dưới đây đạt. Đây không phải chứng nhận thiết bị y tế.

## 1. Khởi động và tự kiểm tra

- Build đúng `esp32-s3-devkitc-1`, không có dữ liệu giả.
- OLED xuất hiện trong 3 giây và lần lượt bật LED xanh, vàng, đỏ.
- Serial ghi nguyên nhân reset; watchdog phải khởi động lại thiết bị nếu vòng lặp bị treo.
- Tháo riêng từng cảm biến: thiết bị vẫn khởi động, OLED và Wi-Fi không bị treo.

## 2. Máy trạng thái

- Kiểm tra `BOOT → SELF_TEST → STANDBY → TRAINING → MONITORING`.
- Mức 2 chuyển `WARNING`; lỗi cảm biến chuyển `SENSOR_FAULT`; sự kiện nguy hiểm chuyển `CRITICAL`.
- Dừng monitoring phải tắt còi và trở về `STANDBY`.
- TRAINING không kéo dài vô hạn: sau 30 giây phải phát hiện tín hiệu còn thiếu.

## 3. Cảm biến giọt

- Xung dưới 3 ms và trên 100 ms không được tính. Ngưỡng 3 ms dựa trên phép đo tại ESP32-S3: nhiễu 0,45–2,44 ms, giọt thật 6,7–13,8 ms.
- Không tính hai giọt gần hơn giới hạn chống đếm trùng.
- Tốc độ dùng median của tối đa 7 khoảng gần nhất.
- Sai lệch trên 15% hai lần liên tục: mức 2; trên 30% hai lần liên tục: mức 3.
- Ba khoảng bình thường liên tiếp mới phục hồi.
- Không có giọt quá `2 × khoảng mục tiêu + 200 ms`, khi túi còn dịch: `LINE_BLOCKED`, mức 3.
- Bật còi nhưng không tạo giọt thật: bộ đếm giọt không được tăng.

## 4. Cân và túi dịch

- Tare khi không treo túi; không được chặn OLED/Wi-Fi.
- Dùng vật chuẩn kiểm tra tại 0 g, 100 g, 500 g và tải lớn nhất dự kiến.
- Khối lượng ≤50 g: `BAG_EMPTY`, mức 3; không được xóa cảnh báo vì không còn giọt.
- Tháo HX711 sau thời gian khởi tạo: `SCALE_FAULT`, không làm treo hệ thống.

## 5. Sinh hiệu và AI

- Xác nhận DFRobot tại I2C `0x57` và dữ liệu hợp lệ khi đặt ngón tay.
- Không đặt ngón tay và mất hẳn I2C phải tạo hai nguyên nhân khác nhau.
- Sau 30 giây thiếu tín hiệu, hệ thống không được nằm im ở TRAINING.
- SpO2 <85%, HR <40 hoặc >160 phải có quyền tạo mức 3 độc lập.
- Đủ 20 mẫu baseline/history trước khi tin cậy dự báo.
- Bật/tắt test mode không được làm nhiễm lịch sử sau test.
- Baseline recalibration phải phát đúng một event hoàn tất.

## 6. Mạng và đa lõi

- Mất Wi-Fi/server phải hiện trên OLED ở standby; cảnh báo cục bộ vẫn hoạt động.
- Khôi phục mạng phải tự kết nối lại và tiếp tục telemetry.
- Gửi liên tục start/stop, target, tare, baseline và test mode; không treo.
- Lệnh cảm biến đi qua FreeRTOS queue, không gọi HX711/AI trực tiếp từ task Wi-Fi.
- JSON có `operating_state`, `alarm_cause_mask`, `bag_empty`, `scale_fault`, `drop_sensor_fault`, `finger_absent`.

## 7. Soak test

- Chạy liên tục tối thiểu 24 giờ với giọt mô phỏng có kiểm soát.
- Không reset ngoài dự kiến, không tăng RAM theo thời gian, không mất OLED/I2C.
- Lặp ít nhất 100 lần mất/khôi phục Wi-Fi và 100 lệnh điều khiển.
- Đối chiếu số giọt thật với ESP32; ghi sai số và tỷ lệ báo giả/bỏ sót.

## Bắt buộc trước khi dùng ngoài phòng thử nghiệm

- Hiệu chuẩn loadcell bằng vật chuẩn và lưu hồ sơ hệ số/sai số.
- Tách nhiễu còi bằng phần cứng; xác nhận DO không nháy theo còi.
- Bổ sung xác thực thiết bị, chống phát lại lệnh và TLS hoặc mạng cách ly tin cậy.
- Kiểm thử rủi ro, an toàn điện, EMC và quy trình lâm sàng bởi đơn vị đủ thẩm quyền.
