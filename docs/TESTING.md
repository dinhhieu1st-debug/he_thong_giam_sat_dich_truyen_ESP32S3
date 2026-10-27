# Kế hoạch và báo cáo kiểm thử

## Đã xác minh tự động

Kết quả ngày 27/10/2026:

| Hạng mục | Kết quả |
|---|---|
| Firmware `esp32-s3` | Build thành công; RAM 14,3%, Flash 23,3% |
| Firmware `esp32-s3-sim` | Build thành công; RAM 14,1%, Flash 23,2% |
| Server .NET 8 Release | Build thành công, 0 lỗi |
| Unit test server | 6/6 đạt |
| `git diff --check` | Không có lỗi whitespace |

NuGet không truy cập được dịch vụ kiểm tra lỗ hổng trong sandbox nên có cảnh báo `NU1900`; dependency đã cache vẫn build được. Môi trường không có Node.js nên chưa chạy kiểm tra cú pháp JavaScript độc lập. Không coi build thành công là bằng chứng phần cứng hoạt động đúng.

## Cần kiểm thử trên phần cứng

- Khởi động đủ `BOOT → SELF_TEST → STANDBY`; tháo từng cảm biến không làm treo thiết bị.
- Đếm ít nhất 500 giọt thật, đối chiếu thủ công và ghi tỷ lệ sai/giọt bỏ sót.
- Xác nhận xung ngoài 20–200 ms bị loại và nhiễu buzzer không làm tăng bộ đếm.
- Hiệu chuẩn load cell tại 0 g, 100 g, 500 g và tải lớn nhất dự kiến.
- Phân biệt mất ngón tay với mất module I²C; kiểm tra SpO2/HR bằng thiết bị tham chiếu.
- Mất/khôi phục Wi-Fi và server ít nhất 100 lần; cảnh báo cục bộ vẫn hoạt động.
- Kiểm tra mọi scenario mô phỏng và soak test tối thiểu 24 giờ.
- Kiểm tra responsive trên điện thoại, tablet và desktop.

## Tiêu chí chấp nhận

Không có lỗi build/test; không thay GPIO/ngưỡng ngoài phê duyệt; telemetry và lệnh tương thích; không có credential trong Git; tài liệu khớp mã nguồn. Thử nghiệm thực tế phải ghi ngày, phiên bản, phần cứng, người thực hiện và bằng chứng đo.

## Chưa thể xác minh chỉ bằng môi trường phát triển

Độ chính xác cảm biến, khả năng chống nhiễu điện từ, an toàn điện, độ bền 24 giờ và hiệu quả trong bối cảnh lâm sàng. Các mục này cần thiết bị thật và quy trình được đơn vị có thẩm quyền phê duyệt.
