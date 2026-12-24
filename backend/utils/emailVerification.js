const crypto = require('crypto');
const dns = require('dns').promises;
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');

const OTP_EXPIRY_SECONDS = 10 * 60; // 10 minutes
const MAX_OTP_ATTEMPTS = 5;
const DNS_TIMEOUT_MS = 4000;
const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

// Bounded in-memory tracker for failed attempts and consumed verification tokens.
// Key: jti, Value: { attempts: number, used: boolean, expiresAt: number }
const tokenState = new Map();

const pruneExpiredTokenState = (now = Date.now()) => {
  for (const [jti, state] of tokenState.entries()) {
    if (state.expiresAt <= now) {
      tokenState.delete(jti);
    }
  }
};

const getOtpSecret = () => {
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET is not configured');
  }
  return `otp:${process.env.JWT_SECRET}`;
};

const normalizeEmail = (email) => String(email || '').trim().toLowerCase();

const isValidEmailFormat = (email) => {
  const normalized = normalizeEmail(email);
  if (!normalized || normalized.length > 254) return false;
  if (normalized.includes('..')) return false;

  const parts = normalized.split('@');
  if (parts.length !== 2) return false;

  const [local, domain] = parts;
  if (!local || local.length > 64 || local.startsWith('.') || local.endsWith('.')) return false;

  const tld = domain.split('.').pop();
  if (!tld || tld.length < 2) return false;

  return EMAIL_REGEX.test(normalized);
};

const escapeIlike = (value) => String(value || '').replace(/[\\%_]/g, '\\$&');

const hasValidMailDomain = async (email) => {
  const normalized = normalizeEmail(email);
  const domain = normalized.split('@')[1];
  if (!domain) {
    return { valid: false, reason: 'Invalid email domain' };
  }

  let timer;
  try {
    const mxRecords = await Promise.race([
      dns.resolveMx(domain),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          const err = new Error('DNS lookup timed out');
          err.code = 'ETIMEOUT';
          reject(err);
        }, DNS_TIMEOUT_MS);
      })
    ]);

    if (Array.isArray(mxRecords) && mxRecords.length > 0) {
      return { valid: true };
    }
    return { valid: false, reason: `The email domain "${domain}" cannot receive emails` };
  } catch (err) {
    // Definitively non-existent or non-mail domains
    if (err && ['ENOTFOUND', 'ENODATA', 'NXDOMAIN'].includes(err.code)) {
      return {
        valid: false,
        reason: `The email domain "${domain}" does not appear to exist. Please check for typos.`
      };
    }
    // Transient DNS failures should not block legitimate registrations
    return { valid: true, skipped: true };
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const generateOtp = () => crypto.randomInt(100000, 1000000).toString();

const hashOtp = (email, otp, jti) => {
  return crypto
    .createHmac('sha256', getOtpSecret())
    .update(`${jti}:${normalizeEmail(email)}:${String(otp).trim()}`)
    .digest('hex');
};

const createVerificationToken = (email, otp) => {
  const normalized = normalizeEmail(email);
  const jti = uuidv4();
  const otpHash = hashOtp(normalized, otp, jti);

  const verificationToken = jwt.sign(
    {
      jti,
      email: normalized,
      otpHash,
      purpose: 'email_verification'
    },
    process.env.JWT_SECRET,
    { expiresIn: OTP_EXPIRY_SECONDS }
  );

  pruneExpiredTokenState();
  tokenState.set(jti, {
    attempts: 0,
    used: false,
    expiresAt: Date.now() + OTP_EXPIRY_SECONDS * 1000
  });

  return {
    verificationToken,
    jti,
    expiresInSeconds: OTP_EXPIRY_SECONDS
  };
};

const verifyOtpToken = ({ verificationToken, email, otp }) => {
  pruneExpiredTokenState();

  const normalizedEmail = normalizeEmail(email);
  const normalizedOtp = String(otp || '').trim();

  if (!verificationToken || !/^\d{6}$/.test(normalizedOtp)) {
    return {
      ok: false,
      status: 400,
      error: 'A valid 6-digit verification code is required'
    };
  }

  let decoded;
  try {
    decoded = jwt.verify(verificationToken, process.env.JWT_SECRET);
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return {
        ok: false,
        status: 400,
        error: 'Verification code has expired. Please request a new code.'
      };
    }
    return {
      ok: false,
      status: 400,
      error: 'Invalid verification session. Please request a new code.'
    };
  }

  if (decoded.purpose !== 'email_verification' || !decoded.jti || !decoded.otpHash) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid verification session. Please request a new code.'
    };
  }

  if (decoded.email !== normalizedEmail) {
    return {
      ok: false,
      status: 400,
      error: 'Email address does not match the verification code. Please request a new code.'
    };
  }

  const expiresAt = decoded.exp ? decoded.exp * 1000 : Date.now() + OTP_EXPIRY_SECONDS * 1000;
  const state = tokenState.get(decoded.jti) || { attempts: 0, used: false, expiresAt };

  if (state.used) {
    return {
      ok: false,
      status: 400,
      error: 'This verification code has already been used. Please request a new code.'
    };
  }

  if (state.attempts >= MAX_OTP_ATTEMPTS) {
    return {
      ok: false,
      status: 429,
      error: 'Too many invalid attempts. Please request a new verification code.'
    };
  }

  const expectedHashBuf = Buffer.from(decoded.otpHash, 'hex');
  const providedHashBuf = Buffer.from(hashOtp(normalizedEmail, normalizedOtp, decoded.jti), 'hex');

  const isMatch =
    expectedHashBuf.length === providedHashBuf.length &&
    crypto.timingSafeEqual(expectedHashBuf, providedHashBuf);

  if (!isMatch) {
    state.attempts += 1;
    tokenState.set(decoded.jti, state);
    const remaining = Math.max(0, MAX_OTP_ATTEMPTS - state.attempts);
    return {
      ok: false,
      status: remaining === 0 ? 429 : 400,
      error:
        remaining === 0
          ? 'Too many invalid attempts. Please request a new verification code.'
          : `Invalid verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
      attemptsRemaining: remaining
    };
  }

  return { ok: true, jti: decoded.jti, expiresAt };
};

const markVerificationTokenUsed = (jti, expiresAt = Date.now() + OTP_EXPIRY_SECONDS * 1000) => {
  if (!jti) return;
  const existing = tokenState.get(jti);
  tokenState.set(jti, {
    attempts: existing ? existing.attempts : 0,
    used: true,
    expiresAt: existing ? existing.expiresAt : expiresAt
  });
};

module.exports = {
  OTP_EXPIRY_SECONDS,
  MAX_OTP_ATTEMPTS,
  normalizeEmail,
  isValidEmailFormat,
  escapeIlike,
  hasValidMailDomain,
  generateOtp,
  hashOtp,
  createVerificationToken,
  verifyOtpToken,
  markVerificationTokenUsed
};
