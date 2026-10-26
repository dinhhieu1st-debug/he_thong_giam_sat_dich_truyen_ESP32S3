// Thin fetch wrappers around the REST API. No build step / bundler — plain
// browser JS, loaded as a global `Api` object.
const Api = (() => {
  function getJsonWithXhr(path) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("GET", `${path}${path.includes("?") ? "&" : "?"}_=${Date.now()}`, true);
      xhr.timeout = 8000;
      xhr.withCredentials = true;
      xhr.setRequestHeader("Cache-Control", "no-cache");
      xhr.onload = () => {
        if (xhr.status === 401) {
          location.href = "/login.html";
          reject(new Error("Your session has expired"));
          return;
        }
        if (xhr.status === 403) {
          reject(new Error("You do not have permission for that action"));
          return;
        }
        if (xhr.status < 200 || xhr.status >= 300) {
          reject(new Error(`GET ${path} failed: ${xhr.status}`));
          return;
        }
        try {
          resolve(JSON.parse(xhr.responseText));
        } catch (err) {
          reject(new Error(`GET ${path} returned invalid JSON: ${err.message}`));
        }
      };
      xhr.onerror = () => reject(new Error(`GET ${path} failed: network error`));
      xhr.ontimeout = () => reject(new Error(`GET ${path} timed out after 8 seconds`));
      xhr.send();
    });
  }

  async function request(method, path, body) {
    /* A network-adapter/hotspot change can leave a browser connection in a
     * half-open state: headers arrive but response.json() never completes.
     * Without a timeout, initial /api/beds blocks main() forever and the page
     * looks valid while every counter/button remains at its static default.
     * Abort the whole operation (including body consumption) so startup can
     * continue and the realtime channel can repopulate live state. */
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    let response;
    try {
      response = await fetch(path, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal
      });

    /* The session cookie lasts one shift. When it expires mid-use every call
     * starts failing, and without this the UI would show a wall of parse
     * errors instead of saying the obvious thing: you are signed out. */
    if (response.status === 401) {
      location.href = "/login.html";
      throw new Error("Your session has expired");
    }

    if (response.status === 403) {
      throw new Error("You do not have permission for that action");
    }

    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new Error(`${method} ${path} failed: ${response.status} ${text}`);
    }

      if (response.status === 204) {
        return null;
      }

      const contentType = response.headers.get("content-type") || "";
      return contentType.includes("application/json") ? await response.json() : null;
    } catch (err) {
      if (err?.name === "AbortError") {
        throw new Error(`${method} ${path} timed out after 8 seconds`);
      }
      throw err;
    } finally {
      clearTimeout(timeout);
    }
  }

  return {
    getBeds: () => getJsonWithXhr("/ward-data"),
    createBed: (bedId, room) => request("POST", "/api/beds", { bedId, room }),
    updateBed: (bedId, patch) => request("PUT", `/api/beds/${encodeURIComponent(bedId)}`, patch),
    deleteBed: (bedId) => request("DELETE", `/api/beds/${encodeURIComponent(bedId)}`),
    setTargetFlow: (bedId, targetFlowMlH) =>
      request("PUT", `/api/beds/${encodeURIComponent(bedId)}/target-flow`, { targetFlowMlH }),
    setTargetDrops: (bedId, targetDropsPerMin) =>
      request("PUT", `/api/beds/${encodeURIComponent(bedId)}/target-drops`, { targetDropsPerMin }),
    resetTare: (bedId) => request("POST", `/api/beds/${encodeURIComponent(bedId)}/tare`),
    setMonitoring: (bedId, enabled) =>
      request("POST", `/api/beds/${encodeURIComponent(bedId)}/monitoring`, { enabled }),
    recalibrateHr: (bedId) => request("POST", `/api/beds/${encodeURIComponent(bedId)}/recalibrate-hr`),
    /* 0 real sensor data, 2 force the attention band, 3 force the alarm band. */
    setVitalsTestMode: (bedId, mode) =>
      request("PUT", `/api/beds/${encodeURIComponent(bedId)}/vitals-test-mode`, { mode }),
    getBedHistory: (bedId, minutes) => {
      const limit = Math.min(10000, Math.max(10, minutes * 6 + 60));
      return request("GET", `/api/beds/${encodeURIComponent(bedId)}/history?minutes=${encodeURIComponent(minutes)}&limit=${limit}`);
    },

    getAlerts: (params) => request("GET", `/api/alerts?${new URLSearchParams(params)}`),
    ackAlert: (id, note) => request("POST", `/api/alerts/${id}/ack`, { note: note || null }),

    getDevices: () => request("GET", "/api/devices"),
    createDevice: (device) => request("POST", "/api/devices", device),
    updateDevice: (deviceId, device) => request("PUT", `/api/devices/${encodeURIComponent(deviceId)}`, device),
    deleteDevice: (deviceId) => request("DELETE", `/api/devices/${encodeURIComponent(deviceId)}`),

    getLogs: (params) => request("GET", `/api/logs?${new URLSearchParams(params)}`),

    // Bed directory: identifiers and rooms only, no vitals - see
    // Capabilities.ViewBedDirectory for why this is a separate endpoint.
    getBedDirectory: () => request("GET", "/api/beds/directory"),

    // Equipment fault reports
    reportFault: (bedId, channel, note) =>
      request("POST", `/api/beds/${encodeURIComponent(bedId)}/fault-reports`, { channel, note }),
    getBedFaultReports: (bedId) =>
      request("GET", `/api/beds/${encodeURIComponent(bedId)}/fault-reports`),
    getFaultReports: (openOnly) => request("GET", `/api/fault-reports?openOnly=${openOnly !== false}`),
    claimFaultReport: (id) => request("POST", `/api/fault-reports/${id}/claim`),
    resolveFaultReport: (id, resolutionNote) =>
      request("POST", `/api/fault-reports/${id}/resolve`, { resolutionNote }),
    rescanDevices: () => request("POST", "/api/devices/rescan"),
    otaCheck: (deviceId) =>
      request("POST", `/api/devices/${encodeURIComponent(deviceId)}/ota/check`),
    otaUpdate: (deviceId) =>
      request("POST", `/api/devices/${encodeURIComponent(deviceId)}/ota/update`),
    otaStatus: (deviceId) =>
      request("GET", `/api/devices/${encodeURIComponent(deviceId)}/ota`),
    otaStatuses: () => request("GET", "/api/devices/ota"),
    otaImages: () => request("GET", "/api/ota/images"),
    otaDeleteImage: (fileName, force = false) =>
      request("DELETE", `/api/ota/images/${encodeURIComponent(fileName)}${force ? "?force=true" : ""}`),
    /* Multipart, so it does not go through request() - that helper sets a JSON
     * content type, and setting any content type by hand on a FormData upload
     * strips the boundary the server needs to parse it. */
    otaUploadImage: async (file) => {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/ota/images", { method: "POST", body });
      if (!res.ok) {
        const detail = await res.json().catch(() => ({}));
        throw new Error(detail.error || `Upload thất bại (${res.status})`);
      }
      return res.json();
    },
    getDeviceEvents: (deviceId) =>
      request("GET", `/api/devices/${encodeURIComponent(deviceId)}/events`),

    // Session + roster
    getMyAssignment: () => request("GET", "/api/me/assignment"),
    changePassword: (currentPassword, newPassword) =>
      request("POST", "/api/auth/change-password", { currentPassword, newPassword }),

    // Patient in a bed (admit / discharge)
    setPatient: (bedId, patient) =>
      request("PUT", `/api/beds/${encodeURIComponent(bedId)}/patient`, patient),

    // User administration
    getUsers: () => request("GET", "/api/users"),
    getUser: (userId) => request("GET", `/api/users/${userId}`),
    createUser: (user) => request("POST", "/api/users", user),
    updateUser: (userId, patch) => request("PUT", `/api/users/${userId}`, patch),
    resetUserPassword: (userId, newPassword) =>
      request("POST", `/api/users/${userId}/reset-password`, { newPassword }),
    deleteUser: (userId) => request("DELETE", `/api/users/${userId}`),
    addAssignment: (userId, scopeType, scopeValue) =>
      request("POST", `/api/users/${userId}/assignments`, { scopeType, scopeValue }),
    removeAssignment: (assignmentId) =>
      request("DELETE", `/api/users/assignments/${assignmentId}`),
    exportLogsUrl: (params) => `/api/logs/export?${new URLSearchParams(params)}`
  };
})();
