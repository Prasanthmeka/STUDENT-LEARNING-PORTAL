const express = require('express');
const jwt = require('jsonwebtoken');
const supabase = require('../utils/supabase');
const { authenticateToken, authorizeRole } = require('../middleware/auth');
const { v4: uuidv4 } = require('uuid');
const { normalizeClassSelection, matchesStudentClass } = require('../utils/classHelper');
const {
  extractGoogleDriveInfo,
  isGoogleDriveUrl,
  getDrivePreviewUrl,
  verifyDriveFileAccessible,
  fetchMaterialResource
} = require('../utils/driveHelper');

const router = express.Router();

function normalizeVisibility(visibility) {
  const norm = String(visibility || '').trim().toLowerCase();
  if (norm === 'public' || norm === 'free' || norm === 'public (free)') {
    return 'Public';
  }
  return 'Premium Only';
}

function isMaterialPublic(material) {
  return normalizeVisibility(material?.visibility) === 'Public';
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

function sanitizeMaterialForStudent(material) {
  if (!material) return material;
  const { github_url, ...safeFields } = material;
  return {
    ...safeFields,
    source_type: isGoogleDriveUrl(github_url) ? 'google_drive' : 'external'
  };
}

function redactLockedMaterialForStudent(material) {
  if (!material) return material;
  return {
    id: material.id,
    title: material.title,
    description: material.description,
    file_name: material.file_name,
    file_type: material.file_type,
    subject: material.subject,
    class: material.class,
    is_published: material.is_published,
    visibility: normalizeVisibility(material.visibility),
    is_premium: true,
    is_locked: true,
    created_at: material.created_at,
    updated_at: material.updated_at
  };
}

function markUnlockedMaterialForStudent(material) {
  const sanitized = sanitizeMaterialForStudent(material);
  const visibility = normalizeVisibility(material?.visibility);
  return {
    ...sanitized,
    visibility,
    is_premium: visibility !== 'Public',
    is_locked: false
  };
}

function decorateMaterialForAdmin(material) {
  if (!material) return material;
  const visibility = normalizeVisibility(material.visibility);
  return {
    ...material,
    visibility,
    is_premium: visibility !== 'Public',
    google_drive_url: material.github_url,
    source_type: isGoogleDriveUrl(material.github_url) ? 'google_drive' : 'external'
  };
}

function normalizeSubject(subject) {
  if (!subject) return subject;
  const subLower = subject.toLowerCase();
  if (subLower === 'telugu') return 'Telugu';
  if (subLower === 'hindi') return 'Hindi';
  if (subLower === 'english') return 'English';
  if (subLower === 'maths') return 'Maths';
  if (subLower === 'physics') return 'Physics';
  if (subLower === 'chemistry') return 'Chemistry';
  if (subLower === 'biology') return 'Biology';
  if (subLower === 'social' || subLower === 'social studies') return 'Social';
  return subject;
}

async function authorizeMaterialAccess(user, materialId, headers = {}) {
  const { data: material, error } = await supabase
    .from('study_materials')
    .select('*')
    .eq('id', materialId)
    .single();

  if (error || !material) {
    return { errorStatus: 404, errorMessage: 'Material not found' };
  }

  if (user && user.role === 'student') {
    if (!material.is_published) {
      return { errorStatus: 403, errorMessage: 'This study material is not published yet.' };
    }
    if (!matchesStudentClass(material.class, user.class)) {
      return { errorStatus: 403, errorMessage: 'Access denied. This material is not assigned to your class.' };
    }
    if (!isMaterialPublic(material)) {
      const { getPaidSubscribedSubjects } = require('../utils/subscriptionHelper');
      const subscribedSubjects = await getPaidSubscribedSubjects(user.id);
      const isSubscribed = subscribedSubjects.some((s) => subjectsMatch(s, material.subject));
      if (!isSubscribed) {
        return {
          errorStatus: 403,
          errorMessage: 'Subscribe to view this study material',
          errorCode: 'SUBSCRIPTION_REQUIRED',
          lockedMaterial: redactLockedMaterialForStudent(material)
        };
      }
    }
  }

  return { material };
}

// Upload Study Material (Admin Only)
router.post('/', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    let {
      title,
      description,
      file_name,
      google_drive_url,
      drive_url,
      material_url,
      github_url,
      file_type,
      subject,
      class: materialClass,
      classes,
      visibility
    } = req.body;

    const rawUrl = (google_drive_url || drive_url || material_url || github_url || '').trim();
    const driveInfo = extractGoogleDriveInfo(rawUrl);

    if (!driveInfo) {
      return res.status(400).json({
        error: 'Please provide a valid Google Drive file link (e.g. https://drive.google.com/file/d/.../view?usp=sharing).'
      });
    }
    if (driveInfo.error) {
      return res.status(400).json({ error: driveInfo.error });
    }

    try {
      await verifyDriveFileAccessible(rawUrl);
    } catch (verifyErr) {
      return res.status(verifyErr.statusCode || 400).json({ error: verifyErr.message });
    }

    const normalizedClass = normalizeClassSelection(classes ?? materialClass);
    const normalizedVisibility = normalizeVisibility(visibility);
    subject = normalizeSubject(subject);

    const safeFileName = (file_name && file_name.trim())
      ? file_name.trim()
      : `${(title || 'study_material').toLowerCase().replace(/[^a-z0-9]+/g, '_')}.pdf`;

    const { data, error } = await supabase
      .from('study_materials')
      .insert([
        {
          id: uuidv4(),
          title,
          description,
          file_name: safeFileName,
          github_url: rawUrl,
          file_type: file_type || 'pdf',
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
          error: "Database column 'study_materials.visibility' is missing. Run this SQL in Supabase SQL Editor: ALTER TABLE study_materials ADD COLUMN IF NOT EXISTS visibility VARCHAR(50) DEFAULT 'Premium Only';"
        });
      }
      return res.status(400).json({ error: error.message });
    }

    // Trigger notification asynchronously for subscribed students
    const { createUploadNotification } = require('../utils/notificationHelper');
    createUploadNotification({
      subject,
      title,
      resourceType: 'study_material',
      resourceId: data[0].id
    }).catch(err => console.error('Error dispatching study material upload notification:', err));

    res.status(201).json({
      message: 'Study material created successfully',
      material: decorateMaterialForAdmin(data[0])
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get All Published Materials
router.get('/', authenticateToken, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('study_materials')
      .select('*')
      .eq('is_published', true)
      .order('created_at', { ascending: false });

    if (error) {
      return res.status(400).json({ error: error.message });
    }

    // Return class-matching materials for students, marking unsubscribed premium ones as locked
    if (req.user && req.user.role === 'student') {
      const { getPaidSubscribedSubjects } = require('../utils/subscriptionHelper');
      const subscribedSubjects = await getPaidSubscribedSubjects(req.user.id);

      const classFiltered = (data || []).filter((m) =>
        matchesStudentClass(m.class, req.user.class)
      );

      const result = classFiltered.map((m) => {
        const hasAccess =
          isMaterialPublic(m) || subscribedSubjects.some((s) => subjectsMatch(s, m.subject));
        return hasAccess
          ? markUnlockedMaterialForStudent(m)
          : redactLockedMaterialForStudent(m);
      });

      return res.json(result);
    }

    res.json((data || []).map(decorateMaterialForAdmin));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get All Materials for Admin (including unpublished)
router.get('/admin', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('study_materials')
      .select('*')
      .eq('uploaded_by', req.user.id)
      .order('created_at', { ascending: false });

    if (error) {
      return res.status(400).json({ error: error.message });
    }

    res.json((data || []).map(decorateMaterialForAdmin));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Stream material bytes inline (authenticated, no download disposition)
router.get('/:id/content', authenticateToken, async (req, res) => {
  try {
    const authResult = await authorizeMaterialAccess(req.user, req.params.id, req.headers);
    if (authResult.errorStatus) {
      return res.status(authResult.errorStatus).json({
        error: authResult.errorMessage,
        ...(authResult.errorCode ? { code: authResult.errorCode } : {})
      });
    }

    const { material } = authResult;
    if (!material.github_url || material.github_url.trim() === 'https://github.com') {
      return res.status(400).json({
        error: 'This study material does not have a valid file link. Please ask your teacher/admin to re-upload it with a Google Drive link.'
      });
    }
    const { buffer, contentType } = await fetchMaterialResource(material.github_url, material.file_name);

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.send(buffer);
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.message,
      previewAvailable: Boolean(err.previewUrl)
    });
  }
});

// Restricted preview embed fallback for non-PDF Office files (e.g. .docx/.pptx/.xlsx)
router.get('/:id/viewer-fallback', authenticateToken, async (req, res) => {
  try {
    const authResult = await authorizeMaterialAccess(req.user, req.params.id, req.headers);
    if (authResult.errorStatus) {
      return res.status(authResult.errorStatus).json({
        error: authResult.errorMessage,
        ...(authResult.errorCode ? { code: authResult.errorCode } : {})
      });
    }

    const { material } = authResult;
    const embedUrl = getDrivePreviewUrl(material.github_url);
    if (!embedUrl) {
      return res.status(400).json({ error: 'In-website preview is unavailable for this material.' });
    }

    res.json({ embedUrl });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Legacy inline proxy endpoint (authenticated via header or query token, always inline)
router.get('/render', async (req, res) => {
  try {
    const { id, token: queryToken, subjects } = req.query;
    const authHeader = req.headers['authorization'];
    const token = (authHeader && authHeader.split(' ')[1]) || queryToken;

    if (!id) {
      return res.status(400).json({ error: 'Missing material id query param' });
    }
    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET || 'your_jwt_secret_here');
    } catch (e) {
      return res.status(403).json({ error: 'Invalid or expired token' });
    }

    const headersFallback = {
      ...req.headers,
      ...(subjects ? { 'x-subscribed-subjects': subjects } : {})
    };

    const authResult = await authorizeMaterialAccess(decoded, id, headersFallback);
    if (authResult.errorStatus) {
      return res.status(authResult.errorStatus).json({
        error: authResult.errorMessage,
        ...(authResult.errorCode ? { code: authResult.errorCode } : {})
      });
    }

    const { material } = authResult;
    if (!material.github_url || material.github_url.trim() === 'https://github.com') {
      return res.status(400).json({
        error: 'This study material does not have a valid file link. Please ask your teacher/admin to re-upload it with a Google Drive link.'
      });
    }
    const { buffer, contentType } = await fetchMaterialResource(material.github_url, material.file_name);

    if (req.method === 'HEAD') {
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', 'inline');
      return res.status(200).end();
    }

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.send(buffer);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// Get Material by ID
router.get('/:id', authenticateToken, async (req, res) => {
  try {
    const authResult = await authorizeMaterialAccess(req.user, req.params.id, req.headers);
    if (authResult.errorStatus) {
      return res.status(authResult.errorStatus).json({
        error: authResult.errorMessage,
        ...(authResult.errorCode ? { code: authResult.errorCode } : {}),
        ...(authResult.lockedMaterial ? { material: authResult.lockedMaterial } : {})
      });
    }

    if (req.user && req.user.role === 'student') {
      return res.json(markUnlockedMaterialForStudent(authResult.material));
    }

    res.json(decorateMaterialForAdmin(authResult.material));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update Material (Admin Only)
router.put('/:id', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    const {
      title,
      description,
      is_published,
      visibility,
      class: materialClass,
      classes,
      google_drive_url,
      drive_url,
      github_url
    } = req.body;

    const updatePayload = {
      updated_at: new Date()
    };
    if (title !== undefined) updatePayload.title = title;
    if (description !== undefined) updatePayload.description = description;
    if (is_published !== undefined) updatePayload.is_published = is_published;
    if (visibility !== undefined) updatePayload.visibility = normalizeVisibility(visibility);
    if (classes !== undefined || materialClass !== undefined) {
      updatePayload.class = normalizeClassSelection(classes ?? materialClass);
    }

    const rawUrl = (google_drive_url || drive_url || github_url || '').trim();
    if (rawUrl) {
      const driveInfo = extractGoogleDriveInfo(rawUrl);
      if (!driveInfo) {
        return res.status(400).json({
          error: 'Please provide a valid Google Drive file link.'
        });
      }
      if (driveInfo.error) {
        return res.status(400).json({ error: driveInfo.error });
      }
      try {
        await verifyDriveFileAccessible(rawUrl);
      } catch (verifyErr) {
        return res.status(verifyErr.statusCode || 400).json({ error: verifyErr.message });
      }
      updatePayload.github_url = rawUrl;
    }

    const { data, error } = await supabase
      .from('study_materials')
      .update(updatePayload)
      .eq('id', req.params.id)
      .eq('uploaded_by', req.user.id)
      .select();

    if (error) {
      if (isMissingVisibilityColumnError(error)) {
        return res.status(400).json({
          error: "Database column 'study_materials.visibility' is missing. Run this SQL in Supabase SQL Editor: ALTER TABLE study_materials ADD COLUMN IF NOT EXISTS visibility VARCHAR(50) DEFAULT 'Premium Only';"
        });
      }
      return res.status(400).json({ error: error.message });
    }

    if (data.length === 0) {
      return res.status(403).json({ error: 'Unauthorized to update this material' });
    }

    res.json({
      message: 'Material updated successfully',
      material: decorateMaterialForAdmin(data[0])
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete Material (Admin Only)
router.delete('/:id', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    const { error } = await supabase
      .from('study_materials')
      .delete()
      .eq('id', req.params.id)
      .eq('uploaded_by', req.user.id);

    if (error) {
      return res.status(400).json({ error: error.message });
    }

    res.json({ message: 'Material deleted successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
