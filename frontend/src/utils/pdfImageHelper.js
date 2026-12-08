import * as pdfjsLib from 'pdfjs-dist/build/pdf';
import 'pdfjs-dist/build/pdf.worker.entry';

/**
 * Convert an image File (.png, .jpg, .webp) into a bounded data URL.
 */
export function resizeImageFileToDataUrl(file, maxWidth = 1400, mimeType = 'image/png', quality = 0.9) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const width = Math.round(img.width * scale);
        const height = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL(mimeType, quality));
      };
      img.onerror = () => reject(new Error('Failed to load image file.'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Render an uploaded PDF or Image file into page image data URLs for Vision extraction & manual cropping.
 */
export async function renderFileToPageImages(file, maxPages = 5) {
  if (!file) return [];

  if (file.type && file.type.startsWith('image/')) {
    const dataUrl = await resizeImageFileToDataUrl(file, 1600, 'image/jpeg', 0.92);
    return [dataUrl];
  }

  const isPdf = file.type === 'application/pdf' || (file.name && file.name.toLowerCase().endsWith('.pdf'));
  if (!isPdf) {
    return [];
  }

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;
  const pageCount = Math.min(pdf.numPages, maxPages);
  const pages = [];

  for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 2.0 });
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    canvas.width = viewport.width;
    canvas.height = viewport.height;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport }).promise;
    pages.push(canvas.toDataURL('image/jpeg', 0.9));
  }

  return pages;
}

/**
 * Crop a normalized [ymin, xmin, ymax, xmax] (0..1000) region from a page data URL.
 */
export function cropBoundingBoxFromDataUrl(pageDataUrl, bbox, paddingPx = 8) {
  return new Promise((resolve) => {
    if (!pageDataUrl || !Array.isArray(bbox) || bbox.length !== 4) {
      resolve('');
      return;
    }

    const [rawYMin, rawXMin, rawYMax, rawXMax] = bbox.map(Number);
    if ([rawYMin, rawXMin, rawYMax, rawXMax].some((v) => isNaN(v))) {
      resolve('');
      return;
    }

    const img = new Image();
    img.onload = () => {
      const yMin = Math.max(0, Math.floor((rawYMin / 1000) * img.height) - paddingPx);
      const xMin = Math.max(0, Math.floor((rawXMin / 1000) * img.width) - paddingPx);
      const yMax = Math.min(img.height, Math.ceil((rawYMax / 1000) * img.height) + paddingPx);
      const xMax = Math.min(img.width, Math.ceil((rawXMax / 1000) * img.width) + paddingPx);

      const cropW = xMax - xMin;
      const cropH = yMax - yMin;
      if (cropW < 8 || cropH < 8) {
        resolve('');
        return;
      }

      const maxOutWidth = 700;
      const scale = cropW > maxOutWidth ? maxOutWidth / cropW : 1;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(cropW * scale);
      canvas.height = Math.round(cropH * scale);

      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, xMin, yMin, cropW, cropH, 0, 0, canvas.width, canvas.height);

      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => resolve('');
    img.src = pageDataUrl;
  });
}

/**
 * Apply bounding-box crops from pageImages onto extracted Vision questions.
 */
export async function hydrateExtractedVisualQuestions(questions, pageImages) {
  if (!Array.isArray(questions) || !Array.isArray(pageImages) || pageImages.length === 0) {
    return questions || [];
  }

  const hydrated = [];
  for (const q of questions) {
    const pageUrl = pageImages[q.pageIndex || 0] || pageImages[0];
    const questionImage = q.question_bbox ? await cropBoundingBoxFromDataUrl(pageUrl, q.question_bbox) : '';
    const explanationImage = q.explanation_bbox ? await cropBoundingBoxFromDataUrl(pageUrl, q.explanation_bbox) : '';

    const options = [];
    for (const opt of q.options || []) {
      const optImage = opt.bbox ? await cropBoundingBoxFromDataUrl(pageUrl, opt.bbox) : '';
      options.push({
        ...opt,
        image: optImage || opt.image || ''
      });
    }

    hydrated.push({
      ...q,
      questionImage: questionImage || q.questionImage || '',
      explanationImage: explanationImage || q.explanationImage || '',
      options
    });
  }
  return hydrated;
}
