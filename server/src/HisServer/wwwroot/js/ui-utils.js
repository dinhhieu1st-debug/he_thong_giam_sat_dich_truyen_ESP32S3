// Small shared rendering helpers used across every tab module.
const UiUtils = (() => {
  const STATUS_COLOR = {
    STABLE: "#1ea050",
    WARNING: "#e69119",
    CRITICAL: "#dc3c3c",
    OFFLINE: "#8a97a8"
  };

  function statusColor(status) {
    return STATUS_COLOR[(status || "").toUpperCase()] || "#8a97a8";
  }

  function statusLabel(status) {
    return ({ STABLE: "Ổn định", WARNING: "Cảnh báo", CRITICAL: "Nguy cấp", OFFLINE: "Mất kết nối",
      ONLINE: "Trực tuyến", PENDING: "Chờ kết nối", SENSORFAULT: "Lỗi cảm biến", SENSOR_FAULT: "Lỗi cảm biến",
      INFO: "Thông tin", INFORMATION: "Thông tin", ERROR: "Lỗi", DEBUG: "Gỡ lỗi" })
      [(status || "").toUpperCase()] || "Không xác định";
  }

  /* AI v2: WHICH SIDE is at fault.
   *
   * This is the single most useful thing on the card, and it is what v1 could
   * not say. One network consumed vitals and drip data together and emitted one
   * anomaly score, so "something is wrong" was the most it could ever manage.
   * Three separate models give three attributable signals, and a nurse reading
   * this badge knows whether to bring a new giving set or to go to the bedside.
   *
   * Renders nothing at all for a bed that is fine, and nothing for a device too
   * old to report it - an empty badge is better than a confident wrong one. */
  function culpritBadgeHtml(bed) {
    if (bed.monitoring === false || bed.alertsArmed === false) return "";
    // New firmware separates severity from cause. Prefer the explicit branch
    // flags; alertLevel is kept only as a legacy fallback.
    const hasBranches = bed.lineBranch || bed.patientBranch;
    if (!hasBranches && (bed.alertLevel == null || bed.alertLevel === 0)) return "";

    const both = bed.lineBranch && bed.patientBranch;
    const patient = bed.patientBranch || (!hasBranches && bed.alertLevel === 2);
    const bothCritical = both && (bed.finalAlertLevel === 3 || bed.finalAlertLevel == null);
    const spec = both || (!hasBranches && bed.alertLevel === 3)
      ? { cls: bothCritical ? "culprit-critical" : "culprit-line", text: "ĐƯỜNG TRUYỀN + SINH HIỆU",
          hint: "Đường truyền và sinh hiệu cùng bất thường; cần kiểm tra nguy cơ quá tải dịch." }
      : patient
      ? { cls: "culprit-patient", text: "SINH HIỆU",
          hint: "Sinh hiệu bất thường; đường truyền đang hoạt động bình thường." }
      : { cls: "culprit-line", text: "ĐƯỜNG TRUYỀN",
          hint: "Cần kiểm tra đường truyền; sinh hiệu đang bình thường." };

    return `<span class="culprit-badge ${spec.cls}" title="${UiUtils.escapeHtml(spec.hint)}">${spec.text}</span>`;
  }

  function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text == null ? "" : String(text);
    return div.innerHTML;
  }

  function bedLabel(value) {
    const id = String(value ?? "").replace(/^BED[-_\s]*/i, "");
    return `Giường ${escapeHtml(id || "--")}`;
  }

  // Làm sạch các cảnh báo đã được lưu bởi phiên bản máy chủ cũ. Phiên bản đó
  // từng nối cứng "(mất nhịp tim / SpO₂)" vào mọi lỗi mất tín hiệu, kể cả khi
  // kênh duy nhất bị mất là cảm biến giọt. Không sửa các cảnh báo đa nguyên
  // nhân hợp lệ; chỉ thay đúng mẫu câu sai đã biết.
  function normalizeAlertMessage(value) {
    return String(value ?? "")
      .replace(
        /Mất tín hiệu(?:\s+từ)?:\s*(?:Drip|cảm biến giọt)\s*\(mất nhịp tim\s*\/\s*SpO[₂2]\)/gi,
        "Mất tín hiệu: cảm biến giọt")
      .replace(/Mất tín hiệu(?:\s+từ)?:\s*Drip\b/gi, "Mất tín hiệu: cảm biến giọt");
  }

  function formatDateTime(value) {
    if (!value) return "--";
    const date = new Date(value.endsWith("Z") || value.includes("+") ? value : value + "Z");
    return date.toLocaleString();
  }

  function formatMetric(value, suffix) {
    return value === null || value === undefined ? "--" : `${value}${suffix || ""}`;
  }

  // Small "HR / SpO2 / Flow / Drip / Line" pill row showing per-sensor-channel
  // connectivity (green = signal present, gray = no signal / not wired up) plus
  // the IV line blocked/free-flow flag, so a nurse can see equipment problems
  // at a glance without opening the Alerts tab.
  function signalRowHtml(bed) {
    const channels = [
      ["Nhịp tim", bed.heartRateSignal],
      ["SpO₂", bed.spo2Signal],
      ["Cân", bed.flowSignal],
      ["Giọt", bed.dripRateSignal],
      ["Đường truyền", !bed.lineBlocked]
    ];
    return `<div class="signal-row">${channels.map(([label, ok]) =>
      `<span class="signal-dot ${ok ? "ok" : "lost"}" title="${label}: ${ok ? "Tín hiệu tốt" : (label === "Đường truyền" ? "Tắc hoặc chảy tự do" : "Mất tín hiệu")}">${label}</span>`
    ).join("")}</div>`;
  }

  // Every toast shown this session, newest first - a toast itself vanishes
  // after 4s, and a message glimpsed out of the corner of an eye while looking
  // at a patient is easy to miss entirely. The bell icon in the topbar reads
  // this. Session-only (no localStorage/backend): this is a "what just
  // happened" scratchpad, not an audit trail - System Log already is that.
  const MAX_TOAST_HISTORY = 30;
  const toastHistory = [];
  let unseenErrorCount = 0;

  function toastHistoryChanged() {
    document.dispatchEvent(new CustomEvent("toast-history-changed"));
  }

  // Small dismissable notification for the result of an action button (e.g.
  // "target flow rate set", "tare command sent"). Falls back to console.log
  // if the toast container isn't present in the page yet.
  function toast(message, isError) {
    toastHistory.unshift({ message, isError: !!isError, at: new Date() });
    toastHistory.length = Math.min(toastHistory.length, MAX_TOAST_HISTORY);
    if (isError) unseenErrorCount += 1;
    toastHistoryChanged();

    const container = document.getElementById("toastContainer");
    if (!container) {
      console.log(`[toast] ${message}`);
      return;
    }

    const el = document.createElement("div");
    el.className = `toast ${isError ? "error" : ""}`;
    el.textContent = message;
    container.appendChild(el);

    setTimeout(() => el.classList.add("visible"), 10);
    setTimeout(() => {
      el.classList.remove("visible");
      setTimeout(() => el.remove(), 300);
    }, 4000);
  }

  /* Replaces the browser's native confirm(), which renders as an unstyled
   * "localhost says" dialog outside the console's own theme (so it stayed
   * bright white even in dark mode) and blocks the whole tab's JS while
   * open. Returns a Promise<boolean> so callers just `await` it the same
   * way they used to read confirm()'s return value.
   *
   * message may contain "\n\n" to separate paragraphs, matching how the
   * existing confirm() call sites already wrote their text. */
  function confirm(message, opts = {}) {
    const { title = "Xác nhận", confirmLabel = "Xác nhận", cancelLabel = "Hủy", danger = false } = opts;
    return new Promise((resolve) => {
      const backdrop = document.createElement("div");
      backdrop.className = "modal-backdrop";
      const body = String(message).split("\n\n")
        .map((p) => `<p>${escapeHtml(p)}</p>`).join("");
      backdrop.innerHTML = `
        <div class="modal-card confirm-card">
          <h3>${escapeHtml(title)}</h3>
          <div class="confirm-body">${body}</div>
          <div class="modal-actions">
            <button type="button" class="btn" id="confirmCancelBtn">${escapeHtml(cancelLabel)}</button>
            <button type="button" class="btn ${danger ? "danger" : "primary"}" id="confirmOkBtn">${escapeHtml(confirmLabel)}</button>
          </div>
        </div>`;
      document.body.appendChild(backdrop);

      const settle = (result) => {
        document.removeEventListener("keydown", onKeydown);
        backdrop.remove();
        resolve(result);
      };
      const onKeydown = (e) => { if (e.key === "Escape") settle(false); };

      backdrop.querySelector("#confirmCancelBtn").addEventListener("click", () => settle(false));
      backdrop.querySelector("#confirmOkBtn").addEventListener("click", () => settle(true));
      backdrop.addEventListener("click", (e) => { if (e.target === backdrop) settle(false); });
      document.addEventListener("keydown", onKeydown);
      backdrop.querySelector("#confirmOkBtn").focus();
    });
  }

  /* Replaces the browser's native prompt(), same reasoning as confirm()
   * above. Returns a Promise<string|null> - null means cancelled, matching
   * what prompt() itself returns. */
  function prompt(message, opts = {}) {
    const { title = "Nhập giá trị", defaultValue = "", placeholder = "",
            inputType = "text", confirmLabel = "OK" } = opts;
    return new Promise((resolve) => {
      const backdrop = document.createElement("div");
      backdrop.className = "modal-backdrop";
      backdrop.innerHTML = `
        <form class="modal-card confirm-card" id="uiPromptForm">
          <h3>${escapeHtml(title)}</h3>
          <div class="confirm-body"><p>${escapeHtml(message)}</p></div>
          <input type="${escapeHtml(inputType)}" id="uiPromptInput"
                 placeholder="${escapeHtml(placeholder)}" value="${escapeHtml(defaultValue)}">
          <div class="modal-actions">
            <button type="button" class="btn" id="uiPromptCancelBtn">Hủy</button>
            <button type="submit" class="btn primary">${escapeHtml(confirmLabel)}</button>
          </div>
        </form>`;
      document.body.appendChild(backdrop);

      const input = backdrop.querySelector("#uiPromptInput");
      const settle = (result) => {
        document.removeEventListener("keydown", onKeydown);
        backdrop.remove();
        resolve(result);
      };
      const onKeydown = (e) => { if (e.key === "Escape") settle(null); };

      backdrop.querySelector("#uiPromptCancelBtn").addEventListener("click", () => settle(null));
      backdrop.querySelector("#uiPromptForm").addEventListener("submit", (e) => {
        e.preventDefault();
        settle(input.value);
      });
      backdrop.addEventListener("click", (e) => { if (e.target === backdrop) settle(null); });
      document.addEventListener("keydown", onKeydown);
      input.focus();
      input.select();
    });
  }

  function getToastHistory() {
    return toastHistory;
  }

  function getUnseenErrorCount() {
    return unseenErrorCount;
  }

  function markToastHistorySeen() {
    unseenErrorCount = 0;
    toastHistoryChanged();
  }

  // Critical > Warning > Stable > Offline, so a busy tab shows what needs
  // attention first instead of burying it alphabetically.
  const STATUS_RANK = { Critical: 0, Warning: 1, Stable: 2, Offline: 3 };
  function severityCompare(a, b) {
    const ra = STATUS_RANK[a] ?? 4, rb = STATUS_RANK[b] ?? 4;
    return ra - rb;
  }

  /* Clinical limits mirrored from the server's VitalsStatusEvaluator
   * (server/src/HisServer/Domain/VitalsStatusEvaluator.cs). The server has
   * already decided WARNING/CRITICAL by the time any of this runs - these
   * numbers are used only to WRITE the reason text for a cause the server
   * already flagged (via patientBranch/lineBranch/alertLevel/etc.), never to
   * decide the status itself. If these two files ever drift, the number
   * shown here would be wrong; a change to the real threshold must be made
   * server-side, and this comment is the reminder to update the copy here
   * too. */
  const VITALS_LIMITS = {
    spo2Critical: 90,
    spo2Warning: 95,
    heartRateLow: 60,
    heartRateHigh: 110
  };

  /* Turns one bed's already-decided flags into a list of structured,
   * human-readable causes: { type, severity, sensor, channel, reason,
   * value, threshold?, target?, weight? }.
   *
   * This never decides WARNING/CRITICAL on its own - every branch here is
   * gated on a flag the server already set (patientBranch, lineBranch,
   * lineBlocked, aeAlarm, dripAnomaly, vitalsAnomaly, alertLevel, the
   * *Signal flags). The raw values and VITALS_LIMITS above are used only to
   * explain a cause the gate already confirmed is active - e.g. "the line
   * side is flagged, and dropsPerMin > targetDropsPerMin, so write 'too
   * fast'" - never to invent a new one.
   *
   * Shared by the bed detail page's Active Alert card and (once alertType
   * is enough on its own for alert history rows, see describeAlertType
   * below) kept as the one place this mapping lives, per file, so beds.js
   * and alerts.js cannot drift into two different ideas of what a cause is. */
  function buildAlertCauses(bed) {
    const causes = [];

    function inputDetail(aiValue, rawValue, unit, percentagePoints = false) {
      if (aiValue == null || rawValue == null || !Number.isFinite(Number(aiValue))
          || !Number.isFinite(Number(rawValue))) return null;
      const difference = Number(aiValue) - Number(rawValue);
      const absolute = Math.abs(difference);
      if (absolute === 0) return `Dữ liệu mô hình khớp cảm biến (${rawValue}${unit})`;
      const percent = Number(rawValue) !== 0 ? absolute * 100 / Math.abs(Number(rawValue)) : null;
      const amount = percentagePoints ? `${absolute} điểm phần trăm` : `${absolute}${unit}`;
      return `Dữ liệu mô hình ${aiValue}${unit}; cảm biến ${rawValue}${unit}; `
        + `${difference > 0 ? "cao hơn" : "thấp hơn"} ${amount}`
        + (percent != null ? ` (${percent.toFixed(1)}%)` : "");
    }

    function targetDetail(measured, target) {
      if (measured == null || target == null || Number(target) <= 0) return null;
      const difference = Number(measured) - Number(target);
      const percent = Math.abs(difference) * 100 / Number(target);
      if (difference === 0) return `Đo được ${measured} giọt/phút, đúng mục tiêu ${target} giọt/phút`;
      return `Đo được ${measured} giọt/phút; mục tiêu ${target} giọt/phút; `
        + `${difference > 0 ? "cao hơn" : "thấp hơn"} ${Math.abs(difference)} giọt/phút (${percent.toFixed(1)}%)`;
    }

    function baselineDetail(value, baseline, unit) {
      if (value == null || baseline == null || Number(baseline) === 0) return null;
      const difference = Number(value) - Number(baseline);
      const percent = Math.abs(difference) * 100 / Math.abs(Number(baseline));
      return `So với đường cơ sở ${baseline}${unit}: ${difference === 0 ? "không lệch"
        : `${difference > 0 ? "cao hơn" : "thấp hơn"} ${Math.abs(difference)}${unit} (${percent.toFixed(1)}%)`}`;
    }

    // Alert levels are verdicts received from the device/server. The UI only
    // explains those verdicts and never calculates or changes their severity.
    const vitalsLevel = [1, 2, 3].includes(Number(bed.vitalsLevel)) ? Number(bed.vitalsLevel) : null;
    const dripLevel = [1, 2, 3].includes(Number(bed.serverDropLevel)) ? Number(bed.serverDropLevel) : null;
    const patientActive = bed.patientBranch || (vitalsLevel != null && vitalsLevel > 1);
    const lineActive = bed.lineBranch || (dripLevel != null && dripLevel > 1);
    const vitalsSignalsValid = bed.heartRateSignal !== false && bed.spo2Signal !== false
      && Number(bed.heartRate) > 0 && Number(bed.spo2) > 0;
    const dripSignalValid = bed.dripRateSignal !== false && Number(bed.dropsPerMin) > 0;
    const vitalsModelActive = (bed.aeAlarm || bed.vitalsAnomaly) && vitalsSignalsValid;
    const dripModelActive = bed.dripAnomaly && dripSignalValid;

    // Once a device reports alertLevel at all (v2 firmware), it has already
    // weighed LineBlocked against the load cell and made its own line
    // verdict - see VitalsStatusEvaluator's deviceJudgedTheLine. Re-reading
    // the raw flag here for that device would resurrect exactly the false
    // "bag running low = blocked line" alarm the load cell exists to remove.
    const deviceJudgedLine = bed.alertLevel != null;

    if (patientActive && (bed.heartRateSignal === false || bed.spo2Signal === false)) {
      const lost = [];
      if (bed.heartRateSignal === false) lost.push("Nhịp tim");
      if (bed.spo2Signal === false) lost.push("SpO₂");
      causes.push({
        type: "patient", level: 3, sensor: "MAX30102", channel: lost.join(" / "),
        reason: "Mất kết nối cảm biến; mô hình không nhận được phép đo hợp lệ",
        value: "--", signal: "MẤT"
      });
    }

    if (patientActive && bed.spo2Low && bed.spo2Signal) {
      const evaluatedSpo2 = bed.aiInputSpo2 != null ? Number(bed.aiInputSpo2) : bed.spo2;
      causes.push({
        type: "patient", level: vitalsLevel, sensor: "MAX30102", channel: "SpO₂",
        reason: "SpO₂ do mô hình đánh giá nằm ngoài giới hạn hoặc lệch đường cơ sở",
        value: evaluatedSpo2 != null ? `${evaluatedSpo2}%` : "--",
        threshold: "dưới 90% hoặc lệch đường cơ sở ít nhất 15%",
        comparison: inputDetail(evaluatedSpo2, bed.spo2, "%", true)
      });
    }

    if (patientActive && bed.heartRateAbnormal && bed.heartRateSignal) {
      const evaluatedHeartRate = bed.aiInputHeartRate != null
        ? Number(bed.aiInputHeartRate) : bed.heartRate;
      let reason = "Nhịp tim lệch đường cơ sở đã học";
      if (evaluatedHeartRate != null && bed.hrBaselineBpm != null) {
        if (evaluatedHeartRate > bed.hrBaselineBpm) reason = "Nhịp tim do mô hình đánh giá cao hơn đường cơ sở";
        else if (evaluatedHeartRate < bed.hrBaselineBpm) reason = "Nhịp tim do mô hình đánh giá thấp hơn đường cơ sở";
      }
      causes.push({
        type: "patient", level: vitalsLevel, sensor: "MAX30102", channel: "Nhịp tim", reason,
        value: evaluatedHeartRate != null ? `${evaluatedHeartRate} nhịp/phút` : "--",
        baseline: bed.hrBaselineBpm != null ? `${bed.hrBaselineBpm} nhịp/phút` : null,
        threshold: "dưới 45, trên 150 hoặc lệch đường cơ sở ít nhất 15%",
        comparison: inputDetail(evaluatedHeartRate, bed.heartRate, " nhịp/phút"),
        baselineComparison: baselineDetail(evaluatedHeartRate, bed.hrBaselineBpm, " nhịp/phút")
      });
    }

    if (patientActive && !bed.spo2Low && !bed.heartRateAbnormal
        && vitalsSignalsValid && !vitalsModelActive) {
      causes.push({
        type: "patient", level: vitalsLevel, sensor: "MAX30102", channel: "Nhịp tim / SpO₂",
        reason: "Mô hình quyết định phát hiện mẫu sinh hiệu bất thường",
        value: `${bed.aiInputHeartRate ?? "--"} nhịp/phút / ${bed.aiInputSpo2 ?? "--"}%`,
        comparison: `Cảm biến ${bed.heartRate ?? "--"} nhịp/phút / ${bed.spo2 ?? "--"}%`
      });
    }

    // Infusion line / drop side. dropsPerMin vs targetDropsPerMin only WRITES
    // "too fast"/"too slow" - it is never what decides this branch fires.
    const verifiedLineState = [2, 3, 4, 5].includes(Number(bed.lineState));
    const physicalLineCause = verifiedLineState
      || (bed.lineBlocked && dripSignalValid)
      || (lineActive && !bed.dripAnomaly && dripSignalValid);
    if (physicalLineCause) {
      const measured = bed.dropsPerMin;
      const target = bed.targetDropsPerMin;
      let reason = "Cần kiểm tra đường truyền dịch";
      if (measured != null && target != null && target > 0 && measured !== target) {
        reason = measured > target ? "Tốc độ giọt quá nhanh" : "Tốc độ giọt quá chậm";
      }
      if (bed.lineState === 2) reason = "Tắc đường truyền";
      else if (bed.lineState === 3) reason = "Chảy tự do; tốc độ giọt nguy hiểm";
      else if (bed.lineState === 5) reason = "Túi dịch đã hết";
      else if (bed.lineState === 4) reason = "Lỗi cảm biến giọt quang điện";
      else if (measured === 0) reason = "Không phát hiện giọt; dòng dịch đã dừng";
      causes.push({
        type: "line", level: dripLevel,
        sensor: "Cảm biến giọt quang điện",
        channel: "Tốc độ giọt", reason,
        value: measured != null ? `${measured} giọt/phút` : "--",
        target: target != null ? `${target} giọt/phút` : "--",
        comparison: targetDetail(measured, target),
        weight: bed.remainingMl != null ? `Còn ${bed.remainingMl} ml`
          : (bed.weightG != null ? `${bed.weightG} g trên cảm biến cân` : null),
        signal: bed.dripRateSignal ? "CÓ" : "MẤT TÍN HIỆU CẢM BIẾN GIỌT"
      });
    }

    // Chỉ dùng kết luận tổng hợp của mô hình khi thiết bị không gửi cờ chỉ rõ
    // kênh bất thường. Nếu đã biết SpO₂ hoặc nhịp tim sai, các mục phía trên
    // đã giải thích đầy đủ và không nên đếm thêm một "nguyên nhân AI" trùng lặp.
    if (vitalsModelActive && !bed.spo2Low && !bed.heartRateAbnormal) {
      causes.push({ type: "ai", severity: "warning", sensor: "Mô hình cây quyết định", channel: "Nhịp tim + SpO₂",
        reason: `Nguy cơ sinh hiệu trong 5 giây được xếp mức ${vitalsLevel || "cảnh báo"}`,
        value: bed.aiInputHeartRate != null || bed.aiInputSpo2 != null
          ? `${bed.aiInputHeartRate ?? "--"} nhịp/phút / ${bed.aiInputSpo2 ?? "--"}%` : "--",
        comparison: `Cảm biến ${bed.heartRate ?? "--"} nhịp/phút / ${bed.spo2 ?? "--"}%` });
    }
    // Tương tự, trạng thái vật lý đã xác định (tắc, chảy tự do, hết dịch,
    // lỗi cảm biến) có giá trị chẩn đoán cao hơn cảnh báo mô hình tổng quát.
    if (dripModelActive && !physicalLineCause) {
      causes.push({ type: "ai", severity: "warning", sensor: "Mô hình dự báo giọt", channel: "Tốc độ giọt",
        reason: "Dòng dịch thay đổi bất thường",
        value: bed.dropsPerMin != null ? `${bed.dropsPerMin} giọt/phút` : "--",
        comparison: targetDetail(bed.dropsPerMin, bed.targetDropsPerMin),
        weight: bed.remainingMl != null ? `Còn ${bed.remainingMl} ml` : null });
    }

    // Signal loss is only its own listed cause for a device too old to
    // report alertLevel - see VitalsStatusEvaluator.HasLostSignal, which is
    // only read on that same fallback path. Newer firmware still shows lost
    // signal in Sensor channels, it just does not count as an alert cause.
    // Các kênh đường truyền được báo riêng, tuyệt đối không ghép với HR/SpO₂.
    // Cảnh báo mất sinh hiệu đã được thêm ở đầu hàm nên không lặp lại tại đây.
    const lostLineSensors = [];
    if (lineActive || !deviceJudgedLine) {
      if (bed.flowSignal === false) lostLineSensors.push("Cảm biến cân");
      if (bed.dripRateSignal === false && Number(bed.lineState) !== 4) {
        lostLineSensors.push("Cảm biến giọt");
      }
    }
    if (lostLineSensors.length > 0) {
      causes.push({ type: "sensor", severity: "warning", sensor: "Cảm biến đường truyền",
        channel: lostLineSensors.join(", "), reason: "Mất tín hiệu", value: "--" });
    }

    return causes;
  }

  // What each alert-history row's alertType code means, for display only -
  // alert history (AlertDto) does not snapshot dropsPerMin/lineState/branch
  // flags the way a live bed does, so this is deliberately smaller than
  // buildAlertCauses above: it labels the SOURCE of a past alert from the
  // type code alone, it does not reconstruct full cause detail that was
  // never stored.
  const ALERT_TYPE_INFO = {
    SPO2_LOW_CRITICAL: { source: "Sinh hiệu", sensor: "MAX30102", channel: "SpO₂" },
    SPO2_LOW: { source: "Sinh hiệu", sensor: "MAX30102", channel: "SpO₂" },
    HEART_RATE_ABNORMAL: { source: "Sinh hiệu", sensor: "MAX30102", channel: "Nhịp tim" },
    PATIENT_DETERIORATING: { source: "Sinh hiệu", sensor: "MAX30102", channel: "Nhịp tim + SpO₂" },
    LINE_FAULT: { source: "Đường truyền", sensor: "Cảm biến giọt quang điện", channel: "Tốc độ giọt" },
    LINE_BLOCKED: { source: "Đường truyền", sensor: "Cảm biến giọt quang điện", channel: "Tốc độ giọt" },
    FLUID_OVERLOAD_SUSPECTED: { source: "Đường truyền + sinh hiệu", sensor: "Cảm biến giọt + MAX30102", channel: "Tổng hợp" },
    AE_ALARM: { source: "Mô hình trí tuệ nhân tạo", sensor: "Mô hình cây quyết định", channel: "Nhịp tim + SpO₂" },
    DRIP_MODEL_ANOMALY: { source: "Mô hình trí tuệ nhân tạo", sensor: "Mô hình dự báo giọt", channel: "Tốc độ giọt" },
    VITALS_MODEL_ANOMALY: { source: "Mô hình trí tuệ nhân tạo", sensor: "Mô hình cây quyết định", channel: "Nguy cơ sinh hiệu 5 giây" },
    SENSOR_DISCONNECTED: { source: "Cảm biến", sensor: "Cảm biến", channel: "Tín hiệu" },
    CRITICAL: { source: "ESP32-S3", sensor: "Bộ tổng hợp trên thiết bị", channel: "Tổng hợp" },
    WARNING: { source: "ESP32-S3", sensor: "Bộ tổng hợp trên thiết bị", channel: "Tổng hợp" },
    VITAL_WARNING: { source: "Sinh hiệu", sensor: "MAX30102", channel: "Tổng hợp" }
  };
  function describeAlertType(alertType) {
    return ALERT_TYPE_INFO[alertType] || { source: "Thiết bị", sensor: "ESP32-S3", channel: "—" };
  }

  // Per-tab filter state persisted across reloads. Namespaced under
  // "filters:" so it never collides with the "theme" key or anything else
  // main.js/login.js keep in localStorage.
  function loadFilterState(key, defaults) {
    try {
      return { ...defaults, ...JSON.parse(localStorage.getItem(`filters:${key}`) || "{}") };
    } catch {
      return { ...defaults };
    }
  }

  function saveFilterState(key, state) {
    localStorage.setItem(`filters:${key}`, JSON.stringify(state));
  }

  return {
    statusColor, statusLabel, bedLabel, normalizeAlertMessage, culpritBadgeHtml, escapeHtml, formatDateTime, formatMetric, signalRowHtml, toast, confirm, prompt,
    getToastHistory, getUnseenErrorCount, markToastHistorySeen,
    severityCompare, loadFilterState, saveFilterState,
    VITALS_LIMITS, buildAlertCauses, describeAlertType
  };
})();
