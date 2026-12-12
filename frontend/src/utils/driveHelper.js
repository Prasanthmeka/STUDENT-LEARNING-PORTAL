const DRIVE_HOSTS = [
  'drive.google.com',
  'docs.google.com',
  'drive.usercontent.google.com'
];

export function extractGoogleDriveInfo(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch (e) {
    return null;
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) return null;

  const host = parsed.hostname.toLowerCase();
  if (!DRIVE_HOSTS.some((h) => host === h || host.endsWith('.' + h))) {
    return null;
  }

  const pathname = parsed.pathname || '';
  if (/\/folders\//i.test(pathname)) {
    return { error: 'Folder links are not supported. Please paste a direct Google Drive file link.' };
  }

  const docsMatch = pathname.match(/^\/(document|presentation|spreadsheets)\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/i);
  if (host === 'docs.google.com' && docsMatch) {
    const rawKind = docsMatch[1].toLowerCase();
    return {
      kind: rawKind === 'spreadsheets' ? 'spreadsheet' : rawKind,
      fileId: docsMatch[2]
    };
  }

  const fileMatch = pathname.match(/^\/(?:u\/\d+\/)?file\/d\/([a-zA-Z0-9_-]+)/i);
  if (fileMatch) {
    return {
      kind: 'file',
      fileId: fileMatch[1]
    };
  }

  const idParam = parsed.searchParams.get('id');
  if (idParam && /^[a-zA-Z0-9_-]+$/.test(idParam)) {
    return {
      kind: 'file',
      fileId: idParam
    };
  }

  return null;
}

export function validateGoogleDriveUrl(rawUrl) {
  if (!rawUrl || !rawUrl.trim()) {
    return { valid: false, error: 'Please enter a Google Drive link.' };
  }
  const info = extractGoogleDriveInfo(rawUrl);
  if (!info) {
    return {
      valid: false,
      error: 'Please enter a valid Google Drive file link (e.g., https://drive.google.com/file/d/.../view?usp=sharing).'
    };
  }
  if (info.error) {
    return { valid: false, error: info.error };
  }
  return { valid: true, info };
}
