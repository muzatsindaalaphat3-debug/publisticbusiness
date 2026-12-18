// ============================================
// MAILER - Ubutumwa bw'imeri (nodemailer)
// Sends password-reset emails to users.
// ============================================
const nodemailer = require('nodemailer');

let transporter = null;

// Never let an unreachable SMTP server hold an HTTP request open. These are
// deliberately short because email delivery is best-effort (callers respond
// immediately and send in the background).
const MAIL_TIMEOUT = Number(process.env.EMAIL_TIMEOUT || 8000);

function smtpConfigured() {
  return Boolean(process.env.EMAIL_HOST && process.env.EMAIL_USER && process.env.EMAIL_PASS);
}

function getTransporter() {
  if (transporter) return transporter;
  transporter = nodemailer.createTransport({
    host: process.env.EMAIL_HOST,
    port: Number(process.env.EMAIL_PORT || 587),
    secure: Number(process.env.EMAIL_PORT || 587) === 465,
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS
    },
    connectionTimeout: MAIL_TIMEOUT,
    greetingTimeout: MAIL_TIMEOUT,
    socketTimeout: MAIL_TIMEOUT * 2
  });
  return transporter;
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Email send timed out')), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (err) => { clearTimeout(timer); reject(err); }
    );
  });
}

async function deliver(mail) {
  if (!smtpConfigured()) {
    const err = new Error('Email is not configured');
    err.code = 'EMAIL_NOT_CONFIGURED';
    throw err;
  }
  await withTimeout(getTransporter().sendMail(mail), MAIL_TIMEOUT);
}

// Send an email confirmation code. Returns { ok, error?, devCode? }.
// Like the reset flow, the code is also returned (devCode) outside
// production so it can be tested locally even if SMTP is unreachable.
async function sendConfirmationCodeEmail(user, code) {
  const greeting = (user.name || user.email || 'Mukundwa').split(' ')[0];
  const subject = 'Publistic Business - Confirm Your Email';
  const html = `
    <div style="font-family:Inter,system-ui,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:16px;">
      <h2 style="color:#111827;margin:0 0 8px;">Muraho ${greeting}!</h2>
      <p style="color:#374151;line-height:1.6;">Uguhatisha imeri yawe, andika iyi code hasi kuri Publistic Business:</p>
      <div style="text-align:center;margin:24px 0;background:#eef2ff;padding:18px;border-radius:12px;letter-spacing:10px;font-size:34px;font-weight:700;color:#4f46e5;">${code}</div>
      <p style="color:#6b7280;font-size:13px;">Iyi code ikoreshwa mu gihe cy'amasaha 24. Niba utemereye iyi imeri, irengagize.</p>
    </div>`;

  try {
    await deliver({
      from: process.env.EMAIL_FROM || '"Publistic Business" <noreply@publistic.rw>',
      to: user.email,
      subject,
      html
    });
    return { ok: true };
  } catch (err) {
    console.error('[Mailer] Failed to send confirmation email:', err.message);
    const devCode = process.env.NODE_ENV !== 'production' ? code : null;
    return { ok: false, error: err.message, devCode };
  }
}

// One email carries both ways to confirm an account: the 6-digit code and a
// single-use activation link. Both are time-limited and never sent by SMS.
function buildVerificationEmail(user, code, token) {
  const baseUrl = (process.env.BASE_URL || process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
  const verifyUrl = `${baseUrl}/api/auth/verify-email?token=${encodeURIComponent(token)}`;
  const greeting = (user.name || user.email || 'Mukundwa').split(' ')[0];
  return {
    subject: 'Publistic Business - Emeza imeri yawe',
    verifyUrl,
    html: `
    <div style="font-family:Inter,system-ui,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:16px;">
      <h2 style="color:#111827;margin:0 0 8px;">Muraho ${greeting}!</h2>
      <p style="color:#374151;line-height:1.6;">Kugira ngo ufungure konto yawe ya Publistic Business, koresha kode hano hasi cyangwa ukande kuri link yo kwemeza imeri.</p>
      <div style="text-align:center;margin:24px 0;background:#eef2ff;padding:18px;border-radius:12px;letter-spacing:10px;font-size:34px;font-weight:700;color:#4f46e5;">${code}</div>
      <p style="color:#6b7280;font-size:13px;">Iyi kode imara iminota 30 gusa.</p>
      <p style="text-align:center;margin:28px 0;">
        <a href="${verifyUrl}" style="background:#4f46e5;color:#ffffff;padding:12px 28px;border-radius:10px;text-decoration:none;font-weight:600;display:inline-block;">Emeza imeri yawe</a>
      </p>
      <p style="color:#6b7280;font-size:13px;">Iyi link ikoreshwa inshuro imwe gusa kandi irangira mu masaha 24. Niba utemereye iyi imeri, irengagize.</p>
      <p style="color:#94a3b8;font-size:11px;word-break:break-all;">${verifyUrl}</p>
    </div>`
  };
}

async function sendVerificationEmail(user, code, token) {
  const { subject, html, verifyUrl } = buildVerificationEmail(user, code, token);
  try {
    await deliver({
      from: process.env.EMAIL_FROM || '"Publistic Business" <noreply@publistic.rw>',
      to: user.email,
      subject,
      html
    });
    return { ok: true };
  } catch (err) {
    console.error('[Mailer] Failed to send verification email:', err.message);
    return {
      ok: false,
      error: err.message,
      devCode: process.env.NODE_ENV !== 'production' ? code : null,
      devLink: process.env.NODE_ENV !== 'production' ? verifyUrl : null
    };
  }
}

// Send a password reset email. Returns { ok, error?, devLink? }.
// In non-production environments the reset link is also returned (devLink)
// so the flow can be tested locally even if SMTP is unreachable.
async function sendPasswordResetEmail(user, resetToken) {
  const baseUrl = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
  const resetUrl = `${baseUrl}/reset-password?token=${resetToken}`;
  const greeting = (user.name || user.email || 'Mukundwa').split(' ')[0];

  const subject = 'Publistic Business - Gushyiraho ijambobanga rishya';
  const html = `
    <div style="font-family:Inter,system-ui,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:16px;">
      <h2 style="color:#111827;margin:0 0 8px;">Muraho ${greeting}!</h2>
      <p style="color:#374151;line-height:1.6;">Twabonye ko ushaka gushyiraho ijambobanga rishya. Kanda aha hano hasi ujye ku rupapuro rwo guhinduza ijambobanga.</p>
      <p style="text-align:center;margin:28px 0;">
        <a href="${resetUrl}" style="background:#4f46e5;color:#ffffff;padding:12px 28px;border-radius:10px;text-decoration:none;font-weight:600;display:inline-block;">Guhinduza ijambobanga</a>
      </p>
      <p style="color:#6b7280;font-size:13px;">Iyi link ishobora gukoreshwa mu gihe cy'isaha imwe (1h). Niba utigeze usaba guhinduza ijambobanga, ushobora kwita ku butumwa butandukanye.</p>
    </div>`;

  try {
    await deliver({
      from: process.env.EMAIL_FROM || '"Publistic Business" <noreply@publistic.rw>',
      to: user.email,
      subject,
      html
    });
    return { ok: true };
  } catch (err) {
    console.error('[Mailer] Failed to send reset email:', err.message);
    const devLink = process.env.NODE_ENV !== 'production' ? resetUrl : null;
    return { ok: false, error: err.message, devLink };
  }
}

// Send a one-click account activation link. The token is random (not derived
// from the password or phone) and expires with confirmationExpiry.
async function sendVerificationLinkEmail(user, token) {
  const baseUrl = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
  const verifyUrl = `${baseUrl}/api/auth/verify-email?token=${encodeURIComponent(token)}`;
  const greeting = (user.name || user.email || 'Mukundwa').split(' ')[0];

  const html = `
    <div style="font-family:Inter,system-ui,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:16px;">
      <h2 style="color:#111827;margin:0 0 8px;">Muraho ${greeting}!</h2>
      <p style="color:#374151;line-height:1.6;">Kanda kuri buto hano hasi kugira ngo wemeze imeri yawe kandi ufungure konto yawe ya Publistic Business.</p>
      <p style="text-align:center;margin:28px 0;">
        <a href="${verifyUrl}" style="background:#4f46e5;color:#ffffff;padding:12px 28px;border-radius:10px;text-decoration:none;font-weight:600;display:inline-block;">Emeza imeri yawe</a>
      </p>
      <p style="color:#6b7280;font-size:13px;">Iyi link ikoreshwa inshuro imwe gusa kandi irangira mu masaha 24. Niba utemereye iyi imeri, irengagize.</p>
      <p style="color:#94a3b8;font-size:11px;word-break:break-all;">${verifyUrl}</p>
    </div>`;

  try {
    await deliver({
      from: process.env.EMAIL_FROM || '"Publistic Business" <noreply@publistic.rw>',
      to: user.email,
      subject: 'Publistic Business - Emeza imeri yawe',
      html
    });
    return { ok: true };
  } catch (err) {
    console.error('[Mailer] Failed to send verification link:', err.message);
    return { ok: false, error: err.message, devLink: process.env.NODE_ENV !== 'production' ? verifyUrl : null };
  }
}

module.exports = {
  sendPasswordResetEmail,
  sendConfirmationCodeEmail,
  sendVerificationLinkEmail,
  sendVerificationEmail,
  buildVerificationEmail,
  emailConfigured: smtpConfigured
};