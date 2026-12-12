import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Check, X } from 'lucide-react';

export const STANDARD_CLASS_OPTIONS = [
  'Class 6',
  'Class 7',
  'Class 8',
  'Class 9',
  'Class 10'
];

/**
 * Normalizes a string, comma-separated string, or array of classes into a sorted array.
 */
export function toClassArray(value, availableOptions = STANDARD_CLASS_OPTIONS) {
  if (!value) return [];
  const raw = Array.isArray(value) ? value : String(value).split(',');
  const cleaned = raw
    .map((item) => String(item ?? '').trim())
    .filter(Boolean);

  if (cleaned.some((item) => item.toLowerCase() === 'all classes' || item.toLowerCase() === 'all')) {
    return ['All Classes'];
  }

  const seen = new Set();
  const unique = [];
  for (const item of cleaned) {
    const matched = availableOptions.find((opt) => opt.toLowerCase() === item.toLowerCase()) || item;
    const key = matched.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(matched);
    }
  }

  return unique.sort((a, b) => {
    const idxA = availableOptions.indexOf(a);
    const idxB = availableOptions.indexOf(b);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return a.localeCompare(b);
  });
}

/**
 * Formats selected classes into the backend-compatible string representation.
 */
export function formatClassSelection(value, availableOptions = STANDARD_CLASS_OPTIONS) {
  const arr = toClassArray(value, availableOptions);
  if (arr.length === 0) return '';
  if (arr.includes('All Classes')) return 'All Classes';
  return arr.join(', ');
}

const MultiClassSelect = ({
  value,
  onChange,
  options = STANDARD_CLASS_OPTIONS,
  includeAllOption = true,
  placeholder = 'Select classes (multi-select)...',
  className = '',
  direction = 'down',
  variant = 'light',
  disabled = false
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const selectedList = toClassArray(value, options);
  const isAllSelected = selectedList.includes('All Classes');
  const isDarkVariant = variant === 'dark';

  const emitChange = (nextArray) => {
    onChange(nextArray);
  };

  const handleToggleAll = () => {
    if (disabled) return;
    if (isAllSelected) {
      emitChange([]);
    } else {
      emitChange(['All Classes']);
    }
  };

  const handleToggleOption = (option) => {
    if (disabled) return;
    const withoutAll = selectedList.filter((item) => item !== 'All Classes');
    const exists = withoutAll.includes(option);
    const next = exists
      ? withoutAll.filter((item) => item !== option)
      : toClassArray([...withoutAll, option], options);
    emitChange(next);
  };

  const handleRemoveChip = (e, option) => {
    e.stopPropagation();
    if (disabled) return;
    emitChange(selectedList.filter((item) => item !== option));
  };

  const handleSelectAllSpecific = () => {
    if (disabled) return;
    emitChange([...options]);
  };

  const handleClear = () => {
    if (disabled) return;
    emitChange([]);
  };

  const triggerClasses = isDarkVariant
    ? 'w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-white/15 bg-black/25 text-white focus:outline-none focus:border-indigo-400 transition-all duration-150 text-left min-h-[44px]'
    : `w-full flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-205 dark:border-slate-855 bg-slate-50/50 dark:bg-slate-950/50 text-slate-755 dark:text-slate-200 focus:outline-none focus:border-indigo-500 transition-all duration-150 text-left min-h-[44px] ${className}`;

  const menuClasses = isDarkVariant
    ? `absolute z-50 left-0 right-0 w-full bg-[#1e1e2b] border border-white/15 rounded-xl shadow-2xl py-1.5 ${
        direction === 'up' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
      }`
    : `absolute z-50 left-0 right-0 w-full bg-white dark:bg-slate-955 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl py-1.5 ${
        direction === 'up' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
      }`;

  return (
    <div className="relative w-full" ref={containerRef}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setIsOpen((prev) => !prev)}
        className={`${triggerClasses} ${disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
        aria-expanded={isOpen}
      >
        <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
          {selectedList.length === 0 ? (
            <span className={isDarkVariant ? 'text-white/50 text-sm' : 'text-slate-400 dark:text-slate-500 truncate'}>
              {placeholder}
            </span>
          ) : (
            selectedList.map((cls) => (
              <span
                key={cls}
                className={
                  isDarkVariant
                    ? 'inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-500/25 border border-indigo-400/40 text-indigo-200 text-xs font-semibold'
                    : 'inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-[11px] font-extrabold'
                }
              >
                <span>{cls}</span>
                {!disabled && (
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={(e) => handleRemoveChip(e, cls)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        handleRemoveChip(e, cls);
                      }
                    }}
                    className={
                      isDarkVariant
                        ? 'hover:text-white cursor-pointer'
                        : 'hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer'
                    }
                    aria-label={`Remove ${cls}`}
                  >
                    <X className="w-3 h-3" />
                  </span>
                )}
              </span>
            ))
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {selectedList.length > 0 && !isAllSelected && (
            <span
              className={
                isDarkVariant
                  ? 'text-[11px] font-bold text-indigo-300 bg-indigo-500/20 px-1.5 py-0.5 rounded'
                  : 'text-[10px] font-black text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 px-1.5 py-0.5 rounded'
              }
            >
              {selectedList.length}
            </span>
          )}
          <ChevronDown
            className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
              isDarkVariant ? 'text-indigo-300' : 'text-indigo-500'
            } ${isOpen ? 'rotate-180' : ''}`}
          />
        </div>
      </button>

      {isOpen && (
        <div className={menuClasses}>
          <div className="max-h-60 overflow-y-auto divide-y divide-transparent">
            {includeAllOption && (
              <button
                type="button"
                onClick={handleToggleAll}
                className={`w-full flex items-center justify-between px-3.5 py-2 text-xs font-bold transition-colors ${
                  isDarkVariant
                    ? isAllSelected
                      ? 'bg-indigo-500/25 text-indigo-200'
                      : 'text-slate-200 hover:bg-white/10'
                    : isAllSelected
                      ? 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900'
                }`}
              >
                <span>All Classes</span>
                <span
                  className={`w-4 h-4 rounded border flex items-center justify-center ${
                    isAllSelected
                      ? 'bg-indigo-600 border-indigo-600 text-white'
                      : isDarkVariant
                        ? 'border-white/30'
                        : 'border-slate-300 dark:border-slate-700'
                  }`}
                >
                  {isAllSelected && <Check className="w-3 h-3" />}
                </span>
              </button>
            )}

            {includeAllOption && (
              <div className={isDarkVariant ? 'border-t border-white/10 my-1' : 'border-t border-slate-100 dark:border-slate-800 my-1'} />
            )}

            {options.map((opt) => {
              const checked = !isAllSelected && selectedList.includes(opt);
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => handleToggleOption(opt)}
                  className={`w-full flex items-center justify-between px-3.5 py-2 text-xs font-bold transition-colors ${
                    isDarkVariant
                      ? checked
                        ? 'bg-indigo-500/20 text-indigo-200'
                        : 'text-slate-200 hover:bg-white/10'
                      : checked
                        ? 'bg-indigo-50/80 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900'
                  }`}
                >
                  <span>{opt}</span>
                  <span
                    className={`w-4 h-4 rounded border flex items-center justify-center ${
                      checked
                        ? 'bg-indigo-600 border-indigo-600 text-white'
                        : isDarkVariant
                          ? 'border-white/30'
                          : 'border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {checked && <Check className="w-3 h-3" />}
                  </span>
                </button>
              );
            })}
          </div>

          <div
            className={`px-3 pt-2 mt-1 border-t flex items-center justify-between gap-2 text-[11px] font-bold ${
              isDarkVariant ? 'border-white/10 text-slate-300' : 'border-slate-100 dark:border-slate-800 text-slate-500'
            }`}
          >
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSelectAllSpecific}
                className={isDarkVariant ? 'hover:text-indigo-300' : 'hover:text-indigo-600'}
              >
                Select 6–10
              </button>
              <span>•</span>
              <button
                type="button"
                onClick={handleClear}
                className={isDarkVariant ? 'hover:text-rose-300' : 'hover:text-rose-600'}
              >
                Clear
              </button>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="px-2.5 py-1 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-black uppercase tracking-wider"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default MultiClassSelect;
