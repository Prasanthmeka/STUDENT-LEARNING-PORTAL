const pdfParse = require('pdf-parse');
const fs = require('fs');
const path = require('path');

/**
 * Extract text (and inline images for DOCX) from different document formats.
 */
async function extractTextFromDocument(filePath, mimeType) {
  try {
    if (mimeType === 'application/pdf') {
      return await extractFromPDF(filePath);
    } else if (mimeType === 'text/plain') {
      return extractFromText(filePath);
    } else if (mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
      return await extractFromDocx(filePath);
    } else {
      throw new Error('Unsupported file type: ' + mimeType);
    }
  } catch (error) {
    console.error('Error extracting text:', error);
    throw error;
  }
}

async function extractFromPDF(filePath) {
  return new Promise((resolve, reject) => {
    const dataBuffer = fs.readFileSync(filePath);
    pdfParse(dataBuffer)
      .then((data) => {
        resolve(data.text);
      })
      .catch((error) => {
        reject(new Error('Failed to parse PDF: ' + error.message));
      });
  });
}

function extractFromText(filePath) {
  return fs.readFileSync(filePath, 'utf8');
}

function decodeXmlEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function getImageMimeFromExt(ext) {
  const lower = (ext || '').toLowerCase();
  if (lower === '.png') return 'image/png';
  if (lower === '.jpg' || lower === '.jpeg') return 'image/jpeg';
  if (lower === '.gif') return 'image/gif';
  if (lower === '.webp') return 'image/webp';
  if (lower === '.svg') return 'image/svg+xml';
  if (lower === '.bmp') return 'image/bmp';
  return null;
}

/**
 * Extract paragraphs AND embedded images (as inline Markdown data URIs) from DOCX.
 */
async function extractFromDocx(filePath) {
  const AdmZip = require('adm-zip');

  try {
    const zip = new AdmZip(filePath);
    const docXml = zip.readAsText('word/document.xml');

    // Build relationship map rId -> zip entry path for embedded images
    const relsMap = {};
    const relsEntry = zip.getEntry('word/_rels/document.xml.rels');
    if (relsEntry) {
      const relsXml = zip.readAsText(relsEntry);
      const relMatches = relsXml.match(/<Relationship\b[^>]*>/g) || [];
      relMatches.forEach((relTag) => {
        const idMatch = relTag.match(/\bId="([^"]+)"/);
        const targetMatch = relTag.match(/\bTarget="([^"]+)"/);
        if (idMatch && targetMatch) {
          let target = targetMatch[1].replace(/^\/+/, '');
          if (!target.startsWith('word/')) {
            target = `word/${target}`;
          }
          relsMap[idMatch[1]] = target;
        }
      });
    }

    const imageCache = {};
    const resolveImageMarkdown = (rId) => {
      if (!rId || !relsMap[rId]) return '';
      if (imageCache[rId] !== undefined) return imageCache[rId];

      const entryPath = relsMap[rId];
      const ext = path.extname(entryPath);
      const mime = getImageMimeFromExt(ext);
      if (!mime) {
        imageCache[rId] = '';
        return '';
      }

      const entry = zip.getEntry(entryPath);
      if (!entry) {
        imageCache[rId] = '';
        return '';
      }

      const b64 = entry.getData().toString('base64');
      const md = `![diagram](data:${mime};base64,${b64})`;
      imageCache[rId] = md;
      return md;
    };

    let text = '';
    const paragraphMatches = docXml.match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g) || [];

    if (paragraphMatches.length > 0) {
      const paragraphsText = paragraphMatches.map((p) => {
        // Walk <w:t>, <a:blip r:embed="...">, <v:imagedata r:id="..."> in document order
        const tokenRegex = /<w:t\b[^>]*>([^<]*)<\/w:t>|<a:blip\b[^>]*\br:embed="([^"]+)"[^>]*\/?>|<v:imagedata\b[^>]*\br:id="([^"]+)"[^>]*\/?>/g;
        let parts = [];
        let match;
        while ((match = tokenRegex.exec(p)) !== null) {
          if (match[1] !== undefined) {
            parts.push(decodeXmlEntities(match[1]));
          } else {
            const rId = match[2] || match[3];
            const imgMd = resolveImageMarkdown(rId);
            if (imgMd) {
              parts.push(` ${imgMd} `);
            }
          }
        }
        return parts.join('').replace(/[ \t]{2,}/g, ' ').trim();
      });
      text = paragraphsText.filter(Boolean).join('\n');
    }

    if (!text.trim()) {
      const textMatches = docXml.match(/<w:t\b[^>]*>([^<]*)<\/w:t>/g) || [];
      text = textMatches
        .map((match) => decodeXmlEntities(match.replace(/<w:t\b[^>]*>/, '').replace(/<\/w:t>/, '')))
        .join('\n');
    }

    return text;
  } catch (error) {
    throw new Error('Failed to parse DOCX: ' + error.message);
  }
}

const NOISE_LINE_PATTERNS = [
  /^\d{1,3}$/, // standalone page number
  /^https?:\/\/\S+$/i,
  /^www\.\S+$/i,
  /^(?:MULTIPLE\s+CHOICE\s+QUESTIONS|SINGLE\s+CHOICE\s+QUESTIONS|OBJECTIVE\s+QUESTIONS|PRACTICE\s+QUESTIONS|QUESTIONS|EXERCISE(?:\s*[-–]?\s*\d*)?)$/i
];

function isNoiseLine(line) {
  return NOISE_LINE_PATTERNS.some((re) => re.test(line.trim()));
}

function createEmptyQuestion(questionText) {
  return {
    question_text: questionText,
    question_type: 'multiple_choice',
    marks: 1,
    options: [],
    correct_answer: null,
    explanation: ''
  };
}

/**
 * Parse inline multi-column options on a single line, supporting:
 *   A) ... B) ... C) ... D) ...
 *   A. ... B. ...
 *   (a) ... (b) ...
 *   (c) ... (d) ...
 * Avoids splitting on chemistry notation like -> (P), (aq), (s), (l), (g).
 */
function parseInlineOptionsLine(line) {
  // Match option labels: (a)-(e), (A)-(E), a)-e), A)-E), A.-E.
  // Require at least two option labels from a-e / A-E on the same line.
  const markerRegex = /(?:^|\s)(\([a-eA-E]\)|[a-eA-E][\)\.])(?=\s|$|!\[)/g;
  const markers = [];
  let m;
  while ((m = markerRegex.exec(line)) !== null) {
    const raw = m[1];
    const letter = raw.replace(/[().]/g, '').toUpperCase();
    const startIdx = m.index + (m[0].length - raw.length);
    markers.push({ letter, raw, startIdx, endIdx: m.index + m[0].length });
  }

  if (markers.length < 2) {
    return null;
  }

  // Ensure the markers look like a real option sequence (e.g., A&B, C&D, or A..D)
  const letters = markers.map((mk) => mk.letter);
  const isValidSequence =
    (letters.includes('A') && letters.includes('B')) ||
    (letters.includes('C') && letters.includes('D')) ||
    (letters.includes('B') && letters.includes('C'));

  if (!isValidSequence) {
    return null;
  }

  const prefixText = line.slice(0, markers[0].startIdx).trim();
  const parsedOptions = [];
  for (let i = 0; i < markers.length; i++) {
    const start = markers[i].endIdx;
    const end = i + 1 < markers.length ? markers[i + 1].startIdx : line.length;
    parsedOptions.push({
      letter: markers[i].letter,
      text: line.slice(start, end).trim()
    });
  }

  return { prefixText, parsedOptions };
}

/**
 * Apply answer letters to a question's options array.
 */
function applyCorrectLetters(question, letters) {
  if (!question || !letters || letters.length === 0) return;
  const validLetters = [];
  letters.forEach((letter) => {
    const idx = letter.charCodeAt(0) - 65; // A=0, B=1, ...
    if (idx >= 0 && idx < question.options.length) {
      question.options[idx].is_correct = true;
      if (!validLetters.includes(letter)) {
        validLetters.push(letter);
      }
    }
  });
  if (validLetters.length > 0) {
    question.correct_answer = validLetters.join(', ');
  }
}

/**
 * Parse questions from extracted text.
 * Supports:
 * - Numbered questions: 1., 1), Q1., Q.1, Question 1:
 * - Options: A), A., (A), (a), a), a. (single-line, multi-line, or 2-column inline)
 * - Answer / Solution lines: Answer: A, Ans: (c), Correct: B, Sol. (c), Solution: A
 * - Multi-line question stems & embedded Markdown images ![diagram](...)
 */
function parseQuestionsFromText(text) {
  const questions = [];
  if (!text) return questions;

  const normalized = text.replace(/\u00a0/g, ' ');
  const rawLines = normalized
    .split(/\r?\n|\r/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  let currentQuestion = null;
  let inSolutionSection = false;

  const flushCurrentQuestion = () => {
    if (currentQuestion && currentQuestion.options.length >= 2) {
      questions.push(currentQuestion);
    }
    currentQuestion = null;
    inSolutionSection = false;
  };

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];

    // Skip obvious watermark / banner / page-number lines
    if (isNoiseLine(line)) {
      continue;
    }

    // 1. Check if the line is an Answer / Solution line:
    //    Answer: A, Correct Answer: B, Ans. (c), Sol. (c), Solution: C
    const answerMatch = line.match(
      /^(?:correct\s+answer|correct\s+option|answer|correct|ans|solution|sol)\.?\s*:?\s*(.*)$/i
    );
    if (answerMatch) {
      if (currentQuestion) {
        const rest = (answerMatch[1] || '').trim();
        // Extract leading answer token(s) like "(c)", "A, C", "(a) & (b)"
        const leadingTokenMatch = rest.match(/^(\(?[a-eA-E]\)?(?:\s*[,&/and\s]+\s*\(?[a-eA-E]\)?)*)\s*(.*)$/i);
        let remainderText = '';
        if (leadingTokenMatch && leadingTokenMatch[1]) {
          const letters = leadingTokenMatch[1]
            .replace(/[()]/g, ' ')
            .split(/[\s,&/]+/)
            .map((s) => s.trim().toUpperCase())
            .filter((s) => s.length === 1 && s >= 'A' && s <= 'E');
          applyCorrectLetters(currentQuestion, letters);
          remainderText = (leadingTokenMatch[2] || '').trim();
        } else {
          remainderText = rest;
        }

        if (remainderText) {
          currentQuestion.explanation = currentQuestion.explanation
            ? `${currentQuestion.explanation}\n${remainderText}`
            : remainderText;
        }
        inSolutionSection = true;
      }
      continue;
    }

    // 2. Check if a NEW explicitly numbered question starts (e.g. "1. ...", "2) ...", "Q3. ...")
    const numberedQuestionMatch = line.match(/^(?:q(?:uestion)?\.?\s*)?(\d{1,3})\s*[\.\):]\s*(.+)$/i);
    if (numberedQuestionMatch) {
      // Flush previous question if it already has options
      if (currentQuestion && currentQuestion.options.length >= 2) {
        flushCurrentQuestion();
      }
      const qBody = numberedQuestionMatch[2].trim();

      // Check if this single line also has inline options (e.g. "1. Question? A) 1 B) 2")
      const inlineResult = parseInlineOptionsLine(qBody);
      if (inlineResult) {
        currentQuestion = createEmptyQuestion(inlineResult.prefixText);
        inlineResult.parsedOptions.forEach((opt) => {
          currentQuestion.options.push({ text: opt.text, is_correct: false });
        });
        inSolutionSection = false;
      } else {
        currentQuestion = createEmptyQuestion(qBody);
        inSolutionSection = false;
      }
      continue;
    }

    // 3. If we're inside a Sol. block and haven't hit a new numbered question yet,
    //    append explanation lines/diagrams until the next question starts.
    if (inSolutionSection && currentQuestion) {
      currentQuestion.explanation = currentQuestion.explanation
        ? `${currentQuestion.explanation}\n${line}`
        : line;
      continue;
    }

    // 4. Check for inline multi-column options on this line: "(a) ... (b) ..." or "A) ... B) ..."
    const inlineResult = parseInlineOptionsLine(line);
    if (inlineResult) {
      if (inlineResult.prefixText) {
        const cleanPrefix = inlineResult.prefixText.replace(/^(?:q(?:uestion)?\.?\s*)?\d+\s*[\.\):]\s*/i, '').trim();
        if (currentQuestion && currentQuestion.options.length >= 2) {
          flushCurrentQuestion();
        }
        if (!currentQuestion) {
          currentQuestion = createEmptyQuestion(cleanPrefix);
        } else if (cleanPrefix) {
          currentQuestion.question_text = currentQuestion.question_text
            ? `${currentQuestion.question_text}\n${cleanPrefix}`
            : cleanPrefix;
        }
      }
      if (currentQuestion) {
        inlineResult.parsedOptions.forEach((opt) => {
          currentQuestion.options.push({ text: opt.text, is_correct: false });
        });
      }
      continue;
    }

    // 5. Check for a single option line: "(a) ...", "a) ...", "a. ...", "(A) ...", "A) ...", "A. ..."
    const singleOptionMatch = line.match(/^(?:\(([a-eA-E])\)|([a-eA-E])[\)\.])\s*(.*)$/);
    if (singleOptionMatch) {
      const optionText = (singleOptionMatch[3] || '').trim();
      if (currentQuestion) {
        currentQuestion.options.push({
          text: optionText,
          is_correct: false
        });
      }
      continue;
    }

    // 6. Otherwise, it's continuation text or an image line:
    if (currentQuestion) {
      if (currentQuestion.options.length > 0) {
        // Attach diagram/continuation line to the most recent option if it's an image or continuation
        const lastOpt = currentQuestion.options[currentQuestion.options.length - 1];
        lastOpt.text = lastOpt.text ? `${lastOpt.text}\n${line}` : line;
      } else {
        // Append to multi-line question stem (or embedded diagram below stem)
        currentQuestion.question_text = currentQuestion.question_text
          ? `${currentQuestion.question_text}\n${line}`
          : line;
      }
    } else {
      // Unnumbered question line start (only treat as question if not a pure title/header)
      const cleanText = line.replace(/^(?:q(?:uestion)?\.?\s*)?\d+\s*[\.\):]\s*/i, '').trim();
      if (cleanText) {
        currentQuestion = createEmptyQuestion(cleanText);
      }
    }
  }

  flushCurrentQuestion();
  return questions;
}

/**
 * Heuristic check: did text extraction leave empty options or missing visual diagrams?
 */
function hasIncompleteVisualQuestions(questions) {
  if (!questions || questions.length === 0) return true;
  return questions.some((q) => {
    if (!q.options || q.options.length < 2) return true;
    const emptyOptionCount = q.options.filter((o) => !o.text || !o.text.trim()).length;
    return emptyOptionCount > 0;
  });
}

module.exports = {
  extractTextFromDocument,
  parseQuestionsFromText,
  hasIncompleteVisualQuestions
};
