/* "My shift" - the shift view.
 *
 * Answers the question a nurse actually has at handover: which beds am I
 * responsible for right now, who is in them, and is any of them in trouble.
 * The roster does not restrict anything - every bed stays reachable from the
 * ward tabs - so this page is a shortcut, not a wall. */
const ProfileTab = (() => {
  const REFRESH_MS = 10000;

  let data = null;
  let error = null;
  let timer = null;

  async function load() {
    try {
      data = await Api.getMyAssignment();
      error = null;
    } catch (err) {
      error = err.message;
    }
    render();
  }

  function statusChip(status) {
    const color = UiUtils.statusColor(status);
    return `<span class="status-chip" style="background:${color};">${UiUtils.escapeHtml((status || "").toUpperCase())}</span>`;
  }

  function bedRow(bed) {
    const patient = bed.patientName
      ? `${UiUtils.escapeHtml(bed.patientName)}${bed.patientCode ? ` <span class="muted">· ${UiUtils.escapeHtml(bed.patientCode)}</span>` : ""}`
      : `<span class="muted">Giường trống</span>`;

    return `
      <tr data-bed-id="${UiUtils.escapeHtml(bed.bedId)}" class="profile-bed-row">
        <td><b>${UiUtils.bedLabel(bed.bedId)}</b>${bed.mine
              ? ` <span class="chip active" style="font-size:10px;padding:1px 6px;">được giao</span>`
              : ""}<div class="muted">${UiUtils.escapeHtml(bed.room)}</div></td>
        <td>${patient}</td>
        <td>${statusChip(bed.status)}</td>
        <td>${bed.alertMessage ? UiUtils.escapeHtml(UiUtils.normalizeAlertMessage(bed.alertMessage).split(" · ")[0]) : "<span class='muted'>—</span>"}</td>
        <td class="muted">${bed.lastUpdated ? UiUtils.formatDateTime(bed.lastUpdated) : "—"}</td>
      </tr>`;
  }

  function render() {
    const host = document.getElementById("tab-profile");
    if (!host) return;

    if (error) {
      host.innerHTML = `<div class="empty-state">Không thể tải thông tin ca trực: ${UiUtils.escapeHtml(error)}</div>`;
      return;
    }
    if (!data) {
      host.innerHTML = `<div class="empty-state">Đang tải…</div>`;
      return;
    }

    const u = data.user;
    const s = data.summary;

    /* Same room/bed assignment data, three different meanings depending on
     * whose page this is:
     *   - Nurse: a clinical duty roster - which beds to actually watch.
     *   - Technician: which rooms' EQUIPMENT is theirs, not which patients -
     *     same underlying rows, different label so it doesn't read as a
     *     ward assignment they don't have.
     *   - Admin: assignment is not a concept that applies to running the
     *     whole system, so the row is left out entirely rather than shown
     *     empty - an empty "Responsible for" invited the question "why do
     *     I have nothing" every time, for a role that was never meant to
     *     have anything here. */
    const scopeLabel = u.role === "TECHNICIAN" ? "Phụ trách thiết bị" : "Phạm vi phụ trách";
    const scopeEmptyReason = u.role === "TECHNICIAN"
      ? "Chưa được phân công khu vực thiết bị; quản trị viên có thể phân công trong mục Tài khoản."
      : "Chưa được phân công phòng hoặc giường; quản trị viên có thể phân công trong mục Tài khoản.";

    const scope = [
      ...data.rooms.map((r) => `<span class="chip active">Phòng ${UiUtils.escapeHtml(r)}</span>`),
        ...data.individualBeds.map((b) => `<span class="chip active">${UiUtils.bedLabel(b)}</span>`)
    ].join(" ");

    /* An empty roster is a normal state (nobody has been assigned yet), not an
     * error - say so plainly and point at who can fix it, rather than showing
     * an empty table that reads like a bug. */
    const scopeHtml = scope || `<span class="muted">${scopeEmptyReason}</span>`;

    const scopeRowHtml = u.role === "ADMIN" ? "" :
      `<div class="kv"><span>${scopeLabel}</span><div>${scopeHtml}</div></div>`;

    /* Bed counts and the bed table are only shown to whoever actually looks
     * after beds. A technician and an administrator have no ward.view
     * capability, so for them these panels were four zeroes and an empty
     * table - noise that says nothing about their own shift, and invites the
     * question "why does it say I have no beds?" every time. */
    const wardHtml = !Session.can("ward.view") ? "" : `
      <div class="stat-row" style="margin-top:18px;">
        <div class="stat-tile"><div class="value">${s.mine}<span class="muted" style="font-size:60%;"> / ${s.total}</span></div><div class="label">Giường được giao</div></div>
        <div class="stat-tile"><div class="value">${s.occupied}</div><div class="label">Đang sử dụng</div></div>
        <div class="stat-tile critical"><div class="value">${s.critical}</div><div class="label">Nguy cấp</div></div>
        <div class="stat-tile warning"><div class="value">${s.warning}</div><div class="label">Cảnh báo</div></div>
      </div>

        <div class="section-title">Giường trong khoa${
        s.mine > 0 ? ` <span class="muted" style="font-weight:400;">— giường được giao hiển thị trước</span>` : ""}</div>
      ${data.beds.length === 0
        ? `<div class="empty-state">Chưa có giường trong khoa.</div>`
        : `<table class="data-table">
             <thead><tr><th>Giường</th><th>Bệnh nhân</th><th>Trạng thái</th><th>Cảnh báo</th><th>Cập nhật</th></tr></thead>
             <tbody>${data.beds.map(bedRow).join("")}</tbody>
           </table>`}`;

    host.innerHTML = `
      <div class="panel-card">
        <div class="panel-card-head">
          <h3>${UiUtils.escapeHtml(u.fullName || u.username)}</h3>
          <span class="chip active">${UiUtils.escapeHtml(Session.ROLE_LABEL[u.role] || u.role)}</span>
        </div>
        <div class="kv"><span>Tài khoản</span><b>${UiUtils.escapeHtml(u.username)}</b></div>
        <div class="kv"><span>Đăng nhập gần nhất</span><b>${u.lastLoginAt ? UiUtils.formatDateTime(u.lastLoginAt) : "—"}</b></div>
        ${scopeRowHtml}
        <button type="button" class="btn" id="changePasswordBtn" style="margin-top:12px;">Đổi mật khẩu</button>
      </div>

      ${wardHtml}`;

    document.getElementById("changePasswordBtn")
      ?.addEventListener("click", () => Session.promptChangePassword());

    // Clicking a row opens the same bed detail the ward tabs use.
    host.querySelectorAll(".profile-bed-row").forEach((row) => {
      row.style.cursor = "pointer";
      row.addEventListener("click", () => {
        // The detail panel lives inside the Beds tab, so switch there first -
        // same two steps the dashboard cards and the critical banner use.
        document.querySelector('.nav-btn[data-tab="beds"]').click();
        BedsTab.openBed(row.getAttribute("data-bed-id"));
      });
    });
  }

  /* Only polled while the tab is actually open: the shift roster changes when
   * an administrator edits it, not every second, and the bed states on it are
   * already pushed live to the tabs that show vitals. */
  function activate() {
    load();
    stop();
    timer = setInterval(load, REFRESH_MS);
  }

  function stop() {
    if (timer) { clearInterval(timer); timer = null; }
  }

  return { activate, stop, render };
})();
