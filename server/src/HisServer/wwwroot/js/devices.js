const DevicesTab = (() => {
  const persisted = UiUtils.loadFilterState("devices", { typeFilter: "all" });
  let searchTerm = "";
  let typeFilter = persisted.typeFilter;
  let selectedDeviceId = null;

  // Needs-attention first: a fault or a dropped link is why someone opened
  // this tab, so it should not be buried under a page of healthy devices.
  const DEVICE_SEVERITY_RANK = { SENSORFAULT: 0, WARNING: 0, OFFLINE: 1, PENDING: 2, ONLINE: 3 };

  /* SENSOR_FAULT sits between healthy and dead on purpose, and gets its own
   * colour: the unit is alive and talking, but a probe or a cable is gone.
   * That is a different van-load of spare parts from a device that has stopped
   * answering entirely. */
  const DEVICE_STATUS_COLOR = {
    ONLINE: "#1ea050",
    SENSORFAULT: "#e08b00",
    PENDING: "#e69119",
    WARNING: "#e69119",
    OFFLINE: "#8a97a8"
  };

  const DEVICE_STATUS_LABEL = {
    ONLINE: "TRỰC TUYẾN",
    SENSORFAULT: "LỖI CẢM BIẾN",
    PENDING: "CHỜ KẾT NỐI",
    WARNING: "CẢNH BÁO",
    OFFLINE: "MẤT KẾT NỐI"
  };

  function statusKey(device) {
    return (device.status || "").toUpperCase().replace("_", "");
  }

  function matchesFilters(device) {
    if (typeFilter !== "all" && device.deviceType.toLowerCase() !== typeFilter) return false;
    if (searchTerm) {
      const haystack = `${device.deviceId} ${device.assignedBedId || ""} ${device.room || ""}`.toLowerCase();
      if (!haystack.includes(searchTerm.toLowerCase())) return false;
    }
    return true;
  }

  /* Trạng thái cập nhật firmware của từng thiết bị, đến qua SignalR.
   * Giữ ngoài State.devices vì nó cập nhật vài giây một lần trong lúc nạp, còn
   * bản ghi thiết bị thì gần như không đổi. */
  const otaByDevice = new Map();

  /* --- smooth OTA progress/ETA, patched in place -----------------------
   *
   * ota.progress from the gateway is authoritative and jumps in ~4% steps.
   * This layer only interpolates the DISPLAYED number/bar toward that real
   * value over OTA_ANIM_DURATION_MS - it never predicts beyond it, and a
   * full page render() never runs per progress tick (see applyOtaStatus).
   */
  const OTA_ANIM_DURATION_MS = 800;
  const otaAnim = new Map(); // deviceId -> anim state, see applyOtaStatus
  let otaClockTimer = null;

  function otaSessionActive(state) {
    return state === "Starting" || state === "Updating";
  }

  function otaEnsureClock() {
    if (otaClockTimer) return;
    // One shared 1Hz timer for the whole tab - never a per-device timer -
    // and it only ever touches the countdown text of devices with a tracked
    // anchor, never calls render().
    otaClockTimer = setInterval(() => {
      otaAnim.forEach((anim, deviceId) => {
        if (anim.remainAnchorSec == null) return;
        const displaySec = Math.max(0, anim.remainAnchorSec
          - Math.floor((performance.now() - anim.remainAnchorAt) / 1000));
        if (displaySec !== anim.lastShownSec) {
          anim.lastShownSec = displaySec;
          updateOtaTextNode(deviceId);
        }
      });
    }, 1000);
  }

  function otaStopClockIfIdle() {
    if (otaAnim.size === 0 && otaClockTimer) {
      clearInterval(otaClockTimer);
      otaClockTimer = null;
    }
  }

  function formatEta(totalSeconds) {
    const s = Math.max(0, Math.floor(totalSeconds));
    const hh = Math.floor(s / 3600);
    const mm = Math.floor((s % 3600) / 60);
    const ss = s % 60;
    const mmss = `${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
    return (hh > 0 ? `${hh}:${mmss}` : mmss) + " left";
  }

  /* Text for the OTA sub-line, given a device's live anim state (if any) and
   * its raw status. Used both for the very first paint (deviceCardHtml) and
   * every subsequent in-place update (updateOtaTextNode). */
  function otaProgressText(deviceId, status) {
    if (!status) return "preparing…";
    const anim = otaAnim.get(deviceId);
    const shown = anim ? Math.round(anim.displayed) : (status.progress ?? null);
    if (shown == null) return "preparing…";
    // Reached 100% but the backend has not reported Done/Failed yet: the
    // device is verifying the image, not finished - never say "done" here.
    if (shown >= 100 && status.inFlight) return "100% · verifying…";
    let text = `${shown}%`;
    if (anim && anim.remainAnchorSec != null) {
      const displaySec = Math.max(0, anim.remainAnchorSec
        - Math.floor((performance.now() - anim.remainAnchorAt) / 1000));
      text += " · " + formatEta(displaySec);
    }
    return text;
  }

  function updateOtaTextNode(deviceId) {
    const el = document.querySelector(`[data-ota-progress-text="${CSS.escape(deviceId)}"]`);
    if (!el) return;
    const text = otaProgressText(deviceId, otaByDevice.get(deviceId));
    if (el.textContent !== text) el.textContent = text;
  }

  function animateOtaNumber(deviceId, fromVal, toVal) {
    const anim = otaAnim.get(deviceId);
    if (!anim) return;
    if (anim.numberRafId) cancelAnimationFrame(anim.numberRafId);
    const start = performance.now();
    const step = (now) => {
      const current = otaAnim.get(deviceId);
      if (!current) return; // session ended mid-animation
      const t = Math.min(1, (now - start) / OTA_ANIM_DURATION_MS);
      current.displayed = fromVal + (toVal - fromVal) * t;
      updateOtaTextNode(deviceId);
      if (t < 1) {
        current.numberRafId = requestAnimationFrame(step);
      } else {
        current.displayed = toVal;
        current.numberRafId = null;
        updateOtaTextNode(deviceId);
      }
    };
    anim.numberRafId = requestAnimationFrame(step);
  }

  /* Rebuilds ONLY this device's .ota-block (state label, bar, buttons) in
   * place - used for session start/end and non-progress field changes.
   * Returns false when the card is not currently in the DOM (filtered out,
   * or no full render has happened yet), so the caller can fall back to a
   * normal render() instead of silently doing nothing. */
  function patchOtaBlock(deviceId) {
    const card = document.querySelector(`.device-card[data-device-id="${CSS.escape(deviceId)}"]`);
    const device = State.devices.get(deviceId);
    const otaBlock = card && card.querySelector(".ota-block");
    if (!card || !device || !otaBlock) return false;
    otaBlock.outerHTML = otaSectionHtml(device);
    bindOtaButtons(card);
    return true;
  }

  /* Applies one OTA status message: authoritative-progress clamping (never
   * regresses within a session, resets cleanly on a new one), ETA
   * re-anchoring, and an in-place DOM patch - never a full render() just
   * because progress ticked. */
  function applyOtaStatus(status) {
    const deviceId = status.deviceId;
    const prevStatus = otaByDevice.get(deviceId);
    otaByDevice.set(deviceId, status);

    const wasActive = prevStatus && otaSessionActive(prevStatus.state);
    const isActive = otaSessionActive(status.state);

    if (!isActive) {
      const anim = otaAnim.get(deviceId);
      if (anim) {
        if (anim.numberRafId) cancelAnimationFrame(anim.numberRafId);
        otaAnim.delete(deviceId);
        otaStopClockIfIdle();
      }
      if (!patchOtaBlock(deviceId)) render();
      return;
    }

    let anim = otaAnim.get(deviceId);
    if (!anim || !wasActive) {
      // A brand new session: progress starts clean, never clamped against
      // whatever a previous Update/Done/Failed cycle last showed.
      anim = {
        displayed: 0, target: 0, effectiveProgress: 0,
        remainAnchorSec: null, remainAnchorAt: 0, lastShownSec: null,
        numberRafId: null,
      };
      otaAnim.set(deviceId, anim);
      otaEnsureClock();
      if (!patchOtaBlock(deviceId)) { render(); return; }
    }

    if (status.progress != null) {
      const clamped = Math.min(100, Math.max(0, status.progress));
      anim.effectiveProgress = Math.max(anim.effectiveProgress, clamped); // PHẦN G: never regress
    }
    const newTarget = anim.effectiveProgress;

    if (status.remainingSeconds != null) {
      // A fresh estimate from the gateway is always the new anchor, whether
      // it went down (normal) or up (the transfer slowed) - it is an
      // estimate, not a promise.
      anim.remainAnchorSec = Math.max(0, status.remainingSeconds);
      anim.remainAnchorAt = performance.now();
      anim.lastShownSec = null; // force the 1Hz tick to repaint immediately
    }

    const fillEl = document.querySelector(`[data-ota-progress-fill="${CSS.escape(deviceId)}"]`);
    if (!fillEl) { patchOtaBlock(deviceId); return; }

    if (newTarget !== anim.target) {
      const from = anim.displayed;
      anim.target = newTarget;
      fillEl.style.width = newTarget + "%"; // CSS transition (app.css) animates this
      animateOtaNumber(deviceId, from, newTarget);
    } else {
      updateOtaTextNode(deviceId);
    }
  }

  State.on("ota-status", (status) => {
    if (!status || !status.deviceId) return;
    applyOtaStatus(status);
  });

  /* UpToDate and Done are NOT the same fact and must not read the same:
   * UpToDate means "this device's firmware happens to already be the newest
   * offered" - true for a device that has never been touched. Done means "an
   * update THIS device just ran finished successfully". Two cards both
   * showing a short green word here is exactly how a demo reads "both devices
   * were just updated" when only one actually was - see OtaStatusRegistry for
   * the server-side half of this (Done is refused without a solicited update
   * in progress, so this label is never wrong even under a stray gateway
   * message). */
  const OTA_LABEL = {
    Unknown:  { text: "Chưa kiểm tra",       cls: "ota-idle" },
    UpToDate: { text: "Phiên bản mới nhất",  cls: "ota-ok" },
    Available:{ text: "Có bản cập nhật",      cls: "ota-avail" },
    Starting: { text: "Đang khởi tạo…",       cls: "ota-busy" },
    Updating: { text: "Đang cài đặt",         cls: "ota-busy" },
    Done:     { text: "Cập nhật thành công",  cls: "ota-ok" },
    Failed:   { text: "Cập nhật thất bại",    cls: "ota-fail" },
  };

  function otaSectionHtml(device) {
    const ota = otaByDevice.get(device.deviceId);
    const state = ota?.state || "Unknown";
    const spec = OTA_LABEL[state] || OTA_LABEL.Unknown;
    const id = UiUtils.escapeHtml(device.deviceId);
    const otaMessage = ota?.message || "";
    const needsBootloaderRescue = ota?.installedVersion <= 2
      && /(?:ABORT|0x95)/i.test(otaMessage);

    /* Trong lúc nạp thì KHÔNG hiện nút Cập nhật.
     *
     * Bấm lần thứ hai sẽ khởi động một lượt truyền ảnh chồng lên lượt đang
     * chạy - đó là cách duy nhất tính năng này có thể để lại một thiết bị đầu
     * giường với nửa cái firmware. Server cũng từ chối, nhưng nút không nên
     * mời người ta bấm ngay từ đầu. */
    const busy = ota?.inFlight === true;

    /* The bar/number/countdown below are the DOM this OTA session animates
     * in place (see otaAnim/applyOtaStatus) - width and text are mutated
     * directly on these exact nodes on every progress tick, never rebuilt,
     * so the CSS transition on .ota-bar-fill actually gets to run. Initial
     * width/text come from otaAnim if a session is already tracked (so a
     * full render mid-session does not reset the animation), else from the
     * raw status. */
    const anim = otaAnim.get(device.deviceId);
    const initialWidth = anim ? anim.target : (ota?.progress ?? 0);
    const initialText = otaProgressText(device.deviceId, ota);
    const bar = busy
      ? `<div class="ota-bar" data-ota-progress-device="${id}"><div class="ota-bar-fill" data-ota-progress-fill="${id}" style="width:${initialWidth}%;"></div></div>
         <div class="ota-sub" data-ota-progress-text="${id}">${initialText}</div>
         <div class="ota-warn">Đang cài phần mềm — không ngắt nguồn.</div>`
      : "";

    const buttons = busy ? "" : `
      <div class="inline-form ota-actions">
        <button type="button" class="btn" data-ota-check="${id}">Kiểm tra cập nhật</button>
        ${state === "Available"
          ? `<button type="button" class="btn primary" data-ota-update="${id}">Cập nhật</button>`
          : ""}
      </div>`;

    return `
      <div class="ota-block">
        <div class="ota-head">
          <span class="ota-label">Phần mềm thiết bị</span>
          <span class="ota-state ${spec.cls}">${spec.text}</span>
        </div>
        ${otaMessage ? `<div class="ota-sub">${UiUtils.escapeHtml(otaMessage)}</div>` : ""}
        ${needsBootloaderRescue
          ? `<div class="ota-warn">Thiết bị phiên bản 2 chưa có bộ nạp hỗ trợ lưu trữ. Cần nạp ảnh cứu hộ phiên bản 3 qua J-Link một lần trước khi cập nhật OTA.</div>`
          : ""}
        ${bar}
        ${buttons}
      </div>`;
  }

  function deviceCardHtml(device) {
    const key = statusKey(device);
    const color = DEVICE_STATUS_COLOR[key] || "#8a97a8";
    return `
      <div class="device-card" data-device-id="${UiUtils.escapeHtml(device.deviceId)}">
        <div class="row-top">
          <div><div class="device-id">${UiUtils.escapeHtml(device.deviceId)}</div><div class="device-type">${UiUtils.escapeHtml(device.deviceType.toUpperCase())}</div></div>
          <span class="status-chip" style="background:${color};">${DEVICE_STATUS_LABEL[key] || key}</span>
        </div>
        <div class="meta-row">
          <span>Giường: ${UiUtils.escapeHtml(device.assignedBedId || "--")}</span>
          <span>Phòng: ${UiUtils.escapeHtml(device.room || "--")}</span>
        </div>
        <div class="meta-row">
          <span>Dữ liệu gần nhất: ${device.lastDataAt ? UiUtils.formatDateTime(device.lastDataAt) : "--"}</span>
        </div>
        ${device.channelsLost
          ? `<div class="meta-row device-fault-line">Mất tín hiệu: ${UiUtils.escapeHtml(device.channelsLost)}</div>`
          : ""}
        ${otaSectionHtml(device)}
      </div>`;
  }

  /* Which device the detail panel is currently BUILT for.
   *
   * A bedside sensor reports about once a second, and every report used to
   * rebuild this whole panel: the log flashed back to "Loading…" once a
   * second, and anything half-typed in the form below it was wiped. So the
   * panel is built once per selected device, and the handful of fields that
   * really do change are written in place afterwards. */
  let builtDetailId = null;

  function detailVolatileHtml(device) {
    return {
      // ESP32-S3 reports the Wi-Fi RSSI in dBm with every telemetry frame.
      detailLinkQuality: UiUtils.formatMetric(device.linkQuality, " dBm"),
      detailLastSeen:`Kết nối gần nhất: ${UiUtils.formatDateTime(device.lastSeenAt)}`,
      detailLastData:`Dữ liệu gần nhất: ${device.lastDataAt ? UiUtils.formatDateTime(device.lastDataAt) : "--"}`,
    };
  }

  function renderDetail() {
    const panel = document.getElementById("deviceDetailPanel");
    const device = selectedDeviceId ? State.devices.get(selectedDeviceId) : null;
    if (!device) {
      panel.style.display = "none";
      builtDetailId = null;
      return;
    }

    /* Same device as last time: touch only the live numbers and leave the log,
     * the form and the caret exactly where they are. */
    if (builtDetailId === device.deviceId) {
      const fields = detailVolatileHtml(device);
      for (const [id, text] of Object.entries(fields)) {
        const el = document.getElementById(id);
        if (el && el.textContent !== text) el.textContent = text;
      }
      return;
    }

    builtDetailId = device.deviceId;
    panel.style.display = "block";
    panel.innerHTML = `
      <h3>${UiUtils.escapeHtml(device.deviceId)}</h3>
      <div class="sub">${UiUtils.escapeHtml(device.deviceType.toUpperCase())} · ${DEVICE_STATUS_LABEL[statusKey(device)] || "CHƯA XÁC ĐỊNH"}</div>
      <div class="metric-row">
        <div class="metric"><b id="detailLinkQuality">${UiUtils.formatMetric(device.linkQuality, "/255")}</b><span>Chất lượng kết nối</span></div>
      </div>
      <div class="bed-updated">EUI-64: ${UiUtils.escapeHtml(device.eui64 || "--")}</div>
      <div class="bed-updated" id="detailLastSeen">Kết nối gần nhất: ${UiUtils.formatDateTime(device.lastSeenAt)}</div>
      <div class="bed-updated" id="detailLastData">Dữ liệu gần nhất: ${device.lastDataAt ? UiUtils.formatDateTime(device.lastDataAt) : "--"}</div>
      ${device.channelsLost
        ? `<div class="bed-updated device-fault-line">Mất tín hiệu: ${UiUtils.escapeHtml(device.channelsLost)}</div>`
        : ""}
      <div class="section-title" style="margin-top:14px;">Nhật ký thiết bị</div>
      <div id="deviceEvents"><span class="muted">Đang tải…</span></div>
      <form id="editDeviceForm">
        <label>Giường được gán</label>
        <input type="text" id="editDeviceBedId" value="${UiUtils.escapeHtml(device.assignedBedId || "")}">
        <label>Phòng</label>
        <input type="text" id="editDeviceRoom" value="${UiUtils.escapeHtml(device.room || "")}">
        <label>Trạng thái</label>
        <div class="bed-updated">
          Hiện tại: ${DEVICE_STATUS_LABEL[statusKey(device)] || (device.status || "").toUpperCase()}
          — Trực tuyến, lỗi cảm biến và ngoại tuyến được tự động xác định từ dữ liệu trực tiếp.
        </div>
        <select id="editDeviceStatus">
          ${["Pending", "Warning"].map((s) =>
            `<option value="${s}" ${s.toUpperCase() === (device.status || "").toUpperCase() ? "selected" : ""}>${s === "Pending" ? "Chờ duyệt" : "Cảnh báo"}</option>`).join("")}
        </select>
        <button type="submit" class="btn primary">Lưu</button>
        <button type="button" class="btn" id="deleteDeviceBtn">Xóa thiết bị</button>
      </form>`;

    loadDeviceEvents(device.deviceId);

    document.getElementById("editDeviceForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const saveBtn = e.target.querySelector("button[type=submit]");
      saveBtn.disabled = true;
      try {
        await Api.updateDevice(device.deviceId, {
          deviceId: device.deviceId,
          deviceType: device.deviceType,
          assignedBedId: document.getElementById("editDeviceBedId").value.trim() || null,
          room: document.getElementById("editDeviceRoom").value.trim() || null,
          status: document.getElementById("editDeviceStatus").value,
          eui64: device.eui64
        });
        UiUtils.toast(`Đã lưu thiết bị ${device.deviceId}`);
        /* The push back over SignalR (DeviceUpdated) lands in State.devices
         * and fires a fresh render(), but renderDetail() only patches the
         * "volatile" fields for a panel already built for this device -
         * room/status just typed here would otherwise sit stale in the
         * header until the panel is closed and reopened. Forcing a rebuild
         * (not calling renderDetail() here, which would still read the OLD
         * `device` captured in this closure - let the incoming SignalR
         * update trigger it with fresh data). */
        builtDetailId = null;
      } catch (err) {
        UiUtils.toast(err.message, true);
      } finally {
        saveBtn.disabled = false;
      }
    });

    document.getElementById("deleteDeviceBtn").addEventListener("click", async () => {
      /* Deleting used to happen on one click, with nothing said about what it
       * meant. A device that is currently sending data is not a stale entry to
       * tidy up - it is a monitor on a bed - so the warning says which bed, and
       * says out loud that the row comes back by itself rather than leaving the
       * reader to fear they have broken something permanently. */
      const live = device.lastDataAt
        && (Date.now() - new Date(device.lastDataAt).getTime()) < 120000;

      const warning = live
        ? `${device.deviceId} đang gửi dữ liệu`
          + `${device.assignedBedId ? ` cho ${UiUtils.bedLabel(device.assignedBedId)}` : ""}.\n\n`
          + `Thao tác này chỉ xóa bản ghi; thiết bị vẫn hoạt động và sẽ tự đăng ký lại `
          + `khi gửi dữ liệu Wi-Fi. Sau đó cần gán thiết bị lại cho giường.\n\n`
          + `Bạn vẫn muốn xóa?`
        : `Xóa bản ghi của thiết bị ${device.deviceId}?\n\n`
          + `Nếu ESP32-S3 vẫn gửi dữ liệu qua Wi-Fi, thiết bị sẽ xuất hiện lại ở trạng thái chưa gán.`;

      if (!(await UiUtils.confirm(warning, { title: "Xóa thiết bị?", confirmLabel: "Xóa", danger: true }))) return;

      try {
        await Api.deleteDevice(device.deviceId);
        State.removeDevice(device.deviceId);
        selectedDeviceId = null;
        UiUtils.toast(`Đã xóa thiết bị ${device.deviceId}`);
        render();
      } catch (err) {
        UiUtils.toast(err.message, true);
      }
    });
  }

  /* ESP32-S3 devices sending Wi-Fi telemetry but not assigned to a bed yet.
   *
   * They are pulled to the top rather than left to sort in among the rest:
   * an unassigned device forwards no vitals, so it is the one thing on this
   * screen that needs someone to act. */
  function pendingBannerHtml() {
    /* Only bedside sensors. A gateway serves a ROOM and legitimately has no
     * bed, so listing gateways here would put three rows that need no action
     * next to the one that does - and a list where most entries are noise
     * stops being read. */
    const pending = Array.from(State.devices.values())
      .filter((d) => !d.assignedBedId && (d.deviceType || "").toUpperCase() === "ESP32S3")
      .sort((a, b) => (b.lastSeenAt || "").localeCompare(a.lastSeenAt || ""));

    if (pending.length === 0) return "";

    const beds = Array.from(State.beds.values())
      .sort((a, b) => a.bedId.localeCompare(b.bedId));

    const rows = pending.map((d) => `
      <tr>
        <td><b>${UiUtils.escapeHtml(d.deviceId)}</b></td>
        <td class="muted">${d.lastSeenAt ? UiUtils.formatDateTime(d.lastSeenAt) : "—"}</td>
        <td>
          <select class="search-input" data-assign-bed="${UiUtils.escapeHtml(d.deviceId)}" style="max-width:170px;">
            <option value="">Chọn giường…</option>
            ${beds.map((b) => `<option value="${UiUtils.escapeHtml(b.bedId)}">${UiUtils.escapeHtml(b.bedId)} · ${UiUtils.escapeHtml(b.room)}</option>`).join("")}
          </select>
        </td>
        <td><button class="btn primary" data-assign-device="${UiUtils.escapeHtml(d.deviceId)}">Gán</button></td>
      </tr>`).join("");

    return `
      <div class="pending-devices">
        <div class="section-title" style="margin-top:0;">
          Thiết bị mới đang chờ gán (${pending.length})
        </div>
        <div class="muted" style="margin-bottom:8px;">
          ESP32-S3 tự xuất hiện tại đây khi máy chủ nhận được dữ liệu Wi-Fi.
          Hãy gán thiết bị cho một giường để bắt đầu lưu dữ liệu.
        </div>
        <table class="data-table">
          <thead><tr><th>Thiết bị</th><th>Lần cuối</th><th>Giường</th><th></th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  }

  async function assignDevice(deviceId) {
    const select = document.querySelector(`[data-assign-bed="${CSS.escape(deviceId)}"]`);
    const bedId = select ? select.value : "";
    if (!bedId) {
      UiUtils.toast("Hãy chọn giường trước", true);
      return;
    }

    const device = State.devices.get(deviceId);
    const bed = State.beds.get(bedId);
    try {
      await Api.updateDevice(deviceId, {
        deviceId,
        deviceType: device.deviceType,
        assignedBedId: bedId,
        // The room comes from the bed, not from a second thing to type: a
        // device assigned to BED-101 is in whatever room BED-101 is in.
        room: bed ? bed.room : device.room,
        status: "Online",
        eui64: device.eui64 || deviceId
      });
      UiUtils.toast(`Đã gán ${deviceId} cho ${UiUtils.bedLabel(bedId)}`);
      State.setDevices(await Api.getDevices());
    } catch (err) {
      UiUtils.toast(err.message, true);
    }
  }

  /* Firmware events read as sentences rather than as enum names, and are
   * marked so they stand out in a log that is mostly joins and faults - "what
   * firmware is this bed on, and when did it change" is the question this page
   * gets asked after an update goes wrong. */
  const FIRMWARE_EVENTS = {
    FirmwareUpdateStarted: "Đã bắt đầu cập nhật phần mềm",
    FirmwareUpdated:       "Đã cập nhật phần mềm",
    FirmwareUpdateFailed:  "Cập nhật phần mềm thất bại",
  };

  /* The technician's log. Deliberately not the System Log, which carries SpO2
   * and heart rate in every row - this one records what happened to the
   * equipment and nothing about the patient. */
  async function loadDeviceEvents(deviceId) {
    const host = document.getElementById("deviceEvents");
    if (!host) return;
    try {
      const events = await Api.getDeviceEvents(deviceId);

      /* The panel may have been closed, or another device selected, while this
       * request was in flight. Writing the answer now would drop one device's
       * log into another device's panel. */
      if (selectedDeviceId !== deviceId) return;

      const html = events.length === 0
        ? `<span class="muted">Chưa ghi nhận sự kiện.</span>`
        : events.map((e) => `
            <div class="device-event">
              <span class="device-event-type${FIRMWARE_EVENTS[e.eventType] ? " device-event-fw" : ""}">${
                UiUtils.escapeHtml(FIRMWARE_EVENTS[e.eventType] || e.eventType.replace("_", " "))}</span>
              <span class="muted">${UiUtils.formatDateTime(e.occurredAt)}</span>
              ${e.detail ? `<div class="muted">${UiUtils.escapeHtml(e.detail)}</div>` : ""}
            </div>`).join("");

      /* Only touch the DOM when the log actually changed. A periodic refresh
       * that rewrites identical HTML still kills the user's text selection and
       * restarts any CSS transition - which is exactly what "nháy nháy" is. */
      if (host.innerHTML !== html) host.innerHTML = html;
    } catch (err) {
      if (selectedDeviceId !== deviceId) return;
      /* Keep whatever is already on screen; replacing a log the technician is
       * reading with an error because one poll failed is worse than a log that
       * is a few seconds stale. */
      if (!host.querySelector(".device-event")) {
        host.innerHTML = `<span class="muted">Không thể tải nhật ký thiết bị.</span>`;
      }
    }
  }

  /* The log still needs to pick up new events on its own - just not at the rate
   * the sensor reports. Every 15 seconds, and silently. */
  const DEVICE_LOG_REFRESH_MS = 15000;
  setInterval(() => {
    if (selectedDeviceId && builtDetailId === selectedDeviceId) {
      loadDeviceEvents(selectedDeviceId);
    }
  }, DEVICE_LOG_REFRESH_MS);

  /* Redraws the "waiting to be assigned" banner without stealing the dropdown
   * out from under the person using it.
   *
   * The banner used to be rewritten on every render - which is once a second,
   * because the "Seen" column shows a live timestamp. Opening the bed dropdown
   * and rebuilding its <select> a moment later closes it instantly, so it was
   * simply impossible to pick a bed. Two guards:
   *
   *   1. If the focus is inside the banner, someone is working in it. Leave it
   *      completely alone.
   *   2. Otherwise carry any half-made choice across the rewrite, so a
   *      selection made and not yet submitted survives the next tick. */
  function renderPendingBanner() {
    const banner = document.getElementById("pendingDevices");
    if (!banner) return;

    if (banner.contains(document.activeElement)) return;

    const chosen = new Map();
    banner.querySelectorAll("[data-assign-bed]").forEach((sel) => {
      if (sel.value) chosen.set(sel.getAttribute("data-assign-bed"), sel.value);
    });

    const html = pendingBannerHtml();
    if (banner.innerHTML !== html) banner.innerHTML = html;

    chosen.forEach((bedId, deviceId) => {
      const sel = banner.querySelector(`[data-assign-bed="${CSS.escape(deviceId)}"]`);
      if (sel) sel.value = bedId;
    });
  }

  /* --- the firmware library ------------------------------------------------
   *
   * What a technician can see about an image is read out of the FILE, not out
   * of its name, so a misleading filename cannot identify another platform. */
  const OTA_KNOWN_MFG = {};

  async function renderOtaLibrary() {
    const host = document.getElementById("otaImageList");
    if (!host) return;

    let images;
    try {
      images = await Api.otaImages();
    } catch (err) {
      host.innerHTML = `<span class="muted">Không thể đọc thư viện phần mềm thiết bị.</span>`;
      return;
    }

    if (images.length === 0) {
      host.innerHTML = `<span class="muted">Chưa có tệp phần mềm thiết bị. `
        + `Hãy tải lên tệp .ota để sử dụng chức năng kiểm tra cập nhật.</span>`;
      return;
    }

    host.innerHTML = `
      <table class="data-table">
        <tr><th>Tệp</th><th>Thiết bị</th><th>Phiên bản</th><th>Dung lượng</th><th></th></tr>
        ${images.map((i) => `
          <tr>
            <td><b>${UiUtils.escapeHtml(i.fileName)}</b>
                <div class="muted">${UiUtils.escapeHtml(i.headerText || "")}</div></td>
            <td>${OTA_KNOWN_MFG[i.manufacturerCode]
                  ? UiUtils.escapeHtml(OTA_KNOWN_MFG[i.manufacturerCode])
                  : `<span class="ota-fail">Mã nhà sản xuất chưa xác định: ${i.manufacturerCode}</span>`}</td>
            <td>v${i.fileVersion}</td>
            <td class="muted">${Math.round(i.sizeBytes / 1024)} KB</td>
            <td>${i.isProtected ? `<span class="muted">Bản cầu nối bắt buộc</span> ` : ""}<button class="btn" data-ota-del="${UiUtils.escapeHtml(i.fileName)}" data-ota-protected="${i.isProtected ? "1" : "0"}">Xóa</button></td>
          </tr>`).join("")}
      </table>`;

    host.querySelectorAll("[data-ota-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const name = btn.getAttribute("data-ota-del");
        const protectedImage = btn.getAttribute("data-ota-protected") === "1";

        if (protectedImage) {
          if (!(await UiUtils.confirm(
                     "Tệp này đang được một chính sách OTA sử dụng.\n"
                     + "Xóa tệp có thể làm gián đoạn cập nhật cho thiết bị dùng phiên bản cũ.\n"
                     + "Bạn vẫn muốn xóa?",
                     { title: "Xóa tệp cầu nối bắt buộc?", confirmLabel: "Xóa", danger: true }))) return;
        } else if (!(await UiUtils.confirm(`Xóa ${name} khỏi thư viện phần mềm thiết bị?\n\n`
                   + `Thiết bị đang dùng phiên bản này không bị ảnh hưởng, nhưng hệ thống sẽ không cung cấp tệp này cho các lần cập nhật sau.`,
                   { title: "Xóa tệp phần mềm thiết bị?", confirmLabel: "Xóa", danger: true }))) return;

        try {
          await Api.otaDeleteImage(name, protectedImage);
          renderOtaLibrary();
        } catch (err) { UiUtils.toast(err.message, true); }
      });
    });
  }

  /* Binds the "Check for update" / "Update" buttons within `scope` - the
   * whole grid after a full render(), or just one card after patchOtaBlock()
   * rebuilt a single .ota-block. */
  function bindOtaButtons(scope) {
    scope.querySelectorAll("[data-ota-check]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-ota-check");
        btn.disabled = true;
        try {
          await Api.otaCheck(id);
          UiUtils.toast(`${id}: đang kiểm tra phiên bản mới`);
        } catch (err) {
          UiUtils.toast(`Không thể kiểm tra: ${err.message}`);
          btn.disabled = false;
        }
      });
    });

    scope.querySelectorAll("[data-ota-update]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-ota-update");
        /* Nạp firmware mất vài phút và không huỷ giữa chừng được, nên hỏi lại
         * một lần. Đây là thao tác duy nhất ở trang này có thể làm một giường
         * ngừng theo dõi. */
        if (!(await UiUtils.confirm(
              `Cập nhật phần mềm cho ${id}?\n\n` +
              `Quá trình mất vài phút và không thể dừng sau khi bắt đầu. ` +
              `Không ngắt nguồn thiết bị trong lúc cập nhật.`,
              { title: "Cập nhật phần mềm thiết bị?", confirmLabel: "Cập nhật", danger: true }))) {
          return;
        }
        btn.disabled = true;
        try {
          await Api.otaUpdate(id);
          UiUtils.toast(`${id}: đã bắt đầu cập nhật`);
        } catch (err) {
          UiUtils.toast(`Không thể bắt đầu: ${err.message}`);
          btn.disabled = false;
        }
      });
    });
  }

  function render() {
    const total = State.devices.size;
    const devices = Array.from(State.devices.values())
      .filter(matchesFilters)
      .sort((a, b) => {
        const ra = DEVICE_SEVERITY_RANK[statusKey(a)] ?? 4, rb = DEVICE_SEVERITY_RANK[statusKey(b)] ?? 4;
        return ra - rb || a.deviceId.localeCompare(b.deviceId);
      });
    const grid = document.getElementById("devicesGrid");
    const banner = document.getElementById("pendingDevices");
    renderPendingBanner();

    grid.innerHTML = devices.length === 0
      ? `<div class="empty-state">Không có thiết bị phù hợp bộ lọc.</div>`
      : devices.map(deviceCardHtml).join("");

    const countEl = document.getElementById("devicesCount");
    if (countEl) countEl.textContent = devices.length === total ? `${total} thiết bị` : `Hiển thị ${devices.length}/${total}`;

    bindOtaButtons(grid);

    document.querySelectorAll("[data-assign-device]").forEach((btn) => {
      btn.addEventListener("click", () => assignDevice(btn.getAttribute("data-assign-device")));
    });

    grid.querySelectorAll(".device-card").forEach((card) => {
      card.addEventListener("click", () => {
        selectedDeviceId = card.getAttribute("data-device-id");
        renderDetail();
      });
    });

    renderDetail();
  }

  async function loadInitial() {
    const devices = await Api.getDevices();

    /* Firmware state before the first render: progress only arrives over
     * SignalR, so a page opened while a device is being flashed would show it
     * as never checked - and offer the Update button - until the next push. */
    try {
      for (const status of await Api.otaStatuses()) {
        if (status?.deviceId) otaByDevice.set(status.deviceId, status);
      }
    } catch (err) {
      console.warn("Could not load the initial firmware state", err);
    }

    State.setDevices(devices);
  }

  function applyTypeFilterChip() {
    document.querySelectorAll("#deviceTypeFilters .chip").forEach((chip) => {
      chip.classList.toggle("active", chip.getAttribute("data-filter") === typeFilter);
    });
  }

  function init() {
    State.on("devices-changed", render);
    State.on("device-discovered", (device) => {
      UiUtils.toast(`Thiết bị mới đã kết nối: ${device.deviceId}`);
    });

    applyTypeFilterChip();

    document.getElementById("deviceSearch").addEventListener("input", (e) => {
      searchTerm = e.target.value;
      render();
    });

    document.getElementById("deviceTypeFilters").addEventListener("click", (e) => {
      const f = e.target.getAttribute("data-filter");
      if (f) {
        typeFilter = f;
        UiUtils.saveFilterState("devices", { typeFilter });
        applyTypeFilterChip();
        render();
      }
    });

    document.getElementById("rescanDevicesBtn")?.addEventListener("click", async () => {
      /* Requests a refresh of device discovery. ESP32-S3 devices normally
       * register automatically through their direct Wi-Fi/TCP stream. */
      try {
        const result = await Api.rescanDevices();
        UiUtils.toast(result.gateways > 0
          ? `Đã gửi yêu cầu quét tới ${result.gateways} bộ điều phối`
          : "Hiện không có bộ điều phối nào kết nối", result.gateways === 0);
        setTimeout(async () => State.setDevices(await Api.getDevices()), 3000);
      } catch (err) {
        UiUtils.toast(err.message, true);
      }
    });

    /* Room -> bed, filled from the beds that actually exist. Typing either by
     * hand was how a device ended up assigned to a bed nobody had created,
     * reporting to a dashboard nobody was looking at. */
    function fillRoomChoices() {
      const roomSel = document.getElementById("newDeviceRoom");
      const rooms = [...new Set(Array.from(State.beds.values())
                                     .map((b) => b.room)
                                     .filter(Boolean))].sort();

      roomSel.innerHTML = `<option value="">Chọn phòng…</option>`
        + rooms.map((r) => `<option value="${UiUtils.escapeHtml(r)}">${UiUtils.escapeHtml(r)}</option>`).join("");
    }

    function fillBedChoices(room) {
      const bedSel = document.getElementById("newDeviceBedId");
      if (!room) {
        bedSel.disabled = true;
        bedSel.innerHTML = `<option value="">Hãy chọn phòng trước…</option>`;
        return;
      }

      /* Beds that already have a device are shown but marked, rather than
       * hidden: "the bed I want is missing from the list" is a worse puzzle
       * than "that bed is taken". */
      const taken = new Set(Array.from(State.devices.values())
                                 .map((d) => d.assignedBedId)
                                 .filter(Boolean));

      const beds = Array.from(State.beds.values())
        .filter((b) => b.room === room)
        .sort((a, b) => a.bedId.localeCompare(b.bedId));

      bedSel.disabled = false;
      bedSel.innerHTML = `<option value="">Chưa gán giường</option>`
        + beds.map((b) => `<option value="${UiUtils.escapeHtml(b.bedId)}">`
                        + `${UiUtils.bedLabel(b.bedId)}${taken.has(b.bedId) ? " · đã có thiết bị" : ""}`
                        + `</option>`).join("");
    }

    document.getElementById("newDeviceRoom").addEventListener("change", (e) => {
      fillBedChoices(e.target.value);
    });

    document.getElementById("otaFileInput")?.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      document.getElementById("otaFileName").textContent = file ? file.name : "Chưa chọn tệp";
    });

    document.getElementById("otaUploadBtn")?.addEventListener("click", async () => {
      const input = document.getElementById("otaFileInput");
      const file = input.files && input.files[0];
      if (!file) { UiUtils.toast("Chưa chọn tệp .ota", true); return; }

      const btn = document.getElementById("otaUploadBtn");
      btn.disabled = true;
      try {
        const image = await Api.otaUploadImage(file);
        /* Echo back what the FILE says, not what it is called - that is the
         * whole point of validating the header server-side. */
        UiUtils.toast(`Đã tải lên: ${image.headerText || image.fileName} `
                    + `(mã ${image.manufacturerCode}, phiên bản ${image.fileVersion})`);
        input.value = "";
        document.getElementById("otaFileName").textContent = "Chưa chọn tệp";
        renderOtaLibrary();
      } catch (err) {
        UiUtils.toast(err.message, true);
      } finally {
        btn.disabled = false;
      }
    });

    document.getElementById("addDeviceBtn").addEventListener("click", () => {
      fillRoomChoices();
      fillBedChoices("");
      document.getElementById("addDeviceModal").classList.remove("hidden");
    });

    document.getElementById("addDeviceForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const deviceId = document.getElementById("newDeviceId").value.trim();
      if (!deviceId) return;
      const submitBtn = e.target.querySelector("button[type=submit]");
      if (submitBtn) submitBtn.disabled = true;
      try {
        const device = await Api.createDevice({
          deviceId,
          deviceType: document.getElementById("newDeviceType").value,
          assignedBedId: document.getElementById("newDeviceBedId").value || null,
          room: document.getElementById("newDeviceRoom").value || null,
          status: "Pending",
          eui64: null
        });
        State.upsertDevice(device);
        document.getElementById("addDeviceModal").classList.add("hidden");
        document.getElementById("addDeviceForm").reset();
      } catch (err) {
        /* Most likely cause: deviceId already exists (409) - the form stays
         * open with what was typed so the technician can just fix the id,
         * instead of losing the room/bed/type they already picked. */
        UiUtils.toast(err.message, true);
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    loadInitial();
    renderOtaLibrary();
  }

  /* Public jump-to-device, mirroring BedsTab.openBed - used by global search
   * so it does not need to duplicate the selection/render logic. */
  function openDevice(deviceId) {
    if (!State.devices.has(deviceId)) return;
    selectedDeviceId = deviceId;
    renderDetail();
  }

  return { init, render, openDevice };
})();
