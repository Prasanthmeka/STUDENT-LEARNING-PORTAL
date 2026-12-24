import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { videoAPI, getApiUrl } from '../services/api';
import PlaylistImportPanel from '../components/video/PlaylistImportPanel';
import MultiClassSelect, { formatClassSelection } from '../components/dashboard/MultiClassSelect';
import { getPlaylistMetaFromVideo } from '../utils/youtubeHelper';
import '../styles/AdminVideos.css';

const AdminVideos = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [videos, setVideos] = useState([]);
  const [selectedPlaylist, setSelectedPlaylist] = useState(() => searchParams.get('playlist') || 'All');
  const [showForm, setShowForm] = useState(false);
  const [uploadMode, setUploadMode] = useState('single');
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    video_type: 'recorded',
    class: [],
    youtube_url: '',
    subject: '',
    visibility: 'Premium Only'
  });
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [selectedVideoIds, setSelectedVideoIds] = useState([]);

  useEffect(() => {
    const plParam = searchParams.get('playlist') || 'All';
    setSelectedPlaylist(plParam);
  }, [searchParams]);

  useEffect(() => {
    fetchVideos();
  }, []);

  const updateSelectedPlaylist = (playlistKey) => {
    setSelectedPlaylist(playlistKey);
    const nextParams = new URLSearchParams(searchParams);
    if (playlistKey && playlistKey !== 'All') {
      nextParams.set('playlist', playlistKey);
    } else {
      nextParams.delete('playlist');
    }
    setSearchParams(nextParams, { replace: true });
  };

  // Auto-clear message after 3 seconds
  useEffect(() => {
    if (message) {
      const timer = setTimeout(() => setMessage(''), 3000);
      return () => clearTimeout(timer);
    }
  }, [message]);

  const fetchVideos = async () => {
    try {
      // Fetch all videos (admin view - including unpublished)
      const response = await fetch(`${getApiUrl()}/videos/admin`, {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });
      const data = await response.json();
      if (response.ok) {
        const enriched = (data || []).map((v) => {
          const meta = getPlaylistMetaFromVideo(v);
          const playlistKey = meta.playlistId
            ? `${meta.playlistId}::${(v.subject || '').toLowerCase().trim()}`
            : null;
          return {
            ...v,
            playlistId: meta.playlistId,
            playlistKey,
            playlistIndex: meta.playlistIndex,
            playlistTitle: meta.playlistTitle,
            cleanDescription: meta.cleanDescription
          };
        });
        setVideos(enriched);
        const validIds = new Set(enriched.map((v) => v.id));
        setSelectedVideoIds((prev) => prev.filter((id) => validIds.has(id)));
      }
    } catch (error) {
      console.error('Failed to fetch videos:', error);
    }
  };

  const handleChange = (e) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.class || formData.class.length === 0) {
      setMessage('Please select at least one class.');
      return;
    }
    setLoading(true);
    setMessage('');

    try {
      await videoAPI.createVideo({
        ...formData,
        class: formatClassSelection(formData.class)
      });
      setMessage('Video uploaded successfully!');
      setFormData({
        title: '',
        description: '',
        video_type: 'recorded',
        class: [],
        youtube_url: '',
        subject: '',
        visibility: 'Premium Only'
      });
      setShowForm(false);
      fetchVideos();
    } catch (error) {
      setMessage('Failed to upload video: ' + (error.response?.data?.error || error.message));
    } finally {
      setLoading(false);
    }
  };

  const handlePublish = async (videoId, currentStatus) => {
    setLoading(true);
    try {
      const response = await fetch(`${getApiUrl()}/videos/${videoId}`, {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          is_published: !currentStatus
        })
      });

      if (response.ok) {
        setMessage(currentStatus ? 'Video unpublished!' : 'Video published!');
        fetchVideos();
      } else {
        const errData = await response.json().catch(() => ({}));
        setMessage(errData.error || 'Failed to update video');
      }
    } catch (error) {
      setMessage('Error: ' + error.message);
    } finally {
      setLoading(false);
    }
  };

  const handleToggleVisibility = async (videoId, currentVisibility) => {
    const nextVisibility = currentVisibility === 'Public' ? 'Premium Only' : 'Public';
    setLoading(true);
    try {
      const response = await fetch(`${getApiUrl()}/videos/${videoId}`, {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          visibility: nextVisibility
        })
      });

      if (response.ok) {
        setMessage(`Video set to ${nextVisibility === 'Public' ? 'Free (Public)' : 'Premium Only'}!`);
        fetchVideos();
      } else {
        const errData = await response.json().catch(() => ({}));
        setMessage(errData.error || 'Failed to update visibility');
      }
    } catch (error) {
      setMessage('Error: ' + error.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (videoId) => {
    if (!window.confirm('Are you sure you want to delete this video?')) return;
    
    setLoading(true);
    try {
      const response = await fetch(`${getApiUrl()}/videos/${videoId}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      if (response.ok) {
        setSelectedVideoIds((prev) => prev.filter((id) => id !== videoId));
        setMessage('Video deleted successfully!');
        fetchVideos();
      } else {
        setMessage('Failed to delete video');
      }
    } catch (error) {
      setMessage('Error: ' + error.message);
    } finally {
      setLoading(false);
    }
  };

  const toggleSelectVideo = (videoId) => {
    setSelectedVideoIds((prev) =>
      prev.includes(videoId) ? prev.filter((id) => id !== videoId) : [...prev, videoId]
    );
  };

  const areAllTargetSelected = (targetList) =>
    targetList.length > 0 && targetList.every((v) => selectedVideoIds.includes(v.id));

  const toggleSelectTargetList = (targetList) => {
    if (targetList.length === 0) return;
    const targetIds = targetList.map((v) => v.id);
    if (targetIds.every((id) => selectedVideoIds.includes(id))) {
      const targetSet = new Set(targetIds);
      setSelectedVideoIds((prev) => prev.filter((id) => !targetSet.has(id)));
    } else {
      setSelectedVideoIds((prev) => [...new Set([...prev, ...targetIds])]);
    }
  };

  const { adminPlaylists, standaloneVideos, activePlaylist } = useMemo(() => {
    const map = new Map();
    const standalone = [];

    videos.forEach((v) => {
      if (!v.playlistKey) {
        standalone.push(v);
        return;
      }
      if (!map.has(v.playlistKey)) {
        map.set(v.playlistKey, {
          key: v.playlistKey,
          id: v.playlistId,
          title: v.playlistTitle || 'Course Playlist',
          subject: v.subject,
          videos: [v]
        });
      } else {
        map.get(v.playlistKey).videos.push(v);
      }
    });

    const playlists = Array.from(map.values()).map((pl) => {
      const sorted = [...pl.videos].sort(
        (a, b) => (a.playlistIndex || 999999) - (b.playlistIndex || 999999)
      );
      return {
        ...pl,
        count: sorted.length,
        videos: sorted,
        description: sorted[0]?.cleanDescription || sorted[0]?.description || `${sorted.length} lecture videos`
      };
    });

    const active =
      selectedPlaylist && selectedPlaylist !== 'All'
        ? playlists.find((pl) => pl.key === selectedPlaylist) || null
        : null;

    return {
      adminPlaylists: playlists,
      standaloneVideos: standalone,
      activePlaylist: active
    };
  }, [videos, selectedPlaylist]);

  const currentScopeVideos = activePlaylist ? activePlaylist.videos : videos;
  const allScopeVideosSelected = areAllTargetSelected(currentScopeVideos);

  const toggleSelectAllVideos = () => {
    toggleSelectTargetList(currentScopeVideos);
  };

  const handleBulkDelete = async () => {
    if (selectedVideoIds.length === 0) return;
    const count = selectedVideoIds.length;
    if (!window.confirm(`Are you sure you want to delete ${count} selected video(s)? This action cannot be undone.`)) {
      return;
    }

    setLoading(true);
    try {
      const response = await videoAPI.bulkDeleteVideos(selectedVideoIds);
      setSelectedVideoIds([]);
      setMessage(response.data?.message || `${count} video(s) deleted successfully!`);
      fetchVideos();
    } catch (error) {
      setMessage('Failed to delete selected videos: ' + (error.response?.data?.error || error.message));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="admin-videos">
      <header className="page-header">
        <button onClick={() => navigate('/admin/dashboard')} className="btn-back">← Back</button>
        <h1>Manage Videos</h1>
        <p>Upload recorded videos or setup live streaming</p>
      </header>

      <div className="container">
        <button onClick={() => setShowForm(!showForm)} className="btn-primary">
          {showForm ? 'Cancel' : '+ Add Video'}
        </button>

        {message && (
          <div className={`message ${message.includes('success') || message.includes('published') || message.includes('deleted') ? 'success' : 'error'}`}>
            {message}
          </div>
        )}

        {showForm && (
          <div className="video-form">
            <div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
              <button
                type="button"
                onClick={() => setUploadMode('single')}
                className={uploadMode === 'single' ? 'btn-primary' : 'btn-back'}
              >
                Single Video
              </button>
              <button
                type="button"
                onClick={() => setUploadMode('playlist')}
                className={uploadMode === 'playlist' ? 'btn-primary' : 'btn-back'}
              >
                YouTube Playlist
              </button>
            </div>

            {uploadMode === 'playlist' ? (
              <PlaylistImportPanel
                allowSubjectSelect={true}
                onCancel={() => setShowForm(false)}
                onSuccess={(res) => {
                  setMessage(res.message || 'Playlist videos uploaded successfully!');
                  setShowForm(false);
                  fetchVideos();
                }}
              />
            ) : (
              <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label>Title *</label>
              <input
                type="text"
                name="title"
                value={formData.title}
                onChange={handleChange}
                required
                disabled={loading}
                placeholder="Video title"
              />
            </div>

            <div className="form-group">
              <label>Description</label>
              <textarea
                name="description"
                value={formData.description}
                onChange={handleChange}
                disabled={loading}
                placeholder="Video description"
                rows="3"
              />
            </div>

            <div className="form-group">
              <label>Classes *</label>
              <MultiClassSelect
                value={formData.class}
                onChange={(classes) => setFormData((prev) => ({ ...prev, class: classes }))}
                variant="dark"
                disabled={loading}
              />
            </div>

            <div className="form-group">
              <label>Subject *</label>
              <select
                name="subject"
                value={formData.subject}
                onChange={handleChange}
                required
                disabled={loading}
              >
                <option value="">Select Subject</option>
                <option value="Telugu">Telugu</option>
                <option value="Hindi">Hindi</option>
                <option value="English">English</option>
                <option value="Maths">Maths</option>
                <option value="Physics">Physics</option>
                <option value="Chemistry">Chemistry</option>
                <option value="Biology">Biology</option>
                <option value="Social">Social Studies</option>
              </select>
            </div>

            <div className="form-group">
              <label>YouTube URL *</label>
              <input
                type="url"
                name="youtube_url"
                value={formData.youtube_url}
                onChange={handleChange}
                required
                disabled={loading}
                placeholder="https://youtube.com/watch?v=..."
              />
            </div>

            <div className="form-group">
              <label>Visibility</label>
              <select
                name="visibility"
                value={formData.visibility}
                onChange={handleChange}
                disabled={loading}
              >
                <option value="Premium Only">Premium Only</option>
                <option value="Public">Public (Free)</option>
              </select>
            </div>

            {message && (
              <div className={`message ${message.includes('success') ? 'success' : 'error'}`}>
                {message}
              </div>
            )}

            <button type="submit" disabled={loading} className="btn-submit">
              {loading ? 'Uploading...' : 'Upload Video'}
            </button>
              </form>
            )}
          </div>
        )}

        <section className="videos-section">
          <div className="videos-section-header">
            <div>
              {activePlaylist && (
                <button
                  type="button"
                  onClick={() => updateSelectedPlaylist('All')}
                  className="btn-playlist-back"
                >
                  ← Back to All Playlists & Videos
                </button>
              )}
              <h2>
                {activePlaylist
                  ? `${activePlaylist.title} (${activePlaylist.count})`
                  : `Your Videos (${videos.length})`}
              </h2>
            </div>
            {currentScopeVideos.length > 0 && (
              <div className="bulk-actions-bar">
                <button
                  type="button"
                  onClick={toggleSelectAllVideos}
                  disabled={loading}
                  className="btn-bulk-select"
                >
                  {allScopeVideosSelected ? 'Deselect All' : `Select All (${currentScopeVideos.length})`}
                </button>
                {selectedVideoIds.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setSelectedVideoIds([])}
                      disabled={loading}
                      className="btn-bulk-clear"
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      onClick={handleBulkDelete}
                      disabled={loading}
                      className="btn-bulk-delete"
                    >
                      {loading ? 'Deleting...' : `Delete Selected (${selectedVideoIds.length})`}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
          {videos.length === 0 ? (
            <p className="no-videos">No videos uploaded yet</p>
          ) : activePlaylist ? (
            <div className="videos-list">
              {activePlaylist.videos.map((video, idx) => {
                const isSelected = selectedVideoIds.includes(video.id);
                const episodeNum = video.playlistIndex || idx + 1;
                return (
                <div key={video.id} className={`video-item ${isSelected ? 'selected' : ''}`}>
                  <div className="video-info">
                    <div className="video-item-header">
                      <label className="video-select-label">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectVideo(video.id)}
                          disabled={loading}
                          className="video-select-checkbox"
                        />
                        <span>Select</span>
                      </label>
                      <span className="playlist-episode-badge">#{episodeNum}</span>
                    </div>
                    <h3>{video.title}</h3>
                    <p>{video.cleanDescription || video.description}</p>
                    <div className="video-meta">
                      <span className="class-badge" style={{ display: 'inline-block', padding: '4px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 'bold', background: 'rgba(99, 102, 241, 0.1)', color: '#6366f1', marginRight: '8px' }}>
                        {video.class || 'All Classes'}
                      </span>
                      <span className={`status ${video.is_published ? 'published' : 'draft'}`}>
                        {video.is_published ? '✓ Published' : '⏳ Draft'}
                      </span>
                      <span
                        className="visibility-badge"
                        style={{
                          display: 'inline-block',
                          padding: '4px 8px',
                          borderRadius: '6px',
                          fontSize: '11px',
                          fontWeight: 'bold',
                          marginLeft: '8px',
                          background: (video.visibility || 'Premium Only') === 'Public' ? 'rgba(16, 185, 129, 0.15)' : 'rgba(99, 102, 241, 0.15)',
                          color: (video.visibility || 'Premium Only') === 'Public' ? '#10b981' : '#818cf8'
                        }}
                      >
                        {(video.visibility || 'Premium Only') === 'Public' ? 'Free (Public)' : 'Premium Only'}
                      </span>
                    </div>
                  </div>
                  <div className="video-actions">
                    <button
                      onClick={() =>
                        navigate(`/admin/videos/${video.id}`, {
                          state: { backTo: `/admin/videos?playlist=${encodeURIComponent(activePlaylist.key)}` }
                        })
                      }
                      disabled={loading}
                      className="btn-action btn-watch"
                    >
                      ▶ Watch
                    </button>
                    <button
                      onClick={() => handleToggleVisibility(video.id, video.visibility || 'Premium Only')}
                      disabled={loading}
                      className="btn-action btn-publish"
                    >
                      {(video.visibility || 'Premium Only') === 'Public' ? 'Set Premium' : 'Set Free'}
                    </button>
                    <button
                      onClick={() => handlePublish(video.id, video.is_published)}
                      disabled={loading}
                      className={`btn-action ${video.is_published ? 'btn-unpublish' : 'btn-publish'}`}
                    >
                      {video.is_published ? 'Unpublish' : 'Publish'}
                    </button>
                    <button
                      onClick={() => handleDelete(video.id)}
                      disabled={loading}
                      className="btn-action btn-delete"
                    >
                      Delete
                    </button>
                  </div>
                </div>
                );
              })}
            </div>
          ) : (
            <div className="videos-list">
              {/* Grouped Playlist Cards */}
              {adminPlaylists.map((playlist) => {
                const allSelectedInPlaylist = areAllTargetSelected(playlist.videos);
                return (
                  <div
                    key={playlist.key}
                    className={`video-item playlist-card ${allSelectedInPlaylist ? 'selected' : ''}`}
                    onClick={() => updateSelectedPlaylist(playlist.key)}
                  >
                    <div className="video-info">
                      <div className="video-item-header">
                        <label className="video-select-label" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={allSelectedInPlaylist}
                            onChange={() => toggleSelectTargetList(playlist.videos)}
                            disabled={loading}
                            className="video-select-checkbox"
                          />
                          <span>Select All ({playlist.count})</span>
                        </label>
                        <span className="playlist-count-badge">Playlist • {playlist.count} Videos</span>
                      </div>
                      <h3>{playlist.title}</h3>
                      <p>{playlist.description}</p>
                      <div className="video-meta">
                        {playlist.subject && (
                          <span className="type">{playlist.subject}</span>
                        )}
                      </div>
                    </div>
                    <div className="video-actions">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          updateSelectedPlaylist(playlist.key);
                        }}
                        disabled={loading}
                        className="btn-action btn-watch"
                      >
                        View Playlist ({playlist.count}) →
                      </button>
                    </div>
                  </div>
                );
              })}

              {/* Standalone (Non-Playlist) Videos */}
              {standaloneVideos.map((video) => {
                const isSelected = selectedVideoIds.includes(video.id);
                return (
                <div key={video.id} className={`video-item ${isSelected ? 'selected' : ''}`}>
                  <div className="video-info">
                    <div className="video-item-header">
                      <label className="video-select-label">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectVideo(video.id)}
                          disabled={loading}
                          className="video-select-checkbox"
                        />
                        <span>Select</span>
                      </label>
                    </div>
                    <h3>{video.title}</h3>
                    <p>{video.description}</p>
                    <div className="video-meta">
                      <span className="class-badge" style={{ display: 'inline-block', padding: '4px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 'bold', background: 'rgba(99, 102, 241, 0.1)', color: '#6366f1', marginRight: '8px' }}>
                        🏫 {video.class || 'All Classes'}
                      </span>
                      <span className={`status ${video.is_published ? 'published' : 'draft'}`}>
                        {video.is_published ? '✓ Published' : '⏳ Draft'}
                      </span>
                      <span
                        className="visibility-badge"
                        style={{
                          display: 'inline-block',
                          padding: '4px 8px',
                          borderRadius: '6px',
                          fontSize: '11px',
                          fontWeight: 'bold',
                          marginLeft: '8px',
                          background: (video.visibility || 'Premium Only') === 'Public' ? 'rgba(16, 185, 129, 0.15)' : 'rgba(99, 102, 241, 0.15)',
                          color: (video.visibility || 'Premium Only') === 'Public' ? '#10b981' : '#818cf8'
                        }}
                      >
                        {(video.visibility || 'Premium Only') === 'Public' ? 'Free (Public)' : 'Premium Only'}
                      </span>
                    </div>
                  </div>
                  <div className="video-actions">
                    <button
                      onClick={() => navigate(`/admin/videos/${video.id}`, { state: { backTo: '/admin/videos' } })}
                      disabled={loading}
                      className="btn-action btn-watch"
                    >
                      ▶ Watch
                    </button>
                    <button
                      onClick={() => handleToggleVisibility(video.id, video.visibility || 'Premium Only')}
                      disabled={loading}
                      className="btn-action btn-publish"
                    >
                      {(video.visibility || 'Premium Only') === 'Public' ? 'Set Premium' : 'Set Free'}
                    </button>
                    <button
                      onClick={() => handlePublish(video.id, video.is_published)}
                      disabled={loading}
                      className={`btn-action ${video.is_published ? 'btn-unpublish' : 'btn-publish'}`}
                    >
                      {video.is_published ? 'Unpublish' : 'Publish'}
                    </button>
                    <button
                      onClick={() => handleDelete(video.id)}
                      disabled={loading}
                      className="btn-action btn-delete"
                    >
                      Delete
                    </button>
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

export default AdminVideos;
