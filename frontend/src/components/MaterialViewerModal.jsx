import React, { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import ReactDOM from 'react-dom';
import * as pdfjsLib from 'pdfjs-dist/build/pdf';
import 'pdfjs-dist/build/pdf.worker.entry';
import {
  X,
  ZoomIn,
  ZoomOut,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Lock,
  AlertCircle,
  Loader2,
  FileText
} from 'lucide-react';
import { materialAPI } from '../services/api';

const DESKTOP_DEFAULT_SCALE = 1.15;
const MAX_SCALE = 3.0;
const ZOOM_STEP = 0.15;

const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

/**
 * Single PDF page canvas with lazy IntersectionObserver rendering so large PDFs stay fast.
 */
const PdfPageCanvas = ({ pdfDoc, pageNumber, scale, defaultPageSize, onVisible }) => {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const renderTaskRef = useRef(null);
  const [isVisible, setIsVisible] = useState(pageNumber <= 2);
  const [unscaledSize, setUnscaledSize] = useState(
    defaultPageSize || { width: 612, height: 792 }
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setIsVisible(true);
            if (entry.intersectionRatio >= 0.35 && onVisible) {
              onVisible(pageNumber);
            }
          }
        });
      },
      { threshold: [0.05, 0.35, 0.7], rootMargin: '300px 0px' }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [pageNumber, onVisible]);

  useEffect(() => {
    if (!pdfDoc || !isVisible) return;
    let cancelled = false;

    const renderPage = async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        setUnscaledSize((prev) =>
          Math.abs(prev.width - baseViewport.width) > 0.5 ||
          Math.abs(prev.height - baseViewport.height) > 0.5
            ? { width: baseViewport.width, height: baseViewport.height }
            : prev
        );

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale });

        const canvas = canvasRef.current;
        if (!canvas) return;

        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch (_) {}
        }

        const ctx = canvas.getContext('2d');
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, viewport.width, viewport.height);

        const task = page.render({ canvasContext: ctx, viewport });
        renderTaskRef.current = task;
        await task.promise;
      } catch (err) {
        if (err?.name !== 'RenderingCancelledException') {
          console.error(`Failed rendering page ${pageNumber}:`, err);
        }
      }
    };

    renderPage();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch (_) {}
      }
    };
  }, [pdfDoc, pageNumber, scale, isVisible]);

  const displayWidth = Math.max(1, Math.floor(unscaledSize.width * scale));
  const displayHeight = Math.max(1, Math.floor(unscaledSize.height * scale));

  return (
    <div
      ref={containerRef}
      data-page-number={pageNumber}
      className="relative mx-auto box-content bg-white shadow-xl rounded-md sm:rounded-lg overflow-hidden border border-slate-200/80 select-none"
      style={{ width: displayWidth, height: displayHeight }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <canvas
        ref={canvasRef}
        className="block w-full h-full select-none pointer-events-none"
        onContextMenu={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
      />
      <div className="absolute bottom-2 right-3 px-2 py-0.5 rounded bg-slate-900/60 text-white text-[10px] font-bold pointer-events-none">
        {pageNumber}
      </div>
    </div>
  );
};

/**
 * Render an image buffer onto a canvas so right-click "Save image as" is unavailable.
 */
const ProtectedImageCanvas = ({ buffer, mimeType, scale }) => {
  const canvasRef = useRef(null);

  useEffect(() => {
    if (!buffer) return;
    const blob = new Blob([buffer], { type: mimeType || 'image/png' });
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();

    img.onload = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
      }
      URL.revokeObjectURL(objectUrl);
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
    };

    img.src = objectUrl;
  }, [buffer, mimeType, scale]);

  return (
    <div
      className="flex justify-center py-4 select-none"
      onContextMenu={(e) => e.preventDefault()}
    >
      <canvas
        ref={canvasRef}
        className="max-w-full rounded-xl shadow-xl bg-white pointer-events-none select-none"
        onContextMenu={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
      />
    </div>
  );
};

const MaterialViewerModal = ({ material, onClose }) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [viewMode, setViewMode] = useState(null); // 'pdf' | 'image' | 'text' | 'iframe'
  const [pdfDoc, setPdfDoc] = useState(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [scale, setScale] = useState(DESKTOP_DEFAULT_SCALE);
  const [minScale, setMinScale] = useState(0.4);
  const [defaultPageSize, setDefaultPageSize] = useState({ width: 612, height: 792 });
  const [isFitToWidth, setIsFitToWidth] = useState(false);
  const [imageBuffer, setImageBuffer] = useState(null);
  const [imageMime, setImageMime] = useState('image/png');
  const [textContent, setTextContent] = useState('');
  const [iframeUrl, setIframeUrl] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);

  const scrollContainerRef = useRef(null);
  const pagesWrapperRef = useRef(null);
  const modalRootRef = useRef(null);
  const scaleRef = useRef(scale);
  const minScaleRef = useRef(minScale);
  const basePageWidthRef = useRef(612);
  const isFitToWidthRef = useRef(isFitToWidth);
  const lastContainerWidthRef = useRef(0);
  const pendingScrollRef = useRef(null);

  useEffect(() => {
    scaleRef.current = scale;
  }, [scale]);

  useEffect(() => {
    minScaleRef.current = minScale;
  }, [minScale]);

  useEffect(() => {
    isFitToWidthRef.current = isFitToWidth;
  }, [isFitToWidth]);

  const computeFitScale = useCallback((pageWidth) => {
    const container = scrollContainerRef.current;
    let availableWidth = window.innerWidth - 20;
    if (container && container.clientWidth > 0) {
      const styles = window.getComputedStyle(container);
      const padLeft = parseFloat(styles.paddingLeft) || 0;
      const padRight = parseFloat(styles.paddingRight) || 0;
      // Subtract 4px allowance for page border (2px) and subpixel safety so no horizontal scrollbar appears
      availableWidth = container.clientWidth - padLeft - padRight - 4;
    }
    if (!pageWidth || pageWidth <= 0 || availableWidth <= 0) return DESKTOP_DEFAULT_SCALE;
    const raw = availableWidth / pageWidth;
    const floored = Math.floor(raw * 100) / 100;
    return clamp(floored, 0.25, MAX_SCALE);
  }, []);

  const fitToScreenWidth = useCallback(() => {
    const fit = computeFitScale(basePageWidthRef.current);
    setMinScale(Math.max(0.25, Math.min(0.5, fit)));
    setScale(fit);
    setIsFitToWidth(true);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollLeft = 0;
    }
  }, [computeFitScale]);

  // Block Ctrl+S / Ctrl+P / Esc shortcuts while modal is open
  useEffect(() => {
    if (!material) return;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && ['s', 'p', 'u'].includes(e.key.toLowerCase())) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [material, onClose]);

  useEffect(() => {
    if (!material?.id) return;
    let cancelled = false;
    let loadedPdf = null;

    const loadMaterial = async () => {
      setLoading(true);
      setError('');
      setViewMode(null);
      setPdfDoc(null);
      setNumPages(0);
      setCurrentPage(1);
      setIsFitToWidth(false);
      setScale(DESKTOP_DEFAULT_SCALE);
      setMinScale(0.4);
      setDefaultPageSize({ width: 612, height: 792 });
      setImageBuffer(null);
      setTextContent('');
      setIframeUrl('');

      try {
        const res = await materialAPI.getMaterialContent(material.id);
        if (cancelled) return;

        const arrayBuffer = res.data;
        const contentType = (res.headers['content-type'] || '').toLowerCase();
        const bytes = new Uint8Array(arrayBuffer);
        const headerAscii = String.fromCharCode(...bytes.slice(0, 5));

        if (contentType.includes('pdf') || headerAscii === '%PDF-') {
          const loadingTask = pdfjsLib.getDocument({ data: bytes });
          loadedPdf = await loadingTask.promise;
          if (cancelled) {
            loadedPdf.destroy();
            return;
          }

          const firstPage = await loadedPdf.getPage(1);
          if (cancelled) {
            loadedPdf.destroy();
            return;
          }
          const baseViewport = firstPage.getViewport({ scale: 1 });
          const baseSize = { width: baseViewport.width, height: baseViewport.height };
          basePageWidthRef.current = baseSize.width;
          setDefaultPageSize(baseSize);

          const fitScale = computeFitScale(baseSize.width);
          setMinScale(Math.max(0.25, Math.min(0.5, fitScale)));

          if (scrollContainerRef.current) {
            lastContainerWidthRef.current = scrollContainerRef.current.clientWidth;
          }

          const isNarrowViewport = window.innerWidth < 768;
          if (isNarrowViewport || fitScale < DESKTOP_DEFAULT_SCALE) {
            setScale(fitScale);
            setIsFitToWidth(true);
          } else {
            setScale(DESKTOP_DEFAULT_SCALE);
            setIsFitToWidth(false);
          }

          setPdfDoc(loadedPdf);
          setNumPages(loadedPdf.numPages);
          setViewMode('pdf');
        } else if (contentType.startsWith('image/')) {
          setImageBuffer(arrayBuffer);
          setImageMime(contentType.split(';')[0]);
          setViewMode('image');
        } else if (
          contentType.startsWith('text/') ||
          contentType.includes('json') ||
          contentType.includes('javascript') ||
          contentType.includes('xml')
        ) {
          const decoded = new TextDecoder('utf-8').decode(bytes);
          setTextContent(decoded);
          setViewMode('text');
        } else {
          // Non-PDF Office binary (.docx / .pptx / .xlsx) -> sandboxed preview fallback
          const fallbackRes = await materialAPI.getMaterialViewerFallback(material.id);
          if (cancelled) return;
          if (fallbackRes.data?.embedUrl) {
            setIframeUrl(fallbackRes.data.embedUrl);
            setViewMode('iframe');
          } else {
            setError('This file format cannot be previewed inline.');
          }
        }
      } catch (err) {
        if (cancelled) return;

        // Parse arraybuffer error JSON if backend returned an error payload
        let errMessage = err.message || 'Failed to load study material.';
        let previewAvailable = false;

        if (err.response?.data instanceof ArrayBuffer) {
          try {
            const parsed = JSON.parse(new TextDecoder('utf-8').decode(err.response.data));
            if (parsed.error) errMessage = parsed.error;
            if (parsed.previewAvailable) previewAvailable = true;
          } catch (_) {}
        } else if (err.response?.data?.error) {
          errMessage = err.response.data.error;
          previewAvailable = Boolean(err.response.data.previewAvailable);
        }

        if (previewAvailable) {
          try {
            const fallbackRes = await materialAPI.getMaterialViewerFallback(material.id);
            if (!cancelled && fallbackRes.data?.embedUrl) {
              setIframeUrl(fallbackRes.data.embedUrl);
              setViewMode('iframe');
              setLoading(false);
              return;
            }
          } catch (_) {}
        }

        setError(errMessage);
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    loadMaterial();

    return () => {
      cancelled = true;
      if (loadedPdf) {
        try {
          loadedPdf.destroy();
        } catch (_) {}
      }
    };
  }, [material, computeFitScale]);

  // Keep PDF fitted to screen width on orientation change or window resize when in auto-fit mode
  useEffect(() => {
    if (viewMode !== 'pdf') return;
    const container = scrollContainerRef.current;
    if (!container) return;

    const handleResize = () => {
      const width = container.clientWidth;
      // Ignore height-only changes (e.g. mobile browser address bar show/hide during scroll)
      if (!width || width === lastContainerWidthRef.current) return;
      lastContainerWidthRef.current = width;

      const fit = computeFitScale(basePageWidthRef.current);
      setMinScale(Math.max(0.25, Math.min(0.5, fit)));

      if (isFitToWidthRef.current) {
        setScale(fit);
      }
    };

    lastContainerWidthRef.current = container.clientWidth;

    let observer = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(handleResize);
      observer.observe(container);
    }
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);

    return () => {
      if (observer) observer.disconnect();
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, [viewMode, computeFitScale]);

  // Apply focal-point scroll offset synchronously after React commits the new scaled page sizes
  useLayoutEffect(() => {
    const pending = pendingScrollRef.current;
    if (!pending) return;
    pendingScrollRef.current = null;
    const container = scrollContainerRef.current;
    if (container) {
      container.scrollLeft = Math.max(0, pending.left);
      container.scrollTop = Math.max(0, pending.top);
    }
  }, [scale]);

  // Smooth two-finger pinch-to-zoom and double-tap zoom for mobile PDF viewing
  useEffect(() => {
    if (viewMode !== 'pdf') return;
    const container = scrollContainerRef.current;
    const wrapper = pagesWrapperRef.current;
    if (!container || !wrapper) return;

    const getDistance = (t1, t2) => Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
    const getMidpoint = (t1, t2) => ({
      x: (t1.clientX + t2.clientX) / 2,
      y: (t1.clientY + t2.clientY) / 2
    });

    let pinchState = null;
    let lastTap = { time: 0, x: 0, y: 0 };
    let touchStartSingle = null;

    const onTouchStart = (e) => {
      if (e.touches.length === 2) {
        touchStartSingle = null;
        const [t1, t2] = e.touches;
        const dist = getDistance(t1, t2);
        const mid = getMidpoint(t1, t2);
        const wrapperRect = wrapper.getBoundingClientRect();
        const originX = mid.x - wrapperRect.left;
        const originY = mid.y - wrapperRect.top;

        pinchState = {
          initialDistance: dist || 1,
          startScale: scaleRef.current,
          targetScale: scaleRef.current,
          originX,
          originY,
          lastMidX: mid.x,
          lastMidY: mid.y
        };
        wrapper.style.transformOrigin = `${originX}px ${originY}px`;
        wrapper.style.willChange = 'transform';
      } else if (e.touches.length === 1 && !pinchState) {
        const t = e.touches[0];
        touchStartSingle = { x: t.clientX, y: t.clientY, time: Date.now() };
      }
    };

    const onTouchMove = (e) => {
      if (e.touches.length === 2 && pinchState) {
        e.preventDefault();
        const [t1, t2] = e.touches;
        const dist = getDistance(t1, t2);
        const mid = getMidpoint(t1, t2);
        const ratio = dist / pinchState.initialDistance;
        const targetScale = clamp(
          Number((pinchState.startScale * ratio).toFixed(3)),
          minScaleRef.current,
          MAX_SCALE
        );
        const visualRatio = targetScale / pinchState.startScale;

        pinchState.targetScale = targetScale;
        pinchState.lastMidX = mid.x;
        pinchState.lastMidY = mid.y;
        wrapper.style.transform = `scale(${visualRatio})`;
      } else if (e.touches.length === 1 && touchStartSingle) {
        const t = e.touches[0];
        if (Math.hypot(t.clientX - touchStartSingle.x, t.clientY - touchStartSingle.y) > 10) {
          touchStartSingle = null;
        }
      }
    };

    const finishPinch = () => {
      if (!pinchState) return;
      const { startScale, targetScale, originX, originY, lastMidX, lastMidY } = pinchState;
      pinchState = null;

      wrapper.style.transform = '';
      wrapper.style.transformOrigin = '';
      wrapper.style.willChange = '';

      const finalScale = Number(targetScale.toFixed(2));
      if (Math.abs(finalScale - startScale) < 0.01) return;

      const ratio = finalScale / startScale;
      const containerRect = container.getBoundingClientRect();
      const viewX = lastMidX - containerRect.left;
      const viewY = lastMidY - containerRect.top;

      pendingScrollRef.current = {
        left: originX * ratio - viewX,
        top: originY * ratio - viewY
      };

      const fit = computeFitScale(basePageWidthRef.current);
      setIsFitToWidth(Math.abs(finalScale - fit) <= 0.02);
      setScale(finalScale);
    };

    const onTouchEnd = (e) => {
      if (pinchState && e.touches.length < 2) {
        finishPinch();
        return;
      }

      if (e.touches.length === 0 && touchStartSingle) {
        const now = Date.now();
        const { x, y } = touchStartSingle;
        touchStartSingle = null;

        if (
          now - lastTap.time < 300 &&
          Math.hypot(x - lastTap.x, y - lastTap.y) < 28
        ) {
          lastTap = { time: 0, x: 0, y: 0 };
          const fit = computeFitScale(basePageWidthRef.current);
          const current = scaleRef.current;
          const isNearFit = current <= fit * 1.15;
          const targetScale = isNearFit
            ? clamp(Number((Math.max(fit * 2, 1.0)).toFixed(2)), fit, MAX_SCALE)
            : fit;

          if (Math.abs(targetScale - current) >= 0.01) {
            const wrapperRect = wrapper.getBoundingClientRect();
            const containerRect = container.getBoundingClientRect();
            const originX = x - wrapperRect.left;
            const originY = y - wrapperRect.top;
            const viewX = x - containerRect.left;
            const viewY = y - containerRect.top;
            const ratio = targetScale / current;

            pendingScrollRef.current = {
              left: isNearFit ? originX * ratio - viewX : 0,
              top: originY * ratio - viewY
            };
            setIsFitToWidth(!isNearFit);
            setScale(targetScale);
          }
        } else {
          lastTap = { time: now, x, y };
        }
      }
    };

    const onTouchCancel = () => {
      touchStartSingle = null;
      finishPinch();
    };

    container.addEventListener('touchstart', onTouchStart, { passive: true });
    container.addEventListener('touchmove', onTouchMove, { passive: false });
    container.addEventListener('touchend', onTouchEnd, { passive: true });
    container.addEventListener('touchcancel', onTouchCancel, { passive: true });

    return () => {
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('touchend', onTouchEnd);
      container.removeEventListener('touchcancel', onTouchCancel);
      wrapper.style.transform = '';
      wrapper.style.transformOrigin = '';
      wrapper.style.willChange = '';
    };
  }, [viewMode, computeFitScale]);

  const scrollToPage = useCallback((pageNum) => {
    const clamped = Math.max(1, Math.min(numPages, pageNum));
    setCurrentPage(clamped);
    const el = scrollContainerRef.current?.querySelector(`[data-page-number="${clamped}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [numPages]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement && modalRootRef.current?.requestFullscreen) {
      modalRootRef.current.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
    } else {
      setIsFullscreen((prev) => !prev);
    }
  };

  if (!material) return null;

  return ReactDOM.createPortal(
    <div
      ref={modalRootRef}
      className="fixed inset-0 z-[9999] flex flex-col bg-slate-950/90 backdrop-blur-md material-viewer-protected select-none"
      onContextMenu={(e) => e.preventDefault()}
    >
      <style>{`@media print { .material-viewer-protected { display: none !important; } }`}</style>

      {/* Top Viewer Toolbar (NO download / print / external open options) */}
      <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 px-3 py-2 sm:px-4 md:px-6 sm:py-3 bg-slate-900 border-b border-slate-800 text-white shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-indigo-500/20 border border-indigo-500/30 text-indigo-400 flex items-center justify-center shrink-0">
            <FileText className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-white truncate max-w-[220px] sm:max-w-md">
              {material.title}
            </h3>
            <div className="flex items-center gap-2 text-[10px] font-bold text-slate-400">
              {material.subject && (
                <span className="uppercase tracking-wider text-indigo-400">
                  {material.subject === 'Social' ? 'Social Studies' : material.subject}
                </span>
              )}
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/20">
                <Lock className="w-2.5 h-2.5" />
                View Only
              </span>
            </div>
          </div>
        </div>

        {/* Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {viewMode === 'pdf' && numPages > 0 && (
            <div className="hidden sm:flex items-center gap-1 bg-slate-800 rounded-xl px-2 py-1 border border-slate-700">
              <button
                type="button"
                onClick={() => scrollToPage(currentPage - 1)}
                disabled={currentPage <= 1}
                className="p-1 rounded-lg hover:bg-slate-700 disabled:opacity-30 transition-colors"
                title="Previous Page"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-bold px-2 tabular-nums">
                {currentPage} / {numPages}
              </span>
              <button
                type="button"
                onClick={() => scrollToPage(currentPage + 1)}
                disabled={currentPage >= numPages}
                className="p-1 rounded-lg hover:bg-slate-700 disabled:opacity-30 transition-colors"
                title="Next Page"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {(viewMode === 'pdf' || viewMode === 'image') && (
            <div className="flex items-center gap-1 bg-slate-800 rounded-xl px-2 py-1 border border-slate-700">
              <button
                type="button"
                onClick={() => {
                  setIsFitToWidth(false);
                  setScale((s) => Math.max(minScale, Number((s - ZOOM_STEP).toFixed(2))));
                }}
                disabled={scale <= minScale}
                className="p-1 rounded-lg hover:bg-slate-700 disabled:opacity-30 transition-colors"
                title="Zoom Out"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              {viewMode === 'pdf' ? (
                <button
                  type="button"
                  onClick={fitToScreenWidth}
                  className="text-xs font-bold px-1.5 w-12 text-center tabular-nums rounded-md hover:bg-slate-700 hover:text-indigo-300 transition-colors"
                  title="Fit to Screen Width"
                >
                  {Math.round(scale * 100)}%
                </button>
              ) : (
                <span className="text-xs font-bold px-1.5 w-12 text-center tabular-nums">
                  {Math.round(scale * 100)}%
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  setIsFitToWidth(false);
                  setScale((s) => Math.min(MAX_SCALE, Number((s + ZOOM_STEP).toFixed(2))));
                }}
                disabled={scale >= MAX_SCALE}
                className="p-1 rounded-lg hover:bg-slate-700 disabled:opacity-30 transition-colors"
                title="Zoom In"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={toggleFullscreen}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 transition-colors"
            title="Toggle Fullscreen"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors"
          >
            <X className="w-4 h-4" />
            <span className="hidden sm:inline">Close</span>
          </button>
        </div>
      </div>

      {/* Document Viewport */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-auto overscroll-contain p-2 sm:p-4 md:p-6 bg-slate-900/60"
        onContextMenu={(e) => e.preventDefault()}
      >
        {loading && (
          <div className="h-full flex flex-col items-center justify-center text-slate-300 gap-3">
            <Loader2 className="w-9 h-9 animate-spin text-indigo-400" />
            <p className="text-xs font-bold tracking-wide">Loading study material...</p>
          </div>
        )}

        {!loading && error && (
          <div className="max-w-md mx-auto mt-16 bg-slate-900 border border-rose-500/30 rounded-2xl p-6 text-center text-slate-200 space-y-3 shadow-2xl">
            <AlertCircle className="w-10 h-10 text-rose-400 mx-auto" />
            <h4 className="font-extrabold text-base">Unable to Open Material</h4>
            <p className="text-xs text-slate-400 leading-relaxed">{error}</p>
            <button
              type="button"
              onClick={onClose}
              className="mt-2 px-5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white"
            >
              Close Viewer
            </button>
          </div>
        )}

        {!loading && !error && viewMode === 'pdf' && pdfDoc && (
          <div ref={pagesWrapperRef} className="w-fit min-w-full space-y-3 sm:space-y-5 pb-8">
            {Array.from({ length: numPages }, (_, idx) => (
              <PdfPageCanvas
                key={idx + 1}
                pdfDoc={pdfDoc}
                pageNumber={idx + 1}
                scale={scale}
                defaultPageSize={defaultPageSize}
                onVisible={setCurrentPage}
              />
            ))}
          </div>
        )}

        {!loading && !error && viewMode === 'image' && imageBuffer && (
          <ProtectedImageCanvas buffer={imageBuffer} mimeType={imageMime} scale={scale} />
        )}

        {!loading && !error && viewMode === 'text' && (
          <div className="max-w-4xl mx-auto bg-white text-slate-800 rounded-2xl p-6 md:p-8 shadow-2xl border border-slate-200 select-none">
            <pre className="whitespace-pre-wrap break-words font-mono text-xs md:text-sm leading-relaxed select-none">
              {textContent}
            </pre>
          </div>
        )}

        {!loading && !error && viewMode === 'iframe' && iframeUrl && (
          <div className="relative w-full max-w-6xl mx-auto rounded-2xl overflow-hidden bg-white shadow-2xl border border-slate-700" style={{ height: 'calc(100vh - 110px)' }}>
            {/* Shield top-right pop-out icon area in Google Drive preview */}
            <div
              className="absolute top-0 right-0 w-16 h-16 z-20 cursor-default"
              onClick={(e) => e.preventDefault()}
              onContextMenu={(e) => e.preventDefault()}
              title="Protected View"
            />
            <iframe
              src={iframeUrl}
              title={material.title}
              className="w-full h-full border-0"
              sandbox="allow-scripts allow-same-origin allow-forms"
            />
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

export default MaterialViewerModal;
