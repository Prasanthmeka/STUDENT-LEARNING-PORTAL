const axios = require('axios');

const DRIVE_HOSTS = [
  'drive.google.com',
  'docs.google.com',
  'drive.usercontent.google.com'
];

const LEGACY_GITHUB_HOSTS = [
  'github.com',
  'raw.githubusercontent.com',
  'gist.githubusercontent.com',
  'githubusercontent.com'
];

/**
 * Parse a Google Drive / Google Docs / Sheets / Slides URL into { fileId, kind }.
 * Rejects folder links and malformed URLs.
 */
function extractGoogleDriveInfo(rawUrl) {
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
  const resourceKey = parsed.searchParams.get('resourcekey') || null;

  // Reject Drive folder links
  if (/\/folders\//i.test(pathname)) {
    return { error: 'Folder links are not supported. Please paste a direct Google Drive file link.' };
  }

  // 1. docs.google.com/(document|presentation|spreadsheets)/d/<id>/...
  const docsMatch = pathname.match(/^\/(document|presentation|spreadsheets)\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/i);
  if (host === 'docs.google.com' && docsMatch) {
    const rawKind = docsMatch[1].toLowerCase();
    return {
      kind: rawKind === 'spreadsheets' ? 'spreadsheet' : rawKind,
      fileId: docsMatch[2],
      ...(resourceKey ? { resourceKey } : {})
    };
  }

  // 2. drive.google.com/file/d/<id>/...
  const fileMatch = pathname.match(/^\/(?:u\/\d+\/)?file\/d\/([a-zA-Z0-9_-]+)/i);
  if (fileMatch) {
    return {
      kind: 'file',
      fileId: fileMatch[1],
      ...(resourceKey ? { resourceKey } : {})
    };
  }

  // 3. ?id=<id> (open?id=..., uc?id=..., download?id=...)
  const idParam = parsed.searchParams.get('id');
  if (idParam && /^[a-zA-Z0-9_-]+$/.test(idParam)) {
    return {
      kind: 'file',
      fileId: idParam,
      ...(resourceKey ? { resourceKey } : {})
    };
  }

  return null;
}

function isGoogleDriveUrl(rawUrl) {
  const info = extractGoogleDriveInfo(rawUrl);
  return Boolean(info && info.fileId && !info.error);
}

function isLegacyGithubUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    return LEGACY_GITHUB_HOSTS.some((h) => host === h || host.endsWith('.' + h));
  } catch (e) {
    return false;
  }
}

/**
 * Canonical preview URL for Google Drive / Docs iframe embed.
 */
function getDrivePreviewUrl(rawUrl) {
  const info = extractGoogleDriveInfo(rawUrl);
  if (!info || !info.fileId) return null;

  const rk = info.resourceKey ? `?resourcekey=${encodeURIComponent(info.resourceKey)}` : '';

  if (info.kind === 'document') {
    return `https://docs.google.com/document/d/${info.fileId}/preview${rk}`;
  }
  if (info.kind === 'presentation') {
    return `https://docs.google.com/presentation/d/${info.fileId}/preview${rk}`;
  }
  if (info.kind === 'spreadsheet') {
    return `https://docs.google.com/spreadsheets/d/${info.fileId}/preview${rk}`;
  }
  return `https://drive.google.com/file/d/${info.fileId}/preview${rk}`;
}

/**
 * Direct fetch URL for Google Drive / Docs -> PDF/binary bytes.
 */
function getDriveDirectDownloadUrl(rawUrl) {
  const info = extractGoogleDriveInfo(rawUrl);
  if (!info || !info.fileId) return null;

  const rk = info.resourceKey ? `&resourcekey=${encodeURIComponent(info.resourceKey)}` : '';

  if (info.kind === 'document') {
    return `https://docs.google.com/document/d/${info.fileId}/export?format=pdf${rk}`;
  }
  if (info.kind === 'presentation') {
    return `https://docs.google.com/presentation/d/${info.fileId}/export/pdf${rk}`;
  }
  if (info.kind === 'spreadsheet') {
    return `https://docs.google.com/spreadsheets/d/${info.fileId}/export?format=pdf${rk}`;
  }
  return `https://drive.google.com/uc?export=download&id=${info.fileId}${rk}`;
}

/**
 * Convert legacy GitHub blob URL to raw.githubusercontent.com.
 */
function normalizeLegacyGithubUrl(rawUrl) {
  const parsed = new URL(rawUrl.trim());
  if (parsed.hostname.includes('github.com')) {
    const parts = parsed.pathname.split('/');
    const blobIndex = parts.indexOf('blob');
    if (blobIndex !== -1 && parts.length > blobIndex + 1) {
      const user = parts[1];
      const repo = parts[2];
      const branch = parts[blobIndex + 1];
      const filePath = parts.slice(blobIndex + 2).join('/');
      return `https://raw.githubusercontent.com/${user}/${repo}/${branch}/${filePath}`;
    }
  }
  return rawUrl.trim();
}

/**
 * Infer content-type from magic bytes when upstream returns generic octet-stream.
 */
function detectMimeFromBuffer(buffer, fallbackContentType, fileName = '') {
  if (!buffer || buffer.length < 4) {
    return fallbackContentType || 'application/octet-stream';
  }

  const headAscii = buffer.subarray(0, 8).toString('ascii');
  if (headAscii.startsWith('%PDF-')) {
    return 'application/pdf';
  }

  // PNG: 89 50 4E 47
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // GIF: GIF8
  if (headAscii.startsWith('GIF8')) {
    return 'image/gif';
  }
  // WEBP: RIFF....WEBP
  if (buffer.length >= 12 && headAscii.startsWith('RIFF') && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }

  const ct = (fallbackContentType || '').split(';')[0].trim().toLowerCase();
  if (ct && ct !== 'application/octet-stream' && ct !== 'binary/octet-stream') {
    return ct;
  }

  const lower = (fileName || '').toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.csv') || lower.endsWith('.json')) {
    return 'text/plain; charset=utf-8';
  }
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.docx')) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (lower.endsWith('.doc')) return 'application/msword';
  if (lower.endsWith('.pptx')) return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  if (lower.endsWith('.xlsx')) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

  return ct || 'application/octet-stream';
}

/**
 * Parse Google Drive's large-file virus-scan confirmation form if returned as HTML.
 */
function extractDriveConfirmUrl(html) {
  if (!html || typeof html !== 'string') return null;

  // Match <form id="download-form" action="https://drive.usercontent.google.com/download" method="get">
  const formMatch = html.match(/<form[^>]+id=["']download-form["'][^>]+action=["']([^"']+)["']/i)
    || html.match(/<form[^>]+action=["']([^"']*drive\.usercontent\.google\.com\/download[^"']*)["']/i);
  if (formMatch) {
    const actionUrl = new URL(formMatch[1].replace(/&amp;/g, '&'));
    const inputRegex = /<input[^>]+type=["']hidden["'][^>]*>/gi;
    let m;
    while ((m = inputRegex.exec(html)) !== null) {
      const nameMatch = m[0].match(/name=["']([^"']+)["']/i);
      const valMatch = m[0].match(/value=["']([^"']*)["']/i);
      if (nameMatch && valMatch) {
        actionUrl.searchParams.set(nameMatch[1], valMatch[1]);
      }
    }
    return actionUrl.toString();
  }

  // Legacy confirm= link fallback
  const confirmMatch = html.match(/href=["'](\/uc\?export=download[^"']*confirm=[^"']+)["']/i);
  if (confirmMatch) {
    return 'https://drive.google.com' + confirmMatch[1].replace(/&amp;/g, '&');
  }

  return null;
}

function isDriveAuthOrBlockedHtml(html, finalUrl = '') {
  if (finalUrl && /accounts\.google\.com/i.test(finalUrl)) {
    return true;
  }
  if (!html || typeof html !== 'string') return false;
  return (
    /accounts\.google\.com\/(?:v3\/signin|ServiceLogin)/i.test(html) ||
    /GlifWebSignIn/i.test(html) ||
    /Request access/i.test(html) ||
    /You need access/i.test(html) ||
    /Sign in to continue/i.test(html)
  );
}

/**
 * Lightweight check at upload time to verify a Google Drive file is shared as "Anyone with the link".
 */
async function verifyDriveFileAccessible(rawUrl) {
  const driveInfo = extractGoogleDriveInfo(rawUrl);
  if (!driveInfo || !driveInfo.fileId || driveInfo.error) return;

  const targetUrl = getDriveDirectDownloadUrl(rawUrl);
  let response;
  try {
    response = await axios({
      method: 'get',
      url: targetUrl,
      responseType: 'stream',
      maxRedirects: 10,
      timeout: 10000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      },
      validateStatus: (status) => status >= 200 && status < 400
    });
  } catch (axiosErr) {
    const status = axiosErr.response?.status;
    if (status === 401 || status === 403) {
      const err = new Error('This Google Drive file is restricted. In Google Drive, set Share → General access to "Anyone with the link" (Viewer) and try again.');
      err.statusCode = 400;
      throw err;
    }
    // Don't block upload on transient network issues
    return;
  }

  const finalUrl = response.request?.res?.responseUrl || '';
  if (response.data && typeof response.data.destroy === 'function') {
    response.data.destroy();
  }

  if (/accounts\.google\.com/i.test(finalUrl)) {
    const err = new Error('This Google Drive file is restricted (requires Google sign-in). In Google Drive, set Share → General access to "Anyone with the link" (Viewer) and try again.');
    err.statusCode = 400;
    throw err;
  }
}

/**
 * Fetch bytes and metadata from a Google Drive URL (or legacy GitHub URL).
 * Returns { buffer, contentType, isGoogleDrive, previewUrl }.
 */
async function fetchMaterialResource(rawUrl, fileName = '') {
  const driveInfo = extractGoogleDriveInfo(rawUrl);

  if (driveInfo && driveInfo.error) {
    const err = new Error(driveInfo.error);
    err.statusCode = 400;
    throw err;
  }

  let targetUrl;
  let isDrive = false;
  let previewUrl = null;

  if (driveInfo && driveInfo.fileId) {
    isDrive = true;
    targetUrl = getDriveDirectDownloadUrl(rawUrl);
    previewUrl = getDrivePreviewUrl(rawUrl);
  } else if (isLegacyGithubUrl(rawUrl)) {
    targetUrl = normalizeLegacyGithubUrl(rawUrl);
  } else {
    const err = new Error('Unsupported material URL. Please provide a valid Google Drive link.');
    err.statusCode = 400;
    throw err;
  }

  const requestConfig = {
    method: 'get',
    url: targetUrl,
    responseType: 'arraybuffer',
    maxRedirects: 10,
    timeout: 30000,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    },
    validateStatus: (status) => status >= 200 && status < 400
  };

  let response;
  try {
    response = await axios(requestConfig);
  } catch (axiosErr) {
    const status = axiosErr.response?.status || 502;
    const isDenied = status === 401 || status === 403;
    const err = new Error(
      isDenied
        ? 'Google Drive file is restricted. Please set sharing permission to "Anyone with the link".'
        : `Failed to fetch study material from source (status ${status}).`
    );
    err.statusCode = isDenied ? 403 : 502;
    // Allow preview iframe fallback unless access itself was denied
    err.previewUrl = isDenied ? null : previewUrl;
    throw err;
  }

  let buffer = Buffer.from(response.data);
  let upstreamContentType = (response.headers['content-type'] || '').toLowerCase();
  let finalUrl = response.request?.res?.responseUrl || '';

  if (isDrive && /accounts\.google\.com/i.test(finalUrl)) {
    const err = new Error('Google Drive file is restricted. Please ask your teacher/admin to set sharing to "Anyone with the link".');
    err.statusCode = 403;
    err.previewUrl = null;
    throw err;
  }

  // Handle Google Drive HTML interstitial (virus scan confirmation or access denied)
  if (isDrive && upstreamContentType.includes('text/html')) {
    const html = buffer.toString('utf8');
    if (isDriveAuthOrBlockedHtml(html, finalUrl)) {
      const err = new Error('Google Drive file is restricted. Please ask your teacher/admin to set sharing to "Anyone with the link".');
      err.statusCode = 403;
      err.previewUrl = null;
      throw err;
    }

    const confirmUrl = extractDriveConfirmUrl(html);
    if (confirmUrl) {
      const setCookies = response.headers['set-cookie'];
      const cookieHeader = Array.isArray(setCookies)
        ? setCookies.map((c) => c.split(';')[0]).join('; ')
        : undefined;
      const confirmedResp = await axios({
        ...requestConfig,
        url: confirmUrl,
        headers: {
          ...requestConfig.headers,
          ...(cookieHeader ? { Cookie: cookieHeader } : {})
        }
      });
      buffer = Buffer.from(confirmedResp.data);
      upstreamContentType = (confirmedResp.headers['content-type'] || '').toLowerCase();
      finalUrl = confirmedResp.request?.res?.responseUrl || finalUrl;
    }

    if (upstreamContentType.includes('text/html')) {
      const finalHtml = buffer.toString('utf8');
      if (isDriveAuthOrBlockedHtml(finalHtml, finalUrl)) {
        const err = new Error('Google Drive file is restricted. Please ask your teacher/admin to set sharing to "Anyone with the link".');
        err.statusCode = 403;
        err.previewUrl = null;
        throw err;
      }
      const err = new Error('Unable to read file directly from Google Drive. Please ensure sharing is set to "Anyone with the link" and download is enabled on Drive.');
      err.statusCode = 422;
      err.previewUrl = null;
      throw err;
    }
  }

  const contentType = detectMimeFromBuffer(buffer, upstreamContentType, fileName);

  return {
    buffer,
    contentType,
    isGoogleDrive: isDrive,
    previewUrl
  };
}

module.exports = {
  extractGoogleDriveInfo,
  isGoogleDriveUrl,
  isLegacyGithubUrl,
  getDrivePreviewUrl,
  getDriveDirectDownloadUrl,
  normalizeLegacyGithubUrl,
  detectMimeFromBuffer,
  extractDriveConfirmUrl,
  verifyDriveFileAccessible,
  fetchMaterialResource
};
