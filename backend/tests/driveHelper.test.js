const axios = require('axios');
const {
  extractGoogleDriveInfo,
  isGoogleDriveUrl,
  getDrivePreviewUrl,
  getDriveDirectDownloadUrl,
  detectMimeFromBuffer,
  extractDriveConfirmUrl,
  verifyDriveFileAccessible,
  fetchMaterialResource
} = require('../utils/driveHelper');

jest.mock('axios');

describe('driveHelper utility', () => {
  afterEach(() => {
    jest.resetAllMocks();
  });

  test('extractGoogleDriveInfo parses standard Drive file and Docs/Slides/Sheets URLs', () => {
    expect(
      extractGoogleDriveInfo('https://drive.google.com/file/d/1AbC_dEfG12345/view?usp=sharing')
    ).toEqual({ kind: 'file', fileId: '1AbC_dEfG12345' });

    expect(
      extractGoogleDriveInfo('https://drive.google.com/open?id=1XyZ98765')
    ).toEqual({ kind: 'file', fileId: '1XyZ98765' });

    expect(
      extractGoogleDriveInfo('https://docs.google.com/document/d/docId123/edit?usp=sharing')
    ).toEqual({ kind: 'document', fileId: 'docId123' });

    expect(
      extractGoogleDriveInfo('https://docs.google.com/presentation/d/slideId123/edit')
    ).toEqual({ kind: 'presentation', fileId: 'slideId123' });

    expect(
      extractGoogleDriveInfo('https://docs.google.com/spreadsheets/d/sheetId123/edit')
    ).toEqual({ kind: 'spreadsheet', fileId: 'sheetId123' });
  });

  test('extractGoogleDriveInfo rejects folder links and non-Drive URLs', () => {
    expect(
      extractGoogleDriveInfo('https://drive.google.com/drive/folders/1FolderId123')
    ).toEqual({ error: 'Folder links are not supported. Please paste a direct Google Drive file link.' });

    expect(isGoogleDriveUrl('https://drive.google.com/drive/folders/1FolderId123')).toBe(false);
    expect(isGoogleDriveUrl('https://github.com/user/repo/blob/main/file.pdf')).toBe(false);
    expect(isGoogleDriveUrl('not-a-url')).toBe(false);
  });

  test('getDriveDirectDownloadUrl and getDrivePreviewUrl build canonical URLs', () => {
    const driveUrl = 'https://drive.google.com/file/d/FILE_ABC/view?usp=sharing';
    expect(getDriveDirectDownloadUrl(driveUrl)).toBe('https://drive.google.com/uc?export=download&id=FILE_ABC');
    expect(getDrivePreviewUrl(driveUrl)).toBe('https://drive.google.com/file/d/FILE_ABC/preview');

    const docUrl = 'https://docs.google.com/document/d/DOC_123/edit';
    expect(getDriveDirectDownloadUrl(docUrl)).toBe('https://docs.google.com/document/d/DOC_123/export?format=pdf');
    expect(getDrivePreviewUrl(docUrl)).toBe('https://docs.google.com/document/d/DOC_123/preview');

    const rkUrl = 'https://drive.google.com/file/d/FILE_RK/view?usp=sharing&resourcekey=0-abc123';
    expect(getDriveDirectDownloadUrl(rkUrl)).toBe('https://drive.google.com/uc?export=download&id=FILE_RK&resourcekey=0-abc123');
    expect(getDrivePreviewUrl(rkUrl)).toBe('https://drive.google.com/file/d/FILE_RK/preview?resourcekey=0-abc123');
  });

  test('detectMimeFromBuffer identifies PDF and images from magic bytes', () => {
    const pdfBuf = Buffer.from('%PDF-1.7\n...');
    expect(detectMimeFromBuffer(pdfBuf, 'application/octet-stream')).toBe('application/pdf');

    const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(detectMimeFromBuffer(pngBuf, 'application/octet-stream')).toBe('image/png');
  });

  test('extractDriveConfirmUrl parses Google Drive virus-scan confirmation form', () => {
    const html = `
      <html><body>
        <form id="download-form" action="https://drive.usercontent.google.com/download" method="get">
          <input type="hidden" name="id" value="FILE_999">
          <input type="hidden" name="export" value="download">
          <input type="hidden" name="confirm" value="t">
          <input type="hidden" name="uuid" value="uuid-1234">
        </form>
      </body></html>
    `;
    const confirmUrl = extractDriveConfirmUrl(html);
    expect(confirmUrl).toBe(
      'https://drive.usercontent.google.com/download?id=FILE_999&export=download&confirm=t&uuid=uuid-1234'
    );
  });

  test('fetchMaterialResource fetches PDF bytes from Google Drive including confirm interstitial', async () => {
    const confirmHtml = `
      <form id="download-form" action="https://drive.usercontent.google.com/download" method="get">
        <input type="hidden" name="id" value="FILE_BIG">
        <input type="hidden" name="export" value="download">
        <input type="hidden" name="confirm" value="t">
      </form>
    `;
    const pdfBytes = Buffer.from('%PDF-1.4 sample content');

    axios
      .mockResolvedValueOnce({
        data: Buffer.from(confirmHtml),
        headers: { 'content-type': 'text/html; charset=utf-8' }
      })
      .mockResolvedValueOnce({
        data: pdfBytes,
        headers: { 'content-type': 'application/octet-stream' }
      });

    const result = await fetchMaterialResource('https://drive.google.com/file/d/FILE_BIG/view?usp=sharing', 'notes.pdf');
    expect(result.isGoogleDrive).toBe(true);
    expect(result.contentType).toBe('application/pdf');
    expect(result.buffer.equals(pdfBytes)).toBe(true);
    expect(axios).toHaveBeenCalledTimes(2);
  });

  test('fetchMaterialResource throws 403 when Google Drive redirects to v3/signin', async () => {
    axios.mockResolvedValueOnce({
      data: Buffer.from('<html><title>Sign in</title><body>GlifWebSignIn</body></html>'),
      headers: { 'content-type': 'text/html; charset=utf-8' },
      request: {
        res: {
          responseUrl: 'https://accounts.google.com/v3/signin/identifier?continue=...'
        }
      }
    });

    await expect(
      fetchMaterialResource('https://drive.google.com/file/d/PRIVATE_ID/view')
    ).rejects.toMatchObject({ statusCode: 403, previewUrl: null });
  });

  test('verifyDriveFileAccessible rejects restricted Drive links at upload time', async () => {
    axios.mockResolvedValueOnce({
      data: { destroy: jest.fn() },
      headers: { 'content-type': 'text/html' },
      request: {
        res: {
          responseUrl: 'https://accounts.google.com/v3/signin/identifier?continue=...'
        }
      }
    });

    await expect(
      verifyDriveFileAccessible('https://drive.google.com/file/d/PRIVATE_ID/view')
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});
