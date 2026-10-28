/* The technician's work queue: equipment faults reported from the bedside.
 *
 * Deliberately shows the bed number, the channel and the nurse's own words —
 * and no vitals. What a technician needs is "which box, which part, who said
 * so"; a heart rate would not change what they put in the toolbox. */
const FaultsTab = (() => {
  const CHANNEL_LABEL = {
    HR: "Cảm biến nhịp tim",
    SPO2: "Cảm biến SpO₂",
    FLOW: "Cảm biến cân",
    DROPS: "Cảm biến giọt",
    OTHER: "Khác"
  };

  const STATUS_LABEL = {
    OPEN: "Đang chờ",
    IN_PROGRESS: "Đang xử lý",
    RESOLVED: "Đã xử lý"
  };

  let reports = [];
  let showResolved = false;
  let error = null;
  let searchTerm = "";
  let channelFilter = "all";

  function matchesFilters(r) {
    if (channelFilter !== "all" && r.channel !== channelFilter) return false;
    if (searchTerm) {
      const haystack = `${r.bedId} ${r.deviceId || ""} ${r.note || ""}`.toLowerCase();
      if (!haystack.includes(searchTerm.toLowerCase())) return false;
    }
    return true;
  }

  async function load() {
    try {
      reports = await Api.getFaultReports(!showResolved);
      error = null;
    } catch (err) {
      error = err.message;
    }
    render();
    updateBadge();
  }

  /* The sidebar badge is the whole point of the queue for a technician who is
   * not looking at this tab: it is how they learn a report exists at all. */
  function updateBadge() {
    const badge = document.getElementById("faultBadge");
    if (!badge) return;
    const open = reports.filter((r) => r.status !== "RESOLVED").length;
    badge.textContent = open;
    badge.style.display = open > 0 ? "" : "none";
  }

  function rowHtml(r) {
    const canClaim = r.status === "OPEN";
    const canResolve = r.status !== "RESOLVED";

    return `
      <tr>
        <td>
          <b>${UiUtils.bedLabel(r.bedId)}</b>
          <div class="muted">${UiUtils.escapeHtml(r.deviceId || "Chưa gán thiết bị")}</div>
        </td>
        <td>${UiUtils.escapeHtml(CHANNEL_LABEL[r.channel] || r.channel)}</td>
        <td>${UiUtils.escapeHtml(r.note || "—")}</td>
        <td>
          ${UiUtils.escapeHtml(r.reportedBy)}
          <div class="muted">${UiUtils.formatDateTime(r.reportedAt)}</div>
        </td>
        <td>
          <span class="fault-status fault-${r.status.toLowerCase()}">${STATUS_LABEL[r.status] || r.status}</span>
          ${r.handledBy ? `<div class="muted">${UiUtils.escapeHtml(r.handledBy)}</div>` : ""}
          ${r.resolutionNote ? `<div class="muted">${UiUtils.escapeHtml(r.resolutionNote)}</div>` : ""}
        </td>
        <td style="text-align:right; white-space:nowrap;">
          ${canClaim ? `<button class="btn" data-claim="${r.reportId}">Nhận xử lý</button>` : ""}
          ${canResolve ? `<button class="btn primary" data-resolve="${r.reportId}">Hoàn tất</button>` : ""}
        </td>
      </tr>`;
  }

  function render() {
    const host = document.getElementById("tab-faults");
    if (!host) return;

    if (error) {
      host.innerHTML = `<div class="empty-state">Không thể tải báo cáo sự cố: ${UiUtils.escapeHtml(error)}</div>`;
      return;
    }

    const visible = reports.filter(matchesFilters);

    host.innerHTML = `
      <div class="toolbar">
        <input class="search-input" id="faultSearch" placeholder="Tìm giường, thiết bị hoặc ghi chú..." value="${UiUtils.escapeHtml(searchTerm)}">
        <button class="chip ${showResolved ? "" : "active"}" data-filter-open>Đang mở</button>
        <button class="chip ${showResolved ? "active" : ""}" data-filter-all>Gồm đã xử lý</button>
      </div>
      <div class="chip-row">
        <button class="chip ${channelFilter === "all" ? "active" : ""}" data-channel="all">Tất cả bộ phận</button>
        ${Object.entries(CHANNEL_LABEL).map(([key, label]) =>
          `<button class="chip ${channelFilter === key ? "active" : ""}" data-channel="${key}">${UiUtils.escapeHtml(label)}</button>`
        ).join("")}
      </div>
        <span class="muted">Hiển thị ${visible.length}/${reports.length}</span>
      ${reports.length === 0
        ? `<div class="empty-state">Chưa có sự cố được báo.</div>`
        : visible.length === 0
          ? `<div class="empty-state">Không có sự cố phù hợp bộ lọc.</div>`
          : `<table class="data-table">
             <thead><tr>
               <th>Giường / thiết bị</th><th>Bộ phận</th><th>Sự cố</th>
               <th>Người báo</th><th>Trạng thái</th><th></th>
             </tr></thead>
             <tbody>${visible.map(rowHtml).join("")}</tbody>
           </table>`}`;

    host.querySelector("#faultSearch")?.addEventListener("input", (e) => {
      searchTerm = e.target.value;
      render();
      // render() just rebuilt the whole toolbar from a string, which drops
      // focus from under the caret - put it back so typing isn't interrupted
      // every keystroke.
      const input = document.getElementById("faultSearch");
      if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
    });

    host.querySelectorAll("[data-channel]").forEach((btn) => {
      btn.addEventListener("click", () => {
        channelFilter = btn.getAttribute("data-channel");
        render();
      });
    });

    host.querySelector("[data-filter-open]")?.addEventListener("click", () => {
      showResolved = false; load();
    });
    host.querySelector("[data-filter-all]")?.addEventListener("click", () => {
      showResolved = true; load();
    });

    host.querySelectorAll("[data-claim]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await act(() => Api.claimFaultReport(btn.getAttribute("data-claim")), "Đã nhận xử lý");
      });
    });

    host.querySelectorAll("[data-resolve]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const note = await UiUtils.prompt("Nội dung khắc phục (không bắt buộc)",
          { title: "Hoàn tất xử lý sự cố", placeholder: "Nội dung khắc phục", confirmLabel: "Hoàn tất" });
        if (note === null) return;   // cancelled, as opposed to left blank
        await act(() => Api.resolveFaultReport(btn.getAttribute("data-resolve"), note),
                  "Đã đánh dấu là đã xử lý");
      });
    });
  }

  async function act(action, message) {
    try {
      await action();
      UiUtils.toast(message);
      await load();
    } catch (err) {
      UiUtils.toast(err.message, true);
    }
  }

  function init() {
    // Pushed live, so a report raised at a bedside appears here without the
    // technician refreshing anything.
    State.on("fault-reported", () => load());
    load();
  }

  function activate() {
    load();
  }

  return { init, activate, render };
})();
