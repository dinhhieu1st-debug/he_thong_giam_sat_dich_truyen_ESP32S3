/* Login page. Standalone on purpose: it is the only page served before there
 * is a session, so it must not depend on api.js/state.js or anything else that
 * assumes one. */
(() => {
  const themeBtn = document.getElementById("themeToggleBtn");
  themeBtn?.addEventListener("click", () => {
    const saved = localStorage.getItem("theme");
    const isDark = saved === "dark"
      || (saved !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    const next = isDark ? "light" : "dark";
    localStorage.setItem("theme", next);
    document.documentElement.setAttribute("data-theme", next);
  });

  const form = document.getElementById("loginForm");
  const errorBox = document.getElementById("loginError");
  const button = document.getElementById("loginBtn");

  function showError(message) {
    const errors = {
      "Sign-in failed": "Đăng nhập không thành công",
      "Invalid username or password": "Tên đăng nhập hoặc mật khẩu không đúng",
      "Account is disabled": "Tài khoản đã bị vô hiệu hóa"
    };
    errorBox.textContent = errors[message] || message;
    errorBox.style.display = "block";
  }

  /* Where to go after signing in. ReturnUrl comes from the redirect the server
   * issued, and is accepted ONLY when it is a path on this same site - an
   * absolute URL there would turn the login page into an open redirect that
   * bounces users to an attacker's copy of it. */
  function safeReturnUrl() {
    const raw = new URLSearchParams(location.search).get("ReturnUrl");
    if (!raw) return "/";
    if (!raw.startsWith("/") || raw.startsWith("//")) return "/";
    return raw;
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errorBox.style.display = "none";
    button.disabled = true;
    button.textContent = "Đang đăng nhập…";

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          // A trailing/leading space (autofill, a fumbled tap on a tablet
          // keyboard) must not turn a correct password into "wrong password"
          // with no clue why - trim the username the same way the server does.
          username: document.getElementById("username").value.trim(),
          password: document.getElementById("password").value
        })
      });

      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        showError(body.error || "Đăng nhập không thành công");
        return;
      }

      const me = await response.json();
      // A password an administrator typed in for them is not a password they
      // have chosen, so the console is not reachable until it is replaced.
      location.href = me.mustChangePassword ? "/?changePassword=1" : safeReturnUrl();
    } catch (err) {
      showError("Không thể kết nối tới máy chủ");
    } finally {
      button.disabled = false;
      button.textContent = "Đăng nhập";
    }
  });
})();
