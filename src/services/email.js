// ============================================
// EMAIL SERVICE - Nodemailer
// Welcome, Confirmation, Notifications
// ============================================
const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
  host: process.env.EMAIL_HOST || 'smtp.gmail.com',
  port: parseInt(process.env.EMAIL_PORT || '587', 10),
  secure: parseInt(process.env.EMAIL_PORT || '587', 10) === 465,
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS
  }
});

async function sendConfirmationEmail(to, name, code) {
  const mailOptions = {
    from: process.env.EMAIL_FROM || `"Publistic Business" <${process.env.EMAIL_USER || 'noreply@publistic.rw'}>`,
    to,
    subject: 'Confirm Your Email - Publistic Business',
    html: `
      <div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden;">
        <div style="background:#1e40af;color:#ffffff;padding:24px;text-align:center;">
          <h2 style="margin:0;">Publistic Business</h2>
          <p style="color:#93c5fd;margin:4px 0 0;font-size:14px;">Email Confirmation</p>
        </div>
        <div style="padding:32px;">
          <h3 style="color:#111827;margin:0 0 8px;">Muraho ${name}!</h3>
          <p style="color:#4b5563;font-size:15px;line-height:1.6;">
            Your confirmation code is:
          </p>
          <div style="text-align:center;margin:28px 0;background:#eff6ff;padding:18px;border-radius:12px;letter-spacing:10px;font-size:34px;font-weight:700;color:#1d4ed8;">
            ${code}
          </div>
          <p style="color:#6b7280;font-size:14px;line-height:1.6;">
            This code expires in 24 hours. If you didn't create an account, ignore this email.
          </p>
        </div>
        <div style="background:#f8fafc;padding:16px;text-align:center;color:#94a3b8;font-size:12px;">
          &copy; 2026 Publistic Business. All rights reserved.
        </div>
      </div>
    `
  };
  await transporter.sendMail(mailOptions);
}

async function sendWelcomeEmail(to, name) {
  const mailOptions = {
    from: process.env.EMAIL_FROM || `"Publistic Business" <${process.env.EMAIL_USER || 'noreply@publistic.rw'}>`,
    to,
    subject: 'Welcome to Publistic Business!',
    html: `
      <div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden;">
        <div style="background:#1e40af;color:#ffffff;padding:24px;text-align:center;">
          <h2 style="margin:0;">Publistic Business</h2>
        </div>
        <div style="padding:32px;">
          <h3 style="color:#111827;margin:0 0 8px;">Muraho ${name}!</h3>
          <p style="color:#4b5563;font-size:15px;line-height:1.6;">
            Welcome to Publistic Business! Your account is ready. Start posting your products to social media and grow your business.
          </p>
          <p style="color:#4b5563;font-size:15px;">
            Top up your wallet to activate your subscription and begin publishing.
          </p>
          <a href="${process.env.BASE_URL || 'http://localhost:3000'}/dashboard" style="display:inline-block;background:#2563eb;color:white;padding:12px 32px;border-radius:12px;text-decoration:none;font-weight:bold;margin-top:16px;">Go to Dashboard</a>
        </div>
      </div>
    `
  };
  await transporter.sendMail(mailOptions);
}

module.exports = { sendConfirmationEmail, sendWelcomeEmail, transporter };
