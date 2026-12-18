
const express = require("express");
const session = require("express-session");
const SQLiteStore = require("connect-sqlite3")(session);
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");
const helmet = require("helmet");
const path = require("path");

const app = express();
const db = new Database("jobconnect.db");

app.use(helmet());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(session({
  store: new SQLiteStore({
    db: "sessions.db"
  }),
  secret: process.env.SESSION_SECRET || "change-this-secret-before-deployment",
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 1000 * 60 * 60 * 24
  }
}));

app.use(express.static(path.join(__dirname, "public")));

// DATABASE TABLES

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('seeker', 'employer', 'admin')),
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employer_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  company TEXT NOT NULL,
  description TEXT NOT NULL,
  location TEXT NOT NULL,
  salary TEXT,
  job_type TEXT,
  status TEXT DEFAULT 'open',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(employer_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL,
  seeker_id INTEGER NOT NULL,
  cover_letter TEXT,
  status TEXT DEFAULT 'pending',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(job_id, seeker_id),
  FOREIGN KEY(job_id) REFERENCES jobs(id),
  FOREIGN KEY(seeker_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id INTEGER NOT NULL,
  sender_id INTEGER NOT NULL,
  receiver_id INTEGER NOT NULL,
  message TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(application_id) REFERENCES applications(id)
);
`);

// AUTHENTICATION MIDDLEWARE

function authenticated(req, res, next) {
  if (!req.session.user) {
    return res.status(401).json({
      error: "Please log in first."
    });
  }
  next();
}

function allowRoles(...roles) {
  return (req, res, next) => {
    if (!req.session.user ||
        !roles.includes(req.session.user.role)) {
      return res.status(403).json({
        error: "You do not have permission."
      });
    }
    next();
  };
}

// REGISTER

app.post("/api/register", async (req, res) => {
  try {
    const { name, email, password, role } = req.body;

    if (!name || !email || !password || !role) {
      return res.status(400).json({
        error: "All fields are required."
      });
    }

    if (!["seeker", "employer"].includes(role)) {
      return res.status(400).json({
        error: "Invalid account role."
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        error: "Password must have at least 8 characters."
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const existing = db.prepare(
      "SELECT id FROM users WHERE email = ?"
    ).get(normalizedEmail);

    if (existing) {
      return res.status(409).json({
        error: "Email already registered."
      });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const result = db.prepare(`
      INSERT INTO users (name, email, password, role)
      VALUES (?, ?, ?, ?)
    `).run(name.trim(), normalizedEmail, hashedPassword, role);

    req.session.user = {
      id: result.lastInsertRowid,
      name: name.trim(),
      email: normalizedEmail,
      role
    };

    res.status(201).json({
      message: "Registration successful!",
      user: req.session.user
    });

  } catch (error) {
    res.status(500).json({ error: "Registration failed." });
  }
});

// LOGIN

app.post("/api/login", async (req, res) => {
  const { email, password } = req.body;

  const user = db.prepare(
    "SELECT * FROM users WHERE email = ?"
  ).get((email || "").trim().toLowerCase());

  if (!user || !(await bcrypt.compare(password || "", user.password))) {
    return res.status(401).json({
      error: "Incorrect email or password."
    });
  }

  req.session.regenerate((err) => {
    if (err) {
      return res.status(500).json({ error: "Login failed." });
    }

    req.session.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role
    };

    res.json({
      message: "Login successful!",
      user: req.session.user
    });
  });
});

// LOGOUT

app.post("/api/logout", authenticated, (req, res) => {
  req.session.destroy(() => {
    res.clearCookie("connect.sid");
    res.json({ message: "Logged out successfully." });
  });
});

// CURRENT USER

app.get("/api/me", authenticated, (req, res) => {
  res.json(req.session.user);
});

// LIST ALL AVAILABLE JOBS

app.get("/api/jobs", (req, res) => {
  const jobs = db.prepare(`
    SELECT jobs.*, users.name AS employer_name
    FROM jobs
    JOIN users ON jobs.employer_id = users.id
    WHERE jobs.status = 'open'
    ORDER BY jobs.created_at DESC
  `).all();

  res.json(jobs);
});

// EMPLOYER CREATES JOB

app.post(
  "/api/jobs",
  authenticated,
  allowRoles("employer"),
  (req, res) => {
    const {
      title, company, description,
      location, salary, job_type
    } = req.body;

    if (!title || !company || !description || !location) {
      return res.status(400).json({
        error: "Please complete all required job fields."
      });
    }

    const result = db.prepare(`
      INSERT INTO jobs (
        employer_id, title, company,
        description, location, salary, job_type
      )
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      req.session.user.id,
      title, company, description,
      location, salary || "",
      job_type || "Full-time"
    );

    res.status(201).json({
      message: "Job published successfully.",
      jobId: result.lastInsertRowid
    });
  }
);

// EMPLOYER DELETES OWN JOB

app.delete(
  "/api/jobs/:id",
  authenticated,
  allowRoles("employer", "admin"),
  (req, res) => {
    const job = db.prepare(
      "SELECT * FROM jobs WHERE id = ?"
    ).get(req.params.id);

    if (!job) {
      return res.status(404).json({ error: "Job not found." });
    }

    if (
      req.session.user.role !== "admin" &&
      job.employer_id !== req.session.user.id
    ) {
      return res.status(403).json({ error: "Not your job." });
    }

    db.prepare(
      "UPDATE jobs SET status = 'closed' WHERE id = ?"
    ).run(job.id);

    res.json({ message: "Job closed successfully." });
  }
);

// JOB SEEKER APPLIES

app.post(
  "/api/jobs/:id/apply",
  authenticated,
  allowRoles("seeker"),
  (req, res) => {
    const job = db.prepare(
      "SELECT * FROM jobs WHERE id = ? AND status = 'open'"
    ).get(req.params.id);

    if (!job) {
      return res.status(404).json({ error: "Job unavailable." });
    }

    try {
      const result = db.prepare(`
        INSERT INTO applications (job_id, seeker_id, cover_letter)
        VALUES (?, ?, ?)
      `).run(
        job.id,
        req.session.user.id,
        req.body.cover_letter || ""
      );

      res.status(201).json({
        message: "Application submitted.",
        applicationId: result.lastInsertRowid
      });
    } catch (error) {
      res.status(409).json({
        error: "You have already applied for this job."
      });
    }
  }
);

// VIEW MY APPLICATIONS

app.get(
  "/api/applications",
  authenticated,
  allowRoles("seeker", "employer", "admin"),
  (req, res) => {
    let applications;

    if (req.session.user.role === "seeker") {
      applications = db.prepare(`
        SELECT applications.*, jobs.title, jobs.company
        FROM applications
        JOIN jobs ON jobs.id = applications.job_id
        WHERE applications.seeker_id = ?
        ORDER BY applications.created_at DESC
      `).all(req.session.user.id);
    } else {
      applications = db.prepare(`
        SELECT applications.*, jobs.title,
          jobs.company, users.name AS applicant_name,
          users.email AS applicant_email
        FROM applications
        JOIN jobs ON jobs.id = applications.job_id
        JOIN users ON users.id = applications.seeker_id
        WHERE jobs.employer_id = ?
        ORDER BY applications.created_at DESC
      `).all(req.session.user.id);

      if (req.session.user.role === "admin") {
        applications = db.prepare(`
          SELECT applications.*, jobs.title, jobs.company,
            users.name AS applicant_name
          FROM applications
          JOIN jobs ON jobs.id = applications.job_id
          JOIN users ON users.id = applications.seeker_id
        `).all();
      }
    }

    res.json(applications);
  }
);

// EMPLOYER ACCEPTS OR REJECTS APPLICATION

app.patch(
  "/api/applications/:id",
  authenticated,
  allowRoles("employer", "admin"),
  (req, res) => {
    const { status } = req.body;

    if (!["reviewing", "accepted", "rejected"].includes(status)) {
      return res.status(400).json({ error: "Invalid status." });
    }

    const application = db.prepare(`
      SELECT applications.id, jobs.employer_id
      FROM applications
      JOIN jobs ON jobs.id = applications.job_id
      WHERE applications.id = ?
    `).get(req.params.id);

    if (!application) {
      return res.status(404).json({ error: "Application not found." });
    }

    if (
      req.session.user.role !== "admin" &&
      application.employer_id !== req.session.user.id
    ) {
      return res.status(403).json({ error: "Not authorized." });
    }

    db.prepare(
      "UPDATE applications SET status = ? WHERE id = ?"
    ).run(status, application.id);

    res.json({ message: "Application status updated." });
  }
);

// SEND MESSAGE

app.post(
  "/api/messages",
  authenticated,
  (req, res) => {
    const { application_id, message } = req.body;

    if (!message || message.trim().length > 5000) {
      return res.status(400).json({
        error: "Enter a message of up to 5000 characters."
      });
    }

    const application = db.prepare(`
      SELECT applications.*, jobs.employer_id
      FROM applications
      JOIN jobs ON jobs.id = applications.job_id
      WHERE applications.id = ?
    `).get(application_id);

    if (!application) {
      return res.status(404).json({
        error: "Conversation not found."
      });
    }

    const sender = req.session.user.id;

    if (![application.seeker_id, application.employer_id].includes(sender)) {
      return res.status(403).json({ error: "Not authorized." });
    }

    const receiver = sender === application.seeker_id
      ? application.employer_id
      : application.seeker_id;

    const result = db.prepare(`
      INSERT INTO messages (
        application_id, sender_id, receiver_id, message
      ) VALUES (?, ?, ?, ?)
    `).run(application_id, sender, receiver, message.trim());

    res.status(201).json({
      message: "Message sent.",
      messageId: result.lastInsertRowid
    });
  }
);

// READ MESSAGES

app.get(
  "/api/messages/:applicationId",
  authenticated,
  (req, res) => {
    const application = db.prepare(`
      SELECT applications.seeker_id, jobs.employer_id
      FROM applications
      JOIN jobs ON jobs.id = applications.job_id
      WHERE applications.id = ?
    `).get(req.params.applicationId);

    if (!application) {
      return res.status(404).json({ error: "Conversation not found." });
    }

    if (
      ![application.seeker_id, application.employer_id]
      .includes(req.session.user.id)
    ) {
      return res.status(403).json({ error: "Not authorized." });
    }

    const messages = db.prepare(`
      SELECT messages.*, users.name AS sender_name
      FROM messages
      JOIN users ON users.id = messages.sender_id
      WHERE application_id = ?
      ORDER BY messages.created_at ASC
    `).all(req.params.applicationId);

    res.json(messages);
  }
);

// START SERVER

const PORT = process.env.PORT || 5000;

server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
