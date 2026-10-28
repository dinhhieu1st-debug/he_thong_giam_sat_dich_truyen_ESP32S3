/* Bed directory — the administrator's view of the ward's structure.
 *
 * Which beds exist, in which room, with which device, and whether they are
 * occupied. No vitals and no patient names: an administrator builds and
 * maintains the ward, they do not monitor patients in it. "Occupied yes/no" is
 * the least that still makes the page useful for spotting a bed that was never
 * set up. */
const DirectoryTab = (() => {
  let beds = [];
  let error = null;
  let searchTerm = "";

  /* Whether this tab is the one on screen. The directory is re-fetched on a
   * push (see subscribe() below), and re-fetching for a tab nobody is looking
   * at is a request for nothing - switching to the tab reloads it anyway. */
  let live = false;
  let subscribed = false;

  function matchesFilters(b) {
    if (!searchTerm) return true;
    const haystack = `${b.bedId} ${b.room || ""} ${b.deviceId || ""}`.toLowerCase();
    return haystack.includes(searchTerm.toLowerCase());
  }

  async function load() {
    try {
      beds = await Api.getBedDirectory();
      error = null;
    } catch (err) {
      error = err.message;
    }
    render();
  }

  function rowHtml(b) {
    return `
      <tr>
        <td><b>${UiUtils.bedLabel(b.bedId)}</b></td>
        <td>${UiUtils.escapeHtml(b.room || "—")}</td>
        <td>${b.deviceId
              ? UiUtils.escapeHtml(b.deviceId)
              : `<span class="muted">chưa gán thiết bị</span>`}</td>
        <td>${b.hasPatient
              ? "Occupied"
              : `<span class="muted">Trống</span>`}</td>
        <td style="text-align:right;">
          <button class="btn" data-edit-room="${UiUtils.escapeHtml(b.bedId)}"
                  data-room="${UiUtils.escapeHtml(b.room || "")}">Đổi phòng</button>
          <button class="btn" data-delete-bed="${UiUtils.escapeHtml(b.bedId)}">Xóa</button>
        </td>
      </tr>`;
  }

  function render() {
    const host = document.getElementById("tab-directory");
    if (!host) return;

    if (error) {
      host.innerHTML = `<div class="empty-state">Không thể tải danh mục giường: ${UiUtils.escapeHtml(error)}</div>`;
      return;
    }

    const rooms = new Set(beds.map((b) => b.room).filter(Boolean));

    host.innerHTML = `
      <div class="stat-row">
        <div class="stat-tile"><div class="value">${beds.length}</div><div class="label">Giường</div></div>
        <div class="stat-tile"><div class="value">${rooms.size}</div><div class="label">Phòng</div></div>
        <div class="stat-tile"><div class="value">${beds.filter((b) => b.deviceId).length}</div><div class="label">Đã gán thiết bị</div></div>
        <div class="stat-tile"><div class="value">${beds.filter((b) => b.hasPatient).length}</div><div class="label">Đang sử dụng</div></div>
      </div>

      <div class="toolbar">
        <input class="search-input" id="directorySearch" placeholder="Tìm giường, phòng hoặc thiết bị..." value="${UiUtils.escapeHtml(searchTerm)}">
      </div>
      <div class="toolbar">
        <input class="search-input" id="newBedId" placeholder="Mã giường mới, ví dụ G-104" style="max-width:220px;">
        <select class="search-input" id="newBedRoomSelect" style="max-width:180px;">
          ${Array.from(rooms).sort().map((r) =>
            `<option value="${UiUtils.escapeHtml(r)}">${UiUtils.escapeHtml(r)}</option>`).join("")}
          <option value="__new__">+ Phòng mới…</option>
        </select>
        <input class="search-input" id="newBedRoomNew" placeholder="Tên phòng mới" style="max-width:160px; display:none;">
        <button class="btn primary" id="createBedBtn">Thêm giường</button>
      </div>

      ${(() => {
        const visible = beds.filter(matchesFilters);
        if (beds.length === 0) return `<div class="empty-state">Chưa có giường. Hãy thêm giường đầu tiên.</div>`;
        if (visible.length === 0) return `<div class="empty-state">Không có giường phù hợp tìm kiếm.</div>`;
        return `<table class="data-table">
             <thead><tr><th>Giường</th><th>Phòng</th><th>Thiết bị</th><th>Sử dụng</th><th></th></tr></thead>
             <tbody>${visible.map(rowHtml).join("")}</tbody>
           </table>`;
      })()}`;

    document.getElementById("directorySearch")?.addEventListener("input", (e) => {
      searchTerm = e.target.value;
      render();
      const input = document.getElementById("directorySearch");
      if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
    });

    /* Pick an existing room from the dropdown, or "+ New room..." to type
     * one - a room is not its own row anywhere in this system, it only
     * exists as a value on a bed, so this select IS the room list, built
     * from what beds already have rather than a second thing to keep in
     * sync. Retyping "ICU-1" by hand for every new bed is exactly what let
     * "ICU-1" and "Icu-1" both exist as two different rooms before. */
    const roomSelect = document.getElementById("newBedRoomSelect");
    const roomCustom = document.getElementById("newBedRoomNew");
    function syncRoomCustomVisibility() {
      const isNew = roomSelect.value === "__new__";
      roomCustom.style.display = isNew ? "" : "none";
      if (isNew) roomCustom.focus();
    }
    roomSelect?.addEventListener("change", syncRoomCustomVisibility);
    syncRoomCustomVisibility();

    document.getElementById("createBedBtn")?.addEventListener("click", async () => {
      const bedId = document.getElementById("newBedId").value.trim();
      const room = roomSelect.value === "__new__" ? roomCustom.value.trim() : roomSelect.value;
      if (!bedId) {
        UiUtils.toast("Hãy nhập mã giường", true);
        return;
      }
      if (!room) {
        UiUtils.toast("Hãy chọn hoặc nhập tên phòng", true);
        return;
      }
      await act(() => Api.createBed(bedId, room), `Đã tạo ${UiUtils.bedLabel(bedId)}`);
    });

    host.querySelectorAll("[data-delete-bed]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const bedId = btn.getAttribute("data-delete-bed");

        /* The server refuses a bed that still has a patient or a device, so
         * this dialog is about the one case it does allow: an empty bed being
         * retired. It says what survives, because "delete" next to a hospital
         * bed reasonably makes people wonder whether the records go too. */
        if (!(await UiUtils.confirm(`Xóa ${UiUtils.bedLabel(bedId)} khỏi danh mục khoa?\n\n`
                   + `Dữ liệu sinh hiệu và cảnh báo trước đây vẫn được giữ lại.\n\n`
                   + `Không thể xóa giường đang có bệnh nhân hoặc thiết bị được gán.`,
                   { title: "Xóa giường?", confirmLabel: "Xóa", danger: true }))) return;

        await act(() => Api.deleteBed(bedId), `Đã xóa ${UiUtils.bedLabel(bedId)}`);
      });
    });

    host.querySelectorAll("[data-edit-room]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const bedId = btn.getAttribute("data-edit-room");
        const room = await UiUtils.prompt(`Phòng của giường ${bedId}:`,
          { title: "Đổi phòng", defaultValue: btn.getAttribute("data-room") || "", placeholder: "Phòng", confirmLabel: "Lưu" });
        if (room === null) return;
        await act(() => Api.updateBed(bedId, { room: room.trim() }), `Đã cập nhật ${UiUtils.bedLabel(bedId)}`);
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

  /* Another console changed the ward's structure - a bed added or removed, a
   * room renamed, a device reassigned. Without this the page kept showing the
   * old layout until somebody reloaded it, which is how a renamed room stayed
   * wrong on every screen except the one that renamed it. */
  function subscribe() {
    if (subscribed) return;
    subscribed = true;
    State.on("bed-directory-changed", () => {
      if (live) load();
    });
  }

  function activate() {
    live = true;
    subscribe();
    load();
  }

  function stop() {
    live = false;
  }

  return { activate, stop, render };
})();
