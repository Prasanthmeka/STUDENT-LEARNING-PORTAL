const ALLOWED_MEET_HOSTS = ['meet.google.com'];

/**
 * Normalizes and validates a Google Meet URL.
 * Accepts full https URLs (or bare meet.google.com/... strings) and guarantees
 * the returned URL uses https://meet.google.com/ with a non-empty meeting path.
 *
 * @param {string} rawUrl
 * @returns {{ valid: boolean, url: string | null, error?: string }}
 */
function validateGoogleMeetUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return {
      valid: false,
      url: null,
      error: 'Please enter a Google Meet link.'
    };
  }

  let candidate = rawUrl.trim();
  if (/^meet\.google\.com\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      valid: false,
      url: null,
      error: 'Please enter a valid Google Meet link (e.g., https://meet.google.com/abc-defg-hij).'
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      url: null,
      error: 'Google Meet link must start with https://meet.google.com/.'
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_MEET_HOSTS.includes(host)) {
    return {
      valid: false,
      url: null,
      error: 'Only Google Meet links (https://meet.google.com/...) are allowed.'
    };
  }

  const trimmedPath = (parsed.pathname || '').replace(/\/+$/, '');
  if (!trimmedPath || trimmedPath === '/') {
    return {
      valid: false,
      url: null,
      error: 'Please include the meeting code in the Google Meet link (e.g., https://meet.google.com/abc-defg-hij).'
    };
  }

  parsed.protocol = 'https:';
  parsed.hostname = 'meet.google.com';

  return {
    valid: true,
    url: parsed.toString()
  };
}

/**
 * Returns true if the URL is a valid Google Meet link.
 * @param {string} rawUrl
 * @returns {boolean}
 */
function isGoogleMeetUrl(rawUrl) {
  return validateGoogleMeetUrl(rawUrl).valid;
}

module.exports = {
  ALLOWED_MEET_HOSTS,
  validateGoogleMeetUrl,
  isGoogleMeetUrl
};
