const dns = require('dns').promises;
const {
  MAX_OTP_ATTEMPTS,
  normalizeEmail,
  isValidEmailFormat,
  escapeIlike,
  hasValidMailDomain,
  generateOtp,
  createVerificationToken,
  verifyOtpToken,
  markVerificationTokenUsed
} = require('../utils/emailVerification');

describe('emailVerification utility', () => {
  const ORIGINAL_SECRET = process.env.JWT_SECRET;

  beforeAll(() => {
    process.env.JWT_SECRET = 'test-secret-for-otp-unit-tests';
  });

  afterAll(() => {
    process.env.JWT_SECRET = ORIGINAL_SECRET;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('normalizeEmail trims and lowercases email', () => {
    expect(normalizeEmail('  Student.One@Gmail.COM  ')).toBe('student.one@gmail.com');
    expect(normalizeEmail(null)).toBe('');
  });

  test('isValidEmailFormat accepts valid emails and rejects malformed ones', () => {
    expect(isValidEmailFormat('student@gmail.com')).toBe(true);
    expect(isValidEmailFormat('  first.last+tag@school.edu.in  ')).toBe(true);
    expect(isValidEmailFormat('not-an-email')).toBe(false);
    expect(isValidEmailFormat('student@domain')).toBe(false);
    expect(isValidEmailFormat('student..name@gmail.com')).toBe(false);
    expect(isValidEmailFormat('.student@gmail.com')).toBe(false);
    expect(isValidEmailFormat('student@.gmail.com')).toBe(false);
    expect(isValidEmailFormat('student@gmail.c')).toBe(false);
  });

  test('escapeIlike escapes SQL pattern characters', () => {
    expect(escapeIlike('a_b%c\\d@example.com')).toBe('a\\_b\\%c\\\\d@example.com');
  });

  test('hasValidMailDomain validates MX records and handles DNS errors cleanly', async () => {
    jest.spyOn(dns, 'resolveMx').mockResolvedValueOnce([{ exchange: 'mx.gmail.com', priority: 5 }]);
    await expect(hasValidMailDomain('student@gmail.com')).resolves.toEqual({ valid: true });

    const notFound = new Error('not found');
    notFound.code = 'ENOTFOUND';
    jest.spyOn(dns, 'resolveMx').mockRejectedValueOnce(notFound);
    const badRes = await hasValidMailDomain('student@doesnotexist.invalid');
    expect(badRes.valid).toBe(false);

    const timeout = new Error('timeout');
    timeout.code = 'EAI_AGAIN';
    jest.spyOn(dns, 'resolveMx').mockRejectedValueOnce(timeout);
    await expect(hasValidMailDomain('student@gmail.com')).resolves.toEqual({ valid: true, skipped: true });
  });

  test('generateOtp returns a 6-digit string', () => {
    for (let i = 0; i < 20; i += 1) {
      expect(generateOtp()).toMatch(/^\d{6}$/);
    }
  });

  test('verifyOtpToken succeeds for matching email and otp and rejects reuse', () => {
    const email = 'student@example.com';
    const otp = '482913';
    const { verificationToken } = createVerificationToken(email, otp);

    const okResult = verifyOtpToken({
      verificationToken,
      email: 'STUDENT@EXAMPLE.COM',
      otp
    });
    expect(okResult.ok).toBe(true);

    markVerificationTokenUsed(okResult.jti, okResult.expiresAt);

    const reuseResult = verifyOtpToken({
      verificationToken,
      email,
      otp
    });
    expect(reuseResult.ok).toBe(false);
    expect(reuseResult.status).toBe(400);
  });

  test('verifyOtpToken rejects mismatched email and malformed OTP', () => {
    const { verificationToken } = createVerificationToken('one@example.com', '123456');

    expect(
      verifyOtpToken({ verificationToken, email: 'two@example.com', otp: '123456' }).ok
    ).toBe(false);

    expect(
      verifyOtpToken({ verificationToken, email: 'one@example.com', otp: '12ab' }).ok
    ).toBe(false);
  });

  test('verifyOtpToken enforces maximum failed attempts', () => {
    const email = 'lockout@example.com';
    const { verificationToken } = createVerificationToken(email, '654321');

    for (let i = 1; i < MAX_OTP_ATTEMPTS; i += 1) {
      const res = verifyOtpToken({ verificationToken, email, otp: '000000' });
      expect(res.ok).toBe(false);
      expect(res.status).toBe(400);
      expect(res.attemptsRemaining).toBe(MAX_OTP_ATTEMPTS - i);
    }

    const finalFail = verifyOtpToken({ verificationToken, email, otp: '000000' });
    expect(finalFail.ok).toBe(false);
    expect(finalFail.status).toBe(429);
    expect(finalFail.attemptsRemaining).toBe(0);

    // Even the correct OTP is blocked after lockout
    const afterLockout = verifyOtpToken({ verificationToken, email, otp: '654321' });
    expect(afterLockout.ok).toBe(false);
    expect(afterLockout.status).toBe(429);
  });
});
