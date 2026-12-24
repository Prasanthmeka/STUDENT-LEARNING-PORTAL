const express = require('express');
const supabase = require('../utils/supabase');
const { authenticateToken, authorizeRole } = require('../middleware/auth');
const { v4: uuidv4 } = require('uuid');
const multer = require('multer');
const { extractTextFromDocument, parseQuestionsFromText, hasIncompleteVisualQuestions } = require('../utils/documentParser');
const { normalizeClassSelection, parseClassList, matchesStudentClass } = require('../utils/classHelper');

const router = express.Router();

const path = require('path');

// Setup multer for file uploads (PDF, TXT, DOCX, and Question Sheet Images)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowedMimes = [
      'application/pdf',
      'text/plain',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'image/png',
      'image/jpeg',
      'image/jpg',
      'image/webp'
    ];
    const allowedExts = ['.pdf', '.txt', '.docx', '.png', '.jpg', '.jpeg', '.webp'];
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (allowedMimes.includes(file.mimetype) || allowedExts.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Allowed: PDF, TXT, DOCX, PNG, JPG, WEBP'));
    }
  }
});

// Combine optional text + diagram image into Markdown-compatible text column
const composeRichText = (text, imageUrl) => {
  const cleanText = (text || '').trim();
  const cleanImg = (imageUrl || '').trim();
  if (!cleanImg) return cleanText;
  const imgTag = `![diagram](${cleanImg})`;
  return cleanText ? `${cleanText}\n${imgTag}` : imgTag;
};

// Filter questions array by comma/range string (e.g. "1-5, 8, 10-12")
const filterByQuestionNumbers = (questions, numbersStr) => {
  if (!numbersStr || !String(numbersStr).trim()) return questions;
  const requestedNumbers = new Set();
  String(numbersStr)
    .split(',')
    .forEach((part) => {
      const trimmed = part.trim();
      if (trimmed.includes('-')) {
        const [start, end] = trimmed.split('-').map((n) => parseInt(n.trim(), 10));
        if (!isNaN(start) && !isNaN(end) && start <= end) {
          for (let i = start; i <= end; i++) requestedNumbers.add(i);
        }
      } else {
        const num = parseInt(trimmed, 10);
        if (!isNaN(num)) requestedNumbers.add(num);
      }
    });
  if (requestedNumbers.size === 0) return questions;
  return questions.filter((_, idx) => requestedNumbers.has(idx + 1));
};

const normalizeVisibility = (visibility) => {
  const norm = String(visibility || '').trim().toLowerCase();
  if (norm === 'public' || norm === 'free' || norm === 'public (free)') {
    return 'Public';
  }
  return 'Premium Only';
};

// Helper to check if a quiz is publicly accessible without a paid subscription
const isQuizPublic = (quiz) => normalizeVisibility(quiz?.visibility) === 'Public';

const isMissingVisibilityColumnError = (error) => {
  if (!error) return false;
  const msg = String(error.message || '').toLowerCase();
  const code = String(error.code || '');
  return (
    ((code === 'PGRST204' || code === '42703') && msg.includes('visibility')) ||
    (msg.includes('visibility') && (msg.includes('column') || msg.includes('schema cache')))
  );
};

const decorateQuizForAdmin = (quiz) => {
  if (!quiz) return quiz;
  const visibility = normalizeVisibility(quiz.visibility);
  return {
    ...quiz,
    visibility,
    is_premium: visibility !== 'Public'
  };
};

const subjectsMatch = (a, b) => {
  const aNorm = String(a || '').toLowerCase().trim();
  const bNorm = String(b || '').toLowerCase().trim();
  return (
    aNorm === bNorm ||
    ((aNorm === 'social' || aNorm === 'social studies') &&
      (bNorm === 'social' || bNorm === 'social studies'))
  );
};

const redactLockedQuizForStudent = (quiz) => ({
  id: quiz.id,
  title: quiz.title,
  description: quiz.description,
  total_questions: quiz.total_questions,
  passing_score: quiz.passing_score,
  time_limit_minutes: quiz.time_limit_minutes,
  subject: quiz.subject,
  class: quiz.class,
  is_published: quiz.is_published,
  is_competitive: quiz.is_competitive,
  visibility: normalizeVisibility(quiz.visibility),
  is_premium: true,
  is_locked: true,
  attempt: null,
  created_at: quiz.created_at,
  updated_at: quiz.updated_at
});

// Helper to ensure database UTC timestamps have Z indicator
const normalizeAttempt = (a) => {
  if (!a) return a;
  const fix = (ts) => (ts && typeof ts === 'string' && !ts.endsWith('Z') && !/[+-]\d{2}:?\d{2}$/.test(ts)) ? `${ts}Z` : ts;
  return {
    ...a,
    started_at: fix(a.started_at),
    submitted_at: fix(a.submitted_at),
    created_at: fix(a.created_at)
  };
};

// Create Quiz (Admin Only)
router.post('/', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    let {
      title,
      description,
      total_questions,
      passing_score,
      passing_marks,
      time_limit_minutes,
      duration,
      subject,
      questions,
      visibility
    } = req.body;

    const quizId = uuidv4();

    // Map passing marks/score
    const finalPassingScore = passing_score !== undefined ? passing_score : (passing_marks !== undefined ? passing_marks : 50);

    // Map time limit / duration
    let finalTimeLimit = time_limit_minutes;
    if (finalTimeLimit === undefined && duration !== undefined) {
      const parsedDuration = parseInt(String(duration).replace(/[^0-9]/g, ''), 10);
      finalTimeLimit = isNaN(parsedDuration) ? 30 : parsedDuration;
    }
    if (finalTimeLimit === undefined) {
      finalTimeLimit = 30;
    }

    // Capitalize subject to match DB and UI filters
    if (subject) {
      const subLower = subject.toLowerCase();
      if (subLower === 'telugu') subject = 'Telugu';
      else if (subLower === 'hindi') subject = 'Hindi';
      else if (subLower === 'english') subject = 'English';
      else if (subLower === 'maths') subject = 'Maths';
      else if (subLower === 'physics') subject = 'Physics';
      else if (subLower === 'chemistry') subject = 'Chemistry';
      else if (subLower === 'biology') subject = 'Biology';
      else if (subLower === 'social' || subLower === 'social studies') subject = 'Social';
    }

    const finalTotalQuestions = total_questions !== undefined ? total_questions : (questions ? questions.length : 0);
    const normalizedQuizClass = normalizeClassSelection(req.body.classes ?? req.body.class ?? req.body.quizClass);
    const normalizedVisibility = normalizeVisibility(visibility);

    const { data: quizData, error: quizError } = await supabase
      .from('quizzes')
      .insert([
        {
          id: quizId,
          title,
          description: description || '',
          created_by: req.user.id,
          total_questions: finalTotalQuestions,
          passing_score: finalPassingScore,
          time_limit_minutes: finalTimeLimit,
          subject,
          class: normalizedQuizClass,
          visibility: normalizedVisibility,
          is_published: true, // Manual quizzes are published immediately
          is_competitive: req.body.is_competitive || false
        }
      ])
      .select();

    if (quizError) {
      if (isMissingVisibilityColumnError(quizError)) {
        return res.status(400).json({
          error: "Database column 'quizzes.visibility' is missing. Run this SQL in Supabase SQL Editor: ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS visibility VARCHAR(50) DEFAULT 'Premium Only';"
        });
      }
      return res.status(400).json({ error: quizError.message });
    }

    // Insert questions if provided
    if (questions && questions.length > 0) {
      const questionsData = [];
      const optionsData = [];

      questions.forEach((q, idx) => {
        const questionId = uuidv4();

        const rawQuestionText = q.question_text || q.questionText || '';
        const questionText = composeRichText(rawQuestionText, q.questionImage || q.question_image);
        const questionType = q.question_type || q.questionType || 'multiple_choice';
        const marks = q.marks !== undefined ? q.marks : 1;
        const correctAnswer = q.correct_answer || q.correctAnswer || 'A';

        questionsData.push({
          id: questionId,
          quiz_id: quizId,
          question_text: questionText,
          question_type: questionType,
          marks: marks,
          correct_answer: correctAnswer,
          order_number: idx + 1
        });

        // Map options for MCQ
        if (questionType === 'multiple_choice') {
          let opts = [];
          if (q.options) {
            opts = q.options.map(opt => ({
              text: composeRichText(opt.text || opt.option_text || '', opt.image || opt.image_url),
              is_correct: opt.is_correct || false
            }));
          } else {
            // Check for flat properties from frontend (optionA, optionB, etc.)
            const correctLetters = String(correctAnswer).split(',').map(s => s.trim().toUpperCase());
            if (q.optionA !== undefined || q.optionAImage) opts.push({ text: composeRichText(q.optionA, q.optionAImage), is_correct: correctLetters.includes('A') });
            if (q.optionB !== undefined || q.optionBImage) opts.push({ text: composeRichText(q.optionB, q.optionBImage), is_correct: correctLetters.includes('B') });
            if (q.optionC !== undefined || q.optionCImage) opts.push({ text: composeRichText(q.optionC, q.optionCImage), is_correct: correctLetters.includes('C') });
            if (q.optionD !== undefined || q.optionDImage) opts.push({ text: composeRichText(q.optionD, q.optionDImage), is_correct: correctLetters.includes('D') });
          }

          opts.forEach((opt, oIdx) => {
            optionsData.push({
              id: uuidv4(),
              question_id: questionId,
              option_text: opt.text,
              is_correct: opt.is_correct,
              order_number: oIdx + 1
            });
          });
        }
      });

      const { error: questionsError } = await supabase
        .from('quiz_questions')
        .insert(questionsData);

      if (questionsError) {
        return res.status(400).json({ error: questionsError.message });
      }

      if (optionsData.length > 0) {
        const { error: optionsError } = await supabase
          .from('quiz_options')
          .insert(optionsData);

        if (optionsError) {
          return res.status(400).json({ error: optionsError.message });
        }
      }
    }

    // Automatically enable the quiz for all existing students
    try {
      const { data: studentsData } = await supabase
        .from('users')
        .select('id, class')
        .eq('role', 'student');

      const eligibleStudents = (studentsData || []).filter(student =>
        matchesStudentClass(normalizedQuizClass, student.class)
      );

      if (eligibleStudents.length > 0) {
        const permissionsData = eligibleStudents.map(student => ({
          id: uuidv4(),
          quiz_id: quizId,
          student_id: student.id,
          granted_at: new Date()
        }));

        const { error: permError } = await supabase
          .from('quiz_permissions')
          .insert(permissionsData);

        if (permError) {
          console.error('Error automatically enabling quiz for students:', permError);
        }
      }
    } catch (permErr) {
      console.error('Error in automatic quiz enablement:', permErr);
    }

    // Trigger notification asynchronously for subscribed students
    const { createUploadNotification } = require('../utils/notificationHelper');
    createUploadNotification({
      subject,
      title,
      resourceType: 'quiz',
      resourceId: quizId
    }).catch(err => console.error('Error dispatching quiz upload notification:', err));

    res.status(201).json({ message: 'Quiz created successfully', quiz: quizData[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get All Published Quizzes
router.get('/', async (req, res) => {
  try {
    // Check if user is authenticated (has token)
    const token = req.headers.authorization?.split(' ')[1];
    let userId = null;
    let userRole = null;
    let studentClass = null;
    let loginType = 'courses';

    // If authenticated, decode token to get user info
    if (token) {
      const jwt = require('jsonwebtoken');
      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key');
        userId = decoded.id;
        userRole = decoded.role;
        studentClass = decoded.class;
        loginType = decoded.loginType || 'courses';
      } catch (e) {
        // Invalid token, continue as anonymous
      }
    }

    // If admin, return all published quizzes
    if (userRole === 'admin') {
      const { data, error } = await supabase
        .from('quizzes')
        .select('*')
        .eq('is_published', true)
        .order('created_at', { ascending: false });

      if (error) {
        return res.status(400).json({ error: error.message });
      }

      return res.json((data || []).map(decorateQuizForAdmin));
    }

    // If authenticated student, return published quizzes and permitted quizzes
    if (userId && userRole === 'student') {
      // If loginType === 'quiz', only show competitive quizzes
      if (loginType === 'quiz') {
        const { data: competitiveQuizzes, error } = await supabase
          .from('quizzes')
          .select('*')
          .eq('is_published', true)
          .eq('is_competitive', true)
          .order('created_at', { ascending: false });

        if (error) {
          return res.status(400).json({ error: error.message });
        }

        // Fetch all attempts for this student to attach attempt status
        const { data: attempts } = await supabase
          .from('quiz_attempts')
          .select('quiz_id, status, is_passed, percentage, id')
          .eq('student_id', userId);

        const attemptsMap = {};
        if (attempts) {
          attempts.forEach(att => {
            attemptsMap[att.quiz_id] = att;
          });
        }

        const enrichedCompetitiveQuizzes = (competitiveQuizzes || []).map(q => {
          const attempt = attemptsMap[q.id] || null;
          return {
            ...q,
            attempt: attempt ? {
              id: attempt.id,
              status: attempt.status,
              is_passed: attempt.is_passed,
              percentage: attempt.percentage
            } : null
          };
        });

        return res.json(enrichedCompetitiveQuizzes);
      }

      // Check if student is an active paid subscriber (still show locked quizzes so students can subscribe)
      const { isPaidSubscriber, getPaidSubscribedSubjects } = require('../utils/subscriptionHelper');
      const isPaid = await isPaidSubscriber(userId);
      const paidSubjects = isPaid ? await getPaidSubscribedSubjects(userId) : [];

      // 1. Fetch all published quizzes directly
      const { data: publishedQuizzes, error: pubError } = await supabase
        .from('quizzes')
        .select('*')
        .eq('is_published', true)
        .order('created_at', { ascending: false });

      if (pubError) {
        return res.status(400).json({ error: pubError.message });
      }

      // 2. Also fetch any quizzes specifically permitted to this student in quiz_permissions
      const { data: permittedQuizzes } = await supabase
        .from('quiz_permissions')
        .select('quiz_id, quizzes(*)')
        .eq('student_id', userId);

      // Merge candidate quizzes, deduplicating by quiz id
      const quizzesMap = new Map();
      (publishedQuizzes || []).forEach(q => {
        if (q && q.id) quizzesMap.set(q.id, q);
      });
      (permittedQuizzes || []).forEach(p => {
        if (p && p.quizzes && p.quizzes.id) quizzesMap.set(p.quizzes.id, p.quizzes);
      });
      const candidateQuizzes = Array.from(quizzesMap.values());

      // Fetch all attempts for this student to attach attempt status
      const { data: attempts } = await supabase
        .from('quiz_attempts')
        .select('quiz_id, status, is_passed, percentage, id')
        .eq('student_id', userId);

      // Create a map of quiz_id -> latest attempt
      const attemptsMap = {};
      if (attempts) {
        attempts.forEach(att => {
          attemptsMap[att.quiz_id] = att;
        });
      }

      // If studentClass is missing in token, fetch from users table
      if (!studentClass) {
        const { data: userData } = await supabase
          .from('users')
          .select('class')
          .eq('id', userId)
          .single();
        if (userData && userData.class) {
          studentClass = userData.class;
        }
      }

      // Return class-matching non-competitive quizzes, marking unsubscribed ones as locked
      const quizzes = candidateQuizzes
        .filter(q => {
          if (!q) return false;

          // Strictly do NOT show competitive quizzes in course login (show only in quiz portal login)
          if (q.is_competitive) {
            return false;
          }

          // Must be published OR explicitly permitted
          const isExplicitlyPermitted = (permittedQuizzes || []).some(p => p.quiz_id === q.id);
          if (!q.is_published && !isExplicitlyPermitted) {
            return false;
          }

          // Filter by class only if both student and quiz have specific class(es) assigned
          if (!matchesStudentClass(q.class, studentClass)) {
            return false;
          }

          return true;
        })
        .map(q => {
          const hasAccess =
            isQuizPublic(q) || (isPaid && paidSubjects.some(s => subjectsMatch(s, q.subject)));

          if (!hasAccess) {
            return redactLockedQuizForStudent(q);
          }

          const attempt = attemptsMap[q.id] || null;
          return {
            ...q,
            visibility: normalizeVisibility(q.visibility),
            is_premium: !isQuizPublic(q),
            is_locked: false,
            attempt: attempt ? {
              id: attempt.id,
              status: attempt.status,
              is_passed: attempt.is_passed,
              percentage: attempt.percentage
            } : null
          };
        });

      return res.json(quizzes);
    }

    // Unauthenticated or unknown role - return all competitive quizzes
    const { data: competitiveQuizzes, error } = await supabase
      .from('quizzes')
      .select('*')
      .eq('is_published', true)
      .eq('is_competitive', true)
      .order('created_at', { ascending: false });

    if (error) {
      return res.status(400).json({ error: error.message });
    }

    return res.json(competitiveQuizzes);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get Quiz Details with Questions
router.get('/:id', authenticateToken, async (req, res) => {
  try {
    const { data: quizData, error: quizError } = await supabase
      .from('quizzes')
      .select('*')
      .eq('id', req.params.id)
      .single();

    if (quizError || !quizData) {
      return res.status(404).json({ error: 'Quiz not found' });
    }

    // Security guard for students
    if (req.user && req.user.role === 'student') {
      if (req.user.loginType === 'quiz') {
        if (!quizData.is_competitive) {
          return res.status(403).json({ error: 'Access denied. This quiz is only available through the courses portal.' });
        }
      } else {
        // In courses portal: strictly deny access to competitive quizzes
        if (quizData.is_competitive) {
          return res.status(403).json({ error: 'Access denied. Competitive quizzes are only available through the quiz portal.' });
        }

        // In courses portal: only active paid subscribers can access non-public tests
        if (!isQuizPublic(quizData)) {
          const { isPaidSubscriber, getPaidSubscribedSubjects } = require('../utils/subscriptionHelper');
          const isPaid = await isPaidSubscriber(req.user.id);
          const paidSubjects = isPaid ? await getPaidSubscribedSubjects(req.user.id) : [];
          const isSubscribedToSubject = paidSubjects.some(s => subjectsMatch(s, quizData.subject));

          if (!isPaid || !isSubscribedToSubject) {
            return res.status(403).json({
              error: 'Subscribe to attempt this quiz',
              code: 'SUBSCRIPTION_REQUIRED',
              quiz: redactLockedQuizForStudent(quizData)
            });
          }
        }
      }
    }

    const { data: questionsData, error: questionsError } = await supabase
      .from('quiz_questions')
      .select('*, quiz_options(*)')
      .eq('quiz_id', req.params.id)
      .order('order_number');

    if (questionsError) {
      return res.status(400).json({ error: questionsError.message });
    }

    res.json({ ...quizData, questions: questionsData });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Submit Quiz Answers
router.post('/:id/submit', authenticateToken, authorizeRole(['student']), async (req, res) => {
  try {
    const quizId = req.params.id;

    // Security guard: verify student is allowed to take this test
    if (req.user.loginType === 'quiz') {
      const { data: qCheck } = await supabase.from('quizzes').select('is_competitive').eq('id', quizId).single();
      if (!qCheck || !qCheck.is_competitive) {
        return res.status(403).json({ error: 'Access denied. This quiz is only available through the courses portal.' });
      }
    } else {
      const { data: qCheck } = await supabase.from('quizzes').select('subject, is_competitive, visibility').eq('id', quizId).single();
      if (qCheck?.is_competitive) {
        return res.status(403).json({ error: 'Access denied. Competitive quizzes are only available through the quiz portal.' });
      }

      if (!isQuizPublic(qCheck)) {
        const { isPaidSubscriber, getPaidSubscribedSubjects } = require('../utils/subscriptionHelper');
        const isPaid = await isPaidSubscriber(req.user.id);
        const paidSubjects = isPaid ? await getPaidSubscribedSubjects(req.user.id) : [];
        const isSubscribedToSubject = paidSubjects.some(s => subjectsMatch(s, qCheck?.subject));

        if (!isPaid || !isSubscribedToSubject) {
          return res.status(403).json({
            error: 'Subscribe to attempt this quiz',
            code: 'SUBSCRIPTION_REQUIRED'
          });
        }
      }
    }

    const { answers, startedAt } = req.body; // answers: [{question_id, option_id_or_text}, ...]

    // Create quiz attempt
    const attemptId = uuidv4();
    const { data: attemptData, error: attemptError } = await supabase
      .from('quiz_attempts')
      .insert([
        {
          id: attemptId,
          student_id: req.user.id,
          quiz_id: quizId,
          status: 'submitted',
          started_at: startedAt ? new Date(startedAt) : new Date(),
          submitted_at: new Date()
        }
      ])
      .select();

    if (attemptError) {
      return res.status(400).json({ error: attemptError.message });
    }

    // Get quiz details
    const { data: quizData } = await supabase
      .from('quizzes')
      .select('*')
      .eq('id', quizId)
      .single();

    if (!quizData) {
      return res.status(400).json({ error: 'Quiz not found' });
    }

    // Get all questions with correct answers
    const { data: questionsData } = await supabase
      .from('quiz_questions')
      .select('*, quiz_options(*)')
      .eq('quiz_id', quizId);

    if (!questionsData || questionsData.length === 0) {
      return res.status(400).json({ error: 'No questions found for this quiz' });
    }

    let totalMarks = 0;
    let marksObtained = 0;
    const responses = [];

    console.log('📝 GRADING:', {
      answersCount: answers?.length,
      questionsCount: questionsData?.length,
      answerSample: answers?.[0]
    });

    // Grade each answer
    for (const answer of answers) {
      const question = questionsData.find(q => q.id === answer.question_id);
      if (!question) continue;

      totalMarks += question.marks || 1;
      let isCorrect = false;
      let marksForThisQuestion = 0;

      let finalSelectedOptionId = null;
      let finalgetTextResponse = answer.text_response || null;

      if (question.question_type === 'multiple_choice') {
        const correctOptions = question.quiz_options.filter(o => o.is_correct).map(o => o.id);

        if (correctOptions.length > 1) {
          // Multiple select mode
          const selectedOptionIds = Array.isArray(answer.option_id) ? answer.option_id : [answer.option_id].filter(Boolean);

          if (selectedOptionIds.length === correctOptions.length && selectedOptionIds.every(id => correctOptions.includes(id))) {
            isCorrect = true;
          }
          // Store array as JSON string in text_response to bypass UUID schema restriction on selected_option_id
          finalgetTextResponse = JSON.stringify(selectedOptionIds);
        } else {
          // Single select mode
          const selectedOption = question.quiz_options.find(o => o.id === answer.option_id);
          isCorrect = Boolean(selectedOption && selectedOption.is_correct);
          finalSelectedOptionId = answer.option_id || null;
        }
      } else if (question.question_type === 'true_false' || question.question_type === 'short_answer') {
        isCorrect = Boolean(answer.text_response && question.correct_answer && answer.text_response.toLowerCase() === question.correct_answer.toLowerCase());
      }

      if (isCorrect) {
        marksForThisQuestion = question.marks || 1;
        marksObtained += marksForThisQuestion;
      }

      responses.push({
        id: uuidv4(),
        quiz_attempt_id: attemptId,
        question_id: answer.question_id,
        selected_option_id: finalSelectedOptionId || null,
        text_response: finalgetTextResponse || null,
        is_correct: Boolean(isCorrect),
        marks_obtained: marksForThisQuestion || 0
      });
    }

    // Insert responses
    const { error: responsesError } = await supabase
      .from('student_responses')
      .insert(responses);

    if (responsesError) {
      return res.status(400).json({ error: responsesError.message });
    }

    // Calculate percentage
    const percentage = totalMarks > 0 ? (marksObtained / totalMarks) * 100 : 0;
    const isPassed = percentage >= (quizData.passing_score || 50);

    // Calculate time taken
    let timeTaken = 0;
    if (attemptData && attemptData[0] && attemptData[0].started_at && attemptData[0].submitted_at) {
      const startTime = new Date(attemptData[0].started_at);
      const endTime = new Date(attemptData[0].submitted_at);
      timeTaken = Math.round((endTime - startTime) / 1000); // in seconds
    }

    console.log('📊 QUIZ GRADING:', {
      quizId,
      totalMarks,
      marksObtained,
      percentage: percentage.toFixed(2),
      isPassed,
      passingScore: quizData.passing_score,
      attemptId,
      timeTaken
    });

    // Update quiz attempt with results
    const { data: updatedAttempt, error: updateError } = await supabase
      .from('quiz_attempts')
      .update({
        total_marks: totalMarks,
        marks_obtained: marksObtained,
        percentage: percentage,
        is_passed: isPassed,
        status: 'graded'
      })
      .eq('id', attemptId)
      .select();

    if (updateError) {
      return res.status(400).json({ error: updateError.message });
    }

    // Fetch inserted responses with related data for frontend display
    const { data: insertedResponses } = await supabase
      .from('student_responses')
      .select('*, quiz_questions(*), quiz_options(*)')
      .eq('quiz_attempt_id', attemptId);

    const resultPayload = {
      message: 'Quiz submitted successfully',
      attempt: normalizeAttempt(updatedAttempt[0]),
      result: {
        totalMarks,
        marksObtained,
        percentage: percentage.toFixed(2),
        isPassed,
        timeTaken: timeTaken // seconds
      },
      responses: insertedResponses
    };

    console.log('📤 SENDING RESPONSE:', {
      result: resultPayload.result,
      attemptKeys: Object.keys(resultPayload.attempt || {}),
      responsesCount: insertedResponses?.length || 0
    });

    res.json(resultPayload);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get Student's Quiz Attempt
router.get('/:id/attempt/:attemptId', authenticateToken, async (req, res) => {
  try {
    const { data: attemptData, error: attemptError } = await supabase
      .from('quiz_attempts')
      .select('*')
      .eq('id', req.params.attemptId)
      .eq('student_id', req.user.id)
      .single();

    if (attemptError) {
      return res.status(404).json({ error: 'Attempt not found' });
    }

    const { data: responses, error: responsesError } = await supabase
      .from('student_responses')
      .select('*')
      .eq('quiz_attempt_id', req.params.attemptId);

    if (responsesError) {
      return res.status(400).json({ error: responsesError.message });
    }

    res.json({
      attempt: normalizeAttempt(attemptData),
      responses
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get all attempts for a student on a specific quiz
router.get('/:id/my-attempts', authenticateToken, authorizeRole(['student', 'admin']), async (req, res) => {
  try {
    if (req.user && req.user.role === 'student') {
      const { data: qCheck } = await supabase.from('quizzes').select('is_competitive').eq('id', req.params.id).single();
      if (req.user.loginType === 'quiz') {
        if (!qCheck?.is_competitive) {
          return res.status(403).json({ error: 'Access denied. This quiz is only available through the courses portal.' });
        }
      } else {
        if (qCheck?.is_competitive) {
          return res.status(403).json({ error: 'Access denied. Competitive quizzes are only available through the quiz portal.' });
        }
      }
    }

    const { data: attempts, error } = await supabase
      .from('quiz_attempts')
      .select('*')
      .eq('quiz_id', req.params.id)
      .eq('student_id', req.user.id)
      .order('submitted_at', { ascending: false });

    if (error) return res.status(400).json({ error: error.message });

    if (attempts && attempts.length > 0) {
      // Fetch responses for the latest attempt to populate results screen
      const latestAttempt = attempts[0];
      const { data: responses } = await supabase
        .from('student_responses')
        .select('*, quiz_questions(*), quiz_options(*)')
        .eq('quiz_attempt_id', latestAttempt.id);

      const result = {
        totalMarks: latestAttempt.total_marks,
        marksObtained: latestAttempt.marks_obtained,
        percentage: latestAttempt.percentage,
        isPassed: latestAttempt.is_passed,
        timeTaken: latestAttempt.started_at && latestAttempt.submitted_at
          ? Math.round((new Date(latestAttempt.submitted_at) - new Date(latestAttempt.started_at)) / 1000)
          : 0
      };

      console.log('📥 FETCHING MY-ATTEMPTS:', {
        attemptId: latestAttempt.id,
        dbPercentage: latestAttempt.percentage,
        dbTotalMarks: latestAttempt.total_marks,
        dbMarksObtained: latestAttempt.marks_obtained,
        timeTaken: result.timeTaken,
        result
      });

      res.json([{ attempt: normalizeAttempt(latestAttempt), result, responses }]);
    } else {
      res.json([]);
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: Get all attempts for a specific quiz
router.get('/:id/all-attempts', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    // Get attempts with student info
    const { data: attempts, error } = await supabase
      .from('quiz_attempts')
      .select(`
        *,
        users:student_id (full_name, email)
      `)
      .eq('quiz_id', req.params.id)
      .order('submitted_at', { ascending: false });

    if (error) return res.status(400).json({ error: error.message });

    // Fetch all responses for these attempts to show exactly what they answered
    const attemptIds = attempts.map(a => a.id);
    let allResponses = [];

    if (attemptIds.length > 0) {
      const { data: responses, error: respError } = await supabase
        .from('student_responses')
        .select(`
          *,
          quiz_questions(question_text, correct_answer),
          quiz_options(option_text, is_correct)
        `)
        .in('quiz_attempt_id', attemptIds);

      if (!respError && responses) {
        allResponses = responses;
      }
    }

    res.json({ attempts: (attempts || []).map(normalizeAttempt), responses: allResponses });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: Delete an attempt to give access to write again
router.delete('/attempt/:attemptId', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    // First delete responses
    await supabase.from('student_responses').delete().eq('quiz_attempt_id', req.params.attemptId);
    // Then delete attempt
    const { error } = await supabase.from('quiz_attempts').delete().eq('id', req.params.attemptId);

    if (error) return res.status(400).json({ error: error.message });
    res.json({ message: 'Attempt deleted successfully, student can retake.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Extract Questions from Document (PDF, DOCX, TXT, or Image)
router.post('/extract-questions', authenticateToken, authorizeRole(['admin']), upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const isImageFile = req.file.mimetype.startsWith('image/');
    const subject = req.body.subject || 'General Science';
    const useAi = req.body.use_ai === 'true' || req.body.use_ai === true;

    // Handle uploaded image sheets (PNG/JPG/WEBP) directly via Vision OCR + manual crop fallback
    if (isImageFile) {
      const dataUrl = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
      const { extractQuestionsFromImages, hasGroqKey } = require('../utils/groq');

      if (!hasGroqKey()) {
        return res.json({
          success: true,
          questions_count: 0,
          questions: [],
          manual_crop_only: true,
          source_pages: [dataUrl],
          message: 'Groq Vision key not configured. Use the interactive page cropper to attach question and option diagrams.'
        });
      }

      try {
        let questions = await extractQuestionsFromImages([dataUrl], subject);
        if (req.body.question_numbers && !useAi) {
          questions = filterByQuestionNumbers(questions, req.body.question_numbers);
        }

        return res.json({
          success: true,
          questions_count: questions.length,
          questions,
          source_pages: [dataUrl],
          needs_crop: true,
          message: questions.length > 0
            ? `Extracted ${questions.length} visual questions. Review diagrams and answers before publishing.`
            : 'No questions auto-detected. You can crop questions manually from the uploaded image.'
        });
      } catch (visionErr) {
        return res.json({
          success: true,
          questions_count: 0,
          questions: [],
          manual_crop_only: true,
          source_pages: [dataUrl],
          warning: visionErr.message,
          message: 'Automatic visual extraction failed; you can crop diagrams manually from the image.'
        });
      }
    }

    // Save non-image document temporarily for text/DOCX extraction
    const fs = require('fs');
    const tempDir = path.join(__dirname, '../temp');

    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const tempFilePath = path.join(tempDir, `${uuidv4()}_${path.basename(req.file.originalname)}`);
    fs.writeFileSync(tempFilePath, req.file.buffer);

    try {
      const text = await extractTextFromDocument(tempFilePath, req.file.mimetype);
      const ext = path.extname(req.file.originalname || '').toLowerCase();
      const isPdf = req.file.mimetype === 'application/pdf' || ext === '.pdf';
      const { generateQuizFromText, hasGroqKey } = require('../utils/groq');

      const sampleRandom = (arr, n) => {
        const copy = [...arr];
        for (let i = copy.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        return copy.slice(0, Math.max(1, n));
      };

      let questions = [];
      let rawParsedCount = 0;
      let warningMsg = '';

      if (useAi) {
        const count = parseInt(req.body.question_numbers, 10) || 5;
        const parsedFromBank = parseQuestionsFromText(text);

        if (hasGroqKey()) {
          try {
            questions = await generateQuizFromText(text, count, subject);
          } catch (aiErr) {
            console.warn('AI quiz generation failed, falling back to local parser:', aiErr.message);
            warningMsg = aiErr.message;
            if (parsedFromBank.length > 0) {
              questions = sampleRandom(parsedFromBank, count);
            }
          }
        } else if (parsedFromBank.length > 0) {
          // Offline / no-API-key fallback: randomly sample from parsed question bank
          questions = sampleRandom(parsedFromBank, count);
        } else if (isPdf) {
          fs.unlinkSync(tempFilePath);
          return res.json({
            success: false,
            requires_visual_extraction: true,
            questions_count: 0,
            questions: [],
            warning: 'GROQ_API_KEY is not configured. Switching to visual page cropper.',
            message: 'PDF appears to contain visual/diagram questions and no Groq API key is configured. Switching to interactive page cropper...'
          });
        } else {
          fs.unlinkSync(tempFilePath);
          return res.status(400).json({
            error: 'Groq API key is not configured for AI generation from raw notes. Uncheck "Generate Random Questions", upload a formatted question bank (1., A)/B) or (a)/(b), Answer:/Sol.), or configure GROQ_API_KEY in backend/.env.'
          });
        }
      } else {
        questions = parseQuestionsFromText(text);
        rawParsedCount = questions.length;
      }

      if (req.body.question_numbers && !useAi) {
        questions = filterByQuestionNumbers(questions, req.body.question_numbers);
      }

      fs.unlinkSync(tempFilePath);

      const incompleteVisuals = isPdf && !useAi && hasIncompleteVisualQuestions(questions);

      if (questions.length === 0) {
        if (isPdf) {
          // Signal frontend to render PDF pages with pdfjs-dist and call /extract-visual
          return res.json({
            success: false,
            requires_visual_extraction: true,
            questions_count: 0,
            questions: [],
            warning: warningMsg || undefined,
            message: 'PDF appears to contain diagram-based or non-standard text questions. Switching to visual page extraction...'
          });
        }
        if (useAi && warningMsg) {
          return res.status(400).json({
            error: `AI quiz generation failed (${warningMsg}) and no formatted questions were found in the document.`
          });
        }
        if (!useAi && rawParsedCount > 0 && req.body.question_numbers) {
          return res.status(400).json({
            error: `Found ${rawParsedCount} question(s), but none matched the requested question numbers (${req.body.question_numbers}).`
          });
        }
        if (!text || !text.trim()) {
          return res.status(400).json({
            error: 'No readable text found in the uploaded document. If it only contains scanned images, upload it as a PDF or PNG/JPG image.'
          });
        }
        return res.status(400).json({
          error: 'No questions found. Please ensure questions are in numbered format (1., 2., etc.) with options (A), B) or (a), (b), etc.)'
        });
      }

      res.json({
        success: true,
        questions_count: questions.length,
        questions,
        requires_visual_extraction: incompleteVisuals,
        warning: warningMsg || undefined,
        message: incompleteVisuals
          ? `Found ${questions.length} questions, some with missing diagram options. Enhancing with visual extraction...`
          : `Found ${questions.length} questions. Review and confirm before creating quiz.`
      });
    } catch (parseError) {
      if (fs.existsSync(tempFilePath)) {
        fs.unlinkSync(tempFilePath);
      }
      throw parseError;
    }
  } catch (err) {
    res.status(500).json({ error: 'Failed to extract questions: ' + err.message });
  }
});

// Extract Visual/Diagram Questions from Rendered Page Images (PDF pages or image sheets)
router.post('/extract-visual', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    const { pages, question_numbers, subject } = req.body;
    if (!Array.isArray(pages) || pages.length === 0) {
      return res.status(400).json({ error: 'No rendered page images provided.' });
    }

    const { extractQuestionsFromImages, hasGroqKey } = require('../utils/groq');
    if (!hasGroqKey()) {
      return res.json({
        success: true,
        questions_count: 0,
        questions: [],
        manual_crop_only: true,
        message: 'Groq Vision key not configured. Use the interactive page cropper to attach diagrams.'
      });
    }

    try {
      let questions = await extractQuestionsFromImages(pages, subject || 'Science');
      if (question_numbers) {
        questions = filterByQuestionNumbers(questions, question_numbers);
      }

      return res.json({
        success: true,
        questions_count: questions.length,
        questions,
        needs_crop: true,
        message: questions.length > 0
          ? `Extracted ${questions.length} visual questions. Review and adjust cropped diagrams before publishing.`
          : 'No questions could be auto-detected from the pages. You can build and crop diagrams manually.'
      });
    } catch (visionErr) {
      return res.json({
        success: true,
        questions_count: 0,
        questions: [],
        manual_crop_only: true,
        warning: visionErr.message,
        message: 'Automatic visual extraction is unavailable; use "Crop from Page" to capture diagrams manually.'
      });
    }
  } catch (err) {
    res.status(500).json({ error: 'Visual extraction failed: ' + err.message });
  }
});

// Create Quiz from Extracted Questions
router.post('/from-document', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    const { title, description, passing_score, time_limit_minutes, subject, questions, visibility } = req.body;

    if (!title || !questions || questions.length === 0) {
      return res.status(400).json({ error: 'Title and questions are required' });
    }

    const quizId = uuidv4();

    // Capitalize subject to match DB and UI filters
    let quizSubject = subject;
    if (quizSubject) {
      const subLower = quizSubject.toLowerCase();
      if (subLower === 'telugu') quizSubject = 'Telugu';
      else if (subLower === 'hindi') quizSubject = 'Hindi';
      else if (subLower === 'english') quizSubject = 'English';
      else if (subLower === 'maths') quizSubject = 'Maths';
      else if (subLower === 'physics') quizSubject = 'Physics';
      else if (subLower === 'chemistry') quizSubject = 'Chemistry';
      else if (subLower === 'biology') quizSubject = 'Biology';
      else if (subLower === 'social' || subLower === 'social studies') quizSubject = 'Social';
    }

    const normalizedQuizClass = normalizeClassSelection(req.body.classes ?? req.body.class ?? req.body.quizClass);
    const normalizedVisibility = normalizeVisibility(visibility);

    // Create quiz
    const { data: quizData, error: quizError } = await supabase
      .from('quizzes')
      .insert([
        {
          id: quizId,
          title,
          description,
          created_by: req.user.id,
          total_questions: questions.length,
          passing_score: passing_score || 50,
          time_limit_minutes: time_limit_minutes || 30,
          subject: quizSubject,
          class: normalizedQuizClass,
          visibility: normalizedVisibility,
          is_published: true
        }
      ])
      .select();

    if (quizError) {
      if (isMissingVisibilityColumnError(quizError)) {
        return res.status(400).json({
          error: "Database column 'quizzes.visibility' is missing. Run this SQL in Supabase SQL Editor: ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS visibility VARCHAR(50) DEFAULT 'Premium Only';"
        });
      }
      return res.status(400).json({ error: quizError.message });
    }

    // Insert questions and options
    let questionsData = [];
    let optionsData = [];

    for (let idx = 0; idx < questions.length; idx++) {
      const q = questions[idx];
      const questionId = uuidv4();
      const richQuestionText = composeRichText(q.question_text || q.questionText, q.questionImage || q.question_image);

      questionsData.push({
        id: questionId,
        quiz_id: quizId,
        question_text: richQuestionText,
        question_type: q.question_type || 'multiple_choice',
        marks: q.marks || 1,
        correct_answer: q.correct_answer,
        order_number: idx + 1
      });

      // Add options if multiple choice
      if (q.options && q.options.length > 0) {
        q.options.forEach((opt, oIdx) => {
          optionsData.push({
            id: uuidv4(),
            question_id: questionId,
            option_text: composeRichText(opt.text || opt.option_text, opt.image || opt.image_url),
            is_correct: opt.is_correct || false,
            order_number: oIdx + 1
          });
        });
      }
    }

    // Insert all questions
    const { error: questionsError } = await supabase
      .from('quiz_questions')
      .insert(questionsData);

    if (questionsError) {
      return res.status(400).json({ error: questionsError.message });
    }

    // Insert all options
    if (optionsData.length > 0) {
      const { error: optionsError } = await supabase
        .from('quiz_options')
        .insert(optionsData);

      if (optionsError) {
        return res.status(400).json({ error: optionsError.message });
      }
    }

    // Automatically enable the quiz for all existing students
    try {
      const { data: studentsData } = await supabase
        .from('users')
        .select('id, class')
        .eq('role', 'student');

      const eligibleStudents = (studentsData || []).filter(student =>
        matchesStudentClass(normalizedQuizClass, student.class)
      );

      if (eligibleStudents.length > 0) {
        const permissionsData = eligibleStudents.map(student => ({
          id: uuidv4(),
          quiz_id: quizId,
          student_id: student.id,
          granted_at: new Date()
        }));

        const { error: permError } = await supabase
          .from('quiz_permissions')
          .insert(permissionsData);

        if (permError) {
          console.error('Error automatically enabling quiz for students:', permError);
        }
      }
    } catch (permErr) {
      console.error('Error in automatic quiz enablement:', permErr);
    }

    res.status(201).json({
      message: 'Quiz created successfully from document',
      quiz: quizData[0],
      questions_count: questions.length
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: Get all quizzes created by this admin (published and unpublished)
router.get('/admin/all-quizzes', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('quizzes')
      .select('*')
      .eq('created_by', req.user.id)
      .order('created_at', { ascending: false });

    if (error) {
      return res.status(400).json({ error: error.message });
    }

    res.json((data || []).map(decorateQuizForAdmin));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: Delete a quiz
router.delete('/:id', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    const quizId = req.params.id;

    // Verify quiz exists and belongs to this admin or is created by admin
    const { data: quizData, error: quizError } = await supabase
      .from('quizzes')
      .select('id, created_by, title')
      .eq('id', quizId)
      .single();

    if (quizError || !quizData) {
      return res.status(404).json({ error: 'Quiz not found' });
    }

    // Verify admin is the creator of the quiz
    if (quizData.created_by !== req.user.id) {
      return res.status(403).json({ error: 'You are not authorized to delete this quiz' });
    }

    // To prevent PostgreSQL foreign key constraint errors, we manually delete all related records in order:
    
    // 1. Fetch all quiz attempts
    const { data: attempts } = await supabase
      .from('quiz_attempts')
      .select('id')
      .eq('quiz_id', quizId);
    
    const attemptIds = attempts?.map(a => a.id) || [];

    // 2. Fetch all quiz questions
    const { data: questions } = await supabase
      .from('quiz_questions')
      .select('id')
      .eq('quiz_id', quizId);
    
    const questionIds = questions?.map(q => q.id) || [];

    // 3. Delete student responses linked to attempts or questions
    if (attemptIds.length > 0) {
      await supabase
        .from('student_responses')
        .delete()
        .in('quiz_attempt_id', attemptIds);
    }
    
    if (questionIds.length > 0) {
      await supabase
        .from('student_responses')
        .delete()
        .in('question_id', questionIds);
    }

    // 4. Delete quiz attempts
    await supabase
      .from('quiz_attempts')
      .delete()
      .eq('quiz_id', quizId);

    // 5. Delete quiz permissions
    await supabase
      .from('quiz_permissions')
      .delete()
      .eq('quiz_id', quizId);

    // 6. Delete quiz options
    if (questionIds.length > 0) {
      await supabase
        .from('quiz_options')
        .delete()
        .in('question_id', questionIds);
    }

    // 7. Delete quiz questions
    await supabase
      .from('quiz_questions')
      .delete()
      .eq('quiz_id', quizId);

    // 8. Finally delete the quiz itself
    const { error: deleteError } = await supabase
      .from('quizzes')
      .delete()
      .eq('id', quizId);

    if (deleteError) {
      return res.status(400).json({ error: deleteError.message });
    }

    res.json({ message: `Quiz "${quizData.title}" and all related student records have been deleted successfully` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: Get students with access to a quiz
router.get('/:id/permissions', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    const quizId = req.params.id;

    // Get quiz details
    const { data: quizData, error: quizError } = await supabase
      .from('quizzes')
      .select('id, title')
      .eq('id', quizId)
      .single();

    if (quizError || !quizData) {
      return res.status(404).json({ error: 'Quiz not found' });
    }

    // Get students with permission to this quiz
    const { data: permissions, error: permError } = await supabase
      .from('quiz_permissions')
      .select(`
        id,
        student_id,
        users:student_id (full_name, email),
        granted_at
      `)
      .eq('quiz_id', quizId)
      .order('granted_at', { ascending: false });

    if (permError) {
      return res.status(400).json({ error: permError.message });
    }

    res.json({
      quiz: quizData,
      students: permissions || [],
      total_students: permissions ? permissions.length : 0
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: Enable quiz for specific students
router.post('/:id/enable-for-students', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    const quizId = req.params.id;
    const { student_ids } = req.body; // Array of student IDs

    if (!student_ids || !Array.isArray(student_ids) || student_ids.length === 0) {
      return res.status(400).json({ error: 'student_ids array is required' });
    }

    // Verify quiz exists
    const { data: quizData, error: quizError } = await supabase
      .from('quizzes')
      .select('id, title')
      .eq('id', quizId)
      .single();

    if (quizError || !quizData) {
      return res.status(404).json({ error: 'Quiz not found' });
    }

    // Verify all students exist
    const { data: studentsData, error: studentsError } = await supabase
      .from('users')
      .select('id')
      .in('id', student_ids)
      .eq('role', 'student');

    if (studentsError || !studentsData || studentsData.length !== student_ids.length) {
      return res.status(400).json({ error: 'One or more students not found' });
    }

    // Insert permissions (ignore duplicates if they already exist)
    // Insert one by one and skip duplicates
    let successCount = 0;
    let skippedCount = 0;

    for (const studentId of student_ids) {
      const permissionId = uuidv4();
      const { error } = await supabase
        .from('quiz_permissions')
        .insert([{
          id: permissionId,
          quiz_id: quizId,
          student_id: studentId,
          granted_at: new Date()
        }]);

      if (error) {
        // Check if it's a unique constraint error (already exists)
        if (error.code === '23505' || error.message.includes('duplicate') || error.message.includes('unique')) {
          skippedCount++;
        } else {
          // Log other errors but continue
          console.error(`Error adding permission for student ${studentId}:`, error);
        }
      } else {
        successCount++;
      }
    }

    const skippedMessage = skippedCount > 0 ? ` (${skippedCount} already had access)` : '';
    res.json({
      message: `Quiz enabled for ${successCount} students${skippedMessage}`,
      quiz: quizData.title,
      students_enabled: successCount,
      skipped: skippedCount
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: Remove quiz access from a student
router.delete('/:id/permissions/:studentId', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    const { id: quizId, studentId } = req.params;

    const { error } = await supabase
      .from('quiz_permissions')
      .delete()
      .eq('quiz_id', quizId)
      .eq('student_id', studentId);

    if (error) {
      return res.status(400).json({ error: error.message });
    }

    res.json({ message: 'Student access to quiz has been removed' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: Update quiz visibility (Public / Premium Only)
router.put('/:id/visibility', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    const quizId = req.params.id;
    const normalizedVisibility = normalizeVisibility(req.body.visibility);

    const { data, error } = await supabase
      .from('quizzes')
      .update({ visibility: normalizedVisibility, updated_at: new Date() })
      .eq('id', quizId)
      .select();

    if (error) {
      if (isMissingVisibilityColumnError(error)) {
        return res.status(400).json({
          error: "Database column 'quizzes.visibility' is missing. Run this SQL in Supabase SQL Editor: ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS visibility VARCHAR(50) DEFAULT 'Premium Only';"
        });
      }
      return res.status(400).json({ error: error.message });
    }

    if (!data || data.length === 0) {
      return res.status(404).json({ error: 'Quiz not found' });
    }

    res.json({
      message: `Quiz set to ${normalizedVisibility === 'Public' ? 'Free (Public)' : 'Premium Only'}`,
      quiz: decorateQuizForAdmin(data[0])
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: Unpublish a quiz
router.put('/:id/unpublish', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    const quizId = req.params.id;

    // Verify quiz exists
    const { data: quizData, error: quizError } = await supabase
      .from('quizzes')
      .select('id, title, is_published')
      .eq('id', quizId)
      .single();

    if (quizError || !quizData) {
      return res.status(404).json({ error: 'Quiz not found' });
    }

    if (!quizData.is_published) {
      return res.status(400).json({ error: 'Quiz is already unpublished' });
    }

    // Update quiz to unpublished
    const { error: updateError } = await supabase
      .from('quizzes')
      .update({ is_published: false, updated_at: new Date() })
      .eq('id', quizId);

    if (updateError) {
      return res.status(400).json({ error: updateError.message });
    }

    res.json({ message: `Quiz "${quizData.title}" has been unpublished successfully` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: Publish a quiz
router.put('/:id/publish', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    const quizId = req.params.id;

    // Verify quiz exists
    const { data: quizData, error: quizError } = await supabase
      .from('quizzes')
      .select('id, title, is_published')
      .eq('id', quizId)
      .single();

    if (quizError || !quizData) {
      return res.status(404).json({ error: 'Quiz not found' });
    }

    if (quizData.is_published) {
      return res.status(400).json({ error: 'Quiz is already published' });
    }

    // Update quiz to published
    const { error: updateError } = await supabase
      .from('quizzes')
      .update({ is_published: true, updated_at: new Date() })
      .eq('id', quizId);

    if (updateError) {
      return res.status(400).json({ error: updateError.message });
    }

    // Automatically enable the quiz for all existing students in the same class upon publication
    try {
      const { data: quizDetails } = await supabase
        .from('quizzes')
        .select('class')
        .eq('id', quizId)
        .single();

      let studentQuery = supabase
        .from('users')
        .select('id')
        .eq('role', 'student');

      const targetClasses = parseClassList(quizDetails?.class);
      if (targetClasses.length > 0) {
        studentQuery = studentQuery.in('class', targetClasses);
      }

      const { data: studentsData } = await studentQuery;

      if (studentsData && studentsData.length > 0) {
        const permissionsData = studentsData.map(student => ({
          id: uuidv4(),
          quiz_id: quizId,
          student_id: student.id,
          granted_at: new Date()
        }));

        // Insert individually to gracefully skip any pre-existing permissions
        for (const perm of permissionsData) {
          await supabase
            .from('quiz_permissions')
            .insert([perm])
            .select()
            .maybeSingle();
        }
      }
    } catch (permErr) {
      console.error('Error automatically enabling quiz on publish:', permErr);
    }

    res.json({ message: `Quiz "${quizData.title}" has been published successfully` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


// Admin: Enable quiz for all students
router.post('/:id/enable-for-all-students', authenticateToken, authorizeRole(['admin']), async (req, res) => {
  try {
    const quizId = req.params.id;

    // Verify quiz exists
    const { data: quizData, error: quizError } = await supabase
      .from('quizzes')
      .select('id, title, class')
      .eq('id', quizId)
      .single();

    if (quizError || !quizData) {
      return res.status(404).json({ error: 'Quiz not found' });
    }

    // Get all students matching the quiz class
    let studentQuery = supabase
      .from('users')
      .select('id')
      .eq('role', 'student');

    const targetClasses = parseClassList(quizData?.class);
    if (targetClasses.length > 0) {
      studentQuery = studentQuery.in('class', targetClasses);
    }

    const { data: studentsData, error: studentsError } = await studentQuery;

    if (studentsError) {
      return res.status(400).json({ error: studentsError.message });
    }

    if (!studentsData || studentsData.length === 0) {
      return res.json({
        message: 'No students found to enable quiz for',
        quiz: quizData.title,
        students_enabled: 0
      });
    }

    // Insert permissions for all students (skip duplicates)
    let successCount = 0;
    let skippedCount = 0;

    for (const student of studentsData) {
      const permissionId = uuidv4();
      const { error } = await supabase
        .from('quiz_permissions')
        .insert([{
          id: permissionId,
          quiz_id: quizId,
          student_id: student.id,
          granted_at: new Date()
        }]);

      if (error) {
        // Check if it's a unique constraint error (already exists)
        if (error.code === '23505' || error.message.includes('duplicate') || error.message.includes('unique')) {
          skippedCount++;
        } else {
          console.error(`Error adding permission for student ${student.id}:`, error);
        }
      } else {
        successCount++;
      }
    }

    const skippedMessage = skippedCount > 0 ? ` (${skippedCount} already had access)` : '';
    res.json({
      message: `Quiz enabled for all ${successCount} students${skippedMessage}`,
      quiz: quizData.title,
      students_enabled: successCount,
      skipped: skippedCount,
      total_students: studentsData.length
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
