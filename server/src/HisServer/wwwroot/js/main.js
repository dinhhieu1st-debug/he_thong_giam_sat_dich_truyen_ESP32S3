/* Keep the current console screen in the URL. A reload used to run the
 * landing-tab code unconditionally, sending a nurse from an open bed back to
 * Dashboard. Query parameters also make an open bed directly bookmarkable. */
const AppRoute = (() => {
  function current() {
    const params = new URLSearchParams(window.location.search);
    return { tab: params.get("tab"), bedId: params.get("bed") };
  }

  function write(mutator, replace = false) {
    const url = new URL(window.location.href);
    mutator(url.searchParams);
    window.history[replace ? "replaceState" : "pushState"]({}, "", url);
  }

  function setTab(tab, replace = false) {
    write((params) => {
      params.set("tab", tab);
      if (tab !== "beds") params.delete("bed");
    }, replace);
  }

  function setBed(bedId, replace = false) {
    write((params) => {
      params.set("tab", "beds");
      if (bedId) params.set("bed", bedId);
      else params.delete("bed");
    }, replace);
  }

  return { current, setTab, setBed };
})();

/* Toggle wired outside main()'s async body and run immediately (not awaited
 * behind Session.load()) so it works even before login - the button is
 * visible on every page including login.html's equivalent, and a nurse
 * should not have to sign in just to fix a blinding white screen. */
(function initThemeToggle() {
  const btn = document.getElementById("themeToggleBtn");
  if (!btn) return;

  function currentTheme() {
    const saved = localStorage.getItem("theme");
    if (saved === "dark" || saved === "light") return saved;
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }

  btn.addEventListener("click", () => {
    const next = currentTheme() === "dark" ? "light" : "dark";
    localStorage.setItem("theme", next);
    document.documentElement.setAttribute("data-theme", next);
  });
})();

(async function main() {
  const titles = {
    dashboard: "Dashboard",
    beds: "Beds & Rooms",
    alerts: "Alerts",
    devices: "Devices",
    "system-log": "System Log",
    profile: "My shift",
    users: "Users",
    faults: "Fault reports",
    directory: "Bed directory"
  };

  /* Where each role lands. Everyone used to arrive at the Dashboard; for a
   * technician or an administrator that tab no longer exists, so without this
   * they would open the console to a blank page. Ordered by capability, not by
   * role name, so a new role inherits a sensible landing tab for free. */
  const LANDING = [
    ["ward.view", "dashboard"],
    ["devices.manage", "devices"],
    ["users.manage", "users"],
    ["logs.view", "system-log"]
  ];

  /* Tabs that fetch on demand instead of riding the live SignalR feed. They
   * are told when they become visible so they do not poll in the background
   * for a screen nobody is looking at. */
  const ON_DEMAND = {
    profile: ProfileTab,
    users: UsersTab,
    faults: FaultsTab,
    directory: DirectoryTab
  };

  function availableTabButton(tab) {
    if (!tab || !Object.prototype.hasOwnProperty.call(titles, tab)) return null;
    return document.querySelector(`.nav-btn[data-tab="${tab}"]`);
  }

  function switchTab(tab, { updateRoute = true, replaceRoute = false } = {}) {
    document.querySelectorAll(".nav-btn[data-tab]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-tab") === tab);
    });
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.id === `tab-${tab}`);
    });
    document.getElementById("pageTitle").textContent = titles[tab] || tab;

    Object.entries(ON_DEMAND).forEach(([name, module]) => {
      if (name === tab) module.activate();
      else module.stop?.();
    });

    if (updateRoute) AppRoute.setTab(tab, replaceRoute);
  }

  document.querySelectorAll(".nav-btn[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.getAttribute("data-tab")));
  });

  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.getElementById(btn.getAttribute("data-close-modal")).classList.add("hidden");
    });
  });

  /* Identity first: every module below asks Session.can() while rendering, so
   * the answer has to exist before any of them draw anything. A failed load
   * has already redirected to the login page. */
  const me = await Session.load();
  if (!me) return;
  window.reportUiDiagnostic?.("session-loaded", `${me.username}:${(me.capabilities || []).join(",")}`);

  /* An administrator-issued password is not one the owner has chosen. This
   * has to happen before ANYTHING else loads - the ward grid, alerts and the
   * full-screen Critical banner all used to initialise first and only THEN
   * get covered by a semi-transparent dialog, so a nurse forced through this
   * step could already see live patient data (and a critical alarm) behind
   * it. Awaiting it here means nothing clinical exists in the DOM yet. */
  if (me.mustChangePassword) {
    await Session.promptChangePassword({ forced: true });
  }

  Session.renderIdentity();
  Session.applyTo(document);
  document.getElementById("logoutBtn")?.addEventListener("click", () => Session.logout());
  NotificationHistory.init();

  /* Ward modules only exist for roles that can see the ward - their DOM is
   * removed for everyone else, and initialising them would throw on the first
   * missing element. */
  if (Session.can(Session.CAP.viewWard)) {
    window.reportUiDiagnostic?.("ward-init", `beds=${State.beds.size}`);
    DashboardTab.init();
    BedsTab.init();
    AlertsTab.init();
  }
  if (Session.can(Session.CAP.handleFaults)) FaultsTab.init();
  // These two tabs are removed entirely for roles without the capability, so
  // their modules must not be initialised either - their DOM is gone.
  if (Session.can(Session.CAP.manageDevices)) DevicesTab.init();
  if (Session.can(Session.CAP.viewLogs)) SystemLogTab.init();
  // Last, so the tab modules exist by the time it can open a bed. Clinical
  // alarms are for clinical roles: a technician has no way to act on one.
  if (Session.can(Session.CAP.viewWard)) CriticalAlarm.init();

  /* The live channel must not wait for the REST snapshot. If an HTTP response
   * stalls, incoming ESP32 readings can still populate every open console. */
  void MonitoringHub.start();

  async function refreshInitialBeds(attempt = 1) {
    try {
      if (Session.can(Session.CAP.viewWard)) {
        const initialBeds = await Api.getBeds();
        State.setBeds(initialBeds);
        window.reportUiDiagnostic?.("beds-loaded", `count=${initialBeds.length};attempt=${attempt}`);
      } else if (Session.can(Session.CAP.viewBedDirectory)) {
        const directory = await Api.getBedDirectory();
        State.setBeds(directory.map((b) => ({ bedId: b.bedId, room: b.room, status: "Unknown" })));
      }
    } catch (err) {
      console.error("Failed to load initial bed data:", err);
      if (attempt === 1) {
        UiUtils.toast("Chưa đồng bộ được danh sách giường; dữ liệu trực tiếp vẫn đang tự kết nối.", true);
      }
      if (attempt < 5) {
        setTimeout(() => refreshInitialBeds(attempt + 1), Math.min(15000, attempt * 3000));
      }
    }
  }

  void refreshInitialBeds();

  // Restore a refresh/deep-link when the role is allowed to see it; otherwise
  // land on the first tab this role can actually use.
  const landing = LANDING.find(([cap]) => Session.can(cap));
  const route = AppRoute.current();
  const requestedButton = availableTabButton(route.tab);
  const initialTab = requestedButton ? route.tab : landing?.[1];
  if (initialTab) {
    switchTab(initialTab, { replaceRoute: true });
    if (initialTab === "beds" && route.bedId) {
      BedsTab.openBed(route.bedId, { updateRoute: false });
    }
  }

  // Back/Forward follows the same route without creating another history row.
  window.addEventListener("popstate", () => {
    const next = AppRoute.current();
    const button = availableTabButton(next.tab);
    const tab = button ? next.tab : landing?.[1];
    if (!tab) return;
    switchTab(tab, { updateRoute: false });
    if (tab === "beds" && next.bedId) {
      BedsTab.openBed(next.bedId, { updateRoute: false });
    } else {
      BedsTab.closeDetail({ updateRoute: false });
    }
  });

})();
