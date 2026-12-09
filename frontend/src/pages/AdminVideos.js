import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { videoAPI, getApiUrl } from '../services/api';
import PlaylistImportPanel from '../components/video/PlaylistImportPanel';
import '../styles/AdminVideos.css';

const AdminVideos = () => {
  const navigate = useNavigate();
  const [videos, setVideos] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [uploadMode, setUploadMode] = useState('single');
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    video_type: 'recorded',
    class: '',
    youtube_url: '',
    subject: ''
  });
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [selectedVideoIds, setSelectedVideoIds] = useState([]);

  useEffect(() => {
    fetchVideos();
  }, []);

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
        setVideos(data);
        const validIds = new Set((data || []).map((v) => v.id));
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
    setLoading(true);
    setMessage('');

    try {
      await videoAPI.createVideo(formData);
      setMessage('Video uploaded successfully!');
      setFormData({
        title: '',
        description: '',
        video_type: 'recorded',
        class: '',
        youtube_url: '',
        subject: ''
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
        setMessage('Failed to update video');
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

  const allVideosSelected = videos.length > 0 && videos.every((v) => selectedVideoIds.includes(v.id));

  const toggleSelectAllVideos = () => {
    if (allVideosSelected) {
      setSelectedVideoIds([]);
    } else {
      setSelectedVideoIds(videos.map((v) => v.id));
    }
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
              <label>Class *</label>
              <select
                name="class"
                value={formData.class}
                onChange={handleChange}
                required
                disabled={loading}
              >
                <option value="">Select Class</option>
                <option value="Class 6">Class 6</option>
                <option value="Class 7">Class 7</option>
                <option value="Class 8">Class 8</option>
                <option value="Class 9">Class 9</option>
                <option value="Class 10">Class 10</option>
              </select>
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
            <h2>Your Videos ({videos.length})</h2>
            {videos.length > 0 && (
              <div className="bulk-actions-bar">
                <button
                  type="button"
                  onClick={toggleSelectAllVideos}
                  disabled={loading}
                  className="btn-bulk-select"
                >
                  {allVideosSelected ? 'Deselect All' : `Select All (${videos.length})`}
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
          ) : (
            <div className="videos-list">
              {videos.map((video) => {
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
