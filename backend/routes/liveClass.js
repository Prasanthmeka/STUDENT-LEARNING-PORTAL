const express = require('express');
const { v4: uuidv4 } = require('uuid');
const supabase = require('../utils/supabase');
const { authenticateToken, authorizeRole } = require('../middleware/auth');
const { validateGoogleMeetUrl, isGoogleMeetUrl } = require('../utils/googleMeetHelper');
const { normalizeClassSelection, matchesStudentClass } = require('../utils/classHelper');
const { getPaidSubscribedSubjects } = require('../utils/subscriptionHelper');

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

function normalizeSubject(subject) {
  if (!subject || typeof subject !== 'string') return null;
  const trimmed = subject.trim();
  if (!trimmed || trimmed.toLowerCase() === 'all' || trimmed.toLowerCase() === 'all subjects' || trimmed.toLowerCase() === 'general') {
    return null;
  }
  return SUBJECT_MAP[trimmed.toLowerCase()] || null;
}

function normalizeVisibility(visibility) {
  const norm = String(visibility || '').trim().toLowerCase();
  if (norm === 'premium' || norm === 'premium only') {
    return 'Premium Only';
  }
  return 'Public';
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

function subjectsMatch(a, b) {
  const aNorm = String(a || '').toLowerCase().trim();
  const bNorm = String(b || '').toLowerCase().trim();
  return (
    aNorm === bNorm ||
    ((aNorm === 'social' || aNorm === 'social studies') &&
      (bNorm === 'social' || bNorm === 'social studies'))
  );
}

function formatLiveClassRow(row) {
  const visibility = row.visibility ? normalizeVisibility(row.visibility) : 'Public';
  return {
    id: row.id,
    title: row.title || 'Live Class',
    description: row.description || '',
    video_type: 'live',
    live_stream_url: row.live_stream_url || null,
    subject: row.subject || null,
    class: row.class || 'All Classes',
    visibility,
    is_premium: visibility !== 'Public',
    is_published: Boolean(row.is_published),
    is_locked: false,
    uploaded_by: row.uploaded_by,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

// GET /api/live-class
// Returns Google Meet live classes visible to the authenticated user.
router.get('/', authenticateToken, async (req, res) => {
  try {
    let query = supabase
      .from('videos')
      .select('*')
      .eq('video_type', 'live')
      .order('updated_at', { ascending: false })
      .order('created_at', { ascending: false });

    if (req.user?.role === 'student') {
      query = query.eq('is_published', true);
    } else if (req.user?.role === 'admin') {
      query = query.eq('uploaded_by', req.user.id);
    }

    const { data, error } = await query;
    if (error) {
      return res.status(400).json({ error: error.message });
    }

    let meetRows = (data || []).filter((row) => isGoogleMeetUrl(row.live_stream_url));

    // Optional subject filter (e.g. GET /api/live-class?subject=Maths)
    const subjectParam = typeof req.query.subject === 'string' ? req.query.subject.trim() : '';
    if (subjectParam && subjectParam.toLowerCase() !== 'all') {
      meetRows = meetRows.filter((row) => row.subject && subjectsMatch(row.subject, subjectParam));
    }

    if (req.user?.role === 'student') {
      const subscribedSubjects = await getPaidSubscribedSubjects(req.user.id);
      const classFiltered = meetRows.filter((row) => matchesStudentClass(row.class, req.user.class));

      const liveClasses = classFiltered.map((row) => {
        const formatted = formatLiveClassRow(row);
        const hasAccess =
          !formatted.is_premium ||
          (formatted.subject
            ? subscribedSubjects.some((s) => subjectsMatch(s, formatted.subject))
            : subscribedSubjects.length > 0);

        if (!hasAccess) {
          return {
            ...formatted,
            live_stream_url: null,
            is_locked: true
          };
        }
        return formatted;
      });

      const activeLiveClass = liveClasses.find((item) => !item.is_locked) || liveClasses[0] || null;
      return res.json({ liveClasses, activeLiveClass });
    }

    const liveClasses = meetRows.map(formatLiveClassRow);
    const activeLiveClass = liveClasses.find((item) => item.is_published) || null;
    return res.json({ liveClasses, activeLiveClass });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/live-class (Admin Only)
// Creates a new Google Meet live class link.
router.post('/', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    const {
      title,
      live_stream_url,
      url,
      meet_url,
      description,
      subject,
      classes,
      class: liveClassGrade,
      visibility,
      is_published
    } = req.body;

    const rawTitle = String(title || '').trim();
    if (!rawTitle) {
      return res.status(400).json({ error: 'Live class title is required.' });
    }

    const rawMeetUrl = live_stream_url ?? meet_url ?? url;
    const meetValidation = validateGoogleMeetUrl(rawMeetUrl);
    if (!meetValidation.valid) {
      return res.status(400).json({ error: meetValidation.error });
    }

    const normalizedSubject = normalizeSubject(subject);
    if (subject && String(subject).trim() && !['all', 'all subjects', 'general'].includes(String(subject).trim().toLowerCase()) && !normalizedSubject) {
      return res.status(400).json({ error: 'Invalid subject selected.' });
    }

    const normalizedClass = normalizeClassSelection(classes ?? liveClassGrade, {
      defaultValue: 'All Classes'
    });
    const normalizedVisibility = normalizeVisibility(visibility);
    const shouldPublish = is_published !== undefined ? Boolean(is_published) : true;

    const nowIso = new Date().toISOString();
    const payload = {
      id: uuidv4(),
      title: rawTitle,
      description: String(description || '').trim(),
      video_type: 'live',
      youtube_url: null,
      live_stream_url: meetValidation.url,
      subject: normalizedSubject,
      class: normalizedClass,
      visibility: normalizedVisibility,
      uploaded_by: req.user.id,
      is_published: shouldPublish,
      updated_at: nowIso
    };

    let { data, error } = await supabase.from('videos').insert([payload]).select();

    if (error && isMissingVisibilityColumnError(error)) {
      const { visibility: _omitted, ...fallbackPayload } = payload;
      ({ data, error } = await supabase.from('videos').insert([fallbackPayload]).select());
    }

    if (error) {
      return res.status(400).json({ error: error.message });
    }

    const created = formatLiveClassRow(data[0]);

    // Trigger notification for subscribed students when published with a subject
    if (created.is_published && created.subject) {
      const { createUploadNotification } = require('../utils/notificationHelper');
      createUploadNotification({
        subject: created.subject,
        title: `Live Class: ${created.title}`,
        resourceType: 'video',
        resourceId: created.id
      }).catch((err) => console.error('Error dispatching live class notification:', err));
    }

    return res.status(201).json({
      message: 'Live class link saved successfully',
      liveClass: created
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// PUT /api/live-class/:id (Admin Only)
// Updates an existing Google Meet live class link or toggles active status.
router.put('/:id', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    const {
      title,
      live_stream_url,
      url,
      meet_url,
      description,
      subject,
      classes,
      class: liveClassGrade,
      visibility,
      is_published
    } = req.body;

    const updatePayload = {
      updated_at: new Date().toISOString()
    };

    if (title !== undefined) {
      const rawTitle = String(title).trim();
      if (!rawTitle) {
        return res.status(400).json({ error: 'Live class title cannot be empty.' });
      }
      updatePayload.title = rawTitle;
    }

    const rawMeetUrl = live_stream_url ?? meet_url ?? url;
    if (rawMeetUrl !== undefined) {
      const meetValidation = validateGoogleMeetUrl(rawMeetUrl);
      if (!meetValidation.valid) {
        return res.status(400).json({ error: meetValidation.error });
      }
      updatePayload.live_stream_url = meetValidation.url;
    }

    if (description !== undefined) {
      updatePayload.description = String(description || '').trim();
    }

    if (subject !== undefined) {
      const normalizedSubject = normalizeSubject(subject);
      if (subject && String(subject).trim() && !['all', 'all subjects', 'general'].includes(String(subject).trim().toLowerCase()) && !normalizedSubject) {
        return res.status(400).json({ error: 'Invalid subject selected.' });
      }
      updatePayload.subject = normalizedSubject;
    }

    if (classes !== undefined || liveClassGrade !== undefined) {
      updatePayload.class = normalizeClassSelection(classes ?? liveClassGrade, {
        defaultValue: 'All Classes'
      });
    }

    if (visibility !== undefined) {
      updatePayload.visibility = normalizeVisibility(visibility);
    }

    if (is_published !== undefined) {
      updatePayload.is_published = Boolean(is_published);
    }

    let { data, error } = await supabase
      .from('videos')
      .update(updatePayload)
      .eq('id', req.params.id)
      .eq('video_type', 'live')
      .eq('uploaded_by', req.user.id)
      .select();

    if (error && isMissingVisibilityColumnError(error)) {
      const { visibility: _omitted, ...fallbackPayload } = updatePayload;
      ({ data, error } = await supabase
        .from('videos')
        .update(fallbackPayload)
        .eq('id', req.params.id)
        .eq('video_type', 'live')
        .eq('uploaded_by', req.user.id)
        .select());
    }

    if (error) {
      return res.status(400).json({ error: error.message });
    }

    if (!data || data.length === 0) {
      return res.status(404).json({ error: 'Live class not found or unauthorized.' });
    }

    return res.json({
      message: 'Live class updated successfully',
      liveClass: formatLiveClassRow(data[0])
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// DELETE /api/live-class/:id (Admin Only)
router.delete('/:id', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('videos')
      .delete()
      .eq('id', req.params.id)
      .eq('video_type', 'live')
      .eq('uploaded_by', req.user.id)
      .select('id');

    if (error) {
      return res.status(400).json({ error: error.message });
    }

    if (!data || data.length === 0) {
      return res.status(404).json({ error: 'Live class not found or unauthorized.' });
    }

    return res.json({ message: 'Live class deleted successfully' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
