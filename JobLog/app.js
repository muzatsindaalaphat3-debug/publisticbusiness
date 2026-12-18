
let currentUser = null;

async function api(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers
    }
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || "Something went wrong.");
  }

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

function showPage(id) {
  ["login", "register", "dashboard", "chat"].forEach(page => {
    document.getElementById(page).classList.add("hidden");
  });

  if (id === "jobs" || id === "home") {
    document.getElementById("jobs").scrollIntoView();
    return;
  }

  document.getElementById(id).classList.remove("hidden");
}

function notify(message) {
  alert(message);
}

// REGISTRATION

document.getElementById("registerForm")
.addEventListener("submit", async event => {
  event.preventDefault();

  const form = Object.fromEntries(
    new FormData(event.target)
  );

  try {
    await api("/api/register", {
      method: "POST",
      body: JSON.stringify(form)
    });

    notify("Account created successfully!");
    event.target.reset();
    await checkUser();
  } catch (error) {
    notify(error.message);
  }
});

// LOGIN

document.getElementById("loginForm")
.addEventListener("submit", async event => {
  event.preventDefault();

  const form = Object.fromEntries(
    new FormData(event.target)
  );

  try {
    await api("/api/login", {
      method: "POST",
      body: JSON.stringify(form)
    });

    event.target.reset();
    await checkUser();
  } catch (error) {
    notify(error.message);
  }
});

// CHECK LOGGED-IN USER

async function checkUser() {
  try {
    currentUser = await api("/api/me");

    document.getElementById("dashboard").classList.remove("hidden");

    document.getElementById("login").classList.add("hidden");
    document.getElementById("register").classList.add("hidden");

    document.getElementById("welcome").textContent =
      "Welcome, " + currentUser.name;

    document.getElementById("seekerDashboard").classList.toggle(
      "hidden", currentUser.role !== "seeker"
    );

    document.getElementById("employerDashboard").classList.toggle(
      "hidden", currentUser.role !== "employer"
    );

    await loadJobs();

  } catch {
    currentUser = null;
  }
}

// LOGOUT

async function logout() {
  try {
    await api("/api/logout", { method: "POST" });
    currentUser = null;

    document.getElementById("dashboard").classList.add("hidden");
    document.getElementById("chat").classList.add("hidden");

    notify("You have logged out.");
    showPage("login");
  } catch (error) {
    notify(error.message);
  }
}

// DISPLAY JOBS

async function loadJobs() {
  try {
    const jobs = await api("/api/jobs");
    const search = document.getElementById("search")
      .value.toLowerCase();

    const filtered = jobs.filter(job =>
      [job.title, job.company, job.location, job.description]
        .some(value => value.toLowerCase().includes(search))
    );

    const container = document.getElementById("jobList");

    container.innerHTML = filtered.map(job => `
      <div class="job-card">
        <h3>${escapeHTML(job.title)}</h3>
        <p><b>Company:</b> ${escapeHTML(job.company)}</p>
        <p><b>Location:</b> ${escapeHTML(job.location)}</p>
        <p><b>Salary:</b> ${escapeHTML(job.salary || "Not specified")}</p>
        <p><b>Type:</b> ${escapeHTML(job.job_type)}</p>
        <p>${escapeHTML(job.description)}</p>

        ${
          currentUser?.role === "seeker"
          ? `<button onclick="applyJob(${Number(job.id)})">
               Apply Now
             </button>`
          : ""
        }

        ${
          currentUser?.role === "employer" &&
          currentUser.id === job.employer_id
          ? `<button onclick="closeJob(${Number(job.id)})">
               Close Job
             </button>`
          : ""
        }
      </div>
    `).join("") || "<p>No jobs found.</p>";

  } catch (error) {
    notify(error.message);
  }
}

// APPLY FOR A JOB

async function applyJob(id) {
  const cover_letter = prompt("Write a short cover letter:");

  if (cover_letter === null) return;

  try {
    await api(`/api/jobs/${id}/apply`, {
      method: "POST",
      body: JSON.stringify({ cover_letter })
    });

    notify("Your application was submitted!");
    loadApplications();
  } catch (error) {
    notify(error.message);
  }
}

// EMPLOYER CLOSES A JOB

async function closeJob(id) {
  if (!confirm("Are you sure you want to close this job?")) return;

  try {
    await api(`/api/jobs/${id}`, {
      method: "DELETE"
    });

    notify("Job closed.");
    loadJobs();
  } catch (error) {
    notify(error.message);
  }
}

// PUBLISH JOB

document.getElementById("jobForm")
.addEventListener("submit", async event => {
  event.preventDefault();

  const form = Object.fromEntries(
    new FormData(event.target)
  );

  try {
    await api("/api/jobs", {
      method: "POST",
      body: JSON.stringify(form)
    });

    notify("Your job has been published!");
    event.target.reset();
    loadJobs();

  } catch (error) {
    notify(error.message);
  }
});

// LOAD APPLICATIONS

async function loadApplications() {
  try {
    const applications = await api("/api/applications");

    const container = document.getElementById("myApplications");

    container.innerHTML = applications.map(item => `
      <div class="application-card">
        <h3>${escapeHTML(item.title)}</h3>
        <p>${escapeHTML(item.company)}</p>
        <p>Status: ${escapeHTML(item.status)}</p>
        ${
          currentUser.role === "employer"
          ? `
            <p>Applicant: ${escapeHTML(item.applicant_name)}</p>
            <button onclick="updateApplication(${Number(item.id)}, 'accepted')">
              Accept
            </button>
            <button onclick="updateApplication(${Number(item.id)}, 'rejected')">
              Reject
            </button>
          `
          : ""
        }
        <button onclick="openChat(${Number(item.id)})">
          Open Chat
        </button>
      </div>
    `).join("") || "<p>No applications found.</p>";

  } catch (error) {
    notify(error.message);
  }
}

// UPDATE APPLICATION STATUS

async function updateApplication(id, status) {
  try {
    await api(`/api/applications/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ status })
    });

    notify("Application updated.");
    loadApplications();
  } catch (error) {
    notify(error.message);
  }
}

// OPEN CONVERSATION

async function openChat(applicationId) {
  document.querySelector(
    '#messageForm [name="application_id"]'
  ).value = applicationId;

  document.getElementById("chat").classList.remove("hidden");

  await loadMessages(applicationId);
  document.getElementById("chat").scrollIntoView();
}

// LOAD MESSAGES

async function loadMessages(applicationId) {
  try {
    const messages = await api(
      `/api/messages/${applicationId}`
    );

    document.getElementById("messages").innerHTML =
      messages.map(message => `
        <div class="application-card">
          <b>${escapeHTML(message.sender_name)}</b>
          <p>${escapeHTML(message.message)}</p>
          <small>${escapeHTML(message.created_at)}</small>
        </div>
      `).join("");

  } catch (error) {
    notify(error.message);
  }
}

// SEND MESSAGE

document.getElementById("messageForm")
.addEventListener("submit", async event => {
  event.preventDefault();

  const form = Object.fromEntries(
    new FormData(event.target)
  );

  try {
    await api("/api/messages", {
      method: "POST",
      body: JSON.stringify({
        application_id: Number(form.application_id),
        message: form.message
      })
    });

    event.target.elements.message.value = "";
    await loadMessages(form.application_id);

  } catch (error) {
    notify(error.message);
  }
});

// START WEBSITE

checkUser();
loadJobs();
