const API_BASE = "/api/joblog";

let currentUser = null;
let pendingWorkType = "";
let pendingAccountType = "employee";

let allJobs = [];
let savedJobs = loadSavedJobs();

function loadSavedJobs() {
  try {
    return new Set(JSON.parse(localStorage.getItem("joblog_saved_jobs") || "[]"));
  } catch (error) {
    return new Set();
  }
}

function persistSavedJobs() {
  try {
    localStorage.setItem("joblog_saved_jobs", JSON.stringify([...savedJobs]));
  } catch (error) {
    notify("Saved jobs could not be stored on this device.", true);
  }
}

function getStored(key) {
  try { return localStorage.getItem(key); } catch (error) { return null; }
}

function setStored(key, value) {
  try { localStorage.setItem(key, value); } catch (error) { /* storage unavailable */ }
}

function removeStored(key) {
  try { localStorage.removeItem(key); } catch (error) { /* storage unavailable */ }
}

function applyStoredTheme() {
  const theme = getStored("joblog_theme") ||
    (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  document.documentElement.dataset.theme = theme;
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  setStored("joblog_theme", next);
  syncThemeIcon();
}

function syncThemeIcon() {
  const btn = document.getElementById('themeToggle');
  if (!btn) return;
  const dark = document.documentElement.dataset.theme === 'dark';
  btn.innerHTML = '<i data-icon="' + (dark ? 'sun' : 'moon') + '"></i>';
  if (window.IconLoader) window.IconLoader.apply(btn);
}

function applyNotice() {
  const notice = new URLSearchParams(location.search).get("notice");
  const banner = document.getElementById("noticeBanner");
  if (!banner) return;

  if (notice === "job-only") {
    banner.textContent = "Your employee account is for JobLog only. Publistic marketplace pages stay reserved for seller accounts.";
    banner.classList.remove("hidden");
  }
}

async function api(path, options = {}) {
  const response = await fetch(API_BASE + path, {
    credentials: "same-origin",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers
    }
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function initials(name) {
  return String(name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join("") || "?";
}

function avatarHTML(user, size = "") {
  const cls = "avatar " + size;
  if (user?.avatar) {
    return `<img class="${cls}" src="${escapeHTML(user.avatar)}" alt="${escapeHTML(user.name || "Profile")}">`;
  }
  return `<span class="${cls} avatar-fallback">${escapeHTML(initials(user?.name))}</span>`;
}

function avatarBlock(user) {
  const preview = document.getElementById("profilePreview");
  if (!preview) return;
  preview.innerHTML = user?.avatar
    ? `<img src="${escapeHTML(user.avatar)}" alt="${escapeHTML(user.name || "Profile image")}">`
    : escapeHTML(initials(user?.name));
}

function notify(message, isError = false) {
  const root = document.getElementById("toastRoot");
  if (!root) return;

  const toast = document.createElement("div");
  toast.className = "toast" + (isError ? " error" : "");
  toast.textContent = message;
  root.appendChild(toast);
  window.setTimeout(() => toast.remove(), 4200);
}


function setBusy(btn, busy, busyLabel) {
  if (!btn) return () => {};
  if (busy) {
    if (!btn.dataset.label) btn.dataset.label = btn.innerHTML;
    btn.disabled = true;
    btn.classList.add("is-busy");
    if (busyLabel) btn.innerHTML = busyLabel;
  } else {
    btn.disabled = false;
    btn.classList.remove("is-busy");
    if (btn.dataset.label) { btn.innerHTML = btn.dataset.label; delete btn.dataset.label; }
    refreshIcons(btn);
  }
  return () => setBusy(btn, false);
}
function buttonFromEvent(event) {
  return event?.submitter || event?.target?.closest?.('button') || null;
}
function refreshIcons(root) {
  if (window.IconLoader) window.IconLoader.apply(root || document);
}

function syncSession(data) {
  const user = data.user || {};
  const jobOnly = Boolean(user.jobOnly);
  const token = data.token || getStored("joblog_token");

  if (token) setStored("joblog_token", token);
  setStored("joblog_user", JSON.stringify(user));

  if (jobOnly) {
    removeStored("token");
    removeStored("user");
  } else if (token) {
    setStored("token", token);
    setStored("user", JSON.stringify({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role === "seeker" ? "CLIENT" : "SELLER"
    }));
  }
}

function clearSession() {
  removeStored("joblog_token");
  removeStored("joblog_user");
  removeStored("token");
  removeStored("user");
}

let activePage = "home";
function setActiveNav(id) {
  activePage = id || "home";
  document.querySelectorAll('[data-nav]').forEach(a => {
    const n=a.dataset.nav;
    const active = n === activePage || (activePage==='publishers' && n==='employers') || (activePage==='employees' && n==='dashboard') || (activePage==='postJob' && n==='dashboard') || (activePage==='applications' && n==='dashboard');
    a.classList.toggle('active', active);
  });
}
function routeForPage(id) {
  var map = { home:'/joblog', login:'/joblog/login', register:'/joblog/register', jobs:'/joblog/jobs', employers:'/joblog/employers', dashboard:'/joblog/dashboard', profile:'/joblog/profile', notifications:'/joblog/notifications', chat:'/joblog/chat', postJob:'/joblog/post-job', applications:'/joblog/applications', employees:'/joblog/employees', publishers:'/joblog/publishers' };
  return map[id] || '/joblog';
}
function pageFromPath() {
  var p = (window.location.pathname || '/joblog').toLowerCase().replace(/\/+$/, '') || '/joblog';
  if (p === '/joblog/login') return 'login';
  if (p === '/joblog/register') return 'register';
  if (p === '/joblog/jobs') return 'jobs';
  if (p === '/joblog/employers') return 'employers';
  if (p === '/joblog/dashboard') return 'dashboard';
  if (p === '/joblog/profile') return 'profile';
  if (p === '/joblog/notifications') return 'notifications';
  if (p === '/joblog/chat') return 'chat';
  if (p === '/joblog/post-job') return 'postJob';
  if (p === '/joblog/applications') return 'applications';
  if (p === '/joblog/employees') return 'employees';
  if (p === '/joblog/publishers') return 'publishers';
  return 'home';
}
function navigateTo(id, role, replace) {
  var path = routeForPage(id);
  if (window.location.pathname !== path) {
    window.location.href = path + (role ? ('?role=' + encodeURIComponent(role)) : '');
    return;
  }
  showPage(id, role, true);
}

function showPage(id, role, fromRoute) { /* guarded */
  var path = routeForPage(id);
  if (!fromRoute && window.location.pathname !== path) { window.location.href = path; return; }
  if (fromRoute && window.location.pathname !== path) { window.history.replaceState({ page: id, role: role || null }, '', path); }

  if (id === "home") {
    setActiveNav("home");
    window.scrollTo({ top: 0, behavior: "smooth" });
    return;
  }

  if (id === "jobs") {
    setActiveNav("jobs");
    loadJobs().catch(() => {});
    return;
  }

  if (id === "employers" || id === "publishers") {
    if (!currentUser) { notify("Please log in first.", true); navigateTo("login"); return; }
    if (currentUser.role !== "seeker") { notify("Publisher directory is for employee accounts.", true); navigateTo("dashboard"); return; }
    setActiveNav("employers");
    document.getElementById("employerDashboard")?.classList.add("hidden");
    document.getElementById("seekerDashboard")?.classList.remove("hidden");
    document.getElementById("postJobForm")?.closest('.dashboard-card')?.classList.add('hidden');
    document.getElementById('employerApplications')?.closest('.dashboard-card')?.classList.add('hidden');
    loadPublisherDirectory().catch(() => {});
    return;
  }
  if (id === "employees") {
    if (!currentUser) { notify("Please log in first.", true); navigateTo("login"); return; }
    if (currentUser.role !== "employer") { notify("Employee directory is for publisher accounts.", true); navigateTo("dashboard"); return; }
    setActiveNav("dashboard");
    document.getElementById("seekerDashboard")?.classList.add("hidden");
    document.getElementById("employerDashboard")?.classList.remove("hidden");
    document.getElementById("postJobForm")?.closest('.dashboard-card')?.classList.add('hidden');
    document.getElementById('employerApplications')?.closest('.dashboard-card')?.classList.add('hidden');
    loadEmployeeDirectory().catch(() => {});
    return;
  }
  if (id === "postJob") {
    if (!currentUser) { notify("Please log in first.", true); navigateTo("login"); return; }
    if (currentUser.role !== "employer") { notify("Posting jobs is for publisher accounts.", true); navigateTo("dashboard"); return; }
    setActiveNav("dashboard");
    document.getElementById("seekerDashboard")?.classList.add("hidden");
    document.getElementById("employerDashboard")?.classList.remove("hidden");
    document.getElementById('employeeDirectory')?.closest('.dashboard-card')?.classList.add('hidden');
    document.getElementById('employerApplications')?.closest('.dashboard-card')?.classList.add('hidden');
    return;
  }
  if (id === "applications") {
    if (!currentUser) { notify("Please log in first.", true); navigateTo("login"); return; }
    setActiveNav("dashboard");
    document.getElementById("seekerDashboard")?.classList.toggle("hidden", currentUser.role !== "seeker");
    document.getElementById("employerDashboard")?.classList.toggle("hidden", currentUser.role !== "employer");
    document.getElementById("postJobForm")?.closest('.dashboard-card')?.classList.add('hidden');
    document.getElementById('employeeDirectory')?.closest('.dashboard-card')?.classList.add('hidden');
    document.getElementById('publisherDirectory')?.closest('div[style]')?.classList.add('hidden');
    loadApplications().catch(() => {});
    return;
  }

  if (id === "register") {
    const params = new URLSearchParams(window.location.search);
    const r = role || params.get('role');
    if (r) {
      const select = document.querySelector('#registerForm [name="role"]');
      if (select) select.value = r;
    }
  }

  if ((id === "dashboard" || id === "profile" || id === "notifications" || id === "chat" || id === "employers") && !currentUser) {
    notify("Please log in first.", true);
    if (!fromRoute) { navigateTo("login"); return; }
    const login = document.getElementById("login");
    login?.classList.remove("hidden");
    return;
  }

  setActiveNav(id === 'publishers' ? 'employers' : id);
  if (id === 'dashboard' && currentUser) {
    // show role dashboard; sections remain visible as their own cards
  }

  if (id === "dashboard") {
    if (currentUser?.role === "seeker") { loadApplications().catch(() => {}); loadPublisherDirectory().catch(() => {}); loadNotifications().catch(() => {}); }
    if (currentUser?.role === "employer") { loadApplications().catch(() => {}); loadEmployeeDirectory().catch(() => {}); loadNotifications().catch(() => {}); }
  }
  if (id === "notifications" && currentUser) loadNotifications().catch(() => {});
  if (id === "profile" && currentUser) loadProfile().catch(() => {});
}

function findJob() { navigateTo("jobs"); }

function findEmployee() {
  if (currentUser?.role === "employer") { navigateTo("employees"); return; }
  if (currentUser?.role === "seeker") { navigateTo("publishers"); return; }
  navigateTo("login");
  const sel = document.querySelector('#loginForm [name="as"]');
  if (sel) sel.value = "employer";
}

function openDialog(options) {
  return new Promise(resolve => {
    const overlay = document.createElement("div");
    overlay.className = "dialog-overlay";
    overlay.innerHTML = `
      <div class="dialog" role="dialog" aria-modal="true">
        <h3>${escapeHTML(options.title)}</h3>
        <p>${escapeHTML(options.message)}</p>
        ${options.inputLabel ? `<label>${escapeHTML(options.inputLabel)}
          <textarea name="dialogInput" rows="3" placeholder="${escapeHTML(options.placeholder || "")}"></textarea>
        </label>` : ""}
        <div class="dialog-actions">
          <button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
          <button type="button" class="btn btn-primary" data-confirm>${escapeHTML(options.confirmText || "Confirm")}</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    const close = value => {
      overlay.remove();
      resolve(value);
    };

    overlay.querySelector("[data-cancel]").addEventListener("click", () => close(null));
    overlay.addEventListener("click", event => {
      if (event.target === overlay) close(null);
    });
    overlay.querySelector("[data-confirm]").addEventListener("click", () => {
      const input = overlay.querySelector("[name='dialogInput']");
      close(input ? input.value.trim() : true);
    });
  });
}

function updateAuthUI() {
  const guest = document.getElementById("navGuest");
  const user = document.getElementById("navUser");
  const chip = document.getElementById("userChip");
  const profileBtn = document.getElementById("profileBtn");
  const notificationBtn = document.getElementById("notificationBtn");

  guest?.classList.toggle("hidden", Boolean(currentUser));
  user?.classList.toggle("hidden", !currentUser);
  profileBtn?.classList.toggle("hidden", !currentUser);
  if (notificationBtn) notificationBtn.classList.toggle("hidden", !currentUser);

  document.querySelectorAll('[data-publistic-link]').forEach(el => {
    el.classList.toggle('hidden', Boolean(currentUser?.jobOnly));
  });

  if (chip && currentUser) {
    chip.innerHTML = avatarHTML(currentUser, "avatar-sm") +
      `<span>${escapeHTML(currentUser.name)} <span class="chip-dot">&middot;</span> ${currentUser.jobOnly ? "Employee" : escapeHTML(currentUser.role)}</span>`;
  }
}

document.getElementById("registerForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  const formEl = event.target;
  const formData = new FormData(formEl);
  const btn = buttonFromEvent(event);
  setBusy(btn, true, "Creating account...");
  try {
    const response = await fetch(API_BASE + "/register", { method: "POST", credentials: "same-origin", body: formData });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Registration failed.");
    pendingWorkType = String(formData.get("workType") || "");
    pendingAccountType = String(formData.get("as") || "employee");

    formEl.reset();
    const verifyForm = document.getElementById("verifyEmailForm");
    const verifyEmail = document.getElementById("verifyEmail");
    if (verifyEmail) verifyEmail.value = data.email || formData.get("email") || "";
    verifyForm?.classList.remove("hidden");
    notify(data.message || "Account created. Check your email for the verification code.");
    if (data.devCode) notify("Dev verification code: " + data.devCode);
  } catch (error) {
    notify(error.message, true);
  } finally {
    setBusy(btn, false);
  }
});

document.getElementById("verifyEmailForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  const form = Object.fromEntries(new FormData(event.target));
  const btn = buttonFromEvent(event);
  setBusy(btn, true, "Verifying...");
  try {
    const data = await api("/confirm-email", { method: "POST", body: JSON.stringify(form) });
    notify(data.message || "Email verified. You can now log in.");
    document.getElementById("verifyEmailForm")?.classList.add("hidden");
    showPage("login");
    const loginAs = document.querySelector('#loginForm [name="as"]');
    if (loginAs) loginAs.value = pendingAccountType === "employer" ? "employer" : "employee";

    const loginWorkType = document.getElementById("loginWorkType");
    if (loginWorkType) loginWorkType.value = pendingWorkType || "";
    syncEmployeeLoginFields();
    pendingWorkType = "";
    pendingAccountType = "employee";

    const loginEmail = document.querySelector('#loginForm [name="email"]');
    if (loginEmail) loginEmail.value = form.email || "";
  } catch (error) {
    notify(error.message, true);
  } finally {
    setBusy(btn, false);
  }
});

function syncEmployeeLoginFields() {
  const as = document.getElementById("loginAs")?.value;
  const wrap = document.getElementById("workTypeWrap");
  const wt = document.getElementById("loginWorkType");
  const show = as === "employee";
  wrap?.classList.toggle("hidden", !show);
  if (wt) { wt.required = show; if (!show) wt.value = ""; }
}

function syncJobLogRegisterFields() {
  const as = document.getElementById("registerAs")?.value || "employee";
  const isPublisher = as === "employer";
  const workField = document.getElementById("workTypeField");
  const workInput = document.getElementById("registerWorkType");
  const businessField = document.getElementById("businessNameField");
  const businessInput = document.getElementById("registerBusinessName");
  const submit = document.getElementById("registerSubmit");
  workField?.classList.toggle("hidden", isPublisher);
  if (workInput) { workInput.required = !isPublisher; if (isPublisher) workInput.value = ""; }
  businessField?.classList.toggle("hidden", !isPublisher);
  if (businessInput) { businessInput.required = isPublisher; if (!isPublisher) businessInput.value = ""; }
  if (submit) submit.textContent = isPublisher ? "Create Publisher Account" : "Create Employee Account";
}
window.syncJobLogRegisterFields = syncJobLogRegisterFields;

document.getElementById("loginAs")?.addEventListener("change", syncEmployeeLoginFields);
syncEmployeeLoginFields();
document.getElementById("registerAs")?.addEventListener("change", syncJobLogRegisterFields);
syncJobLogRegisterFields();


document.getElementById("loginForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  const form = Object.fromEntries(new FormData(event.target));
  const btn = buttonFromEvent(event);
  setBusy(btn, true, "Signing in...");
  try {
    const data = await api("/login", { method: "POST", body: JSON.stringify(form) });
    syncSession(data);
    event.target.reset();
    syncEmployeeLoginFields();
    notify("Login successful.");
    await checkUser();
  } catch (error) {
    notify(error.message, true);
  } finally {
    setBusy(btn, false);
  }
});

document.getElementById("profileForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  if (!currentUser) { notify("Please log in first.", true); showPage("login"); return; }
  const form = Object.fromEntries(new FormData(event.target));
  const btn = buttonFromEvent(event);
  setBusy(btn, true, "Saving...");
  try {
    const profile = await api("/profile", { method: "PATCH", body: JSON.stringify(form) });
    currentUser = { ...currentUser, ...profile };
    updateAuthUI();
    avatarBlock(currentUser);
    notify("Profile saved.");
  } catch (error) {
    notify(error.message, true);
  } finally {
    setBusy(btn, false);
  }
});

document.getElementById("avatarForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  if (!currentUser) { notify("Please log in first.", true); showPage("login"); return; }
  const formData = new FormData(event.target);
  const btn = buttonFromEvent(event);
  setBusy(btn, true, "Uploading...");
  try {
    const response = await fetch(API_BASE + "/profile/avatar", {
      method: "POST",
      credentials: "same-origin",
      body: formData
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Image upload failed.");
    currentUser = { ...currentUser, avatar: data.url };
    const urlInput = document.querySelector('#profileForm [name="avatar"]');
    if (urlInput) urlInput.value = data.url;
    updateAuthUI();
    avatarBlock(currentUser);
    notify("Profile photo updated.");
    event.target.reset();
  } catch (error) {
    notify(error.message, true);
  } finally {
    setBusy(btn, false);
  }
});

async function loadProfile() {
  if (!currentUser) return;
  try {
    const profile = await api("/profile");
    currentUser = { ...currentUser, ...profile };
    updateAuthUI();
    avatarBlock(currentUser);

    const form = document.getElementById("profileForm");
    if (!form) return;
    form.elements.name.value = profile.name || "";
    form.elements.phone.value = profile.phone || "";
    form.elements.location.value = profile.location || "";
    form.elements.age.value = profile.age || "";
    form.elements.degree.value = profile.degree || "";
    form.elements.jobSkill.value = profile.jobSkill || "";
    form.elements.avatar.value = profile.avatar || "";
    if (form.elements.latitude) form.elements.latitude.value = profile.latitude ?? "";
    if (form.elements.longitude) form.elements.longitude.value = profile.longitude ?? "";
    const gps = document.getElementById('gpsStatus');
    if (gps) gps.textContent = (profile.latitude != null && profile.longitude != null) ? `GPS saved: ${Number(profile.latitude).toFixed(5)}, ${Number(profile.longitude).toFixed(5)}` : 'GPS helps publishers/employees see real location.';
  } catch (error) {
    notify(error.message, true);
  }
}

async function loadNotifications() {
  if (!currentUser) return;
  try {
    const data = await api("/notifications");
    const badge = document.getElementById("notificationBadge");
    if (badge) {
      badge.textContent = data.count > 99 ? "99+" : String(data.count);
      badge.classList.toggle("hidden", !data.count);
    }

    const container = document.getElementById("notificationList");
    if (!container) return;
    if (data.role === "seeker") {
      container.innerHTML = (data.items || []).map(item => `
        <div class="application-card notification-item ${item.read ? "" : "unread"}">
          <div>
            <h3>${escapeHTML(item.title || "Job application update")}</h3>
            <p>${escapeHTML(item.message || "")}</p>
            <p class="muted-note">${escapeHTML((item.created_at || "").slice(0, 16).replace("T", " "))}</p>
          </div>
        </div>`).join("") || "<p>No updates yet. When a publisher confirms or declines your application, you will see it here.</p>";
      return;
    }
    container.innerHTML = (data.items || []).map(item => `
      <div class="application-card notification-item ${item.employer_notified ? "" : "unread"}">
        <div class="notification-meta">
          ${avatarHTML({ name: item.applicant_name, avatar: item.applicant_avatar })}
          <div>
            <h3>${escapeHTML(item.applicant_name)} agreed to your job</h3>
            <p>${escapeHTML(item.title)} - ${escapeHTML(item.company)}</p>
            <p><span class="pill">${escapeHTML(workTypeText(item.applicant_work_type))}</span> ${escapeHTML(String(item.status || "pending"))}</p>
            ${item.applicant_job_skill ? `<p>Skill: ${escapeHTML(item.applicant_job_skill)}</p>` : ""}
             ${item.applicant_location ? `<p>Location: ${escapeHTML(item.applicant_location)}</p>` : ""}
             ${gpsText(item.applicant_latitude, item.applicant_longitude) ? `<p>GPS: <a href="${escapeHTML(gpsMapLink(item.applicant_latitude, item.applicant_longitude))}" target="_blank" rel="noopener noreferrer">${escapeHTML(gpsText(item.applicant_latitude, item.applicant_longitude))}</a></p>` : ""}
             ${item.applicant_age ? `<p>Age: ${escapeHTML(item.applicant_age)}</p>` : ""}
             ${item.applicant_degree ? `<p>Degree: ${escapeHTML(item.applicant_degree)}</p>` : ""}
             <div class="card-actions">
              <button type="button" class="btn btn-primary btn-sm" onclick="updateApplication('${escapeHTML(item.id)}', 'accepted')">Confirm</button>
              <button type="button" class="btn btn-ghost btn-sm" onclick="updateApplication('${escapeHTML(item.id)}', 'rejected')">Decline</button>
              <button type="button" class="btn btn-ghost btn-sm" onclick="openProfile('${escapeHTML(item.id)}')">Full profile</button>
             </div>
          </div>
        </div>
      </div>
    `).join("") || "<p>No agreements yet.</p>";
  } catch (error) {
    notify(error.message, true);
  }
}

async function markNotificationsRead(sourceBtn) {
  if (!currentUser) { notify("Please log in first.", true); showPage("login"); return; }
  const btn = sourceBtn || null;
  setBusy(btn, true, "Updating...");
  try {
    await api("/notifications/read", { method: "POST" });
    notify("Notifications marked as read.");
    await loadNotifications();
  } catch (error) {
    notify(error.message, true);
  } finally {
    setBusy(btn, false);
  }
}

function profileFact(label, value, html) {
  return `<div class="profile-fact"><span>${escapeHTML(label)}</span><strong>${html || escapeHTML(value || "Not provided")}</strong></div>`;
}

async function openProfile(referenceId, kind = "application") {
  if (!currentUser) { notify("Please log in to view full profiles.", true); showPage("login"); return; }
  try {
    const path = kind === "job" ? `/jobs/${encodeURIComponent(referenceId)}/profile` : `/applications/${encodeURIComponent(referenceId)}/profile`;
    const data = await api(path);
    const profile = data.profile;
    const root = document.getElementById("profileModalRoot");
    if (!root) return;
    const map = gpsMapLink(profile.latitude, profile.longitude);
    const gps = gpsText(profile.latitude, profile.longitude);

    root.innerHTML = `
      <div class="dialog-overlay" onclick="if(event.target===this)this.remove()">
        <div class="dialog profile-modal" role="dialog" aria-modal="true">
          <div class="profile-modal-head">
            ${avatarHTML(profile, "avatar-lg")}
            <div>
              <h3>${escapeHTML(profile.name)}</h3>
              <p>${escapeHTML(data.jobTitle)} - ${escapeHTML(data.jobCompany)}</p>
              <span class="pill">${profile.role === "employer" ? "Employer" : "Employee"}</span>
            </div>
          </div>
          <div class="profile-facts">
            ${profileFact("Email", profile.email)}
            ${profileFact("Phone", profile.phone)}
            ${profileFact("Location", profile.location)}
            ${profileFact("GPS location", gps || null, map ? `<a href="${escapeHTML(map)}" target="_blank" rel="noopener noreferrer">${escapeHTML(gps)}</a>` : null)}
            ${profileFact("Age", profile.age)}
            ${profileFact("Degree", profile.degree)}
            ${profileFact("Username", profile.username ? `@${profile.username}` : null)}
            ${profileFact("Work type", profile.workTypeLabel)}
            ${profileFact("Job they can do", profile.jobSkill)}
            ${profileFact("Business", profile.businessName)}
            ${profileFact("Required degree", data.requiredDegree)}
          </div>
          <div class="dialog-actions">
            <button type="button" class="btn btn-secondary" onclick="this.closest('.dialog-overlay').remove()">Close</button>
          </div>
        </div>
      </div>`;
  } catch (error) {
    notify(error.message, true);
  }
}

async function checkUser() {
  try {
    currentUser = await api("/me");
    updateAuthUI();

    document.getElementById("dashboard")?.classList.remove("hidden");
    document.getElementById("login")?.classList.add("hidden");
    document.getElementById("register")?.classList.add("hidden");
    const welcome = document.getElementById("welcome");
    if (welcome) welcome.textContent = "Welcome, " + currentUser.name;
    const hint = document.getElementById("dashboardHint");
    if (hint) hint.textContent = currentUser.jobOnly
      ? "Employee accounts are limited to JobLog. Your Publistic account stays separate."
      : "Your Publistic seller/client session works here automatically (same credentials).";

    document.getElementById("seekerDashboard")?.classList.toggle("hidden", currentUser.role !== "seeker");
    document.getElementById("employerDashboard")?.classList.toggle("hidden", currentUser.role !== "employer");
    document.getElementById("navDashboard")?.classList.remove("hidden");
    document.getElementById("navProfile")?.classList.remove("hidden");

    const p = pageFromPath();
    if (document.getElementById('profileForm') || document.getElementById('profileAvatar')) await loadProfile();
    if (document.getElementById('jobList')) await loadJobs();
    if (p === 'notifications' || document.getElementById('notificationList')) await loadNotifications();
    if (p === 'applications' || document.getElementById('seekerApplications') || document.getElementById('employerApplications')) {
      if (currentUser.role === 'seeker' || currentUser.role === 'employer') await loadApplications().catch(()=>{});
    }
    if ((p === 'publishers' || p === 'employers' || document.getElementById('publisherDirectory')) && currentUser.role === 'seeker') await loadPublisherDirectory().catch(()=>{});
    if ((p === 'employees' || document.getElementById('employeeDirectory')) && currentUser.role === 'employer') await loadEmployeeDirectory().catch(()=>{});
    if (p === 'dashboard') {
      if (currentUser.role === 'seeker') await Promise.all([loadApplications().catch(()=>{}), loadPublisherDirectory().catch(()=>{}), loadNotifications().catch(()=>{})]);
      if (currentUser.role === 'employer') await Promise.all([loadApplications().catch(()=>{}), loadEmployeeDirectory().catch(()=>{}), loadNotifications().catch(()=>{})]);
    }

    const params = new URLSearchParams(location.search);
    const section = params.get("section");
    if (p === 'login' || p === 'register') navigateTo('dashboard', null, true);
    if (section === "notifications" && currentUser.role === "employer") showPage("notifications");
    else if (section === "dashboard") showPage("dashboard");
    else if (section === "profile") showPage("profile");
  } catch {
    currentUser = null;
    updateAuthUI();
    clearJobsForGuest();
    document.getElementById("dashboard")?.classList.add("hidden");
    document.getElementById("seekerDashboard")?.classList.add("hidden");
    document.getElementById("employerDashboard")?.classList.add("hidden");
    document.getElementById("profile")?.classList.add("hidden");
    document.getElementById("notifications")?.classList.add("hidden");
  }
}

async function logout(sourceBtn) {
  const btn = sourceBtn || null;
  setBusy(btn, true, "Logging out...");
  try {
    await api("/logout", { method: "POST" });
  } catch (error) {
    notify(error.message, true);
  } finally {
    setBusy(btn, false);
  }

  clearSession();
  currentUser = null;
  updateAuthUI();
  clearJobsForGuest();
  document.getElementById("dashboard")?.classList.add("hidden");
  document.getElementById("chat")?.classList.add("hidden");
  document.getElementById("profile")?.classList.add("hidden");
  document.getElementById("notifications")?.classList.add("hidden");
  document.getElementById("notificationBadge")?.classList.add("hidden");
  document.getElementById("welcome").textContent = "";
  notify("You have logged out.");
  showPage("home");
}

function toggleSave(id) {
  if (!currentUser) { notify("Please log in to save jobs.", true); showPage("login"); return; }
  if (savedJobs.has(id)) { savedJobs.delete(id); notify("Removed from saved jobs."); }
  else { savedJobs.add(id); notify("Job saved."); }
  persistSavedJobs();
  renderJobs();
  if (currentUser?.role === "seeker") renderSavedJobs();
}

function jobCardHTML(job) {
  const saved = savedJobs.has(job.id);
  const applied = currentUser?.role === "seeker" && job.applied;
  const owner = currentUser?.role === "employer" && currentUser.id === job.employer_id;

  return `
    <article class="job-card">
      <div class="notification-meta">
        ${avatarHTML({ name: job.employer_name, avatar: job.employer_avatar })}
        <div>
          <h3>${escapeHTML(job.title)}</h3>
          <p>${escapeHTML(job.company)} - ${escapeHTML(job.employer_name)}</p>
        </div>
      </div>
      <div class="job-meta">
        <span class="pill">${escapeHTML(job.job_type)}</span>
        <span class="pill">${escapeHTML(job.location)}</span>
        ${job.required_degree ? `<span class="pill">Degree: ${escapeHTML(job.required_degree)}</span>` : ""}
        ${applied ? `<span class="applied-label">Agreed</span>` : ""}
      </div>
      <p>Salary: ${escapeHTML(job.salary || "Not specified")}</p>
      <p class="job-desc">${escapeHTML(job.description)}</p>
      ${currentUser ? `<div class="card-actions">
        <button type="button" class="btn btn-save ${saved ? "saved" : ""}" onclick="toggleSave('${escapeHTML(job.id)}')">${saved ? "<i data-icon=\"bookmark\"></i> Saved" : "<i data-icon=\"bookmark\"></i> Save"}</button>
        <button type="button" class="btn btn-ghost" onclick="openProfile('${escapeHTML(job.id)}', 'job')">View Employer</button>
        ${currentUser?.role === "seeker" && !applied ? `<button type="button" class="btn btn-primary" onclick="applyJob('${escapeHTML(job.id)}')">I Agree This Job</button>` : ""}
        ${owner ? `<button type="button" class="btn btn-ghost" onclick="closeJob('${escapeHTML(job.id)}')">Close Job</button>` : ""}
      </div>` : `<p class="muted-note">Login to save, apply, or view employer details.</p>`}
    </article>`;
}

function renderJobs() { /* icons refreshed after render */
  const search = (document.getElementById("search")?.value || "").toLowerCase();
  const location = (document.getElementById("locationFilter")?.value || "").toLowerCase();
  const type = document.getElementById("typeFilter")?.value || "";
  const savedOnly = Boolean(document.getElementById("savedOnly")?.checked);

  const filtered = allJobs.filter(job => {
    const haystack = [job.title, job.company, job.location, job.description].join(" ").toLowerCase();
    return (!search || haystack.includes(search)) &&
      (!location || String(job.location).toLowerCase().includes(location)) &&
      (!type || job.job_type === type) &&
      (!savedOnly || savedJobs.has(job.id));
  });

  const list = document.getElementById("jobList");
  if (!list) return;
  list.innerHTML = filtered.map(jobCardHTML).join("") || "<p>No jobs found.</p>";
  renderSavedJobs();
  refreshIcons(document.getElementById("jobList"));
}

function clearJobsForGuest() {
  allJobs = [];
  const list = document.getElementById("jobList");
  if (list) list.innerHTML = '<p class="muted-note">Log in to see jobs and employer details.</p>';
}

async function loadJobs(sourceBtn) {
  const btn = sourceBtn || null;
  if (!currentUser) {
    clearJobsForGuest();
    setBusy(btn, false);
    return;
  }
  setBusy(btn, true, "Refreshing...");
  try {
    try { allJobs = await api("/jobs"); }
    catch (e) {
      if (!currentUser) {
        const res = await fetch('/api/jobs?limit=30');
        const data = await res.json().catch(()=>[]);
        allJobs = (Array.isArray(data) ? data : (data.items||data.jobs||[])).map(j=>({
          id:j.id, employer_id:j.sellerId||j.employer_id||'', title:j.name||j.title||'Job',
          company:(j.seller&&j.seller.businessName)||j.company||'Company',
          description:j.description||'', location:(j.seller&&j.seller.location)||j.location||'Rwanda',
          salary:j.price?String(j.price): (j.salary||''), job_type:j.category||j.job_type||'Job',
          status:'open', required_degree:'', created_at:j.createdAt||j.created_at||new Date().toISOString(),
          employer_name:(j.seller&&j.seller.businessName)||(j.seller&&j.seller.name)||'Employer',
          employer_avatar:(j.seller&&j.seller.avatar)||null
        }));
      } else { throw e; }
    }
    if (currentUser?.role === "seeker") {
      const applications = await api("/applications").catch(() => []);
      const appliedIds = new Set(applications.map(item => item.job_id));
      allJobs = allJobs.map(job => ({ ...job, applied: appliedIds.has(job.id) }));
    } else {
      allJobs = allJobs.map(job => ({ ...job, applied: false }));
    }
    renderJobs();
  } catch (error) {
    notify(error.message, true);
  } finally {
    setBusy(btn, false);
  }
}

function renderSavedJobs() {
  const container = document.getElementById("savedJobs");
  if (!container || currentUser?.role !== "seeker") return;
  const saved = allJobs.filter(job => savedJobs.has(job.id));
  container.innerHTML = saved.map(jobCardHTML).join("") || "<p>No saved jobs yet.</p>";
  refreshIcons(container);
}

async function applyJob(id) {
  if (!currentUser) { showPage("login"); const sel = document.querySelector('#loginForm [name="as"]'); if (sel) sel.value = "employee"; notify("Log in as an employee to apply.", true); return; }
  if (currentUser.role !== "seeker") { notify("Only employee accounts can apply for jobs.", true); return; }
  const cover_letter = await openDialog({
    title: "I agree to this job",
    message: "Add a short note to introduce yourself to the employer.",
    inputLabel: "Your note",
    placeholder: "Why are you a good fit?",
    confirmText: "I Agree"
  });
  if (cover_letter === null) return;

  try {
    await api(`/jobs/${encodeURIComponent(id)}/apply`, {
      method: "POST",
      body: JSON.stringify({ cover_letter })
    });
    notify("Your application was submitted!");
    await Promise.all([loadJobs(), loadApplications()]);
  } catch (error) {
    notify(error.message, true);
  }
}

async function closeJob(id) {
  if (!currentUser || currentUser.role !== "employer") { notify("Only employer accounts can close jobs.", true); return; }
  const confirmed = await openDialog({
    title: "Close this job?",
    message: "The listing will be removed and no longer shown to job seekers.",
    confirmText: "Close job"
  });
  if (!confirmed) return;

  try {
    await api(`/jobs/${encodeURIComponent(id)}`, { method: "DELETE" });
    notify("Job closed.");
    await loadJobs();
  } catch (error) {
    notify(error.message, true);
  }
}

document.getElementById("postJobForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  if (!currentUser) { notify("Please log in as a publisher first.", true); showPage("login"); const sel=document.querySelector('#loginForm [name="as"]'); if(sel) sel.value="employer"; return; }
  if (currentUser.role !== "employer") { notify("Only publisher/employer accounts can post jobs.", true); return; }
  const form = Object.fromEntries(new FormData(event.target));
  const btn = buttonFromEvent(event);
  setBusy(btn, true, "Publishing...");
  try {
    await api("/jobs", { method: "POST", body: JSON.stringify(form) });
    notify("Job published successfully.");
    event.target.reset();
    await loadJobs();
  } catch (error) {
    notify(error.message, true);
  } finally {
    setBusy(btn, false);
  }
});

function workTypeText(value) {
  return value === "unskilled" ? "Unskilled / Unqualified"
    : value === "skilled" ? "Skilled / Qualified"
      : value === "experienced" ? "Experienced" : "Unspecified";
}

function applicationCard(item) {
  const gps = gpsText(item.applicant_latitude, item.applicant_longitude);
  const gpsLink = gpsMapLink(item.applicant_latitude, item.applicant_longitude);
  return `
      <div class="application-card">
        <div class="notification-meta">
          ${avatarHTML(
            currentUser.role === "employer"
              ? { name: item.applicant_name, avatar: item.applicant_avatar }
              : { name: item.employer_name || item.company, avatar: item.employer_avatar },
            "avatar-sm"
          )}
          <div>
            <h3>${escapeHTML(item.title)}</h3>
            <p>${escapeHTML(item.company)}</p>
            <span class="status-pill ${escapeHTML(String(item.status).toLowerCase())}">${escapeHTML(item.status)}</span>
          </div>
        </div>
        ${currentUser.role === "employer"
          ? `<p>Applicant: <strong>${escapeHTML(item.applicant_name)}</strong>${item.applicant_username ? ` (@${escapeHTML(item.applicant_username)})` : ""} - ${escapeHTML(item.applicant_phone || item.applicant_email || "")}</p>
             <p><span class="pill">${escapeHTML(workTypeText(item.applicant_work_type))}</span></p>
             ${item.applicant_job_skill ? `<p>Job they can do: ${escapeHTML(item.applicant_job_skill)}</p>` : ""}
             ${item.applicant_location ? `<p>Location: ${escapeHTML(item.applicant_location)}</p>` : ""}
             ${gps ? `<p>GPS: <a href="${escapeHTML(gpsLink)}" target="_blank" rel="noopener noreferrer">${escapeHTML(gps)}</a></p>` : ""}
             ${item.applicant_age ? `<p>Age: ${escapeHTML(item.applicant_age)}</p>` : ""}
             ${item.applicant_degree ? `<p>Degree: ${escapeHTML(item.applicant_degree)}</p>` : ""}
             ${item.cover_letter ? `<p>Note: ${escapeHTML(item.cover_letter)}</p>` : ""}
             <div class="card-actions">
               <button type="button" class="btn btn-primary btn-sm" onclick="updateApplication('${escapeHTML(item.id)}', 'accepted')">Confirm</button>
               <button type="button" class="btn btn-ghost btn-sm" onclick="updateApplication('${escapeHTML(item.id)}', 'rejected')">Decline</button>
             </div>`
          : `<p>${escapeHTML(item.company || "")}</p>${item.employer_location ? `<p>Location: ${escapeHTML(item.employer_location)}</p>` : ""}`}
        <div class="card-actions">
          <button type="button" class="btn btn-ghost btn-sm" onclick="openProfile('${escapeHTML(item.id)}')">View Full Profile</button>
          <button type="button" class="btn btn-ghost btn-sm" onclick="openChat('${escapeHTML(item.id)}')">Open Chat</button>
        </div>
      </div>`;
}

async function loadApplications(sourceBtn) {
  if (!currentUser) { notify("Please log in first.", true); showPage("login"); return; }
  const btn = sourceBtn || null;
  setBusy(btn, true, "Refreshing...");
  try {
    const applications = await api("/applications");
    const id = currentUser.role === "employer" ? "employerApplications" : "seekerApplications";
    const container = document.getElementById(id);
    if (!container) return;

    if (currentUser.role === "employer" || currentUser.role === "publisher") {
      const groups = [
        { key: "unskilled", label: "Unskilled / Unqualified employees" },
        { key: "skilled", label: "Skilled / Qualified employees" },
        { key: "experienced", label: "Experienced employees" }
      ];
      const known = new Set(groups.map(group => group.key));
      const sections = groups.map(group => {
        const items = applications.filter(item => (item.applicant_work_type || "") === group.key);
        return `<div class="application-group"><h4 style="margin:10px 0 6px">${group.label} (${items.length})</h4>${items.length ? items.map(applicationCard).join("") : '<p class="muted-note">No employees in this category yet.</p>'}</div>`;
      });
      const other = applications.filter(item => !known.has(item.applicant_work_type || ""));
      if (other.length) sections.push(`<div class="application-group"><h4 style="margin:10px 0 6px">Other (${other.length})</h4>${other.map(applicationCard).join("")}</div>`);
      container.innerHTML = applications.length ? sections.join("") : "<p>No applications found.</p>";
    } else {
      container.innerHTML = applications.map(applicationCard).join("") || "<p>No applications found.</p>";
    }
    refreshIcons(container);
  } catch (error) {
    notify(error.message, true);
  } finally {
    setBusy(btn, false);
  }
}

async function updateApplication(id, status) {
  if (!currentUser || currentUser.role !== "employer") { notify("Only employer accounts can update applications.", true); return; }
  const isAccept = status === "accepted";
  const ok = await openDialog({
    title: isAccept ? "Confirm this employee?" : "Decline this employee?",
    message: isAccept ? "Confirm this application. The employee will see a notification." : "Decline this application. The employee will see a notification.",
    confirmText: isAccept ? "Confirm" : "Decline"
  });
  if (!ok) return;
  try {
    await api(`/applications/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ status })
    });
    notify(isAccept ? "Application confirmed." : "Application declined.");
    await Promise.all([loadApplications(), loadNotifications()]);
  } catch (error) {
    notify(error.message, true);
  }
}

async function openChat(applicationId) {
  if (!currentUser) { notify("Please log in first.", true); showPage("login"); return; }
  const form = document.querySelector('#messageForm [name="application_id"]');
  if (form) form.value = applicationId;
  document.getElementById("chat")?.classList.remove("hidden");
  await loadMessages(applicationId);
  document.getElementById("chat")?.scrollIntoView({ behavior: "smooth" });
}

async function loadMessages(applicationId) {
  try {
    const messages = await api(`/messages/${encodeURIComponent(applicationId)}`);
    document.getElementById("messages").innerHTML = messages.map(message => `
      <div class="application-card message-bubble ${message.sender_id === currentUser?.id ? "own" : ""}">
        <div class="notification-meta">
          ${avatarHTML({ name: message.sender_name, avatar: message.sender_avatar }, "avatar-sm")}
          <b>${escapeHTML(message.sender_name)}</b>
        </div>
        <p>${escapeHTML(message.message)}</p>
        <small>${escapeHTML(message.created_at)}</small>
      </div>
    `).join("") || "<p>No messages yet.</p>";
  } catch (error) {
    notify(error.message, true);
  }
}

document.getElementById("messageForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  const form = Object.fromEntries(new FormData(event.target));
  if (!form.application_id) { notify("Open a conversation first.", true); return; }
  if (!String(form.message || "").trim()) { notify("Write a message first.", true); return; }
  const btn = event.target.querySelector('button[type="submit"]');
  if (btn) btn.disabled = true;
  try {
    await api("/messages", {
      method: "POST",
      body: JSON.stringify({ application_id: form.application_id, message: form.message })
    });
    event.target.elements.message.value = "";
    await loadMessages(form.application_id);
  } catch (error) {
    notify(error.message, true);
  } finally {
    if (btn) btn.disabled = false;
  }
});

document.addEventListener("visibilitychange", () => {
  const video = document.getElementById("headerVideo");
  if (!video) return;
  if (document.hidden) video.pause();
  else video.play().catch(() => {});
});

applyStoredTheme();
applyNotice();
checkUser().catch(() => {}).finally(() => { showPage(pageFromPath(), null, true); });

function gpsText(lat, lon) {
  if (lat === null || lat === undefined || lon === null || lon === undefined || lat === '' || lon === '') return '';
  var la = Number(lat), lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return '';
  return la.toFixed(5) + ', ' + lo.toFixed(5);
}
function gpsMapLink(lat, lon) {
  var text = gpsText(lat, lon);
  return text ? 'https://www.google.com/maps?q=' + encodeURIComponent(text) : '';
}
function captureGpsLocation(sourceBtn) {
  var btn = sourceBtn || null;
  if (!navigator.geolocation) { notify('GPS is not supported on this device.', true); return; }
  setBusy(btn, true, 'Getting GPS...');
  navigator.geolocation.getCurrentPosition(function (pos) {
    var lat = document.getElementById('profileLatitude');
    var lon = document.getElementById('profileLongitude');
    if (lat) lat.value = Number(pos.coords.latitude).toFixed(6);
    if (lon) lon.value = Number(pos.coords.longitude).toFixed(6);
    var gps = document.getElementById('gpsStatus');
    if (gps) gps.textContent = 'GPS captured. Save profile to store it.';
    notify('GPS location captured.');
    setBusy(btn, false);
  }, function () {
    notify('Could not access GPS location.', true);
    setBusy(btn, false);
  }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
}
window.captureGpsLocation = captureGpsLocation;


async function loadEmployeeDirectory(sourceBtn) {
  if (!currentUser || currentUser.role !== 'employer') return;
  const btn = sourceBtn || null;
  setBusy(btn, true, 'Loading...');
  try {
    const rows = await api('/directory/employees');
    const el = document.getElementById('employeeDirectory');
    if (!el) return;
    el.innerHTML = (rows || []).map(u => {
      const gps = gpsText(u.latitude, u.longitude);
      const map = gpsMapLink(u.latitude, u.longitude);
      return `<div class="application-card">
        <div class="notification-meta">${avatarHTML(u,'avatar-sm')}<div><h3>${escapeHTML(u.name || '-')}</h3><p>${escapeHTML(u.email || '')} ${u.phone ? ' | ' + escapeHTML(u.phone) : ''}</p></div></div>
        <p><span class="pill">${escapeHTML(workTypeText(u.workType))}</span></p>
        ${u.username ? `<p>Username: @${escapeHTML(u.username)}</p>` : ''}
        ${u.jobSkill ? `<p>Skill: ${escapeHTML(u.jobSkill)}</p>` : ''}
        ${u.location ? `<p>Location: ${escapeHTML(u.location)}</p>` : ''}
        ${gps ? `<p>GPS: <a href="${escapeHTML(map)}" target="_blank" rel="noopener noreferrer">${escapeHTML(gps)}</a></p>` : '<p class="muted-note">GPS not available yet.</p>'}
        ${u.degree ? `<p>Degree: ${escapeHTML(u.degree)}</p>` : ''}
        ${u.age ? `<p>Age: ${escapeHTML(String(u.age))}</p>` : ''}
      </div>`;
    }).join('') || '<p>No employees found.</p>';
  } catch (error) { notify(error.message, true); }
  finally { setBusy(btn, false); }
}

async function loadPublisherDirectory(sourceBtn) {
  if (!currentUser || currentUser.role !== 'seeker') return;
  const btn = sourceBtn || null;
  setBusy(btn, true, 'Loading...');
  try {
    const rows = await api('/directory/publishers');
    const el = document.getElementById('publisherDirectory');
    if (!el) return;
    el.innerHTML = (rows || []).map(u => {
      const gps = gpsText(u.latitude, u.longitude);
      const map = gpsMapLink(u.latitude, u.longitude);
      return `<div class="application-card">
        <div class="notification-meta">${avatarHTML({name:u.businessName||u.name,avatar:u.avatar},'avatar-sm')}<div><h3>${escapeHTML(u.businessName || u.name || '-')}</h3><p>${escapeHTML(u.name || '')}</p></div></div>
        <p>${escapeHTML(u.email || '')}${u.phone ? ' | ' + escapeHTML(u.phone) : ''}</p>
        ${u.location ? `<p>Location: ${escapeHTML(u.location)}</p>` : ''}
        ${gps ? `<p>GPS: <a href="${escapeHTML(map)}" target="_blank" rel="noopener noreferrer">${escapeHTML(gps)}</a></p>` : '<p class="muted-note">GPS not available yet.</p>'}
        <p><span class="pill">${escapeHTML(String(u.openJobs || 0))} open jobs</span></p>
      </div>`;
    }).join('') || '<p>No publishers found.</p>';
  } catch (error) { notify(error.message, true); }
  finally { setBusy(btn, false); }
}
window.loadEmployeeDirectory = loadEmployeeDirectory;
window.loadPublisherDirectory = loadPublisherDirectory;


window.navigateTo = navigateTo;
window.findJob = findJob;
window.findEmployee = findEmployee;
window.logout = logout;
window.showPage = showPage;
window.applyJob = applyJob;
window.openChat = openChat;
window.openProfile = openProfile;
window.updateApplication = updateApplication;
window.markNotificationsRead = markNotificationsRead;
window.loadApplications = loadApplications;
window.loadJobs = loadJobs;
