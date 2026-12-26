import React, { useState, useEffect, useCallback } from 'react';
import MultiClassSelect, {
  toClassArray,
  formatClassSelection
} from './MultiClassSelect';
import CustomSelect from './CustomSelect';
import { liveClassAPI } from '../../services/api';
import { validateGoogleMeetUrl, getSafeGoogleMeetUrl } from '../../utils/googleMeetHelper';
import {
  Radio,
  ExternalLink,
  Copy,
  Check,
  Pencil,
  Trash2,
  Eye,
  EyeOff,
  Save,
  RefreshCw,
  AlertCircle,
  CheckCircle,
  X,
  Plus,
  Video
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

const VISIBILITY_OPTIONS = [
  { value: 'Public', label: 'Public (All Students)' },
  { value: 'Premium Only', label: 'Premium Subscribers Only' }
];

const formatSubjectLabel = (sub) => {
  if (!sub) return '';
  const upper = sub.toUpperCase();
  if (upper === 'SOCIAL' || upper === 'SOCIAL STUDIES') return 'Social Studies';
  return upper.charAt(0) + upper.slice(1).toLowerCase();
};

const createInitialForm = () => ({
  title: '',
  live_stream_url: '',
  classes: ['All Classes'],
  visibility: 'Public',
  description: '',
  is_published: true
});

const SubjectLiveClassPanel = ({ subject, onActiveCountChange }) => {
  const displaySubject = formatSubjectLabel(subject);

  const [liveClasses, setLiveClasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(createInitialForm);
  const [errorMessage, setErrorMessage] = useState('');
  const [toast, setToast] = useState(null);
  const [copiedId, setCopiedId] = useState(null);

  const showToast = (message) => {
    setToast(message);
    setTimeout(() => setToast(null), 4000);
  };

  const fetchSubjectLiveClasses = useCallback(async () => {
    if (!subject) return;
    setLoading(true);
    try {
      const response = await liveClassAPI.getLiveClasses(subject);
      const list = response.data?.liveClasses || [];
      setLiveClasses(list);
      if (onActiveCountChange) {
        onActiveCountChange(list.filter((item) => item.is_published).length);
      }
      setErrorMessage('');
    } catch (err) {
      console.error('Failed to fetch subject live classes:', err);
      setErrorMessage(err.response?.data?.error || 'Failed to load live class links.');
    } finally {
      setLoading(false);
    }
  }, [subject, onActiveCountChange]);

  useEffect(() => {
    fetchSubjectLiveClasses();
  }, [fetchSubjectLiveClasses]);

  const resetForm = () => {
    setEditingId(null);
    setForm(createInitialForm());
    setErrorMessage('');
  };

  const handleEdit = (item) => {
    setEditingId(item.id);
    setForm({
      title: item.title || '',
      live_stream_url: item.live_stream_url || '',
      classes: toClassArray(item.class || 'All Classes'),
      visibility: item.visibility || 'Public',
      description: item.description || '',
      is_published: Boolean(item.is_published)
    });
    setErrorMessage('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage('');

    if (!form.title.trim()) {
      setErrorMessage('Please enter a title for the live class.');
      return;
    }

    const urlCheck = validateGoogleMeetUrl(form.live_stream_url);
    if (!urlCheck.valid) {
      setErrorMessage(urlCheck.error);
      return;
    }

    const payload = {
      title: form.title.trim(),
      live_stream_url: urlCheck.url,
      subject: displaySubject === 'Social Studies' ? 'Social' : displaySubject,
      class: formatClassSelection(form.classes) || 'All Classes',
      visibility: form.visibility,
      description: form.description.trim(),
      is_published: Boolean(form.is_published)
    };

    setSaving(true);
    try {
      if (editingId) {
        await liveClassAPI.updateLiveClass(editingId, payload);
        showToast(`${displaySubject} live class link updated!`);
      } else {
        await liveClassAPI.createLiveClass(payload);
        showToast(`${displaySubject} Google Meet link saved!`);
      }
      resetForm();
      await fetchSubjectLiveClasses();
    } catch (err) {
      console.error('Failed to save subject live class:', err);
      setErrorMessage(err.response?.data?.error || 'Failed to save live class link.');
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePublished = async (item) => {
    try {
      await liveClassAPI.updateLiveClass(item.id, {
        is_published: !item.is_published
      });
      showToast(
        !item.is_published
          ? `${displaySubject} live class is now visible to students!`
          : `${displaySubject} live class hidden from students.`
      );
      await fetchSubjectLiveClasses();
    } catch (err) {
      setErrorMessage(err.response?.data?.error || 'Failed to update status.');
    }
  };

  const handleDelete = async (item) => {
    if (!window.confirm(`Delete live class "${item.title}"? Students will no longer see this link.`)) {
      return;
    }
    try {
      await liveClassAPI.deleteLiveClass(item.id);
      if (editingId === item.id) {
        resetForm();
      }
      showToast('Live class link deleted.');
      await fetchSubjectLiveClasses();
    } catch (err) {
      setErrorMessage(err.response?.data?.error || 'Failed to delete live class link.');
    }
  };

  const handleCopyLink = async (item) => {
    const safeUrl = getSafeGoogleMeetUrl(item.live_stream_url);
    if (!safeUrl) return;
    try {
      await navigator.clipboard.writeText(safeUrl);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      showToast('Could not copy link automatically.');
    }
  };

  const activeCount = liveClasses.filter((item) => item.is_published).length;

  return (
    <div className="space-y-6 font-sans relative">
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 40, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            className="fixed bottom-6 right-6 z-50 flex items-center gap-3 bg-emerald-50 border border-emerald-200 text-emerald-700 px-5 py-3.5 rounded-2xl shadow-2xl"
          >
            <CheckCircle className="w-5 h-5 shrink-0" />
            <span className="text-xs font-black tracking-wide">{toast}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {errorMessage && (
        <div className="p-4 rounded-2xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-bold shadow-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Add / Edit Live Class Card */}
      <div className="rounded-3xl bg-white dark:bg-[#0f172a]/95 border border-slate-200 dark:border-indigo-950/25 shadow-saas overflow-visible relative">
        <div className="h-1.5 bg-gradient-to-r from-rose-500 via-red-500 to-indigo-600 rounded-t-3xl" />

        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h3 className="text-sm sm:text-base font-black text-slate-800 dark:text-white flex items-center gap-2">
                {editingId ? (
                  <Pencil className="w-4 h-4 text-indigo-600" />
                ) : (
                  <Plus className="w-4 h-4 text-rose-500" />
                )}
                {editingId
                  ? `Edit ${displaySubject} Live Class Link`
                  : `Add ${displaySubject} Google Meet Live Class`}
              </h3>
              <p className="text-[11px] font-semibold text-slate-400 mt-0.5">
                Students browsing the <strong>{displaySubject}</strong> section will see this link and be directed to Google Meet when they click it.
              </p>
            </div>

            <div className="flex items-center gap-2">
              {activeCount > 0 && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-50 border border-rose-200 text-rose-600 text-[10px] font-black uppercase tracking-wider">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                  {activeCount} Live
                </span>
              )}
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-bold"
                >
                  <X className="w-3.5 h-3.5" />
                  Cancel Edit
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-bold">
            <div className="space-y-1.5">
              <label className="text-[10px] text-slate-500 uppercase tracking-wider block">
                Live Class Title *
              </label>
              <input
                type="text"
                value={form.title}
                onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                placeholder={`e.g., ${displaySubject} Live Doubt Clearing`}
                required
                className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-950 transition-all"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] text-slate-500 uppercase tracking-wider block">
                Google Meet Link *
              </label>
              <input
                type="text"
                value={form.live_stream_url}
                onChange={(e) => setForm((prev) => ({ ...prev, live_stream_url: e.target.value }))}
                placeholder="https://meet.google.com/abc-defg-hij"
                required
                className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-950 transition-all"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] text-slate-500 uppercase tracking-wider block">
                Target Classes
              </label>
              <MultiClassSelect
                value={form.classes}
                onChange={(classes) => setForm((prev) => ({ ...prev, classes }))}
                placeholder="All Classes"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] text-slate-500 uppercase tracking-wider block">
                Who Can Join
              </label>
              <CustomSelect
                value={form.visibility}
                onChange={(val) => setForm((prev) => ({ ...prev, visibility: val }))}
                options={VISIBILITY_OPTIONS}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] text-slate-500 uppercase tracking-wider block">
                Schedule / Notes (Optional)
              </label>
              <input
                type="text"
                value={form.description}
                onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                placeholder="e.g., Today at 5:00 PM IST — Bring your textbook"
                className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-950 transition-all"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] text-slate-500 uppercase tracking-wider block">
                Portal Display Status
              </label>
              <div className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 min-h-[44px]">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  {form.is_published ? 'Visible in Student Portal' : 'Hidden (Draft)'}
                </span>
                <label className="relative inline-flex items-center cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={form.is_published}
                    onChange={() => setForm((prev) => ({ ...prev, is_published: !prev.is_published }))}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-200 dark:bg-slate-700 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-rose-500" />
                </label>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-3 flex-wrap">
            {getSafeGoogleMeetUrl(form.live_stream_url) && (
              <a
                href={getSafeGoogleMeetUrl(form.live_stream_url)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 text-slate-700 dark:text-slate-200 font-bold text-xs transition-all"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Test Meet Link
              </a>
            )}
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 py-2.5 px-6 rounded-xl bg-gradient-to-r from-rose-500 to-red-600 hover:from-rose-600 hover:to-red-700 disabled:opacity-50 text-white font-black text-xs uppercase tracking-wider shadow-md shadow-rose-500/20 transition-all"
            >
              {saving ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  <Save className="w-3.5 h-3.5" />
                  {editingId ? 'Update Live Class' : 'Save Live Class Link'}
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      {/* Saved Subject Live Classes */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2 px-1">
          <h4 className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
            <Video className="w-4 h-4 text-rose-500" />
            {displaySubject} Live Class Links ({liveClasses.length})
          </h4>
          <button
            type="button"
            onClick={fetchSubjectLiveClasses}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 text-slate-600 dark:text-slate-300 text-[11px] font-bold"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {loading ? (
          <div className="bg-white dark:bg-[#0f172a]/95 rounded-3xl border border-slate-200 dark:border-indigo-950/25 p-10 text-center shadow-saas">
            <RefreshCw className="w-6 h-6 text-indigo-500 animate-spin mx-auto mb-2" />
            <p className="text-xs font-bold text-slate-400">Loading {displaySubject} live class links...</p>
          </div>
        ) : liveClasses.length === 0 ? (
          <div className="bg-white dark:bg-[#0f172a]/95 rounded-3xl border border-slate-200 dark:border-indigo-950/25 p-8 text-center shadow-saas space-y-2">
            <div className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-500 flex items-center justify-center mx-auto">
              <Radio className="w-5 h-5" />
            </div>
            <h5 className="text-sm font-black text-slate-800 dark:text-white">
              No live class link for {displaySubject} yet
            </h5>
            <p className="text-xs font-semibold text-slate-400 max-w-md mx-auto">
              Paste your Google Meet link in the form above to display it inside the {displaySubject} section of the Student Portal.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3">
            {liveClasses.map((item) => {
              const safeUrl = getSafeGoogleMeetUrl(item.live_stream_url);
              return (
                <div
                  key={item.id}
                  className={`bg-white dark:bg-[#0f172a]/95 rounded-2xl border p-4 sm:p-5 shadow-saas flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-all ${
                    item.is_published
                      ? 'border-rose-200/90 dark:border-rose-900/50'
                      : 'border-slate-200 dark:border-slate-800 opacity-80'
                  }`}
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {item.is_published ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-rose-600 text-[10px] font-black uppercase tracking-wider">
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                          Live on Portal
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-500 text-[10px] font-black uppercase tracking-wider">
                          Hidden
                        </span>
                      )}

                      <span className="px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-600 text-[10px] font-black uppercase tracking-wider">
                        {item.class || 'All Classes'}
                      </span>

                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${
                          item.visibility === 'Public'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            : 'bg-amber-50 border-amber-200 text-amber-700'
                        }`}
                      >
                        {item.visibility === 'Public' ? 'Free / All Students' : 'Premium Only'}
                      </span>
                    </div>

                    <h5 className="text-sm sm:text-base font-black text-slate-800 dark:text-white truncate">
                      {item.title}
                    </h5>

                    {item.description && (
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        {item.description}
                      </p>
                    )}

                    {safeUrl && (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline break-all"
                      >
                        {safeUrl}
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </a>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {safeUrl && (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 py-2 px-3 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-black transition-all shadow-sm"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open Meet
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => handleCopyLink(item)}
                      className="inline-flex items-center gap-1.5 py-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all"
                    >
                      {copiedId === item.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTogglePublished(item)}
                      className="inline-flex items-center gap-1.5 py-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all"
                    >
                      {item.is_published ? (
                        <>
                          <EyeOff className="w-3.5 h-3.5" />
                          Hide
                        </>
                      ) : (
                        <>
                          <Eye className="w-3.5 h-3.5" />
                          Show
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleEdit(item)}
                      className="inline-flex items-center gap-1.5 py-2 px-3 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold transition-all"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(item)}
                      className="inline-flex items-center gap-1.5 py-2 px-3 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-bold transition-all"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default SubjectLiveClassPanel;
