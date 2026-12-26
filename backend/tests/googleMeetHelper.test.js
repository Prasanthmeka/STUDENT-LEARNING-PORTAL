const { validateGoogleMeetUrl, isGoogleMeetUrl } = require('../utils/googleMeetHelper');

describe('googleMeetHelper utility', () => {
  test('accepts valid Google Meet URLs and normalizes protocol', () => {
    expect(validateGoogleMeetUrl('https://meet.google.com/abc-defg-hij')).toEqual({
      valid: true,
      url: 'https://meet.google.com/abc-defg-hij'
    });

    expect(validateGoogleMeetUrl('http://meet.google.com/abc-defg-hij')).toEqual({
      valid: true,
      url: 'https://meet.google.com/abc-defg-hij'
    });

    expect(validateGoogleMeetUrl('meet.google.com/xyz-uvwx-rst')).toEqual({
      valid: true,
      url: 'https://meet.google.com/xyz-uvwx-rst'
    });

    expect(validateGoogleMeetUrl('  https://meet.google.com/lookup/class-room-1?authuser=0  ')).toEqual({
      valid: true,
      url: 'https://meet.google.com/lookup/class-room-1?authuser=0'
    });
  });

  test('rejects invalid, empty, bare-host, or non-Google-Meet URLs', () => {
    expect(validateGoogleMeetUrl('').valid).toBe(false);
    expect(validateGoogleMeetUrl('   ').valid).toBe(false);
    expect(validateGoogleMeetUrl(null).valid).toBe(false);
    expect(validateGoogleMeetUrl('https://meet.google.com/').valid).toBe(false);
    expect(validateGoogleMeetUrl('https://meet.google.com').valid).toBe(false);
    expect(validateGoogleMeetUrl('https://zoom.us/j/123456').valid).toBe(false);
    expect(validateGoogleMeetUrl('https://evil-meet.google.com/abc-defg-hij').valid).toBe(false);
    expect(validateGoogleMeetUrl('javascript:alert(1)').valid).toBe(false);
    expect(isGoogleMeetUrl('https://example.com/meet')).toBe(false);
    expect(isGoogleMeetUrl('https://meet.google.com/abc-defg-hij')).toBe(true);
  });
});
