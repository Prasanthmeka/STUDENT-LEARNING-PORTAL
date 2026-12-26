const axios = require('axios');
const nodemailer = require('nodemailer');

const BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email';

const escapeHtml = (value) =>
  String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const parseFromAddress = (rawFrom) => {
  const fallbackEmail = process.env.SMTP_USER || 'noreply@learnoqube.com';
  const raw = String(rawFrom || '').trim();
  const match = raw.match(/^(?:"?([^"]*)"?\s*)?<([^>]+)>$/);
  if (match) {
    return {
      name: (match[1] || 'LearnoQube Portal').trim(),
      email: match[2].trim(),
    };
  }
  if (raw.includes('@')) {
    return {
      name: 'LearnoQube Portal',
      email: raw,
    };
  }
  return {
    name: 'LearnoQube Portal',
    email: fallbackEmail,
  };
};

const createTransporter = async () => {
  const isSmtpConfigured = Boolean(
    process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS
  );

  if (isSmtpConfigured) {
    console.log('✉️ Configuring production SMTP transporter...');
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT || '587', 10),
      secure: process.env.SMTP_SECURE === 'true',
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });
    return { transporter, isSmtpConfigured };
  }

  console.log('✉️ No production email provider configured. Initializing ethereal.email test server fallback...');
  const testAccount = await nodemailer.createTestAccount();
  const transporter = nodemailer.createTransport({
    host: 'smtp.ethereal.email',
    port: 587,
    secure: false,
    auth: {
      user: testAccount.user,
      pass: testAccount.pass,
    },
  });
  return { transporter, isSmtpConfigured };
};

/**
 * Dispatches an email using:
 * 1) Brevo HTTP API over HTTPS (port 443) when BREVO_API_KEY is set (works on Render Free Tier)
 * 2) SMTP via Nodemailer when SMTP_HOST, SMTP_USER, and SMTP_PASS are set
 * 3) Ethereal test server fallback in local development
 */
const sendEmailMessage = async ({ to, subject, text, html, label = 'Email', devOtp }) => {
  const rawFrom = process.env.EMAIL_FROM || '"LearnoQube Portal" <noreply@learnoqube.com>';

  if (process.env.BREVO_API_KEY) {
    const sender = parseFromAddress(rawFrom);
    const payload = {
      sender,
      to: [{ email: to }],
      subject,
      htmlContent: html,
      ...(text ? { textContent: text } : {}),
    };

    try {
      const response = await axios.post(BREVO_API_URL, payload, {
        headers: {
          'api-key': process.env.BREVO_API_KEY.trim(),
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        timeout: 15000,
      });
      const messageId = response.data?.messageId || 'accepted';
      console.log(`✉️ ${label} dispatched via Brevo HTTP API: id=${messageId} to=${to}`);
      return { info: response.data, isTestMode: false, provider: 'brevo' };
    } catch (apiErr) {
      const status = apiErr.response?.status;
      const details = apiErr.response?.data?.message || apiErr.message;
      throw new Error(`Brevo API error${status ? ` (${status})` : ''}: ${details}`);
    }
  }

  const { transporter, isSmtpConfigured } = await createTransporter();
  const mailOptions = {
    from: rawFrom,
    to,
    subject,
    ...(text ? { text } : {}),
    html,
  };

  const info = await transporter.sendMail(mailOptions);
  console.log(
    `✉️ ${label} dispatched via ${isSmtpConfigured ? 'SMTP' : 'Ethereal'}: id=${info.messageId} accepted=${JSON.stringify(info.accepted)} rejected=${JSON.stringify(info.rejected)} response=${info.response}`
  );

  if (Array.isArray(info.rejected) && info.rejected.length > 0 && (!info.accepted || info.accepted.length === 0)) {
    throw new Error(`SMTP server rejected recipient: ${to}`);
  }

  if (!isSmtpConfigured) {
    const previewUrl = nodemailer.getTestMessageUrl(info);
    console.log('------------------------------------------------------------');
    console.log('✉️ LOCAL DEVELOPMENT TESTING DETECTED (Simulated Ethereal)');
    if (devOtp) {
      console.log(`✉️ Verification OTP for ${to}: ${devOtp}`);
    }
    console.log(`✉️ Preview email in browser:\n${previewUrl}`);
    console.log('------------------------------------------------------------');
  }

  return { info, isTestMode: !isSmtpConfigured, provider: isSmtpConfigured ? 'smtp' : 'ethereal' };
};

/**
 * Sends a 6-digit email verification OTP to a prospective student.
 *
 * @param {string} toEmail - Student's normalized email address
 * @param {string} otp - 6-digit verification code
 * @param {string} fullName - Optional student's full name
 */
const sendOtpEmail = async (toEmail, otp, fullName = '') => {
  try {
    const safeName = escapeHtml(fullName.trim() || 'Student');
    const safeEmail = escapeHtml(toEmail);
    const safeOtp = escapeHtml(otp);

    const otpHtml = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Verify your email - LearnoQube</title>
    </head>
    <body style="margin:0;padding:0;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
      <div style="max-width:560px;margin:40px auto;background-color:#ffffff;border-radius:24px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 10px 30px rgba(0,0,0,0.04);">
        <div style="background:linear-gradient(135deg,#4f46e5 0%,#7c3aed 100%);padding:36px 32px;text-align:center;">
          <div style="font-size:26px;font-weight:800;color:#ffffff;letter-spacing:-0.5px;">LearnoQube</div>
          <span style="display:block;font-size:11px;font-weight:700;color:rgba(255,255,255,0.75);text-transform:uppercase;letter-spacing:2px;margin-top:6px;">Email Verification</span>
        </div>
        <div style="padding:40px 32px;color:#0f172a;">
          <h1 style="font-size:22px;font-weight:800;margin:0 0 12px 0;">Verify your email address</h1>
          <p style="font-size:15px;line-height:1.6;color:#475569;margin:0 0 24px 0;">
            Hi ${safeName}, use the 6-digit verification code below to complete your LearnoQube student registration:
          </p>
          <div style="background-color:#f1f5f9;border:1px dashed #6366f1;border-radius:16px;padding:24px;text-align:center;margin:0 0 24px 0;">
            <span style="font-size:36px;font-weight:800;letter-spacing:10px;color:#4f46e5;font-family:'Courier New',monospace;">${safeOtp}</span>
          </div>
          <p style="font-size:13px;line-height:1.6;color:#64748b;margin:0;">
            This code expires in <strong>10 minutes</strong>. Do not share it with anyone.<br>
            If you did not request this code, you can safely ignore this email.
          </p>
        </div>
        <div style="background-color:#f8fafc;padding:24px 32px;text-align:center;border-top:1px solid #f1f5f9;">
          <p style="font-size:12px;color:#94a3b8;margin:0;">
            Sent to <span style="color:#64748b;font-weight:600;">${safeEmail}</span> for LearnoQube account verification.
          </p>
        </div>
      </div>
    </body>
    </html>
    `;

    return await sendEmailMessage({
      to: toEmail,
      subject: `${safeOtp} is your LearnoQube verification code`,
      text: `Hi ${fullName.trim() || 'Student'},\n\nYour LearnoQube 6-digit verification code is: ${otp}\n\nThis code expires in 10 minutes. Do not share it with anyone.\nIf you did not request this code, you can safely ignore this email.`,
      html: otpHtml,
      label: 'OTP verification email',
      devOtp: otp,
    });
  } catch (err) {
    console.error('❌ Failed to dispatch OTP verification email:', err);
    throw err;
  }
};

/**
 * Sends a premium styled welcome email to newly registered students.
 * 
 * @param {string} toEmail - Student's email address
 * @param {string} fullName - Student's full name
 */
const sendWelcomeEmail = async (toEmail, fullName) => {
  try {
    const safeName = escapeHtml(fullName);
    const safeEmail = escapeHtml(toEmail);
    const loginUrl = `${(process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '')}/login`;

    const welcomeHtml = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Welcome to LearnoQube!</title>
      <style>
        @import url('https://fonts.googleapis.com/css2?family=Outfit:wght@400;600;800&family=Plus+Jakarta+Sans:wght@400;500;700&display=swap');
        
        body {
          margin: 0;
          padding: 0;
          background-color: #f8fafc;
          font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          -webkit-font-smoothing: antialiased;
        }
        
        .email-container {
          max-width: 600px;
          margin: 40px auto;
          background-color: #ffffff;
          border-radius: 24px;
          overflow: hidden;
          box-shadow: 0 10px 30px rgba(0, 0, 0, 0.04);
          border: 1px solid #f1f5f9;
        }
        
        .header {
          background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%);
          padding: 48px 40px;
          text-align: center;
          position: relative;
        }
        
        .logo-text {
          font-family: 'Outfit', sans-serif;
          font-size: 28px;
          font-weight: 800;
          color: #ffffff;
          letter-spacing: -0.5px;
          margin: 0;
        }
        
        .logo-sub {
          font-size: 11px;
          font-weight: 700;
          color: rgba(255, 255, 255, 0.7);
          text-transform: uppercase;
          letter-spacing: 2px;
          margin-top: 6px;
          display: block;
        }
        
        .body-content {
          padding: 48px 40px;
        }
        
        h1 {
          font-family: 'Outfit', sans-serif;
          font-size: 24px;
          font-weight: 800;
          color: #0f172a;
          letter-spacing: -0.5px;
          margin-top: 0;
          margin-bottom: 16px;
        }
        
        p {
          font-size: 15px;
          line-height: 1.6;
          color: #475569;
          margin-top: 0;
          margin-bottom: 24px;
        }
        
        .highlight-text {
          font-weight: 700;
          color: #4f46e5;
        }
        
        .features-grid {
          background-color: #f8fafc;
          border-radius: 20px;
          padding: 24px;
          margin-bottom: 32px;
          border: 1px solid #f1f5f9;
        }
        
        .feature-item {
          margin-bottom: 16px;
          display: flex;
          align-items: flex-start;
        }
        
        .feature-item:last-child {
          margin-bottom: 0;
        }
        
        .feature-icon {
          font-size: 20px;
          margin-right: 12px;
          line-height: 1;
        }
        
        .feature-title {
          font-weight: 700;
          font-size: 14px;
          color: #0f172a;
          margin: 0 0 4px 0;
        }
        
        .feature-desc {
          font-size: 13px;
          color: #64748b;
          margin: 0;
        }
        
        .btn-container {
          text-align: center;
          margin-bottom: 32px;
        }
        
        .btn-primary {
          display: inline-block;
          background: linear-gradient(135deg, #4f46e5 0%, #6366f1 100%);
          color: #ffffff !important;
          font-weight: 700;
          font-size: 14px;
          text-decoration: none;
          padding: 16px 36px;
          border-radius: 16px;
          box-shadow: 0 10px 20px rgba(79, 70, 229, 0.15);
          transition: transform 0.2s ease;
        }
        
        .footer {
          background-color: #f8fafc;
          padding: 32px 40px;
          text-align: center;
          border-top: 1px solid #f1f5f9;
        }
        
        .footer-logo {
          font-family: 'Outfit', sans-serif;
          font-size: 16px;
          font-weight: 800;
          color: #64748b;
        }
        
        .footer-text {
          font-size: 12px;
          color: #94a3b8;
          line-height: 1.5;
          margin-top: 8px;
          margin-bottom: 0;
        }
        
        .support-link {
          color: #4f46e5;
          text-decoration: none;
          font-weight: 600;
        }
      </style>
    </head>
    <body>
      <div class="email-container">
        <!-- HEADER -->
        <div class="header">
          <div class="logo-text">LearnoQube</div>
          <span class="logo-sub">Student Learning Portal</span>
        </div>
        
        <!-- BODY CONTENT -->
        <div class="body-content">
          <h1>Welcome aboard, ${safeName}! 🚀</h1>
          <p>
            We are thrilled to welcome you to the <span class="highlight-text">LearnoQube student community</span>! Your account has been registered successfully.
          </p>
          <p>
            LearnoQube is built to optimize your conceptual knowledge and master standard curriculum frameworks. Here is a quick look at what is waiting inside your personalized workspace:
          </p>
          
          <!-- FEATURES LIST -->
          <div class="features-grid">
            <div class="feature-item">
              <span class="feature-icon">📚</span>
              <div>
                <h4 class="feature-title">Dynamic Courses Grid</h4>
                <p class="feature-desc">Interactive curriculum progress tracking custom-tailored to your subjects.</p>
              </div>
            </div>
            <div class="feature-item">
              <span class="feature-icon">🎥</span>
              <div>
                <h4 class="feature-title">Lessons & Live Classrooms</h4>
                <p class="feature-desc">Stream recorded tutor class sessions or join active live-stream rooms.</p>
              </div>
            </div>
            <div class="feature-item">
              <span class="feature-icon">📝</span>
              <div>
                <h4 class="feature-title">Auto-Graded Test Portal</h4>
                <p class="feature-desc">Complete diagnostic mock quizzes, obtain prompt percentage metrics, and review explanations.</p>
              </div>
            </div>
          </div>
          
          <p>
            <strong>First Step:</strong> When you log in, navigate to the <span class="highlight-text">Subscription Page</span> to select your active subjects. This will immediately customize and populate your courses grid, lessons, and reference study notebooks!
          </p>
          
          <!-- CALL TO ACTION -->
          <div class="btn-container">
            <a href="${loginUrl}" class="btn-primary" target="_blank">Access Student Workspace</a>
          </div>
          
          <p style="margin-bottom: 0; font-size: 14px; color: #64748b;">
            Happy learning,<br>
            <strong>The LearnoQube EdTech Team</strong>
          </p>
        </div>
        
        <!-- FOOTER -->
        <div class="footer">
          <div class="footer-logo">LearnoQube Edumaster Pro</div>
          <p class="footer-text">
            This welcome confirmation was sent to <span style="color:#64748b; font-weight:600;">${safeEmail}</span>.<br>
            If you need assistance, contact our technical desk at <a href="mailto:support@learnoqube.com" class="support-link">support@learnoqube.com</a>.
          </p>
        </div>
      </div>
    </body>
    </html>
    `;

    const { info } = await sendEmailMessage({
      to: toEmail,
      subject: 'Welcome to LearnoQube! 🚀 Student Portal Activation',
      text: `Welcome aboard, ${fullName}! Your LearnoQube student account has been registered successfully. Log in here: ${loginUrl}`,
      html: welcomeHtml,
      label: 'Student welcome email',
    });
    return info;
  } catch (err) {
    console.error('❌ Failed to dispatch student welcome email:', err);
    throw err;
  }
};

module.exports = { sendOtpEmail, sendWelcomeEmail };
