import React, { useState, useEffect } from 'react';
import { videoAPI } from '../../services/api';
import CustomSelect from '../dashboard/CustomSelect';
import MultiClassSelect, {
  STANDARD_CLASS_OPTIONS,
  toClassArray,
  formatClassSelection
} from '../dashboard/MultiClassSelect';
import {
  ListVideo,
  Search,
  CheckSquare,
  Square,
  Loader2,
  AlertCircle,
  Clock,
  Upload
} from 'lucide-react';

const SUBJECT_OPTIONS = [
  { value: 'Telugu', label: 'Telugu' },
  { value: 'Hindi', label: 'Hindi' },
  { value: 'English', label: 'English' },
  { value: 'Maths', label: 'Maths' },
  { value: 'Physics', label: 'Physics' },
  { value: 'Chemistry', label: 'Chemistry' },
  { value: 'Biology', label: 'Biology' },
  { value: 'Social', label: 'Social Studies' }
];

const PlaylistImportPanel = ({
  initialUrl = '',
  subject = '',
  allowSubjectSelect = false,
  defaultClass = 'Class 6',
  onSuccess,
  onCancel
}) => {
  const [playlistUrl, setPlaylistUrl] = useState(initialUrl);
  const [selectedSubject, setSelectedSubject] = useState(subject);
  const [videoClasses, setVideoClasses] = useState(() => toClassArray(defaultClass || 'Class 6'));
  const [chapter, setChapter] = useState('');
  const [visibility, setVisibility] = useState('Premium Only');
  const [description, setDescription] = useState('');

  const [fetching, setFetching] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');

  const [playlistData, setPlaylistData] = useState(null);
  const [playlistTitle, setPlaylistTitle] = useState('');
  const [selectedIds, setSelectedIds] = useState(new Set());

  useEffect(() => {
    if (subject) setSelectedSubject(subject);
  }, [subject]);

  useEffect(() => {
    if (initialUrl && initialUrl.trim()) {
      setPlaylistUrl(initialUrl);
      handleFetchPlaylist(initialUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialUrl]);

  const handleFetchPlaylist = async (overrideUrl) => {
    const targetUrl = (typeof overrideUrl === 'string' ? overrideUrl : playlistUrl).trim();
    if (!targetUrl) {
      setError('Please enter a YouTube playlist URL.');
      return;
    }

    setFetching(true);
    setError('');
    try {
      const response = await videoAPI.fetchPlaylist(targetUrl);
      const data = response.data;
      setPlaylistData(data);
      setPlaylistTitle(data.playlistTitle || 'YouTube Playlist');
      setSelectedIds(new Set((data.videos || []).map((v) => v.videoId)));
    } catch (err) {
      setPlaylistData(null);
      setError(
        err.response?.data?.error ||
          err.message ||
          'Could not fetch playlist videos. Ensure the playlist is Public or Unlisted.'
      );
    } finally {
      setFetching(false);
    }
  };

  const toggleVideo = (videoId) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(videoId)) next.delete(videoId);
      else next.add(videoId);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (!playlistData?.videos) return;
    if (selectedIds.size === playlistData.videos.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(playlistData.videos.map((v) => v.videoId)));
    }
  };

  const handleImportSubmit = async (e) => {
    e.preventDefault();
    if (!selectedSubject) {
      setError('Please select a subject.');
      return;
    }
    if (!videoClasses || videoClasses.length === 0) {
      setError('Please select at least one class.');
      return;
    }
    if (!playlistData || selectedIds.size === 0) {
      setError('Please fetch a playlist and select at least one video to upload.');
      return;
    }

    const videosToUpload = playlistData.videos.filter((v) => selectedIds.has(v.videoId));

    setImporting(true);
    setError('');
    try {
      const res = await videoAPI.createPlaylist({
        playlist_url: playlistUrl,
        playlist_id: playlistData.playlistId,
        playlist_title: playlistTitle.trim() || playlistData.playlistTitle,
        subject: selectedSubject,
        class: formatClassSelection(videoClasses),
        chapter: chapter.trim(),
        description: description.trim(),
        visibility,
        videos: videosToUpload,
        is_published: true
      });
      if (onSuccess) {
        onSuccess(res.data);
      }
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to import playlist videos.');
    } finally {
      setImporting(false);
    }
  };

  const totalFetched = playlistData?.videos?.length || 0;
  const allSelected = totalFetched > 0 && selectedIds.size === totalFetched;

  return (
    <form onSubmit={handleImportSubmit} className="space-y-4 py-3 text-xs font-bold">
      {/* Playlist URL + Fetch Button */}
      <div className="space-y-1.5">
        <label className="text-[10px] text-slate-450 uppercase tracking-wider block">
          YouTube Playlist Link *
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="url"
            placeholder="https://www.youtube.com/playlist?list=PL..."
            value={playlistUrl}
            onChange={(e) => setPlaylistUrl(e.target.value)}
            className="flex-1 p-3 rounded-xl border border-slate-200 dark:border-slate-850 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 transition-all duration-200"
          />
          <button
            type="button"
            disabled={fetching}
            onClick={() => handleFetchPlaylist()}
            className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500 disabled:opacity-50 text-white text-[11px] font-black tracking-wide transition-colors shrink-0"
          >
            {fetching ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Fetching...
              </>
            ) : (
              <>
                <Search className="w-4 h-4" />
                Fetch Playlist
              </>
            )}
          </button>
        </div>
        <p className="text-[10px] font-semibold text-slate-400">
          Works with any public or unlisted YouTube playlist URL — no API key needed.
        </p>
      </div>

      {/* Common Metadata Fields */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="space-y-1.5">
          <label className="text-[10px] text-slate-450 uppercase tracking-wider block">
            Subject *
          </label>
          {allowSubjectSelect ? (
            <CustomSelect
              value={selectedSubject}
              onChange={setSelectedSubject}
              options={SUBJECT_OPTIONS}
              placeholder="Select Subject"
              className="!py-2.5 bg-slate-50 dark:bg-slate-900 border-slate-205 dark:border-slate-850"
            />
          ) : (
            <input
              type="text"
              value={selectedSubject}
              disabled
              className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-850/60 bg-slate-100 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 cursor-not-allowed opacity-80"
            />
          )}
        </div>

        <div className="space-y-1.5">
          <label className="text-[10px] text-slate-450 uppercase tracking-wider block">
            Classes *
          </label>
          <MultiClassSelect
            value={videoClasses}
            onChange={setVideoClasses}
            options={STANDARD_CLASS_OPTIONS}
            className="bg-slate-50 dark:bg-slate-900 border-slate-205 dark:border-slate-850"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-[10px] text-slate-450 uppercase tracking-wider block">
            Unit / Chapter (Optional)
          </label>
          <input
            type="text"
            placeholder="e.g. 1"
            value={chapter}
            onChange={(e) => setChapter(e.target.value)}
            className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-850 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-500 transition-all duration-200"
          />
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-900/40 bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 text-[11px] font-bold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Preview List of Fetched Videos */}
      {playlistData && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 overflow-hidden">
          <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex-1 min-w-0 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-black text-indigo-500 uppercase tracking-widest">
                <ListVideo className="w-3.5 h-3.5" />
                <span>Playlist Detected • {totalFetched} Videos</span>
              </div>
              <input
                type="text"
                value={playlistTitle}
                onChange={(e) => setPlaylistTitle(e.target.value)}
                placeholder="Playlist Display Name"
                className="w-full px-2.5 py-1.5 text-xs font-extrabold rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <button
              type="button"
              onClick={toggleSelectAll}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-black text-slate-700 dark:text-slate-200 shrink-0"
            >
              {allSelected ? (
                <CheckSquare className="w-4 h-4 text-indigo-600" />
              ) : (
                <Square className="w-4 h-4 text-slate-400" />
              )}
              {allSelected ? 'Deselect All' : 'Select All'} ({selectedIds.size}/{totalFetched})
            </button>
          </div>

          <div className="max-h-60 overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800/70">
            {playlistData.videos.map((vid, idx) => {
              const checked = selectedIds.has(vid.videoId);
              return (
                <label
                  key={vid.videoId}
                  className={`flex items-center gap-3 p-2.5 cursor-pointer transition-colors ${
                    checked
                      ? 'bg-indigo-50/60 dark:bg-indigo-950/20'
                      : 'hover:bg-slate-100/70 dark:hover:bg-slate-800/40 opacity-60'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleVideo(vid.videoId)}
                    className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 shrink-0"
                  />
                  <span className="text-[10px] font-black text-slate-400 w-6 text-center shrink-0">
                    #{idx + 1}
                  </span>
                  <img
                    src={vid.thumbnailUrl}
                    alt={vid.title}
                    loading="lazy"
                    className="w-16 h-10 object-cover rounded-lg border border-slate-200 dark:border-slate-800 shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-extrabold text-slate-800 dark:text-slate-100 truncate">
                      {vid.title}
                    </p>
                    <div className="flex items-center gap-2 text-[10px] font-semibold text-slate-400 mt-0.5">
                      {vid.channelTitle && <span className="truncate">{vid.channelTitle}</span>}
                      {vid.durationText && vid.durationText !== 'N/A' && (
                        <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 shrink-0">
                          <Clock className="w-3 h-3" />
                          {vid.durationText}
                        </span>
                      )}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {/* Visibility + Optional Shared Description */}
      <div className="space-y-1.5">
        <label className="text-[10px] text-slate-450 uppercase tracking-wider block">
          Visibility Status
        </label>
        <CustomSelect
          value={visibility}
          onChange={setVisibility}
          options={[
            { value: 'Premium Only', label: 'Premium Only' },
            { value: 'Public', label: 'Public (Free)' }
          ]}
          className="!py-2.5 bg-slate-50 dark:bg-slate-900 border-slate-205 dark:border-slate-850"
        />
      </div>

      {/* Optional Shared Description */}
      <div className="space-y-1.5">
        <label className="text-[10px] text-slate-450 uppercase tracking-wider block">
          Shared Syllabus Description (Optional)
        </label>
        <textarea
          rows="2"
          placeholder="Optional description applied to imported playlist videos..."
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-850 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 transition-all duration-200"
        />
      </div>

      {/* Footer Actions */}
      <div className="pt-4 border-t border-slate-100 dark:border-slate-900 flex items-center justify-end gap-3">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-555 hover:bg-slate-50 dark:hover:bg-slate-900 text-[11px]"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={importing || !playlistData || selectedIds.size === 0}
          className="inline-flex items-center gap-2 py-2.5 px-5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 disabled:opacity-45 text-white shadow-md shadow-indigo-600/10 transition-colors duration-150 text-[11px]"
        >
          {importing ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Importing...
            </>
          ) : (
            <>
              <Upload className="w-4 h-4" />
              Import {selectedIds.size > 0 ? `${selectedIds.size} ` : ''}Playlist Videos
            </>
          )}
        </button>
      </div>
    </form>
  );
};

export default PlaylistImportPanel;
