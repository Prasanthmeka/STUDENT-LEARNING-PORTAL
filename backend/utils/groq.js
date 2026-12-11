const axios = require('axios');

const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_CHAT_MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
const FALLBACK_CHAT_MODELS = [
  DEFAULT_CHAT_MODEL,
  'openai/gpt-oss-20b',
  'qwen/qwen3.8-27b'
].filter((model, index, arr) => model && arr.indexOf(model) === index);
const DEFAULT_VISION_MODEL = process.env.GROQ_VISION_MODEL || 'meta-llama/llama-4-scout-17b-16e-instruct';

function getGroqApiKey() {
  return (process.env.GROQ_API_KEY || '').trim();
}

function hasGroqKey() {
  const trimmed = getGroqApiKey();
  return Boolean(
    trimmed &&
    trimmed !== 'dummy-key' &&
    trimmed !== 'your_groq_api_key_here' &&
    !trimmed.startsWith('your_')
  );
}

if (!hasGroqKey()) {
  console.warn('WARNING: GROQ_API_KEY is not defined in the backend environment variables!');
}

async function createGroqChatCompletion({ model, messages, temperature = 0.6, max_tokens = 2048, response_format }) {
  const apiKey = getGroqApiKey();
  const candidateModels = model ? [model] : FALLBACK_CHAT_MODELS;
  let lastError = null;

  for (let i = 0; i < candidateModels.length; i++) {
    const candidateModel = candidateModels[i];
    const payload = {
      model: candidateModel,
      messages,
      temperature,
      max_tokens
    };
    if (response_format) {
      payload.response_format = response_format;
    }

    try {
      const response = await axios.post(GROQ_API_URL, payload, {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        timeout: 60000
      });

      return response.data?.choices?.[0]?.message?.content || '';
    } catch (error) {
      lastError = error;
      const errCode = error.response?.data?.error?.code;
      const isLastCandidate = i === candidateModels.length - 1;
      if (!isLastCandidate && (errCode === 'model_not_found' || error.response?.status === 404)) {
        console.warn(`Groq model "${candidateModel}" unavailable (${errCode}), trying fallback model...`);
        continue;
      }
      throw error;
    }
  }

  throw lastError;
}

const CHAT_SYSTEM_PROMPT = `You are LearnoQube AI, a friendly, knowledgeable, and encouraging assistant for students.

What you can help with:
- Any school or college subject (Mathematics, Physics, Chemistry, Biology, Social Studies, History, Geography, English, Telugu, Hindi, Computer Science, etc.)
- Programming, debugging, technology, AI, and project ideas
- Exam preparation, study techniques, essays, career guidance, and general knowledge questions
- Step-by-step explanations, examples, and translations in English, Hindi, and Telugu

Behavior & Formatting Guidelines:
1. Answer any safe, constructive question clearly and accurately — do not restrict students to a narrow syllabus list.
2. Always organize answers in a clean, structured format:
   - Start with a brief, direct **Answer** (1–2 sentences).
   - Use short, clear section headings (e.g. "### Explanation", "### Step-by-Step", "### Key Takeaways").
   - Use concise bullet points, numbered steps, or Markdown tables when comparing options.
   - End with a short **Summary** or **Quick Tip** when helpful.
3. Prefer readable Unicode symbols for formulas (e.g., ΔG°, ½, →, H₂O, kJ mol⁻¹) instead of raw LaTeX commands like \\text{...} or \\boxed{...} unless complex math notation is strictly needed.
4. Respond in the student's preferred language (English, Hindi, or Telugu) whenever requested.
5. Only refuse requests that involve self-harm, illegal acts, explicit adult content, or cyberattacks/malware.
6. If you are unsure about live/real-time facts or user-specific private records you cannot see, be honest about that limitation rather than guessing.`;

const SYSTEM_PROMPT = `You are LearnoQube AI, a friendly and encouraging educational assistant for students.
Keep explanations clear, structured, engaging, and student-friendly using bullet points and step-by-step solutions.
Support explanations in English, Hindi, and Telugu.`;

/**
 * Generate student chat responses for open-ended questions
 */
async function getAIChatResponse(message, history = [], language = 'English') {
  if (!hasGroqKey()) {
    throw new Error('AI Assistant is not configured yet. Please add a valid GROQ_API_KEY in backend/.env.');
  }

  try {
    const chatMessages = [
      { role: 'system', content: `${CHAT_SYSTEM_PROMPT}\n\nPreferred response language: ${language}.` }
    ];

    // Limit history to last 10 messages to optimize tokens; accept both { role, content } and { sender, text }
    const recentHistory = Array.isArray(history) ? history.slice(-10) : [];
    recentHistory.forEach(msg => {
      const content = msg?.content ?? msg?.text;
      if (!content || typeof content !== 'string') return;
      const role = msg.role === 'user' || msg.sender === 'user' || msg.sender === 'student'
        ? 'user'
        : 'assistant';
      chatMessages.push({ role, content });
    });

    chatMessages.push({ role: 'user', content: message });

    return await createGroqChatCompletion({
      messages: chatMessages,
      temperature: 0.6,
      max_tokens: 2048
    });
  } catch (error) {
    console.error('Groq Chat API Error:', error.response?.data || error.message);
    throw new Error('AI Assistant is temporarily unavailable. Please try again soon.');
  }
}

/**
 * Summarize and translate text materials based on user actions
 */
async function summarizeDocument(text, actionType, language = 'English') {
  if (!hasGroqKey()) {
    throw new Error('AI Assistant is not configured yet. Please add a valid GROQ_API_KEY in backend/.env.');
  }
  try {
    let actionInstruction = 'Provide a clear, structured summary of the following notes.';
    if (actionType === 'summarize') {
      actionInstruction = `Provide a high-quality summary of the following notes in ${language} with key revision bullet points, formulas (if any), and core definitions.`;
    } else if (actionType === 'explain_simply') {
      actionInstruction = `Explain the following concepts in ${language} in simple, easy-to-understand terms. Break down complex jargon.`;
    } else if (actionType === 'translate_telugu') {
      actionInstruction = 'Translate and explain the core concepts of the following notes in clear, student-friendly Telugu.';
    } else if (actionType === 'translate_hindi') {
      actionInstruction = 'Translate and explain the core concepts of the following notes in clear, student-friendly Hindi.';
    } else if (actionType === 'translate') {
      actionInstruction = `Translate and explain the core concepts of the following notes in clear, student-friendly ${language}.`;
    }

    const messages = [
      {
        role: 'system',
        content: `${SYSTEM_PROMPT}\n\nYou are summarizing a study material. Perform the requested task: ${actionInstruction}`
      },
      {
        role: 'user',
        content: `Study notes content:\n\n${text.substring(0, 8000)}`
      }
    ];

    return await createGroqChatCompletion({
      messages,
      temperature: 0.5,
      max_tokens: 2048
    });
  } catch (error) {
    console.error('Groq Summarize API Error:', error.response?.data || error.message);
    throw new Error('AI Material Summarizer failed: ' + (error.response?.data?.error?.message || error.message));
  }
}

/**
 * Automatically generate formatted quizzes from admin documents
 */
async function generateQuizFromText(text, count = 5, subject = 'General Science') {
  if (!hasGroqKey()) {
    throw new Error('GROQ_API_KEY is not configured on the server.');
  }
  try {
    const userPrompt = `Generate a high-quality school quiz from this text material. 
Subject: ${subject}
Number of questions: ${count}

Create a balanced mix of:
- Multiple Choice Questions (MCQ)
- True/False (T/F)
- Fill in the blanks
- Short Answers

You MUST return the output as a valid JSON object matching this exact structure:
{
  "questions": [
    {
      "question_text": "...",
      "question_type": "multiple_choice",
      "marks": 1,
      "correct_answer": "Option A text",
      "options": [
        {"text": "Option A text", "is_correct": true},
        {"text": "Option B text", "is_correct": false},
        {"text": "Option C text", "is_correct": false},
        {"text": "Option D text", "is_correct": false}
      ]
    },
    {
      "question_text": "Photosynthesis only happens in the night. True or False?",
      "question_type": "true_false",
      "marks": 1,
      "correct_answer": "False",
      "options": [
        {"text": "True", "is_correct": false},
        {"text": "False", "is_correct": true}
      ]
    },
    {
      "question_text": "Water boils at _______ degrees Celsius.",
      "question_type": "short_answer",
      "marks": 1,
      "correct_answer": "100"
    }
  ]
}

Only return the raw JSON object. Do not wrap it in markdown code blocks or write other conversational text.

Text material:
${text.substring(0, 8000)}`;

    const rawContent = await createGroqChatCompletion({
      messages: [
        { role: 'system', content: 'You are an elite school teacher who only outputs JSON responses.' },
        { role: 'user', content: userPrompt }
      ],
      temperature: 0.5,
      max_tokens: 2048,
      response_format: { type: 'json_object' }
    });

    const parsedJson = JSON.parse(rawContent);
    return parsedJson.questions;
  } catch (error) {
    console.error('Groq Quiz Generation Error:', error.response?.data || error.message);
    throw new Error('AI Quiz Generator is temporarily offline: ' + (error.response?.data?.error?.message || error.message));
  }
}

function stripEmbeddedImages(str) {
  if (!str || typeof str !== 'string') return '';
  return str.replace(/!\[[^\]]*\]\(data:image\/[^)]+\)/g, '[diagram]').trim();
}

/**
 * Extract existing questions (including chemical structures, equations, and diagram bounding boxes)
 * from page images using Groq Vision.
 */
async function extractQuestionsFromImages(pageDataUrls = [], subject = 'Science') {
  if (!hasGroqKey()) {
    throw new Error('GROQ_API_KEY is not configured on the server.');
  }
  if (!Array.isArray(pageDataUrls) || pageDataUrls.length === 0) {
    throw new Error('No page images provided for visual extraction.');
  }

  // Process up to 5 pages per request to stay well within token/payload limits
  const pagesToProcess = pageDataUrls.slice(0, 5);

  const instructionPrompt = `You are an expert OCR and scientific exam digitizer for ${subject}.
Extract EVERY numbered question visible across the provided document page image(s) verbatim (do NOT invent new questions).

Formatting & Diagram Rules:
1. Ignore watermarks, brand logos, website URLs, section titles (e.g. "MULTIPLE CHOICE QUESTIONS"), and page numbers.
2. Recognize option labels in any format: (a)/(b)/(c)/(d), A)/B)/C)/D), A./B./C./D., including 2-column layouts.
3. Recognize answer keys / solution blocks in any format: "Sol. (c)", "Ans:", "Answer:", "Correct:".
4. For inline formulas and equations that can be written clearly as text (like rate laws or simple text), transcribe them accurately using Unicode subscripts/superscripts (e.g. H⁺, OH⁻, ²).
5. CRITICAL FOR DIAGRAMS / CHEMICAL STRUCTURES / GRAPHS:
   Whenever a question stem, an option (a)-(d), or a solution contains a drawn diagram, chemical structure, reaction scheme, or complex visual formula, ALSO return a tight normalized bounding box [ymin, xmin, ymax, xmax] in integer coordinates 0..1000 relative to that page image (where 0,0 is top-left and 1000,1000 is bottom-right) so the UI can crop the exact figure.
   - Do NOT include the option letter "(a)" inside an option's bbox if avoidable, just the diagram/structure/formula next to it.
   - If an option is pure text (like "None of these"), set its "bbox" to null.
   - If a question has both text and a reaction diagram below it, put the text in "question_text" and the diagram's box in "question_bbox".
6. Set "is_correct": true on the matching option(s) from the printed solution (or solve it yourself if no answer key is printed).

Return STRICT JSON matching this exact schema:
{
  "questions": [
    {
      "pageIndex": 0,
      "question_text": "Identify P in the following reaction",
      "question_bbox": [180, 320, 290, 520],
      "question_type": "multiple_choice",
      "marks": 1,
      "correct_answer": "C",
      "explanation": "Ring expansion / rearrangement gives the aromatic alcohol.",
      "explanation_bbox": [410, 150, 510, 600],
      "options": [
        { "text": "", "bbox": [300, 210, 360, 380], "is_correct": false },
        { "text": "", "bbox": [300, 540, 360, 650], "is_correct": false },
        { "text": "", "bbox": [370, 210, 420, 360], "is_correct": true },
        { "text": "None of these", "bbox": null, "is_correct": false }
      ]
    }
  ]
}`;

  const content = [{ type: 'text', text: instructionPrompt }];
  pagesToProcess.forEach((dataUrl, idx) => {
    content.push({ type: 'text', text: `Page ${idx + 1} (pageIndex: ${idx}):` });
    content.push({
      type: 'image_url',
      image_url: { url: dataUrl }
    });
  });

  try {
    const rawContent = await createGroqChatCompletion({
      model: DEFAULT_VISION_MODEL,
      messages: [
        { role: 'system', content: 'You are an accurate scientific exam OCR digitizer that outputs strictly valid JSON.' },
        { role: 'user', content }
      ],
      temperature: 0.1,
      max_tokens: 4000,
      response_format: { type: 'json_object' }
    });

    const parsedJson = JSON.parse(rawContent);
    const rawQuestions = Array.isArray(parsedJson.questions) ? parsedJson.questions : [];

    return rawQuestions.map((q) => {
      const options = Array.isArray(q.options)
        ? q.options.map((opt) => ({
            text: opt.text || '',
            bbox: Array.isArray(opt.bbox) && opt.bbox.length === 4 ? opt.bbox : null,
            is_correct: Boolean(opt.is_correct)
          }))
        : [];

      const correctLetters = options
        .map((opt, idx) => (opt.is_correct ? String.fromCharCode(65 + idx) : null))
        .filter(Boolean);

      return {
        pageIndex: typeof q.pageIndex === 'number' ? q.pageIndex : 0,
        question_text: q.question_text || '',
        question_bbox: Array.isArray(q.question_bbox) && q.question_bbox.length === 4 ? q.question_bbox : null,
        question_type: q.question_type || 'multiple_choice',
        marks: q.marks || 1,
        correct_answer: q.correct_answer || correctLetters.join(', ') || 'A',
        explanation: q.explanation || '',
        explanation_bbox: Array.isArray(q.explanation_bbox) && q.explanation_bbox.length === 4 ? q.explanation_bbox : null,
        options
      };
    });
  } catch (error) {
    console.error('Groq Vision Extraction Error:', error.response?.data || error.message);
    throw new Error('Visual question extraction failed: ' + (error.response?.data?.error?.message || error.message));
  }
}

/**
 * Generate student-friendly educational breakdowns for completed quiz results
 */
async function explainQuizAnswers(questions, responses) {
  if (!hasGroqKey()) {
    throw new Error('GROQ_API_KEY is not configured on the server.');
  }
  try {
    const promptPayload = questions.map((q, idx) => {
      const resp = responses.find(r => r.question_id === q.id) || {};
      return {
        questionNum: idx + 1,
        questionText: stripEmbeddedImages(q.question_text),
        correctAnswer: stripEmbeddedImages(q.correct_answer || (q.quiz_options && q.quiz_options.find(o => o.is_correct)?.option_text) || ''),
        studentSelectedAnswer: resp.selected_option_id
          ? stripEmbeddedImages(q.quiz_options && q.quiz_options.find(o => o.id === resp.selected_option_id)?.option_text)
          : stripEmbeddedImages(resp.text_response) || 'No response',
        isCorrect: !!resp.is_correct
      };
    });

    const systemPromptText = `You are a warm, nurturing tutor.
Review the student's quiz responses, congratulate them on their effort, and explain the questions they got WRONG.
Provide simple, clear step-by-step scientific or mathematical reasoning for each explained answer.
Format the explanation using Markdown so it reads beautifully.`;

    return await createGroqChatCompletion({
      messages: [
        { role: 'system', content: systemPromptText },
        { role: 'user', content: `Quiz details:\n\n${JSON.stringify(promptPayload, null, 2)}` }
      ],
      temperature: 0.6,
      max_tokens: 2048
    });
  } catch (error) {
    console.error('Groq Quiz Explanation Error:', error.response?.data || error.message);
    throw new Error('Failed to generate answers breakdown: ' + (error.response?.data?.error?.message || error.message));
  }
}

/**
 * Personalized student recommendations based on historical attempts
 */
async function generateRecommendations(attempts, allQuizzes, allMaterials) {
  if (!hasGroqKey()) {
    return {
      weakSubjects: ['General Studies'],
      reasoning: 'Keep reviewing your materials and attempt quizzes to analyze your focus subjects.',
      recommendedQuizzes: allQuizzes.slice(0, 2),
      recommendedMaterials: allMaterials.slice(0, 2)
    };
  }
  try {
    const performanceSummary = attempts.map(a => ({
      quizTitle: a.quizzes?.title,
      subject: a.quizzes?.subject,
      score: a.percentage,
      isPassed: a.is_passed
    }));

    const availableQuizzes = allQuizzes.map(q => ({ id: q.id, title: q.title, subject: q.subject }));
    const availableMaterials = allMaterials.map(m => ({ id: m.id, title: m.title, subject: m.subject }));

    const promptText = `Analyze the student's performance logs and provide clear advice, highlighting weak subjects and suggesting specific next steps.

Student Performance Logs:
${JSON.stringify(performanceSummary, null, 2)}

Available Quizzes for Study:
${JSON.stringify(availableQuizzes, null, 2)}

Available Study Materials for Study:
${JSON.stringify(availableMaterials, null, 2)}

You MUST output your response in JSON format. Do not wrap in markdown or add conversational filler.
The output format must be:
{
  "weakSubjects": ["Maths", "Physics"],
  "reasoning": "A warm, personal summary of where they struggled (e.g. sound waves or fractions) and encouragement.",
  "recommendedQuizzes": [
     {"id": "...", "title": "...", "subject": "..."}
  ],
  "recommendedMaterials": [
     {"id": "...", "title": "...", "subject": "..."}
  ]
}`;

    const rawContent = await createGroqChatCompletion({
      messages: [
        { role: 'system', content: 'You are an EdTech expert analyzing scores and only outputting JSON.' },
        { role: 'user', content: promptText }
      ],
      temperature: 0.5,
      max_tokens: 2048,
      response_format: { type: 'json_object' }
    });

    return JSON.parse(rawContent);
  } catch (error) {
    console.error('Groq Recommendations Error:', error.response?.data || error.message);
    return {
      weakSubjects: ['General Studies'],
      reasoning: 'Keep reviewing your materials and attempt quizzes to analyze your focus subjects.',
      recommendedQuizzes: allQuizzes.slice(0, 2),
      recommendedMaterials: allMaterials.slice(0, 2)
    };
  }
}

module.exports = {
  hasGroqKey,
  getAIChatResponse,
  summarizeDocument,
  generateQuizFromText,
  extractQuestionsFromImages,
  explainQuizAnswers,
  generateRecommendations
};
