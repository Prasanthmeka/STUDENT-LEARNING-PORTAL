import React, { useState, useRef } from 'react';
import { X, Crop, Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { cropBoundingBoxFromDataUrl } from '../utils/pdfImageHelper';

/**
 * Interactive modal allowing the admin to drag-select a diagram/structure
 * directly from an uploaded PDF page or image sheet.
 */
const DiagramCropModal = ({ isOpen, pages = [], targetLabel = 'Diagram', onClose, onConfirmCrop }) => {
  const [pageIdx, setPageIdx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [startPt, setStartPt] = useState(null);
  const [endPt, setEndPt] = useState(null);
  const imgRef = useRef(null);

  if (!isOpen || !pages || pages.length === 0) return null;

  const currentPage = pages[Math.min(pageIdx, pages.length - 1)];

  const getRelativePercent = (e) => {
    const rect = imgRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    return { x, y };
  };

  const handleMouseDown = (e) => {
    e.preventDefault();
    const pt = getRelativePercent(e);
    setStartPt(pt);
    setEndPt(pt);
    setDragging(true);
  };

  const handleMouseMove = (e) => {
    if (!dragging) return;
    setEndPt(getRelativePercent(e));
  };

  const handleMouseUp = () => {
    setDragging(false);
  };

  const hasSelection = startPt && endPt && Math.abs(endPt.x - startPt.x) > 0.01 && Math.abs(endPt.y - startPt.y) > 0.01;

  const selectionStyle = hasSelection
    ? {
        left: `${Math.min(startPt.x, endPt.x) * 100}%`,
        top: `${Math.min(startPt.y, endPt.y) * 100}%`,
        width: `${Math.abs(endPt.x - startPt.x) * 100}%`,
        height: `${Math.abs(endPt.y - startPt.y) * 100}%`
      }
    : null;

  const handleApply = async () => {
    if (!hasSelection) return;
    const bbox = [
      Math.round(Math.min(startPt.y, endPt.y) * 1000),
      Math.round(Math.min(startPt.x, endPt.x) * 1000),
      Math.round(Math.max(startPt.y, endPt.y) * 1000),
      Math.round(Math.max(startPt.x, endPt.x) * 1000)
    ];
    const cropped = await cropBoundingBoxFromDataUrl(currentPage, bbox, 2);
    if (cropped) {
      onConfirmCrop(cropped);
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <Crop className="w-4 h-4 text-indigo-500" />
            <div>
              <h3 className="text-sm font-black text-slate-800 dark:text-white">
                Crop Diagram for {targetLabel}
              </h3>
              <p className="text-[11px] font-semibold text-slate-400">
                Click and drag over any chemical structure, reaction, or formula on the page.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-auto p-4 bg-slate-100 dark:bg-slate-950 flex justify-center items-start">
          <div
            className="relative inline-block select-none cursor-crosshair shadow-lg border border-slate-300 dark:border-slate-700 bg-white"
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
          >
            <img
              ref={imgRef}
              src={currentPage}
              alt={`Document page ${pageIdx + 1}`}
              draggable={false}
              className="max-w-full max-h-[65vh] block select-none pointer-events-none"
            />
            {selectionStyle && (
              <div
                style={selectionStyle}
                className="absolute border-2 border-indigo-600 bg-indigo-500/15 pointer-events-none"
              />
            )}
          </div>
        </div>

        <div className="flex items-center justify-between px-6 py-4 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="flex items-center gap-2">
            {pages.length > 1 && (
              <>
                <button
                  type="button"
                  disabled={pageIdx === 0}
                  onClick={() => { setPageIdx((p) => p - 1); setStartPt(null); setEndPt(null); }}
                  className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  Page {pageIdx + 1} / {pages.length}
                </span>
                <button
                  type="button"
                  disabled={pageIdx >= pages.length - 1}
                  onClick={() => { setPageIdx((p) => p + 1); setStartPt(null); setEndPt(null); }}
                  className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="py-2 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!hasSelection}
              onClick={handleApply}
              className="py-2 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-black flex items-center gap-1.5"
            >
              <Check className="w-3.5 h-3.5" />
              Attach Cropped Diagram
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DiagramCropModal;
