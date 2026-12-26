const express = require('express');
const crypto = require('crypto');
const supabase = require('../utils/supabase');
const { authenticateToken, authorizeRole } = require('../middleware/auth');
const { v4: uuidv4 } = require('uuid');
const { fetchYoutubePlaylist, extractPlaylistId } = require('../utils/youtubePlaylist');
const { normalizeClassSelection, matchesStudentClass } = require('../utils/classHelper');

const router = express.Router();

const SUBJECT_MAP = {
  telugu: 'Telugu',
  hindi: 'Hindi',
  english: 'English',
  maths: 'Maths',
  physics: 'Physics',
  chemistry: 'Chemistry',
  biology: 'Biology',
  social: 'Social',
  'social studies': 'Social'
};

const INSERT_BATCH_SIZE = 200;
const DELETE_BATCH_SIZE = 100;
const SELECT_PAGE_SIZE = 1000;

/**
 * Fetches all matching rows across Supabase 1000-row pages.
 * @param {(from: number, to: number) => any} buildQuery
 * @returns {Promise<{ data: Array, error: any }>}
 */
async function fetchAllVideos(buildQuery) {
  const allRows = [];
  let from = 0;

  while (true) {
    const to = from + SELECT_PAGE_SIZE - 1;
    const { data, error } = await buildQuery(from, to);
    if (error) {
      return { data: null, error };
    }
    const batch = data || [];
    allRows.push(...batch);
    if (batch.length < SELECT_PAGE_SIZE) {
      break;
    }
    from += SELECT_PAGE_SIZE;
  }

  return { data: allRows, error: null };
}

function normalizeSubject(subject) {
  if (!subject || typeof subject !== 'string') return subject;
  return SUBJECT_MAP[subject.trim().toLowerCase()] || subject;
}

function normalizeVisibility(visibility) {
  const norm = String(visibility || '').trim().toLowerCase();
  if (norm === 'public' || norm === 'free' || norm === 'public (free)') {
    return 'Public';
  }
  return 'Premium Only';
}

function isVideoPublic(video) {
  return normalizeVisibility(video?.visibility) === 'Public';
}

function isMissingVisibilityColumnError(error) {
  if (!error) return false;
  const msg = String(error.message || '').toLowerCase();
  const code = String(error.code || '');
  return (
    ((code === 'PGRST204' || code === '42703') && msg.includes('visibility')) ||
    (msg.includes('visibility') && (msg.includes('column') || msg.includes('schema cache')))
  );
}

function decorateVideoForAdmin(video) {
  if (!video) return video;
  const visibility = normalizeVisibility(video.visibility);
  return {
    ...video,
    visibility,
    is_premium: visibility !== 'Public'
  };
}

function subjectsMatch(a, b) {
  const aNorm = String(a || '').toLowerCase().trim();
  const bNorm = String(b || '').toLowerCase().trim();
  return (
    aNorm === bNorm ||
    ((aNorm === 'social' || aNorm === 'social studies') &&
      (bNorm === 'social' || bNorm === 'social studies'))
  );
}

/**
 * Extracts a safe thumbnail URL from a video record without exposing the watch URL.
 * @param {object} video
 * @returns {string|null}
 */
function getSafeThumbnailUrl(video) {
  if (video?.thumbnail_url) return video.thumbnail_url;
  const rawUrl = String(video?.youtube_url || '').trim();
  const videoIdMatch = rawUrl.match(
    /(?:youtube\.com\/(?:[^/]+\/.+\/|(?:v|e(?:mbed)?|shorts)\/|.*[?&]v=)|youtu\.be\/)([^"&?/\s]{11})/i
  );
  const directId = /^[a-zA-Z0-9_-]{11}$/.test(rawUrl) ? rawUrl : null;
  const videoId = directId || (videoIdMatch ? videoIdMatch[1] : null);
  return videoId ? `https://img.youtube.com/vi/${videoId}/hqdefault.jpg` : null;
}

/**
 * Strips YouTube playlist query parameters (`list`, `index`) from student-facing
 * video records while preserving an opaque `playlist_group_id` and `playlist_index`
 * so the portal can still group and order playlists without leaking the YouTube playlist URL.
 * @param {object} video
 * @returns {object}
 */
function sanitizeVideoForStudent(video) {
  if (!video || !video.youtube_url) return video;

  const rawUrl = String(video.youtube_url).trim();
  const listId = extractPlaylistId(rawUrl);
  const indexMatch = rawUrl.match(/[?&]index=(\d+)/i);
  const playlistIndex = indexMatch ? parseInt(indexMatch[1], 10) : null;

  let sanitizedUrl = rawUrl;
  const videoIdMatch = rawUrl.match(
    /(?:youtube\.com\/(?:[^/]+\/.+\/|(?:v|e(?:mbed)?|shorts)\/|.*[?&]v=)|youtu\.be\/)([^"&?/\s]{11})/i
  );
  const directId = /^[a-zA-Z0-9_-]{11}$/.test(rawUrl) ? rawUrl : null;
  const videoId = directId || (videoIdMatch ? videoIdMatch[1] : null);

  if (videoId) {
    sanitizedUrl = `https://www.youtube.com/watch?v=${videoId}`;
  } else {
    try {
      const parsed = new URL(rawUrl);
      parsed.searchParams.delete('list');
      parsed.searchParams.delete('index');
      sanitizedUrl = parsed.toString();
    } catch {
      sanitizedUrl = rawUrl
        .replace(/([?&])list=[^&]+/gi, '$1')
        .replace(/([?&])index=\d+/gi, '$1')
        .replace(/[?&]+$/, '');
    }
  }

  return {
    ...video,
    youtube_url: sanitizedUrl,
    playlist_group_id: listId
      ? crypto.createHash('sha256').update(listId).digest('hex').slice(0, 16)
      : video.playlist_group_id || null,
    playlist_index: playlistIndex ?? video.playlist_index ?? null
  };
}

/**
 * Returns locked video metadata for unsubscribed students without leaking stream URLs.
 * @param {object} video
 * @returns {object}
 */
function redactLockedVideoForStudent(video) {
  const sanitized = sanitizeVideoForStudent(video);
  return {
    id: sanitized.id,
    title: sanitized.title,
    description: sanitized.description,
    video_type: sanitized.video_type,
    subject: sanitized.subject,
    class: sanitized.class,
    duration_minutes: sanitized.duration_minutes,
    thumbnail_url: getSafeThumbnailUrl(video),
    playlist_group_id: sanitized.playlist_group_id || null,
    playlist_index: sanitized.playlist_index ?? null,
    is_published: sanitized.is_published,
    visibility: normalizeVisibility(video?.visibility),
    is_premium: true,
    is_locked: true,
    youtube_url: null,
    live_stream_url: null,
    created_at: sanitized.created_at,
    updated_at: sanitized.updated_at
  };
}

function markUnlockedVideoForStudent(video) {
  const sanitized = sanitizeVideoForStudent(video);
  const visibility = normalizeVisibility(video?.visibility);
  return {
    ...sanitized,
    visibility,
    is_premium: visibility !== 'Public',
    is_locked: false
  };
}

// Fetch / Preview YouTube Playlist Videos without API Key (Admin Only)
router.post('/fetch-playlist', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    const playlistUrl = req.body.playlist_url || req.body.url;
    if (!playlistUrl) {
      return res.status(400).json({ error: 'Playlist URL is required.' });
    }

    const result = await fetchYoutubePlaylist(playlistUrl);
    res.json(result);
  } catch (err) {
    const status = err.statusCode || 500;
    res.status(status).json({ error: err.message || 'Failed to fetch YouTube playlist.' });
  }
});

// Bulk Import YouTube Playlist Videos (Admin Only)
router.post('/playlist', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    let {
      playlist_url,
      url,
      playlist_id,
      playlist_title,
      subject,
      class: videoClass,
      chapter,
      description,
      videos: selectedVideos,
      visibility,
      is_published = true
    } = req.body;

    const normalizedVisibility = normalizeVisibility(visibility);

    subject = normalizeSubject(subject);
    if (!subject) {
      return res.status(400).json({ error: 'Subject is required.' });
    }
    const normalizedClass = normalizeClassSelection(req.body.classes ?? videoClass);

    const playlistSource = playlist_url || url || playlist_id;
    let resolvedPlaylistId = extractPlaylistId(playlistSource);
    let resolvedPlaylistTitle = playlist_title || '';
    let itemsToInsert = Array.isArray(selectedVideos) ? selectedVideos : [];

    // If caller did not pass pre-fetched/selected videos, fetch directly from YouTube
    if (itemsToInsert.length === 0) {
      if (!playlistSource) {
        return res.status(400).json({ error: 'Playlist URL or selected videos are required.' });
      }
      const fetched = await fetchYoutubePlaylist(playlistSource);
      resolvedPlaylistId = fetched.playlistId;
      resolvedPlaylistTitle = resolvedPlaylistTitle || fetched.playlistTitle;
      itemsToInsert = fetched.videos;
    }

    if (itemsToInsert.length === 0) {
      return res.status(400).json({ error: 'No videos selected to import.' });
    }

    const prefixTag = resolvedPlaylistTitle ? `[Playlist: ${resolvedPlaylistTitle}]` : '';
    const baseDesc = (description || '').trim();
    const combinedDesc = [prefixTag, baseDesc].filter(Boolean).join('\n') || 'Playlist lecture video.';
    const chapterSuffix = chapter && String(chapter).trim() ? ` - Unit ${String(chapter).trim()}` : '';

    const rows = itemsToInsert
      .filter((v) => v && (v.videoId || v.youtube_url || v.url))
      .map((v, idx) => {
        const orderNum = idx + 1;
        const videoIdMatch = (v.videoId || v.youtube_url || v.url || '').match(
          /(?:v=|youtu\.be\/|^)([A-Za-z0-9_-]{11})/
        );
        const videoId = v.videoId || (videoIdMatch ? videoIdMatch[1] : null);
        const ytUrl = videoId
          ? resolvedPlaylistId
            ? `https://www.youtube.com/watch?v=${videoId}&list=${resolvedPlaylistId}&index=${orderNum}`
            : `https://www.youtube.com/watch?v=${videoId}`
          : v.youtube_url || v.url;

        const rawTitle = String(v.title || `Lecture ${orderNum}`).trim();
        const fullTitle = `${rawTitle}${chapterSuffix}`.slice(0, 255);
        const parsedDuration = parseInt(v.durationMinutes || v.duration_minutes, 10);

        return {
          id: uuidv4(),
          title: fullTitle,
          description: combinedDesc,
          video_type: 'recorded',
          youtube_url: ytUrl,
          live_stream_url: null,
          thumbnail_url:
            v.thumbnailUrl ||
            v.thumbnail_url ||
            (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : null),
          duration_minutes: Number.isFinite(parsedDuration) && parsedDuration > 0 ? parsedDuration : null,
          subject,
          class: normalizedClass,
          visibility: normalizedVisibility,
          uploaded_by: req.user.id,
          is_published: Boolean(is_published)
        };
      });

    if (rows.length === 0) {
      return res.status(400).json({ error: 'No valid YouTube videos found in selection.' });
    }

    const data = [];
    for (let i = 0; i < rows.length; i += INSERT_BATCH_SIZE) {
      const batch = rows.slice(i, i + INSERT_BATCH_SIZE);
      const { data: batchData, error } = await supabase
        .from('videos')
        .insert(batch)
        .select();

      if (error) {
        if (isMissingVisibilityColumnError(error)) {
          return res.status(400).json({
            error: "Database column 'videos.visibility' is missing. Run this SQL in Supabase SQL Editor: ALTER TABLE videos ADD COLUMN IF NOT EXISTS visibility VARCHAR(50) DEFAULT 'Premium Only';"
          });
        }
        return res.status(400).json({ error: error.message });
      }
      if (Array.isArray(batchData)) {
        data.push(...batchData);
      }
    }

    // Trigger a single notification for the uploaded playlist
    const { createUploadNotification } = require('../utils/notificationHelper');
    createUploadNotification({
      subject,
      title: `${resolvedPlaylistTitle || 'Video Playlist'} (${data.length} videos)`,
      resourceType: 'video',
      resourceId: data[0].id
    }).catch((err) => console.error('Error dispatching playlist upload notification:', err));

    res.status(201).json({
      message: `${data.length} playlist videos uploaded successfully`,
      count: data.length,
      playlistId: resolvedPlaylistId,
      playlistTitle: resolvedPlaylistTitle,
      videos: data
    });
  } catch (err) {
    const status = err.statusCode || 500;
    res.status(status).json({ error: err.message });
  }
});

// Create YouTube Video (Admin Only)
router.post('/', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    let {
      title,
      description,
      video_type,
      youtube_url,
      url,
      live_stream_url,
      subject,
      class: videoClass,
      duration_minutes,
      thumbnail_url,
      visibility
    } = req.body;

    const finalYoutubeUrl = youtube_url || url;
    const finalVideoType = String(video_type || 'recorded').toLowerCase();
    subject = normalizeSubject(subject);
    const normalizedClass = normalizeClassSelection(req.body.classes ?? videoClass);
    const normalizedVisibility = normalizeVisibility(visibility);

    const parsedDuration = parseInt(duration_minutes, 10);

    const { data, error } = await supabase
      .from('videos')
      .insert([
        {
          id: uuidv4(),
          title,
          description,
          video_type: finalVideoType,
          youtube_url: finalVideoType === 'recorded' ? finalYoutubeUrl : null,
          live_stream_url: finalVideoType === 'live' ? live_stream_url : null,
          thumbnail_url: thumbnail_url || null,
          duration_minutes: Number.isFinite(parsedDuration) && parsedDuration > 0 ? parsedDuration : null,
          subject,
          class: normalizedClass,
          visibility: normalizedVisibility,
          uploaded_by: req.user.id,
          is_published: true
        }
      ])
      .select();

    if (error) {
      if (isMissingVisibilityColumnError(error)) {
        return res.status(400).json({
          error: "Database column 'videos.visibility' is missing. Run this SQL in Supabase SQL Editor: ALTER TABLE videos ADD COLUMN IF NOT EXISTS visibility VARCHAR(50) DEFAULT 'Premium Only';"
        });
      }
      return res.status(400).json({ error: error.message });
    }

    // Trigger notification asynchronously for subscribed students
    const { createUploadNotification } = require('../utils/notificationHelper');
    createUploadNotification({
      subject,
      title,
      resourceType: 'video',
      resourceId: data[0].id
    }).catch(err => console.error('Error dispatching video upload notification:', err));

    res.status(201).json({ message: 'Video created successfully', video: data[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get All Published Videos
router.get('/', authenticateToken, async (req, res) => {
  try {
    const { data, error } = await fetchAllVideos((from, to) =>
      supabase
        .from('videos')
        .select('*')
        .eq('is_published', true)
        .order('created_at', { ascending: false })
        .range(from, to)
    );

    if (error) {
      return res.status(400).json({ error: error.message });
    }

    // Return class-matching videos for students, marking unsubscribed premium videos as locked
    if (req.user && req.user.role === 'student') {
      const { getPaidSubscribedSubjects } = require('../utils/subscriptionHelper');
      const subscribedSubjects = await getPaidSubscribedSubjects(req.user.id);

      const classFiltered = (data || []).filter((v) =>
        matchesStudentClass(v.class, req.user.class)
      );

      const result = classFiltered.map((v) => {
        const isLiveWithoutVisibility = v.video_type === 'live' && !v.visibility;
        const hasAccess =
          isLiveWithoutVisibility ||
          isVideoPublic(v) ||
          (v.video_type === 'live' && !v.subject
            ? subscribedSubjects.length > 0
            : subscribedSubjects.some((s) => subjectsMatch(s, v.subject)));
        return hasAccess
          ? markUnlockedVideoForStudent(v)
          : redactLockedVideoForStudent(v);
      });

      return res.json(result);
    }

    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get All Videos for Admin (including unpublished)
router.get('/admin', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    const { data, error } = await fetchAllVideos((from, to) =>
      supabase
        .from('videos')
        .select('*')
        .eq('uploaded_by', req.user.id)
        .order('created_at', { ascending: false })
        .range(from, to)
    );

    if (error) {
      return res.status(400).json({ error: error.message });
    }

    res.json(
      req.user && req.user.role === 'student'
        ? sanitizeVideoForStudent(data)
        : (data || []).map(decorateVideoForAdmin)
    );
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get Video by ID
router.get('/:id', authenticateToken, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('videos')
      .select('*')
      .eq('id', req.params.id)
      .single();

    if (error || !data) {
      return res.status(404).json({ error: 'Video not found' });
    }

    // Security guard for students
    if (req.user && req.user.role === 'student') {
      if (!isVideoPublic(data)) {
        const { isSubscribedToSubject } = require('../utils/subscriptionHelper');
        const isSubscribed = await isSubscribedToSubject(req.user.id, data.subject, req.headers);
        if (!isSubscribed) {
          return res.status(403).json({
            error: 'Subscribe to watch this video',
            code: 'SUBSCRIPTION_REQUIRED',
            video: redactLockedVideoForStudent(data)
          });
        }
      }
      return res.json(markUnlockedVideoForStudent(data));
    }

    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update Video (Admin Only)
router.put('/:id', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    const { title, description, is_published, visibility, class: videoClass, classes } = req.body;

    const updatePayload = {
      updated_at: new Date()
    };
    if (title !== undefined) updatePayload.title = title;
    if (description !== undefined) updatePayload.description = description;
    if (is_published !== undefined) updatePayload.is_published = is_published;
    if (visibility !== undefined) updatePayload.visibility = normalizeVisibility(visibility);
    if (classes !== undefined || videoClass !== undefined) {
      updatePayload.class = normalizeClassSelection(classes ?? videoClass);
    }

    const { data, error } = await supabase
      .from('videos')
      .update(updatePayload)
      .eq('id', req.params.id)
      .eq('uploaded_by', req.user.id)
      .select();

    if (error) {
      if (isMissingVisibilityColumnError(error)) {
        return res.status(400).json({
          error: "Database column 'videos.visibility' is missing. Run this SQL in Supabase SQL Editor: ALTER TABLE videos ADD COLUMN IF NOT EXISTS visibility VARCHAR(50) DEFAULT 'Premium Only';"
        });
      }
      return res.status(400).json({ error: error.message });
    }

    if (data.length === 0) {
      return res.status(403).json({ error: 'Unauthorized to update this video' });
    }

    res.json({ message: 'Video updated successfully', video: decorateVideoForAdmin(data[0]) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Bulk Delete Videos (Admin Only)
router.post('/bulk-delete', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'At least one video ID is required.' });
    }

    const uniqueIds = [...new Set(ids.filter(Boolean))];
    if (uniqueIds.length === 0) {
      return res.status(400).json({ error: 'No valid video IDs provided.' });
    }

    const deletedRows = [];
    for (let i = 0; i < uniqueIds.length; i += DELETE_BATCH_SIZE) {
      const idBatch = uniqueIds.slice(i, i + DELETE_BATCH_SIZE);
      const { data, error } = await supabase
        .from('videos')
        .delete()
        .in('id', idBatch)
        .eq('uploaded_by', req.user.id)
        .select('id');

      if (error) {
        return res.status(400).json({ error: error.message });
      }
      if (Array.isArray(data)) {
        deletedRows.push(...data);
      }
    }

    res.json({
      message: `${deletedRows.length} video(s) deleted successfully`,
      deletedCount: deletedRows.length,
      deletedIds: deletedRows.map((row) => row.id)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete Video (Admin Only)
router.delete('/:id', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    const { error } = await supabase
      .from('videos')
      .delete()
      .eq('id', req.params.id)
      .eq('uploaded_by', req.user.id);

    if (error) {
      return res.status(400).json({ error: error.message });
    }

    res.json({ message: 'Video deleted successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
