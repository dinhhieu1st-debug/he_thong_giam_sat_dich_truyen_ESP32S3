/* Việt hóa tập trung cho giao diện tĩnh và nội dung được tạo động. */
(() => {
  "use strict";
  const words = {
    "Console":"Bảng điều khiển","Dashboard":"Tổng quan","Beds & Rooms":"Giường và phòng","Beds and Rooms":"Giường và phòng","Beds":"Giường bệnh","Rooms":"Phòng",
    "Alerts":"Cảnh báo","Devices":"Thiết bị","System Log":"Nhật ký hệ thống","Fault reports":"Báo cáo sự cố","Bed directory":"Danh mục giường","Users":"Người dùng","My shift":"Ca trực của tôi","Sign out":"Đăng xuất",
    "Notifications":"Thông báo","Toggle dark mode":"Bật/tắt chế độ tối","No data yet":"Chưa có dữ liệu","Total Beds":"Tổng số giường","Critical":"Nguy cấp","Warning":"Cảnh báo","Stable":"Ổn định","Offline":"Ngoại tuyến",
    "Latest Alerts":"Cảnh báo mới nhất","View all →":"Xem tất cả →","Total Alerts":"Tổng cảnh báo","Critical (unacked)":"Nguy cấp (chưa xác nhận)","Warning (unacked)":"Cảnh báo (chưa xác nhận)",
    "Acknowledged":"Đã xác nhận","Unacknowledged":"Chưa xác nhận","Acknowledge":"Xác nhận","Acknowledge Alert":"Xác nhận cảnh báo","Acknowledge selected":"Xác nhận mục đã chọn","Select all on this page":"Chọn tất cả trên trang","All":"Tất cả","All rooms":"Tất cả phòng",
    "Rescan":"Quét lại","+ Add Device":"+ Thêm thiết bị","Add Device":"Thêm thiết bị","Device ID":"Mã thiết bị","Firmware library (OTA)":"Thư viện firmware (OTA)","Choose file":"Chọn tệp","No file selected":"Chưa chọn tệp","Upload":"Tải lên",
    "All types":"Tất cả loại","Vitals":"Sinh hiệu","Refresh":"Làm mới","↓ Export CSV":"↓ Xuất CSV","Time":"Thời gian","Category":"Loại","Bed":"Giường","Room":"Phòng","Level":"Mức","Message":"Nội dung",
    "Type":"Loại","Assigned Bed":"Giường được gán","Choose a room…":"Chọn phòng…","Choose a room first…":"Hãy chọn phòng trước…","Cancel":"Hủy","Add":"Thêm","Save":"Lưu","Delete":"Xóa","Remove":"Gỡ bỏ","Assign":"Gán","Status":"Trạng thái",
    "Device":"Thiết bị","Seen":"Lần cuối thấy","Version":"Phiên bản","Size":"Dung lượng","File":"Tệp","Update":"Cập nhật","Loading…":"Đang tải…","Prev":"Trước","Next":"Sau","Page":"Trang","Open":"Đang mở","Resolve":"Đã xử lý",
    "Reported problem":"Sự cố được báo","Reported by":"Người báo","Occupancy":"Tình trạng sử dụng","Add bed":"Thêm giường","Change room":"Đổi phòng","Account":"Tài khoản","Full name":"Họ và tên","Role":"Vai trò","Last sign-in":"Đăng nhập gần nhất",
    "Change password":"Đổi mật khẩu","Duty assignments":"Phân công trực","Add assignment":"Thêm phân công","Username":"Tên đăng nhập","Password":"Mật khẩu","Sign in":"Đăng nhập","Signing in…":"Đang đăng nhập…","Confirm":"Xác nhận","Create":"Tạo","OK":"Đồng ý",
    "Patient":"Bệnh nhân","Patient ID":"Mã bệnh nhân","Patient name":"Tên bệnh nhân","Empty bed":"Giường trống","No signal":"Mất tín hiệu","Signal OK":"Tín hiệu tốt","Flowing":"Đang chảy","Live vitals":"Sinh hiệu trực tiếp","LIVE VITALS":"SINH HIỆU TRỰC TIẾP",
    "Trends":"Xu hướng","Heart rate":"Nhịp tim","Heart Rate":"Nhịp tim","Drops per min":"Giọt mỗi phút","Drip Rate":"Tốc độ giọt","Drip":"Giọt","Drip vs target":"Giọt so với mục tiêu","IV bag weight":"Khối lượng túi dịch","Load cell":"Cảm biến cân","IV line":"Đường truyền dịch",
    "Monitoring":"Giám sát","MONITORING":"ĐANG GIÁM SÁT","STANDBY":"CHỜ","COLLECTING DATA":"ĐANG THU THẬP","Start monitoring":"Bắt đầu giám sát","Pause monitoring":"Tạm dừng giám sát","ACTIVE ALERT":"CẢNH BÁO ĐANG HOẠT ĐỘNG","READY":"SẴN SÀNG",
    "PATIENT":"BỆNH NHÂN","NORMAL":"BÌNH THƯỜNG","WARNING":"CẢNH BÁO","CRITICAL":"NGUY CẤP","OFFLINE":"NGOẠI TUYẾN","Empty":"Trống","Occupied":"Đang sử dụng","Updated":"Cập nhật","Discharge":"Xuất viện","Details":"Chi tiết","Close":"Đóng",
    "Normal":"Bình thường","Attention":"Cần chú ý","Alarm":"Báo động","Link Quality":"Chất lượng liên kết","Last seen":"Thấy gần nhất","Last data":"Dữ liệu gần nhất","Settings":"Cài đặt","Ward":"Khoa","Flow":"Dòng chảy","Real data":"Dữ liệu thật","Reset scale (tare)":"Đặt lại cân (trừ bì)","Set":"Đặt","Unknown":"Không xác định","UNKNOWN":"KHÔNG XÁC ĐỊNH"
  };
  const rules = [
    [/No bed data received yet\.?/gi,"Chưa nhận được dữ liệu giường bệnh."],[/No recent alerts\.?/gi,"Không có cảnh báo gần đây."],[/No alerts match the current filters\.?/gi,"Không có cảnh báo phù hợp bộ lọc."],
    [/No devices match the current filters\.?/gi,"Không có thiết bị phù hợp bộ lọc."],[/No beds match the current filters\.?/gi,"Không có giường phù hợp bộ lọc."],[/No accounts match the current search\.?/gi,"Không có tài khoản phù hợp."],
    [/No log entries match the current filters\.?/gi,"Không có nhật ký phù hợp bộ lọc."],[/No data in this period/gi,"Không có dữ liệu trong khoảng thời gian này"],[/Could not load/gi,"Không thể tải"],[/Could not read/gi,"Không thể đọc"],
    [/Search bed or room\.\.\./gi,"Tìm giường hoặc phòng..."],[/Search bed or message\.\.\./gi,"Tìm giường hoặc nội dung..."],[/Search device or bed\.\.\./gi,"Tìm thiết bị hoặc giường..."],[/Search account or name\.\.\./gi,"Tìm tài khoản hoặc họ tên..."],
    [/Updated\s+/gi,"Cập nhật "],[/Created\s+/gi,"Tạo lúc "],[/Acknowledged by/gi,"Đã xác nhận bởi"],[/Source:/gi,"Nguồn:"],[/Sensor:/gi,"Cảm biến:"],[/Channel:/gi,"Kênh:"],[/Note:/gi,"Ghi chú:"],
    [/Page (\d+) \/ (\d+)/gi,"Trang $1 / $2"],[/Showing (\d+) of (\d+)/gi,"Hiển thị $1 trên $2"],[/\bmin\b/gi,"nhỏ nhất"],[/\bavg\b/gi,"trung bình"],[/\bmax\b/gi,"lớn nhất"],
    [/Heart rate - no signal/gi,"Nhịp tim - mất tín hiệu"],[/SpO2 - no signal/gi,"SpO₂ - mất tín hiệu"],[/Immediate attention required/gi,"Cần xử lý ngay lập tức"],[/Infusion line needs checking/gi,"Cần kiểm tra đường truyền dịch"],
    [/Patient vitals are normal/gi,"Sinh hiệu bệnh nhân bình thường"],[/Heart rate \/ SpO2 lost/gi,"Mất tín hiệu nhịp tim / SpO₂"],[/Developed by the ICTU team/gi,"Phát triển bởi nhóm ICTU"],[/IV infusion monitoring/gi,"Giám sát truyền dịch"]
  ];
  function translate(value){if(value==null)return value;const src=String(value),t=src.trim();if(!t)return src;let out=words[t]||t;for(const [a,b] of rules)out=out.replace(a,b);return src.replace(t,out);}
  function element(root){if(!root||root.nodeType!==1)return;for(const a of ["title","aria-label","placeholder"])if(root.hasAttribute(a))root.setAttribute(a,translate(root.getAttribute(a)));const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let n;while((n=w.nextNode())){if(n.parentElement?.closest("script,style,code"))continue;n.nodeValue=translate(n.nodeValue);}}
  function run(){document.documentElement.lang="vi";document.title=translate(document.title);element(document.body);new MutationObserver(ms=>ms.forEach(m=>{if(m.type==="characterData"){m.target.nodeValue=translate(m.target.nodeValue);return;}if(m.type==="attributes"){element(m.target);return;}m.addedNodes.forEach(n=>n.nodeType===1?element(n):n.nodeType===3&&(n.nodeValue=translate(n.nodeValue)));})).observe(document.body,{childList:true,characterData:true,attributes:true,attributeFilter:["title","aria-label","placeholder"],subtree:true});}
  window.VI={translate,run};if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",run);else run();
})();
