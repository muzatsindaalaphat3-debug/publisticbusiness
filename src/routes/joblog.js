const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { randomUUID } = require('crypto');
const { JWT_SECRET, setAuthCookie, clearAuthCookie } = require('../middleware/auth');
const prisma = require('../prisma');
const { resolveSafeExtension, safeFilename, hasValidSignature, removeFileQuietly } = require('../utils/uploads');
const { isSafeMediaReference } = require('../utils/validate');
const { isValidCoordinate } = require('../utils/locations');
const {
  JOB_PUBLISHER_BUSINESS_TYPE,
  isJobOnlyUser,
  isJobSeekerAccount,
  isJobPublisherAccount,
  isJobScopedUser,
  isJobPublisher,
  canUseJobLog,
  jobRole
} = require('../utils/roles');
const { normalizeRwandanPhone } = require('../utils/phone');
const { sendVerificationEmail, emailConfigured } = require('../services/mailer');

const router = express.Router();

const q = (sql, ...params) => prisma.$queryRawUnsafe(sql, ...params);
const x = (sql, ...params) => prisma.$executeRawUnsafe(sql, ...params);

const AVATAR_DIR = path.join(__dirname, '..', '..', 'public', 'uploads', 'avatars');
if (!fs.existsSync(AVATAR_DIR)) fs.mkdirSync(AVATAR_DIR, { recursive: true });

const avatarUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, AVATAR_DIR),
    filename: (req, file, cb) => cb(null, safeFilename('avatar', file.safeExt))
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    try {
      file.safeExt = resolveSafeExtension(file, ['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
      cb(null, true);
    } catch (error) {
      cb(error);
    }
  }
});

const WORK_TYPES = new Set(['unskilled', 'skilled', 'experienced']);
const EMAIL_CODE_TTL_MS = 30 * 60 * 1000;
const EMAIL_LINK_TTL_MS = 24 * 60 * 60 * 1000;

function normalizeUsername(value) {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '');
}

function normalizeWorkType(value) {
  const raw = String(value || '').trim().toLowerCase();
  return WORK_TYPES.has(raw) ? raw : null;
}

function workTypeLabel(value) {
  if (value === 'unskilled') return 'Unskilled / Unqualified';
  if (value === 'skilled') return 'Skilled / Qualified';
  if (value === 'experienced') return 'Experienced';
  return null;
}

function generateOtp() {
  return String(require('crypto').randomInt(100000, 1000000));
}

function generateEmailToken() {
  return require('crypto').randomBytes(32).toString('hex');
}

async function saveEmailCode(userId, code, expiry) {
  await x('UPDATE User SET emailCode=?, emailCodeExpiry=? WHERE id=?', code, expiry.toISOString(), userId);
}

async function readEmailCode(userId) {
  const rows = await q('SELECT emailCode as code, emailCodeExpiry as expiry FROM User WHERE id=? LIMIT 1', userId);
  return rows[0] || null;
}

async function clearEmailCode(userId) {
  await x('UPDATE User SET emailCode=NULL, emailCodeExpiry=NULL WHERE id=?', userId);
}

let schemaReady = null;

async function ensureJobLogSchema() {
  if (schemaReady) return schemaReady;
  schemaReady = (async () => {
    const wanted = [
      ['User', 'age', 'INTEGER'],
      ['User', 'degree', 'TEXT'],
      ['User', 'jobSkill', 'TEXT'],
      ['User', 'username', 'TEXT'],
      ['User', 'workType', 'TEXT'],
      ['User', 'emailCode', 'TEXT'],
      ['User', 'emailCodeExpiry', 'TEXT'],
      ['User', 'latitude', 'REAL'],
      ['User', 'longitude', 'REAL'],
      ['Job', 'requiredDegree', 'TEXT'],
      ['JobApplication', 'employerNotified', 'BOOLEAN NOT NULL DEFAULT 0']
    ];
    for (const [table, column, definition] of wanted) {
      const rows = await q(`PRAGMA table_info(${table})`);
      if (!rows.some(row => row.name === column)) {
        await x(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
      }
    }
  })().catch(error => {
    schemaReady = null;
    throw error;
  });
  return schemaReady;
}

router.use((req, res, next) => {
  ensureJobLogSchema().then(() => next()).catch(error => {
    console.error('JobLog schema error:', error.message);
    res.status(503).json({ error: 'JobLog is starting up.' });
  });
});

function jobToken(user, jobOnly) {
  const payload = { userId: user.id, role: user.role };
  if (jobOnly || isJobScopedUser(user)) payload.jobOnly = true;
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '7d' });
}

async function joblogAuth(req, res, next) {
  const token = req.headers.authorization?.replace('Bearer ', '') || req.cookies?.token;
  if (!token) return res.status(401).json({ error: 'Please log in first.' });

  let decoded;
  try { decoded = jwt.verify(token, JWT_SECRET); } catch (error) {
    return res.status(401).json({ error: 'Please log in first.' });
  }

  try {
    const rows = await q(
      'SELECT id, name, email, role, status, isActive, deletedAt, businessType FROM User WHERE id=? LIMIT 1',
      decoded.userId
    );
    const user = rows[0];
    if (!user || !user.isActive || user.deletedAt) {
      return res.status(401).json({ error: 'Please log in first.' });
    }

    if (!canUseJobLog(user)) {
      return res.status(403).json({ error: 'Use a JobLog account or a Publistic publisher account.' });
    }

    req.userId = user.id;
    req.userRole = user.role;
    req.jobUser = user;
    next();
  } catch (error) {
    console.error('JobLog auth error:', error.message);
    return res.status(503).json({ error: 'Unable to verify session right now.' });
  }
}

function publicUser(user) {
  const hasGps = isValidCoordinate(user.latitude, user.longitude);
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone || null,
    avatar: user.avatar || null,
    location: user.location || null,
    latitude: hasGps ? Number(user.latitude) : null,
    longitude: hasGps ? Number(user.longitude) : null,
    age: user.age ?? null,
    degree: user.degree || null,
    jobSkill: user.jobSkill || null,
    username: user.username || null,
    workType: normalizeWorkType(user.workType),
    workTypeLabel: workTypeLabel(normalizeWorkType(user.workType)),
    role: jobRole(user),
    jobOnly: isJobScopedUser(user),
    accountType: isJobPublisherAccount(user) ? 'publisher' : isJobSeekerAccount(user) ? 'employee' : 'publistic'
  };
}

function isEmployer(req) {
  return isJobPublisher({ role: req.userRole });
}

function requireEmployer(req, res, next) {
  if (!isEmployer(req)) return res.status(403).json({ error: 'This action is for employers only.' });
  next();
}

function requireSeeker(req, res, next) {
  if (req.userRole !== 'CLIENT') return res.status(403).json({ error: 'This action is for job seekers only.' });
  next();
}

async function getApplicationForChat(req, res, applicationId) {
  const rows = await q(
    'SELECT a.id, a.seekerId, j.employerId FROM JobApplication a JOIN Job j ON j.id=a.jobId WHERE a.id=? LIMIT 1',
    applicationId
  );
  const application = rows[0];
  if (!application) {
    res.status(404).json({ error: 'Conversation not found.' });
    return null;
  }
  if (![application.seekerId, application.employerId].includes(req.userId) && req.userRole !== 'ADMIN') {
    res.status(403).json({ error: 'Not authorized.' });
    return null;
  }
  return application;
}

router.post('/register', (req, res, next) => {
  avatarUpload.single('avatar')(req, res, (error) => {
    if (error) return res.status(400).json({ error: 'Profile image is required (JPG, PNG, WEBP, or GIF up to 5MB).' });
    next();
  });
}, async (req, res) => {
  const cleanup = () => { if (req.file?.path) removeFileQuietly(req.file.path); };
  try {
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const phone = normalizeRwandanPhone(req.body?.phone);
    const username = normalizeUsername(req.body?.username);
    const workType = normalizeWorkType(req.body?.workType);
    const password = String(req.body?.password || '');
    const roleInput = String(req.body?.as || req.body?.role || 'employee').trim().toLowerCase();
    const isPublisher = ['employer', 'publisher'].includes(roleInput);
    const isSeeker = ['seeker', 'employee'].includes(roleInput);
    const businessName = String(req.body?.businessName || '').trim().slice(0, 120);

    if (!name || !email || !phone || !username || !password) {
      cleanup();
      return res.status(400).json({ error: 'Name, email, phone, username, password and profile image are required.' });
    }
    if (!isSeeker && !isPublisher) {
      cleanup();
      return res.status(400).json({ error: 'Invalid account type. Choose employee or publisher.' });
    }
    if (isSeeker && !workType) {
      cleanup();
      return res.status(400).json({ error: 'Employees must choose Skilled, Unskilled, or Experienced work.' });
    }
    if (isPublisher && !businessName) {
      cleanup();
      return res.status(400).json({ error: 'Publishers must provide a business name.' });
    }
    if (username.length < 3 || username.length > 30) {
      cleanup();
      return res.status(400).json({ error: 'Username must be 3-30 characters (letters, numbers, dot, underscore, dash).' });
    }
    if (!/^\+?[0-9]{7,20}$/.test(phone)) {
      cleanup();
      return res.status(400).json({ error: 'Enter a valid phone number.' });
    }
    if (password.length < 8) {
      cleanup();
      return res.status(400).json({ error: 'Password must have at least 8 characters.' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Profile image is required.' });
    }
    if (!hasValidSignature(req.file.path, req.file.mimetype)) {
      cleanup();
      return res.status(400).json({ error: 'The selected profile image is not valid.' });
    }

    const existing = await q('SELECT id FROM User WHERE email=? OR phone=? OR lower(username)=? LIMIT 1', email, phone, username);
    if (existing[0]) {
      cleanup();
      return res.status(409).json({ error: 'Email, phone number, or username is already registered.' });
    }

    const id = randomUUID();
    const now = new Date().toISOString();
    const avatar = `/uploads/avatars/${req.file.filename}`;
    const emailToken = generateEmailToken();
    const emailCode = generateOtp();
    const confirmationExpiry = new Date(Date.now() + EMAIL_LINK_TTL_MS).toISOString();
    const emailCodeExpiry = new Date(Date.now() + EMAIL_CODE_TTL_MS);
    const canEmail = emailConfigured();
    const isProduction = process.env.NODE_ENV === 'production';

    if (isProduction && !canEmail) {
      cleanup();
      return res.status(503).json({ error: 'Email verification is not configured. Please try again later.' });
    }

    const sent = canEmail
      ? await sendVerificationEmail({ name, email }, emailCode, emailToken)
      : { ok: false };
    if (isProduction && !sent.ok) {
      cleanup();
      return res.status(502).json({ error: 'Could not send the verification email. Please try again.' });
    }

    await x(
      `INSERT INTO User (id,name,email,phone,username,password,role,status,businessType,businessName,isActive,isPaused,language,emailConfirmed,phoneConfirmed,confirmationCode,confirmationExpiry,avatar,workType,jobSkill,createdAt,updatedAt)
       VALUES (?,?,?,?,?,?,?,'UNVERIFIED',?,?,1,0,'rw',0,0,?,?,?,?,?,?,?)`,
      id, name, email, phone, username, await bcrypt.hash(password, 12),
      isPublisher ? 'SELLER' : 'CLIENT',
      isPublisher ? JOB_PUBLISHER_BUSINESS_TYPE : 'JOBLOG_SEEKER',
      isPublisher ? businessName : null,
      emailToken, confirmationExpiry, avatar,
      isPublisher ? null : workType,
      isPublisher ? null : workTypeLabel(workType), now, now
    );
    await saveEmailCode(id, emailCode, emailCodeExpiry);

    res.status(202).json({
      message: isPublisher
        ? 'JobLog publisher account created. Enter the verification code sent to your email to activate it.'
        : 'JobLog employee account created. Enter the verification code sent to your email to activate it.',
      pendingVerification: true,
      email,
      devCode: isProduction ? null : emailCode
    });
  } catch (error) {
    if (req.file?.path) removeFileQuietly(req.file.path);
    console.error('JobLog register error:', error.message);
    res.status(500).json({ error: 'Registration failed.' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const rawIdentifier = String(req.body?.email || req.body?.identifier || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const as = String(req.body?.as || '').trim().toLowerCase();
    const requestedWorkType = normalizeWorkType(req.body?.workType);
    if (!rawIdentifier || !password) return res.status(400).json({ error: 'Email, phone number, or username and password are required.' });

    const phoneCandidates = [...new Set([
      rawIdentifier,
      rawIdentifier.replace(/[\s-]/g, ''),
      normalizeRwandanPhone(rawIdentifier)
    ])];
    const usernameCandidate = rawIdentifier.replace(/[^a-z0-9_.-]/g, '');
    const identifierClauses = ['lower(email)=?', ...phoneCandidates.map(() => 'phone=?'), 'lower(username)=?'];
    const rows = await q(
      `SELECT id,name,email,phone,username,password,role,status,isActive,deletedAt,businessType,avatar,location,latitude,longitude,age,degree,jobSkill,workType,emailConfirmed
       FROM User WHERE ${identifierClauses.join(' OR ')} LIMIT 1`,
      rawIdentifier, ...phoneCandidates, usernameCandidate
    );
    const user = rows[0];
    if (!user || !user.isActive || user.deletedAt || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ error: 'Incorrect login details.' });
    }

    const jobSeeker = isJobSeekerAccount(user);
    const jobPublisher = isJobPublisherAccount(user);
    const publisticPublisher = isJobPublisher(user);
    const jobOnly = jobSeeker || jobPublisher;

    if (as === 'employee') {
      if (!jobSeeker) {
        return res.status(403).json({ error: 'Employee login requires a JobLog employee account created and verified on JobLog.' });
      }
    } else if (as === 'employer') {
      if (!jobPublisher && !publisticPublisher) {
        return res.status(403).json({ error: 'Publisher login requires a verified JobLog publisher account or a Publistic seller/admin account.' });
      }
    } else {
      if (!jobSeeker && !jobPublisher && !publisticPublisher) {
        return res.status(403).json({ error: 'Use a JobLog account or a Publistic publisher account.' });
      }
    }

    if (jobOnly && !user.emailConfirmed) {
      return res.status(403).json({
        error: 'Confirm your JobLog email with the verification code before logging in.',
        verificationRequired: true,
        email: user.email
      });
    }

    if (jobSeeker) {
      const storedWorkType = normalizeWorkType(user.workType);
      if (requestedWorkType && storedWorkType && requestedWorkType !== storedWorkType) {
        return res.status(403).json({
          error: `This account is registered as ${workTypeLabel(storedWorkType)}. Select that work type to log in.`
        });
      }
      const nextWorkType = requestedWorkType || storedWorkType;
      if (!nextWorkType) {
        return res.status(400).json({ error: 'Select your work type: unskilled, skilled, or experienced.' });
      }
      if (!storedWorkType) {
        await x('UPDATE User SET workType=?, jobSkill=COALESCE(jobSkill, ?), updatedAt=? WHERE id=?',
          nextWorkType, workTypeLabel(nextWorkType), new Date().toISOString(), user.id);
        user.workType = nextWorkType;
        if (!user.jobSkill) user.jobSkill = workTypeLabel(nextWorkType);
      }
    }

    const token = jobToken(user, jobOnly);
    setAuthCookie(res, token);
    res.json({ message: 'Login successful.', token, user: publicUser(user) });
  } catch (error) {
    console.error('JobLog login error:', error.message);
    res.status(500).json({ error: 'Login failed.' });
  }
});

router.post('/confirm-email', async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();
    if (!email || !/^\d{6}$/.test(code)) {
      return res.status(400).json({ error: 'Email and a valid 6-digit code are required.' });
    }
    const rows = await q('SELECT id, name, email, role, status, businessType, emailConfirmed FROM User WHERE lower(email)=? LIMIT 1', email);
    const user = rows[0];
    if (!user || !isJobScopedUser(user)) return res.status(404).json({ error: 'Account not found.' });
    if (user.emailConfirmed) return res.json({ success: true, message: 'Email already confirmed. You can log in.' });

    const pending = await readEmailCode(user.id);
    if (!pending?.code || !pending?.expiry) {
      return res.status(400).json({ error: 'No verification code found. Please register again.' });
    }
    if (new Date(pending.expiry) < new Date()) {
      return res.status(400).json({ error: 'Code expired. Please register again.' });
    }
    if (String(pending.code) !== code) {
      return res.status(400).json({ error: 'Incorrect code.' });
    }

    const now = new Date().toISOString();
    await x(
      "UPDATE User SET emailConfirmed=1, status='VERIFIED', confirmationCode=NULL, confirmationExpiry=NULL, updatedAt=? WHERE id=?",
      now, user.id
    );
    await clearEmailCode(user.id);
    res.json({ success: true, message: 'Email confirmed. You can now log in.' });
  } catch (error) {
    console.error('JobLog confirm email error:', error.message);
    res.status(500).json({ error: 'Could not confirm email.' });
  }
});

router.post('/logout', (req, res) => {
  clearAuthCookie(res);
  res.json({ message: 'Logged out successfully.' });
});

router.get('/me', joblogAuth, async (req, res) => {
  try {
    const rows = await q('SELECT id,name,email,phone,role,businessType,avatar,location,latitude,longitude,age,degree,jobSkill,username,workType FROM User WHERE id=? LIMIT 1', req.userId);
    if (!rows[0]) return res.status(401).json({ error: 'Please log in first.' });
    res.json(publicUser(rows[0]));
  } catch (error) {
    console.error('JobLog me error:', error.message);
    res.status(500).json({ error: 'Could not load your account.' });
  }
});

router.get('/profile', joblogAuth, async (req, res) => {
  try {
    const rows = await q('SELECT id,name,email,phone,role,businessType,avatar,location,latitude,longitude,age,degree,jobSkill,username,workType FROM User WHERE id=? LIMIT 1', req.userId);
    if (!rows[0]) return res.status(404).json({ error: 'Profile not found.' });
    res.json(publicUser(rows[0]));
  } catch (error) {
    console.error('JobLog profile error:', error.message);
    res.status(500).json({ error: 'Could not load your profile.' });
  }
});

router.patch('/profile', joblogAuth, async (req, res) => {
  try {
    const currentRows = await q('SELECT id,name,email,phone,role,businessType,avatar,location,latitude,longitude,age,degree,jobSkill,username,workType FROM User WHERE id=? LIMIT 1', req.userId);
    const current = currentRows[0];
    if (!current) return res.status(404).json({ error: 'Profile not found.' });

    const value = (key, max) => req.body?.[key] === undefined ? current[key] : String(req.body[key] ?? '').trim().slice(0, max);
    const name = value('name', 100);
    const location = value('location', 120);
    const degree = value('degree', 160);
    const jobSkill = value('jobSkill', 200);

    let phone = current.phone;
    if (req.body?.phone !== undefined) {
      phone = String(req.body.phone || '').trim().replace(/[\s-]/g, '');
      if (!/^\+?[0-9]{7,20}$/.test(phone)) return res.status(400).json({ error: 'Enter a valid phone number.' });
      const duplicate = await q('SELECT id FROM User WHERE phone=? AND id<>? LIMIT 1', phone, req.userId);
      if (duplicate[0]) return res.status(409).json({ error: 'That phone number is already registered.' });
    }

    let avatar = current.avatar;
    if (req.body?.avatar !== undefined) {
      const raw = String(req.body.avatar || '').trim();
      if (raw && !isSafeMediaReference(raw)) return res.status(400).json({ error: 'Profile image must be an uploaded file or a valid URL.' });
      avatar = raw || null;
    }

    let age = current.age ?? null;
    if (req.body?.age !== undefined) {
      const rawAge = String(req.body.age || '').trim();
      if (!rawAge) age = null;
      else {
        age = Number(rawAge);
        if (!Number.isInteger(age) || age < 16 || age > 100) return res.status(400).json({ error: 'Age must be between 16 and 100.' });
      }
    }

    let latitude = current.latitude ?? null;
    let longitude = current.longitude ?? null;
    if (req.body?.latitude !== undefined || req.body?.longitude !== undefined) {
      const rawLatitude = String(req.body?.latitude ?? '').trim();
      const rawLongitude = String(req.body?.longitude ?? '').trim();
      if (!rawLatitude && !rawLongitude) {
        latitude = null;
        longitude = null;
      } else if (!rawLatitude || !rawLongitude) {
        return res.status(400).json({ error: 'Enter both latitude and longitude, or leave both blank.' });
      } else {
        latitude = Number(rawLatitude);
        longitude = Number(rawLongitude);
        if (!isValidCoordinate(latitude, longitude)) {
          return res.status(400).json({ error: 'Enter a valid GPS latitude and longitude.' });
        }
      }
    }

    if (!name) return res.status(400).json({ error: 'Name is required.' });
    await x(
      'UPDATE User SET name=?,phone=?,avatar=?,location=?,latitude=?,longitude=?,age=?,degree=?,jobSkill=?,updatedAt=? WHERE id=?',
      name, phone, avatar, location, latitude, longitude, age, degree, jobSkill, new Date().toISOString(), req.userId
    );

    res.json(publicUser({ ...current, name, phone, avatar, location, latitude, longitude, age, degree, jobSkill }));
  } catch (error) {
    console.error('JobLog profile update error:', error.message);
    res.status(500).json({ error: 'Could not save your profile.' });
  }
});

router.post('/profile/avatar', joblogAuth, (req, res, next) => {
  avatarUpload.single('avatar')(req, res, error => {
    if (error) return res.status(400).json({ error: 'Profile image must be a JPG, PNG, WEBP, or GIF up to 5MB.' });
    next();
  });
}, async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Choose a profile image first.' });
    if (!hasValidSignature(req.file.path, req.file.mimetype)) {
      removeFileQuietly(req.file.path);
      return res.status(400).json({ error: 'The selected file is not a valid image.' });
    }
    const url = `/uploads/avatars/${req.file.filename}`;
    await x('UPDATE User SET avatar=?,updatedAt=? WHERE id=?', url, new Date().toISOString(), req.userId);
    res.json({ success: true, url });
  } catch (error) {
    console.error('JobLog avatar upload error:', error.message);
    res.status(500).json({ error: 'Could not upload your profile image.' });
  }
});

router.get('/applications/:id/profile', joblogAuth, async (req, res) => {
  try {
    const applicationRows = await q(
      `SELECT a.id as application_id, a.seekerId, j.employerId, j.title, j.company,
              j.requiredDegree as required_degree
       FROM JobApplication a JOIN Job j ON j.id=a.jobId WHERE a.id=? LIMIT 1`,
      req.params.id
    );
    const application = applicationRows[0];
    if (!application) return res.status(404).json({ error: 'Agreement not found.' });

    let targetId = null;
    let viewerRole = null;
    if (application.seekerId === req.userId) {
      targetId = application.employerId;
      viewerRole = 'seeker';
    } else if (application.employerId === req.userId) {
      targetId = application.seekerId;
      viewerRole = 'employer';
    } else if (req.userRole === 'ADMIN') {
      targetId = application.seekerId;
      viewerRole = 'employer';
    } else {
      return res.status(403).json({ error: 'Not authorized.' });
    }

    const rows = await q(
      `SELECT id,name,email,phone,role,businessType,avatar,location,latitude,longitude,age,degree,jobSkill,username,workType,businessName
       FROM User WHERE id=? LIMIT 1`,
      targetId
    );
    if (!rows[0]) return res.status(404).json({ error: 'Profile not found.' });

    res.json({
      applicationId: application.application_id,
      jobTitle: application.title,
      jobCompany: application.company,
      requiredDegree: application.required_degree || null,
      viewerRole,
      profile: { ...publicUser(rows[0]), businessName: rows[0].businessName || null }
    });
  } catch (error) {
    console.error('JobLog counterpart profile error:', error.message);
    res.status(500).json({ error: 'Could not load this profile.' });
  }
});

router.get('/notifications', joblogAuth, async (req, res) => {
  try {
    if (req.userRole === 'SELLER' || req.userRole === 'ADMIN') {
      const items = await q(
        `SELECT a.id, a.status, a.createdAt as created_at, a.employerNotified as employer_notified,
                a.coverLetter as cover_letter, j.title, j.company,
                u.name as applicant_name, u.avatar as applicant_avatar,
                u.username as applicant_username, u.location as applicant_location,
                u.latitude as applicant_latitude, u.longitude as applicant_longitude,
                u.age as applicant_age, u.workType as applicant_work_type,
                u.degree as applicant_degree, u.jobSkill as applicant_job_skill
         FROM JobApplication a JOIN Job j ON j.id=a.jobId JOIN User u ON u.id=a.seekerId
         WHERE j.employerId=? ORDER BY a.createdAt DESC LIMIT 50`,
        req.userId
      );
      return res.json({ count: items.filter(item => !item.employer_notified).length, items, role: 'employer' });
    }

    const items = await q(
      `SELECT id,title,message,type,link,"read",createdAt as created_at
       FROM Notification
       WHERE userId=? AND type='job_application_status'
       ORDER BY createdAt DESC LIMIT 50`,
      req.userId
    );
    return res.json({ count: items.filter(item => !item.read).length, items, role: 'seeker' });
  } catch (error) {
    console.error('JobLog notifications error:', error.message);
    res.status(500).json({ error: 'Could not load notifications.' });
  }
});

router.post('/notifications/read', joblogAuth, async (req, res) => {
  try {
    const now = new Date().toISOString();
    if (req.userRole === 'SELLER' || req.userRole === 'ADMIN') {
      await x(
        `UPDATE JobApplication SET employerNotified=1, updatedAt=?
         WHERE employerNotified=0 AND jobId IN (SELECT id FROM Job WHERE employerId=?)`,
        now, req.userId
      );
      await x(`UPDATE Notification SET "read"=1 WHERE userId=? AND type='job_agreement' AND "read"=0`, req.userId);
      return res.json({ success: true });
    }
    await x(`UPDATE Notification SET "read"=1 WHERE userId=? AND type='job_application_status' AND "read"=0`, req.userId);
    res.json({ success: true });
  } catch (error) {
    console.error('JobLog notifications read error:', error.message);
    res.status(500).json({ error: 'Could not update notifications.' });
  }
});

router.get('/jobs', joblogAuth, async (req, res) => {
  try {
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 100;
    const offset = (page - 1) * limit;
    const search = String(req.query.q || '').trim();
    const searchLocation = String(req.query.location || '').trim();
    const searchJobType = String(req.query.jobType || '').trim();

    const whereConditions = ["j.status='OPEN'"];
    const whereParams = [];

    if (search) {
      whereConditions.push(`(j.title LIKE ? OR j.company LIKE ? OR j.description LIKE ?)`);
      const like = `%${search}%`;
      whereParams.push(like, like, like);
    }
    if (searchLocation) {
      whereConditions.push(`j.location LIKE ?`);
      whereParams.push(`%${searchLocation}%`);
    }
    if (searchJobType) {
      whereConditions.push(`j.jobType LIKE ?`);
      whereParams.push(`%${searchJobType}%`);
    }

    const whereClause = whereConditions.join(' AND ');
    const query = `
      SELECT j.id, j.employerId as employer_id,
             COALESCE(u.businessName, u.name, 'Employer') as employer_name,
             u.avatar as employer_avatar, u.location as employer_location,
             u.latitude as employer_latitude, u.longitude as employer_longitude,
             COALESCE(j.requiredDegree, '') as required_degree,
             j.title, j.company, j.description, j.location,
             COALESCE(j.salary, '') as salary, j.jobType as job_type,
             LOWER(j.status) as status, j.createdAt as created_at
      FROM Job j LEFT JOIN User u ON u.id=j.employerId
      WHERE ${whereClause}
      ORDER BY j.createdAt DESC LIMIT ${limit} OFFSET ${offset}
    `;
    const jobs = await q(query, ...whereParams);
    const jobsCount = await q(
      `SELECT COUNT(*) as cnt FROM Job j LEFT JOIN User u ON u.id=j.employerId WHERE ${whereClause}`, ...whereParams
    );
    const total = jobsCount[0].cnt;
    res.json({ jobs, total, page, limit });
  } catch (error) {
    console.error('JobLog jobs error:', error.message);
    res.status(500).json({ error: 'Could not load jobs.' });
  }
});

router.post('/jobs', joblogAuth, requireEmployer, async (req, res) => {
  try {
    const title = String(req.body?.title || '').trim();
    const company = String(req.body?.company || '').trim();
    const description = String(req.body?.description || '').trim();
    const location = String(req.body?.location || '').trim();
    const salary = String(req.body?.salary || '').trim();
    const jobType = String(req.body?.job_type || req.body?.jobType || 'Full-time').trim();
    const requiredDegree = String(req.body?.required_degree || '').trim().slice(0, 160) || null;
    if (!title || !company || !description || !location) {
      return res.status(400).json({ error: 'Please complete all required job fields.' });
    }

    // ----- read the global approval flag (stored in SystemSetting) -----
    const setting = await prisma.systemSetting.findFirst({ where: { key: 'job_approval_required' } });
    const needApproval = setting && setting.value === 'true';
    const initialStatus = needApproval ? 'PENDING' : 'OPEN';

    const id = randomUUID();
    const now = new Date().toISOString();
     await x(
      `INSERT INTO Job (id,employerId,title,company,description,location,salary,jobType,requiredDegree,status,createdAt,updatedAt)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, req.userId, title, company, description, location, salary || null, jobType, requiredDegree, now, now, initialStatus
    );
    res.status(201).json({ message: 'Job published successfully.', jobId: id });
  } catch (error) {
    console.error('JobLog create job error:', error.message);
    res.status(500).json({ error: 'Could not publish job.' });
  }
});

router.delete('/jobs/:id', joblogAuth, requireEmployer, async (req, res) => {
  try {
    const rows = await q('SELECT id, employerId FROM Job WHERE id=? LIMIT 1', req.params.id);
    const job = rows[0];
    if (!job) return res.status(404).json({ error: 'Job not found.' });
    if (job.employerId !== req.userId && req.userRole !== 'ADMIN') {
      return res.status(403).json({ error: 'Not your job.' });
    }
    await x('UPDATE Job SET status=\'CLOSED\', updatedAt=? WHERE id=?', new Date().toISOString(), job.id);
    res.json({ message: 'Job closed successfully.' });
  } catch (error) {
    console.error('JobLog close job error:', error.message);
    res.status(500).json({ error: 'Could not close job.' });
  }
});

router.patch('/admin/jobs/:id/approve', joblogAuth, async (req, res) => {
  try {
    if (req.userRole !== 'ADMIN') {
      return res.status(403).json({ error: 'Admin only.' });
    }
    const jobId = req.params.id;
    const rows = await q('SELECT status FROM Job WHERE id=? LIMIT 1', jobId);
    if (!rows[0]) return res.status(404).json({ error: 'Job not found.' });
    const newStatus = rows[0].status === 'PENDING' ? 'OPEN' : 'PENDING';
    await x('UPDATE Job SET status=?, updatedAt=? WHERE id=?', newStatus, new Date().toISOString(), jobId);
    res.json({ message: `Job ${newStatus.toLowerCase()}d.`, jobId, status: newStatus });
  } catch (error) {
    console.error('Job approval error:', error.message);
    res.status(500).json({ error: 'Could not update job status.' });
  }
});

router.get('/jobs/:id/profile', joblogAuth, async (req, res) => {
  try {
    const rows = await q(
      `SELECT j.id as job_id, j.title, j.company, j.requiredDegree as required_degree,
              u.id, u.name, u.email, u.phone, u.role, u.businessType, u.avatar,
              u.location, u.latitude, u.longitude, u.age, u.degree, u.jobSkill, u.businessName
       FROM Job j JOIN User u ON u.id=j.employerId WHERE j.id=? LIMIT 1`,
      req.params.id
    );
    const row = rows[0];
    if (!row) return res.status(404).json({ error: 'Job not found.' });
    res.json({
      jobId: row.job_id,
      jobTitle: row.title,
      jobCompany: row.company,
      requiredDegree: row.required_degree || null,
      viewerRole: 'seeker',
      profile: { ...publicUser(row), businessName: row.businessName || null }
    });
  } catch (error) {
    console.error('JobLog employer profile error:', error.message);
    res.status(500).json({ error: 'Could not load this employer profile.' });
  }
});

router.post('/jobs/:id/apply', joblogAuth, requireSeeker, async (req, res) => {
  try {
    const rows = await q('SELECT id, employerId, title, company, status FROM Job WHERE id=? LIMIT 1', req.params.id);
    const job = rows[0];
    if (!job || job.status !== 'OPEN') return res.status(404).json({ error: 'Job unavailable.' });

    const existing = await q(
      'SELECT id FROM JobApplication WHERE jobId=? AND seekerId=? LIMIT 1', job.id, req.userId
    );
    if (existing[0]) return res.status(409).json({ error: 'You have already applied for this job.' });

    const id = randomUUID();
    const now = new Date().toISOString();
    await x(
      `INSERT INTO JobApplication (id,jobId,seekerId,coverLetter,status,employerNotified,createdAt,updatedAt)
       VALUES (?,?,?,?,'PENDING',0,?,?)`,
      id, job.id, req.userId, String(req.body?.cover_letter || '').trim() || null, now, now
    );
    await x(
      `INSERT INTO Notification (id,userId,title,message,type,link,"read",createdAt)
       VALUES (?,?,?,?,?,?,0,?)`,
      randomUUID(), job.employerId, 'New JobLog agreement',
      `${req.jobUser?.name || 'An employee'} agreed to your job: ${job.title}`,
      'job_agreement', '/joblog?section=notifications', now
    );
    res.status(201).json({ message: 'You agreed to this job.', applicationId: id });
  } catch (error) {
    console.error('JobLog apply error:', error.message);
    res.status(500).json({ error: 'Could not submit application.' });
  }
});

router.get('/applications', joblogAuth, async (req, res) => {
  try {
    if (req.userRole === 'CLIENT') {
      const applications = await q(
        `SELECT a.id, a.jobId as job_id, j.title, j.company, j.employerId as employer_id,
                LOWER(a.status) as status, a.createdAt as created_at,
                u.avatar as employer_avatar, u.location as employer_location
         FROM JobApplication a JOIN Job j ON j.id=a.jobId JOIN User u ON u.id=j.employerId
         WHERE a.seekerId=? ORDER BY a.createdAt DESC`,
        req.userId
      );
      return res.json(applications);
    }

    const workType = normalizeWorkType(req.query?.workType);
    const filterSql = workType ? ' AND u.workType=?' : '';
    const params = workType ? [workType] : [];
    const applications = req.userRole === 'ADMIN'
      ? await q(
           `SELECT a.id, a.jobId as job_id, a.coverLetter as cover_letter,
                   j.title, j.company, LOWER(a.status) as status, a.createdAt as created_at,
                   u.name as applicant_name, u.email as applicant_email, u.phone as applicant_phone,
                    u.avatar as applicant_avatar, u.username as applicant_username, u.location as applicant_location,
                    u.latitude as applicant_latitude, u.longitude as applicant_longitude,
                    u.age as applicant_age, u.degree as applicant_degree, u.jobSkill as applicant_job_skill, u.workType as applicant_work_type
            FROM JobApplication a JOIN Job j ON j.id=a.jobId JOIN User u ON u.id=a.seekerId
            WHERE 1=1${filterSql} ORDER BY a.createdAt DESC`, ...params
        )
      : await q(
           `SELECT a.id, a.jobId as job_id, a.coverLetter as cover_letter,
                   j.title, j.company, LOWER(a.status) as status, a.createdAt as created_at,
                   u.name as applicant_name, u.email as applicant_email, u.phone as applicant_phone,
                    u.avatar as applicant_avatar, u.username as applicant_username, u.location as applicant_location,
                    u.latitude as applicant_latitude, u.longitude as applicant_longitude,
                    u.age as applicant_age, u.degree as applicant_degree, u.jobSkill as applicant_job_skill, u.workType as applicant_work_type
            FROM JobApplication a JOIN Job j ON j.id=a.jobId JOIN User u ON u.id=a.seekerId
            WHERE j.employerId=?${filterSql} ORDER BY a.createdAt DESC`,
          req.userId, ...params
        );
    res.json(applications);
  } catch (error) {
    console.error('JobLog applications error:', error.message);
    res.status(500).json({ error: 'Could not load applications.' });
  }
});

async function notifyApplicationStatus(applicationId, status, previousStatus) {
  const rows = await q(
    `SELECT a.seekerId, j.title, j.company
     FROM JobApplication a JOIN Job j ON j.id=a.jobId WHERE a.id=? LIMIT 1`,
    applicationId
  );
  const application = rows[0];
  if (!application) return;
  if (String(previousStatus || '').toUpperCase() === status) return;

  const action = status === 'ACCEPTED' ? 'confirmed' : status === 'REJECTED' ? 'declined' : 'is reviewing';
  const title = status === 'ACCEPTED' ? 'Job application confirmed'
    : status === 'REJECTED' ? 'Job application declined' : 'Job application update';
  const message = `The publisher ${action} your application for ${application.title} at ${application.company}.`;
  await x(
    'INSERT INTO Notification (id,userId,title,message,type,link,"read",createdAt) VALUES (?,?,?,?,?,?,0,?)',
    randomUUID(), application.seekerId, title, message, 'job_application_status', '/joblog?section=dashboard', new Date().toISOString()
  );
}

router.patch('/applications/:id', joblogAuth, requireEmployer, async (req, res) => {
  try {
    const raw = String(req.body?.status || req.body?.action || '').trim().toUpperCase();
    const status = raw === 'CONFIRM' || raw === 'CONFIRMED' ? 'ACCEPTED'
      : raw === 'DECLINE' || raw === 'DECLINED' ? 'REJECTED'
        : raw;
    if (!['REVIEWING', 'ACCEPTED', 'REJECTED'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status.' });
    }
    const rows = await q(
      'SELECT a.id, a.seekerId, a.status as previousStatus, j.employerId, j.title, j.company FROM JobApplication a JOIN Job j ON j.id=a.jobId WHERE a.id=? LIMIT 1',
      req.params.id
    );
    const application = rows[0];
    if (!application) return res.status(404).json({ error: 'Application not found.' });
    if (application.employerId !== req.userId && req.userRole !== 'ADMIN') {
      return res.status(403).json({ error: 'Not authorized.' });
    }
    await x('UPDATE JobApplication SET status=?, updatedAt=? WHERE id=?', status, new Date().toISOString(), application.id);
    await notifyApplicationStatus(application.id, status, application.previousStatus);
    res.json({ message: 'Application status updated.' });
  } catch (error) {
    console.error('JobLog update application error:', error.message);
    res.status(500).json({ error: 'Could not update application.' });
  }
});

router.get('/messages/:applicationId', joblogAuth, async (req, res) => {
  try {
    const application = await getApplicationForChat(req, res, req.params.applicationId);
    if (!application) return;
    const messages = await q(
      `SELECT m.id, m.senderId as sender_id, u.name as sender_name, u.avatar as sender_avatar, m.message, m.createdAt as created_at
       FROM JobMessage m JOIN User u ON u.id=m.senderId
       WHERE m.applicationId=? ORDER BY m.createdAt ASC`,
      application.id
    );
    res.json(messages);
  } catch (error) {
    console.error('JobLog messages error:', error.message);
    res.status(500).json({ error: 'Could not load messages.' });
  }
});

router.post('/messages', joblogAuth, async (req, res) => {
  try {
    const application = await getApplicationForChat(req, res, String(req.body?.application_id || ''));
    if (!application) return;
    const message = String(req.body?.message || '').trim();
    if (!message || message.length > 5000) {
      return res.status(400).json({ error: 'Enter a message of up to 5000 characters.' });
    }
    const receiverId = application.seekerId === req.userId ? application.employerId : application.seekerId;
    const id = randomUUID();
    await x(
      'INSERT INTO JobMessage (id,applicationId,senderId,receiverId,message,createdAt) VALUES (?,?,?,?,?,?)',
      id, application.id, req.userId, receiverId, message, new Date().toISOString()
    );
    res.status(201).json({ message: 'Message sent.', messageId: id });
  } catch (error) {
    console.error('JobLog send message error:', error.message);
    res.status(500).json({ error: 'Could not send message.' });
  }
});

router.get('/directory/employees', joblogAuth, requireEmployer, async (req, res) => {
  try {
    const rows = await q(
      `SELECT id,name,email,phone,role,businessType,avatar,location,latitude,longitude,
              age,degree,jobSkill,username,workType,status,emailConfirmed
       FROM User
       WHERE businessType='JOBLOG_SEEKER' AND isActive=1 AND deletedAt IS NULL
       ORDER BY createdAt DESC LIMIT 200`
    );
    res.json(rows.map(row => ({
      ...publicUser(row),
      status: row.status,
      emailConfirmed: Boolean(row.emailConfirmed)
    })));
  } catch (error) {
    console.error('JobLog employee directory error:', error.message);
    res.status(500).json({ error: 'Could not load employees.' });
  }
});

router.get('/directory/publishers', joblogAuth, requireSeeker, async (req, res) => {
  try {
    const rows = await q(
      `SELECT u.id,u.name,u.email,u.phone,u.role,u.businessType,u.businessName,u.avatar,
              u.location,u.latitude,u.longitude,u.createdAt,
              COUNT(j.id) as openJobs
       FROM User u LEFT JOIN Job j ON j.employerId=u.id AND j.status='OPEN'
        WHERE u.role='SELLER' AND u.isActive=1 AND u.deletedAt IS NULL
          AND (u.businessType IS NULL OR u.businessType <> 'JOBLOG_PUBLISHER' OR u.emailConfirmed=1)

       GROUP BY u.id,u.name,u.email,u.phone,u.role,u.businessType,u.businessName,u.avatar,u.location,u.latitude,u.longitude,u.createdAt
       ORDER BY openJobs DESC, u.createdAt DESC LIMIT 200`
    );
    res.json(rows.map(row => ({
      ...publicUser(row),
      businessName: row.businessName || null,
      openJobs: Number(row.openJobs) || 0
    })));
  } catch (error) {
    console.error('JobLog publisher directory error:', error.message);
    res.status(500).json({ error: 'Could not load publishers.' });
  }
});

module.exports = router;
