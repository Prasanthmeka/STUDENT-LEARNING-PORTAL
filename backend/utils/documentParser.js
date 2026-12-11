const pdfParse = require('pdf-parse');
const fs = require('fs');
const path = require('path');

/**
 * Extract text (and inline images for DOCX) from different document formats.
 */
async function extractTextFromDocument(filePath, mimeType) {
  try {
    const ext = path.extname(filePath || '').toLowerCase();
    if (mimeType === 'application/pdf' || ext === '.pdf') {
      return await extractFromPDF(filePath);
    } else if (mimeType === 'text/plain' || ext === '.txt') {
      return extractFromText(filePath);
    } else if (
      mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      ext === '.docx'
    ) {
      return await extractFromDocx(filePath);
    } else {
      throw new Error('Unsupported file type: ' + (mimeType || ext || 'unknown'));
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

function formatListNumber(val, numFmt) {
  const n = parseInt(val, 10);
  if (isNaN(n) || n < 1) return '';

  switch (numFmt) {
    case 'decimal':
      return String(n);
    case 'decimalZero':
      return n < 10 ? `0${n}` : String(n);
    case 'lowerLetter':
    case 'upperLetter': {
      let num = n;
      let str = '';
      const base = numFmt === 'upperLetter' ? 65 : 97;
      while (num > 0) {
        const rem = (num - 1) % 26;
        str = String.fromCharCode(base + rem) + str;
        num = Math.floor((num - 1) / 26);
      }
      return str;
    }
    case 'lowerRoman':
    case 'upperRoman': {
      const numerals = [
        [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
        [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
        [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']
      ];
      let rem = n;
      let roman = '';
      for (const [value, symbol] of numerals) {
        while (rem >= value) {
          roman += symbol;
          rem -= value;
        }
      }
      return numFmt === 'lowerRoman' ? roman.toLowerCase() : roman;
    }
    case 'bullet':
    case 'none':
    default:
      return '';
  }
}

function buildDocxNumberingResolver(zip) {
  const abstractMap = {};
  const numMap = {};
  const styleNumMap = {};

  const parseLvlBlock = (lvlXml) => {
    const startMatch = lvlXml.match(/<w:start\b[^>]*\bw:val="(\d+)"/);
    const fmtMatch = lvlXml.match(/<w:numFmt\b[^>]*\bw:val="([^"]+)"/);
    const textMatch = lvlXml.match(/<w:lvlText\b[^>]*\bw:val="([^"]*)"/);
    return {
      start: startMatch ? parseInt(startMatch[1], 10) : 1,
      numFmt: fmtMatch ? fmtMatch[1] : 'decimal',
      lvlText: textMatch ? decodeXmlEntities(textMatch[1]) : '%1.'
    };
  };

  const numberingEntry = zip.getEntry('word/numbering.xml');
  if (numberingEntry) {
    const numberingXml = zip.readAsText(numberingEntry);

    const abstractRegex = /<w:abstractNum\b[^>]*\bw:abstractNumId="([^"]+)"[^>]*>([\s\S]*?)<\/w:abstractNum>/g;
    let absMatch;
    while ((absMatch = abstractRegex.exec(numberingXml)) !== null) {
      const absId = absMatch[1];
      const body = absMatch[2];
      const levels = {};
      const lvlRegex = /<w:lvl\b[^>]*\bw:ilvl="(\d+)"[^>]*>([\s\S]*?)<\/w:lvl>/g;
      let lvlMatch;
      while ((lvlMatch = lvlRegex.exec(body)) !== null) {
        levels[lvlMatch[1]] = parseLvlBlock(lvlMatch[2]);
      }
      abstractMap[absId] = levels;
    }

    const numRegex = /<w:num\b[^>]*\bw:numId="([^"]+)"[^>]*>([\s\S]*?)<\/w:num>/g;
    let numMatch;
    while ((numMatch = numRegex.exec(numberingXml)) !== null) {
      const numId = numMatch[1];
      const body = numMatch[2];
      const absRef = body.match(/<w:abstractNumId\b[^>]*\bw:val="([^"]+)"/);
      const overrides = {};
      const ovRegex = /<w:lvlOverride\b[^>]*\bw:ilvl="(\d+)"[^>]*>([\s\S]*?)<\/w:lvlOverride>/g;
      let ovMatch;
      while ((ovMatch = ovRegex.exec(body)) !== null) {
        const ilvl = ovMatch[1];
        const ovBody = ovMatch[2];
        const startOv = ovBody.match(/<w:startOverride\b[^>]*\bw:val="(\d+)"/);
        const lvlOv = ovBody.match(/<w:lvl\b[^>]*>([\s\S]*?)<\/w:lvl>/);
        overrides[ilvl] = {
          startOverride: startOv ? parseInt(startOv[1], 10) : null,
          lvlDef: lvlOv ? parseLvlBlock(lvlOv[1]) : null
        };
      }
      if (absRef) {
        numMap[numId] = { abstractNumId: absRef[1], overrides };
      }
    }
  }

  const stylesEntry = zip.getEntry('word/styles.xml');
  if (stylesEntry) {
    const stylesXml = zip.readAsText(stylesEntry);
    const rawStyles = {};
    const styleRegex = /<w:style\b[^>]*\bw:styleId="([^"]+)"[^>]*>([\s\S]*?)<\/w:style>/g;
    let stMatch;
    while ((stMatch = styleRegex.exec(stylesXml)) !== null) {
      const styleId = stMatch[1];
      const body = stMatch[2];
      const basedOnMatch = body.match(/<w:basedOn\b[^>]*\bw:val="([^"]+)"/);
      const numPrMatch = body.match(/<w:numPr\b[^>]*>([\s\S]*?)<\/w:numPr>/);
      let numId = null;
      let ilvl = null;
      if (numPrMatch) {
        const nMatch = numPrMatch[1].match(/<w:numId\b[^>]*\bw:val="([^"]+)"/);
        const iMatch = numPrMatch[1].match(/<w:ilvl\b[^>]*\bw:val="([^"]+)"/);
        if (nMatch) numId = nMatch[1];
        if (iMatch) ilvl = iMatch[1];
      }
      rawStyles[styleId] = {
        basedOn: basedOnMatch ? basedOnMatch[1] : null,
        numId,
        ilvl
      };
    }

    Object.keys(rawStyles).forEach((styleId) => {
      let cur = rawStyles[styleId];
      let numId = null;
      let ilvl = null;
      let depth = 0;
      while (cur && depth < 10) {
        if (numId === null && cur.numId !== null) numId = cur.numId;
        if (ilvl === null && cur.ilvl !== null) ilvl = cur.ilvl;
        if (numId !== null && ilvl !== null) break;
        cur = cur.basedOn ? rawStyles[cur.basedOn] : null;
        depth++;
      }
      if (numId && numId !== '0') {
        styleNumMap[styleId] = { numId, ilvl: ilvl || '0' };
      }
    });
  }

  const counters = {};

  const getLevelDef = (numId, ilvlStr) => {
    const numEntry = numMap[numId];
    if (!numEntry) return null;
    const absLevels = abstractMap[numEntry.abstractNumId] || {};
    const override = numEntry.overrides[ilvlStr];
    const baseDef = (override && override.lvlDef) || absLevels[ilvlStr];
    if (!baseDef) return null;
    return {
      start: override && override.startOverride !== null ? override.startOverride : baseDef.start,
      numFmt: baseDef.numFmt,
      lvlText: baseDef.lvlText
    };
  };

  const nextPrefix = (numId, ilvl) => {
    if (!numId || numId === '0' || !numMap[numId]) return '';
    const ilvlNum = parseInt(ilvl ?? '0', 10) || 0;
    const ilvlStr = String(ilvlNum);
    const lvlDef = getLevelDef(numId, ilvlStr);
    if (!lvlDef || lvlDef.numFmt === 'bullet' || lvlDef.numFmt === 'none') {
      return '';
    }

    if (!counters[numId]) counters[numId] = {};
    // Reset deeper levels whenever a parent level advances
    Object.keys(counters[numId]).forEach((k) => {
      if (parseInt(k, 10) > ilvlNum) {
        delete counters[numId][k];
      }
    });

    if (counters[numId][ilvlNum] === undefined) {
      counters[numId][ilvlNum] = lvlDef.start;
    } else {
      counters[numId][ilvlNum] += 1;
    }

    const formatted = (lvlDef.lvlText || `%${ilvlNum + 1}.`).replace(/%(\d+)/g, (_, idxStr) => {
      const targetLvl = parseInt(idxStr, 10) - 1;
      const targetDef = getLevelDef(numId, String(targetLvl));
      const countVal = counters[numId][targetLvl] !== undefined
        ? counters[numId][targetLvl]
        : (targetLvl === ilvlNum ? counters[numId][ilvlNum] : (targetDef ? targetDef.start : 1));
      return formatListNumber(countVal, targetDef ? targetDef.numFmt : lvlDef.numFmt);
    });

    return formatted.trim();
  };

  return { styleNumMap, nextPrefix };
}

/**
 * Extract paragraphs AND embedded images (as inline Markdown data URIs) from DOCX.
 * Preserves Word list numbering (<w:numPr>), tabs, soft line breaks, and math text.
 */
async function extractFromDocx(filePath) {
  const AdmZip = require('adm-zip');

  try {
    const zip = new AdmZip(filePath);
    const rawDocXml = zip.readAsText('word/document.xml');
    // Drop AlternateContent fallbacks so shapes/diagrams are not duplicated
    const docXml = rawDocXml.replace(/<mc:Fallback\b[^>]*>[\s\S]*?<\/mc:Fallback>/g, '');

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

    const numbering = buildDocxNumberingResolver(zip);
    const outputLines = [];
    const pStack = [];
    let tableDepth = 0;
    let currentRowCells = [];
    let currentCellLines = [];
    let inTableCell = false;

    const emitLine = (line) => {
      if (inTableCell && tableDepth === 1) {
        currentCellLines.push(line);
      } else {
        outputLines.push(line);
      }
    };

    const finalizeParagraph = (para) => {
      const joined = para.parts.join('');
      const subLines = joined
        .split('\n')
        .map((s) => s.replace(/[ \t]{2,}/g, ' ').trim())
        .filter(Boolean);

      if (subLines.length === 0) return;

      let effectiveNumId = para.numId;
      let effectiveIlvl = para.ilvl;
      if (effectiveNumId === null && para.styleId && numbering.styleNumMap[para.styleId]) {
        effectiveNumId = numbering.styleNumMap[para.styleId].numId;
        if (effectiveIlvl === null) {
          effectiveIlvl = numbering.styleNumMap[para.styleId].ilvl;
        }
      }

      if (effectiveNumId && effectiveNumId !== '0') {
        const prefix = numbering.nextPrefix(effectiveNumId, effectiveIlvl);
        if (prefix && !subLines[0].startsWith(prefix)) {
          subLines[0] = `${prefix} ${subLines[0]}`;
        }
      }

      subLines.forEach((l) => emitLine(l));
    };

    const xmlTokenRegex = /<(\/)?(w:tbl|w:tr|w:tc|w:p|w:pPr|w:numPr)(?=\s|\/|>)[^>]*?(\/)?>|<(w:pStyle|w:ilvl|w:numId)\b[^>]*\bw:val="([^"]*)"[^>]*\/?>|<w:t\b[^>]*>([^<]*)<\/w:t>|<m:t\b[^>]*>([^<]*)<\/m:t>|<(w:tab|w:br|w:cr|w:noBreakHyphen)\b[^>]*\/?>|<a:blip\b[^>]*\br:embed="([^"]+)"[^>]*\/?>|<v:imagedata\b[^>]*\br:id="([^"]+)"[^>]*\/?>/g;
    let m;
    while ((m = xmlTokenRegex.exec(docXml)) !== null) {
      const [, isClose, structTag, selfClose, propTag, propVal, wText, mText, specialTag, blipId, vmlId] = m;

      if (structTag === 'w:tbl') {
        if (!selfClose) {
          if (isClose) {
            tableDepth = Math.max(0, tableDepth - 1);
          } else {
            tableDepth += 1;
          }
        }
        continue;
      }

      if (structTag === 'w:tr' && tableDepth === 1 && !selfClose) {
        if (isClose) {
          const nonEmptyCells = currentRowCells.filter(Boolean);
          if (nonEmptyCells.length > 0) {
            outputLines.push(nonEmptyCells.join(' | '));
          }
          currentRowCells = [];
        } else {
          currentRowCells = [];
        }
        continue;
      }

      if (structTag === 'w:tc' && tableDepth === 1 && !selfClose) {
        if (isClose) {
          inTableCell = false;
          currentRowCells.push(currentCellLines.join(' ').trim());
          currentCellLines = [];
        } else {
          inTableCell = true;
          currentCellLines = [];
        }
        continue;
      }

      if (structTag === 'w:p') {
        if (isClose) {
          const finished = pStack.pop();
          if (finished) finalizeParagraph(finished);
        } else if (!selfClose) {
          pStack.push({
            parts: [],
            styleId: null,
            numId: null,
            ilvl: null,
            inPPr: false,
            inNumPr: false
          });
        }
        continue;
      }

      const currentPara = pStack[pStack.length - 1];
      if (!currentPara) continue;

      if (structTag === 'w:pPr') {
        if (!selfClose) currentPara.inPPr = !isClose;
      } else if (structTag === 'w:numPr') {
        if (!selfClose) currentPara.inNumPr = !isClose;
      } else if (propTag === 'w:pStyle' && currentPara.inPPr) {
        currentPara.styleId = propVal;
      } else if (propTag === 'w:ilvl' && currentPara.inNumPr) {
        currentPara.ilvl = propVal;
      } else if (propTag === 'w:numId' && currentPara.inNumPr) {
        currentPara.numId = propVal;
      } else if (wText !== undefined) {
        currentPara.parts.push(decodeXmlEntities(wText));
      } else if (mText !== undefined) {
        currentPara.parts.push(decodeXmlEntities(mText));
      } else if (specialTag === 'w:tab') {
        currentPara.parts.push(' ');
      } else if (specialTag === 'w:br' || specialTag === 'w:cr') {
        currentPara.parts.push('\n');
      } else if (specialTag === 'w:noBreakHyphen') {
        currentPara.parts.push('-');
      } else if (blipId || vmlId) {
        const imgMd = resolveImageMarkdown(blipId || vmlId);
        if (imgMd) {
          currentPara.parts.push(` ${imgMd} `);
        }
      }
    }

    while (pStack.length > 0) {
      finalizeParagraph(pStack.pop());
    }

    let text = outputLines.join('\n');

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
  /^page\s+\d+(?:\s+of\s+\d+)?$/i,
  /^[-_=]{3,}$/,
  /^https?:\/\/\S+$/i,
  /^www\.\S+$/i,
  /^(?:MULTIPLE\s+CHOICE\s+QUESTIONS|SINGLE\s+CHOICE\s+QUESTIONS|OBJECTIVE\s+QUESTIONS|PRACTICE\s+QUESTIONS|QUESTIONS|EXERCISE(?:\s*[-–]?\s*\d*)?)$/i
];

function isNoiseLine(line) {
  return NOISE_LINE_PATTERNS.some((re) => re.test(line.trim()));
}

function isMatchStem(text) {
  if (!text) return false;
  return (
    /\bmatch\s+(?:the\s+)?(?:following|list|column|columns)\b/i.test(text) ||
    /\b(?:list|column)\s*[-–]?\s*(?:i|1|a)\b.*\b(?:list|column)\s*[-–]?\s*(?:ii|2|b)\b/i.test(text)
  );
}

function isMatchTableHeaderLine(line) {
  return /^(?:list|column)\s*[-–]?\s*(?:i{1,3}|1|2|a|b)(?:\s*(?:\||&|vs\.?|and)?\s*(?:list|column)\s*[-–]?\s*(?:i{1,3}|1|2|a|b))*\s*$/i.test(
    line.trim()
  );
}

function isPipeTableRow(line) {
  return line.includes(' | ');
}

function isMatchPairingOption(line) {
  const body = line
    .replace(/^(?:\(([a-eA-E1-5])\)|\[([a-eA-E1-5])\]|([a-eA-E1-5])[\)\.:])\s*/, '')
    .trim();
  const pairs = body.match(
    /(?:^|[\s,(])(?:[a-eA-E]|[p-sP-S]|[1-5]|i{1,3}|iv)\s*[-–>:→]+\s*(?:[a-eA-E]|[p-sP-S]|[1-5]|i{1,3}|iv)(?=$|[\s,);])/gi
  );
  return Boolean(pairs && pairs.length >= 2);
}

function formatSpaceSeparatedMatchRow(line) {
  if (isMatchPairingOption(line) || isPipeTableRow(line)) return line;
  const m = line.match(
    /^((?:\([a-dA-Dp-sP-S]\)|[a-dA-Dp-sP-S][\)\.])\s+.+?)\s+((?:\([1-5iIvV]+\)|[1-5][\)\.]|\b(?:i{1,3}|iv|v)\))\s+.+)$/
  );
  if (m) {
    return `${m[1].trim()} | ${m[2].trim()}`;
  }
  return line;
}

function createEmptyQuestion(questionText, questionNumber = null, questionStyle = 'plain') {
  return {
    question_text: questionText,
    question_type: 'multiple_choice',
    marks: 1,
    options: [],
    correct_answer: null,
    explanation: '',
    _questionNumber: questionNumber,
    _questionStyle: questionStyle,
    _optionStyle: null,
    _inMatchTable: isMatchStem(questionText)
  };
}

function cleanLineForParsing(line) {
  return line
    .replace(/^#{1,6}\s+/, '')
    .replace(/\*\*([^*\n]{1,40})\*\*/g, '$1')
    .trim();
}

function matchNumberedQuestion(line) {
  // 1) "Q1.", "Q.1", "Q-1.", "Question 1:", "Ques 1."
  let m = line.match(/^(?:q(?:ues(?:tion)?)?\.?\s*-?\s*)(\d{1,3})\s*(?:[\.\):\-–]\s*|\s+|$)(.*)$/i);
  if (m) {
    return {
      num: parseInt(m[1], 10),
      style: 'prefixed',
      body: (m[2] || '').trim()
    };
  }

  // 2) "(1) ..." or "[1] ..."
  m = line.match(/^(?:\((\d{1,3})\)|\[(\d{1,3})\])\s*(.*)$/);
  if (m) {
    return {
      num: parseInt(m[1] || m[2], 10),
      style: m[1] ? 'paren' : 'bracket',
      body: (m[3] || '').trim()
    };
  }

  // 3) "1. ...", "1) ...", "1: ...", "1 - ..." (avoid matching decimals like "1.5")
  m = line.match(/^(\d{1,3})\s*(?:[\):\-–]\s*|\.(?!\d)\s*)(.*)$/);
  if (m) {
    return {
      num: parseInt(m[1], 10),
      style: line.includes(')') && !line.includes('.') ? 'num_paren' : 'plain',
      body: (m[2] || '').trim()
    };
  }

  return null;
}

function matchSingleOption(line, currentQuestion) {
  // Letter options: (a), [a], a), A), a., A., a:, A:
  const letterMatch = line.match(
    /^(?:\(([a-eA-E])\)|\[([a-eA-E])\](?=\s|$|!\[)|([a-eA-E])\)|([a-eA-E])[\.:](?=\s|$|!\[))\s*(.*)$/
  );
  if (letterMatch) {
    const letter = (letterMatch[1] || letterMatch[2] || letterMatch[3] || letterMatch[4]).toUpperCase();
    return {
      letter,
      style: 'letter',
      text: (letterMatch[5] || '').trim()
    };
  }

  if (!currentQuestion) return null;

  // Roman numeral options: (i), (ii), (iii), (iv), (v)
  const romanMatch = line.match(/^\((i{1,3}|iv|v)\)\s*(.*)$/i);
  if (romanMatch) {
    const romanMap = { i: 'A', ii: 'B', iii: 'C', iv: 'D', v: 'E' };
    const letter = romanMap[romanMatch[1].toLowerCase()];
    if (letter) {
      return {
        letter,
        style: 'roman',
        text: (romanMatch[2] || '').trim()
      };
    }
  }

  // Numeric options: (1)-(5), [1]-[5], 1)-5) when inside an active question
  const numMatch = line.match(/^(?:\(([1-5])\)|\[([1-5])\]|([1-5])\))\s*(.*)$/);
  if (numMatch) {
    const n = parseInt(numMatch[1] || numMatch[2] || numMatch[3], 10);
    const canStartNumeric =
      currentQuestion.options.length === 0 &&
      n === 1 &&
      Boolean((currentQuestion.question_text || '').trim());
    const canContinueNumeric =
      currentQuestion._optionStyle === 'numeric' &&
      n === currentQuestion.options.length + 1;

    if (canStartNumeric || canContinueNumeric) {
      return {
        letter: String.fromCharCode(64 + n),
        style: 'numeric',
        text: (numMatch[4] || '').trim()
      };
    }
  }

  return null;
}

/**
 * Parse inline multi-column options on a single line, supporting:
 *   A) ... B) ... C) ... D) ...
 *   A. ... B. ...
 *   (a) ... (b) ...
 *   (c) ... (d) ...
 *   (a) ... (c) ... / (b) ... (d) ... (2-column top-to-bottom layout)
 *   (1) ... (2) ... (3) ... (4) ... (when allowNumeric is true)
 */
function parseInlineOptionsLine(line, allowNumeric = false) {
  const letterMarkerRegex = /(?:^|\s|\|)(\([a-eA-E]\)|\[[a-eA-E]\]|[a-eA-E]\)|[a-eA-E][\.:](?=\s|$|!\[))/g;
  const markers = [];
  let m;
  while ((m = letterMarkerRegex.exec(line)) !== null) {
    const raw = m[1];
    const letter = raw.replace(/[().:\[\]]/g, '').toUpperCase();
    const startIdx = m.index + (m[0].length - raw.length);
    markers.push({ letter, raw, startIdx, endIdx: m.index + m[0].length, style: 'letter' });
  }

  if (markers.length >= 2) {
    const letters = markers.map((mk) => mk.letter);
    const first = letters[0];
    const isValidSequence =
      (letters.includes('A') && letters.includes('B')) ||
      (letters.includes('C') && letters.includes('D')) ||
      (letters.includes('B') && letters.includes('C')) ||
      (letters.includes('D') && letters.includes('E')) ||
      (first === 'A' && letters.includes('C')) ||
      (first === 'B' && letters.includes('D'));

    if (isValidSequence) {
      const prefixText = line.slice(0, markers[0].startIdx).replace(/\|\s*$/, '').trim();
      const parsedOptions = markers.map((mk, idx) => {
        const start = mk.endIdx;
        const end = idx + 1 < markers.length ? markers[idx + 1].startIdx : line.length;
        return {
          letter: mk.letter,
          style: 'letter',
          text: line.slice(start, end).replace(/\|\s*$/, '').trim()
        };
      });
      return { prefixText, parsedOptions, style: 'letter' };
    }
  }

  if (allowNumeric) {
    const numMarkerRegex = /(?:^|\s|\|)(\([1-5]\)|\[[1-5]\]|[1-5]\))/g;
    const numMarkers = [];
    while ((m = numMarkerRegex.exec(line)) !== null) {
      const raw = m[1];
      const numVal = parseInt(raw.replace(/[().\[\]]/g, ''), 10);
      const startIdx = m.index + (m[0].length - raw.length);
      numMarkers.push({
        numVal,
        letter: String.fromCharCode(64 + numVal),
        raw,
        startIdx,
        endIdx: m.index + m[0].length
      });
    }

    if (numMarkers.length >= 2) {
      const nums = numMarkers.map((mk) => mk.numVal);
      const first = nums[0];
      const isValidNumSeq =
        (nums.includes(1) && nums.includes(2)) ||
        (nums.includes(3) && nums.includes(4)) ||
        (nums.includes(2) && nums.includes(3)) ||
        (first === 1 && nums.includes(3)) ||
        (first === 2 && nums.includes(4));

      if (isValidNumSeq) {
        const prefixText = line.slice(0, numMarkers[0].startIdx).replace(/\|\s*$/, '').trim();
        const parsedOptions = numMarkers.map((mk, idx) => {
          const start = mk.endIdx;
          const end = idx + 1 < numMarkers.length ? numMarkers[idx + 1].startIdx : line.length;
          return {
            letter: mk.letter,
            style: 'numeric',
            text: line.slice(start, end).replace(/\|\s*$/, '').trim()
          };
        });
        return { prefixText, parsedOptions, style: 'numeric' };
      }
    }
  }

  return null;
}

/**
 * Apply answer letters to a question's options array.
 */
function applyCorrectLetters(question, letters) {
  if (!question || !letters || letters.length === 0) return;
  const validLetters = [];
  letters.forEach((letter) => {
    let targetOpt = question.options.find((opt) => opt._letter === letter);
    if (!targetOpt) {
      const idx = letter.charCodeAt(0) - 65; // A=0, B=1, ...
      if (idx >= 0 && idx < question.options.length) {
        targetOpt = question.options[idx];
      }
    }
    if (targetOpt) {
      targetOpt.is_correct = true;
      if (!validLetters.includes(letter)) {
        validLetters.push(letter);
      }
    }
  });
  if (validLetters.length > 0) {
    question.correct_answer = validLetters.join(', ');
  }
}

function finalizeQuestionForOutput(q) {
  if (q.options.length > 1 && q.options.every((o) => o._letter)) {
    const uniqueLetters = new Set(q.options.map((o) => o._letter));
    if (uniqueLetters.size === q.options.length) {
      q.options.sort((a, b) => a._letter.localeCompare(b._letter));
    }
  }

  return {
    question_text: q.question_text,
    question_type: q.question_type,
    marks: q.marks,
    options: q.options.map(({ text, is_correct }) => ({ text, is_correct })),
    correct_answer: q.correct_answer,
    explanation: q.explanation,
    _questionNumber: q._questionNumber
  };
}

/**
 * Parse questions from extracted text.
 * Supports:
 * - Numbered questions: 1., 1), Q1., Q.1, Question 1:, (1), [1]
 * - Options: A), A., A:, (A), [A], (a), a), a., (1)-(4), (i)-(iv) (single-line, multi-line, or 2-column inline)
 * - Answer / Solution lines: Answer: A, Ans: (c), Correct: B, Sol. (c), Solution: A, and end-of-doc Answer Keys
 * - Multi-line question stems & embedded Markdown images ![diagram](...)
 */
function parseQuestionsFromText(text) {
  const questions = [];
  if (!text) return questions;

  const normalized = text.replace(/\u00a0/g, ' ');
  const rawLines = normalized
    .split(/\r?\n|\r/)
    .map((line) => cleanLineForParsing(line))
    .filter((line) => line.length > 0);

  let currentQuestion = null;
  let inSolutionSection = false;
  let inAnswerKeyTable = false;

  const isFlushableQuestion = (q) =>
    Boolean(
      q &&
      (q.options.length >= 2 ||
        (q.options.length === 0 && (q.correct_answer === 'True' || q.correct_answer === 'False')))
    );

  const flushCurrentQuestion = () => {
    if (currentQuestion) {
      // Support True/False questions that only wrote "Answer: True" / "Answer: False" without A)/B) options
      if (
        currentQuestion.options.length === 0 &&
        (currentQuestion.correct_answer === 'True' || currentQuestion.correct_answer === 'False')
      ) {
        currentQuestion.question_type = 'true_false';
        currentQuestion.options = [
          { text: 'True', is_correct: currentQuestion.correct_answer === 'True' },
          { text: 'False', is_correct: currentQuestion.correct_answer === 'False' }
        ];
      }

      if (currentQuestion.options.length >= 2) {
        questions.push(finalizeQuestionForOutput(currentQuestion));
      }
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

    // 0. Check for standalone Answer Key header at the end of a document
    if (/^(?:answer\s*key|answers|solutions?\s*key|key)\s*:?\s*$/i.test(line)) {
      if (isFlushableQuestion(currentQuestion)) {
        flushCurrentQuestion();
      }
      if (questions.length > 0) {
        inAnswerKeyTable = true;
        continue;
      }
    }

    if (inAnswerKeyTable) {
      const pairRegex = /(?:^|[\s,;])(?:q(?:uestion)?\.?\s*)?(\d{1,3})\s*[\.\):\-–]+\s*\(?([a-eA-E1-5])\)?(?=\s|$|,|;)/gi;
      let pairMatch;
      while ((pairMatch = pairRegex.exec(line)) !== null) {
        const qNum = parseInt(pairMatch[1], 10);
        const rawTok = pairMatch[2].toUpperCase();
        const letter = rawTok >= '1' && rawTok <= '5'
          ? String.fromCharCode(64 + parseInt(rawTok, 10))
          : rawTok;
        const targetQ =
          questions.find((q) => q._questionNumber === qNum) ||
          questions[qNum - 1];
        if (targetQ) {
          applyCorrectLetters(targetQ, [letter]);
        }
      }
      continue;
    }

    // 1. Check if the line is an Answer / Solution line:
    //    Answer: A, Correct Answer: B, Ans. (c), Sol. (c), Solution: C
    const answerMatch = line.match(
      /^(?:correct\s+answer|correct\s+option|answer|correct|ans|solution|sol)\.?\s*[:\-–]?\s*(.*)$/i
    );
    if (answerMatch) {
      if (currentQuestion) {
        const rest = (answerMatch[1] || '').trim();
        const cleanedRest = rest.replace(/^option\s+/i, '');
        // Extract leading answer token(s) like "(c)", "A)", "A, C", "(a) & (b)", or numeric "(2)"
        const leadingTokenMatch = cleanedRest.match(
          /^(\(?[a-eA-E1-5][\)\.]?(?:\s*(?:,|&|\/|\band\b)\s*\(?[a-eA-E1-5][\)\.]?)*)(?=\s|$)(.*)$/i
        );
        const tfMatch = !leadingTokenMatch && cleanedRest.match(/^(true|false)\b(.*)$/i);

        let remainderText = '';
        if (leadingTokenMatch && leadingTokenMatch[1]) {
          const letters = leadingTokenMatch[1]
            .replace(/[().]/g, ' ')
            .split(/[\s,&/]+|\band\b/i)
            .map((s) => s.trim().toUpperCase())
            .map((s) => (s >= '1' && s <= '5' ? String.fromCharCode(64 + parseInt(s, 10)) : s))
            .filter((s) => s.length === 1 && s >= 'A' && s <= 'E');
          applyCorrectLetters(currentQuestion, letters);
          remainderText = (leadingTokenMatch[2] || '').trim();
        } else if (tfMatch) {
          const tfVal = tfMatch[1].charAt(0).toUpperCase() + tfMatch[1].slice(1).toLowerCase();
          const matchedOpt = currentQuestion.options.find(
            (o) => o.text.trim().toLowerCase() === tfVal.toLowerCase()
          );
          if (matchedOpt) {
            matchedOpt.is_correct = true;
          }
          currentQuestion.correct_answer = tfVal;
          remainderText = (tfMatch[2] || '').trim();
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

    // 1.5. Keep Match-the-Following table headers, rows, and list items inside question_text
    if (currentQuestion && currentQuestion.options.length === 0 && !inSolutionSection) {
      const inlineCheck = parseInlineOptionsLine(line, true);
      if (isMatchTableHeaderLine(line) || (isPipeTableRow(line) && !inlineCheck)) {
        currentQuestion._inMatchTable = true;
        currentQuestion.question_text = currentQuestion.question_text
          ? `${currentQuestion.question_text}\n${line}`
          : line;
        continue;
      }

      if (currentQuestion._inMatchTable) {
        const startsOptionBlock =
          Boolean(inlineCheck) ||
          /^(?:\(([a-eA-E1-5])\)|\[([a-eA-E1-5])\]|([a-eA-E1-5])[\)\.:](?=\s|$|!\[)|\((i{1,3}|iv|v)\))/.test(line);

        let shouldExit = false;
        if (startsOptionBlock) {
          if (isMatchPairingOption(line)) {
            shouldExit = true;
          } else {
            // Look ahead within this question to see if more table rows/headers or pairing options follow
            let hasLaterTableOrOptions = false;
            for (let k = i + 1; k < rawLines.length; k++) {
              const ahead = rawLines[k];
              if (isNoiseLine(ahead)) continue;
              if (/^(?:correct\s+answer|correct\s+option|answer|correct|ans|solution|sol)\.?\s*[:\-–]?/i.test(ahead)) {
                break;
              }
              const aheadQ = matchNumberedQuestion(ahead);
              if (
                aheadQ &&
                currentQuestion._questionNumber &&
                ((aheadQ.style === currentQuestion._questionStyle &&
                  aheadQ.num === currentQuestion._questionNumber + 1) ||
                  aheadQ.num > Math.max(5, currentQuestion._questionNumber))
              ) {
                break;
              }
              if (isMatchTableHeaderLine(ahead) || isPipeTableRow(ahead) || isMatchPairingOption(ahead)) {
                hasLaterTableOrOptions = true;
                break;
              }
              if (/^(?:\([b-dB-D]\)|\[[b-dB-D]\]|[b-dB-D][\)\.:])/.test(ahead) && /^(?:\([1-5]\)|[1-5]\))/.test(line)) {
                hasLaterTableOrOptions = true;
                break;
              }
            }
            shouldExit = !hasLaterTableOrOptions;
          }
        }

        if (!shouldExit) {
          const formattedRow = formatSpaceSeparatedMatchRow(line);
          currentQuestion.question_text = currentQuestion.question_text
            ? `${currentQuestion.question_text}\n${formattedRow}`
            : formattedRow;
          continue;
        }
        currentQuestion._inMatchTable = false;
      }
    }

    // 2. Check if this line is a single option line FIRST when it could be a numeric option (1) inside an active question
    const singleOptionCandidate = matchSingleOption(line, currentQuestion);
    if (singleOptionCandidate && singleOptionCandidate.style === 'numeric') {
      currentQuestion._optionStyle = 'numeric';
      currentQuestion.options.push({
        text: singleOptionCandidate.text,
        is_correct: false,
        _letter: singleOptionCandidate.letter
      });
      continue;
    }

    // 3. Check if a NEW explicitly numbered question starts (e.g. "1. ...", "2) ...", "Q3. ...", "Q.1 ...", "(1) ...")
    const numberedQuestion = matchNumberedQuestion(line);
    if (numberedQuestion) {
      if (isFlushableQuestion(currentQuestion)) {
        flushCurrentQuestion();
      }
      const qBody = numberedQuestion.body;

      // Check if this single line also has inline options (e.g. "1. Question? A) 1 B) 2")
      const inlineResult = qBody ? parseInlineOptionsLine(qBody, true) : null;
      if (inlineResult) {
        currentQuestion = createEmptyQuestion(
          inlineResult.prefixText,
          numberedQuestion.num,
          numberedQuestion.style
        );
        currentQuestion._optionStyle = inlineResult.style;
        inlineResult.parsedOptions.forEach((opt) => {
          currentQuestion.options.push({
            text: opt.text,
            is_correct: false,
            _letter: opt.letter
          });
        });
        inSolutionSection = false;
      } else {
        currentQuestion = createEmptyQuestion(
          qBody,
          numberedQuestion.num,
          numberedQuestion.style
        );
        inSolutionSection = false;
      }
      continue;
    }

    // 4. If we're inside a Sol. block and haven't hit a new numbered question yet,
    //    append explanation lines/diagrams until the next question starts.
    if (inSolutionSection && currentQuestion) {
      currentQuestion.explanation = currentQuestion.explanation
        ? `${currentQuestion.explanation}\n${line}`
        : line;
      continue;
    }

    // 5. Check for inline multi-column options on this line: "(a) ... (b) ..." or "A) ... B) ..."
    const inlineResult = parseInlineOptionsLine(line, Boolean(currentQuestion));
    if (inlineResult) {
      if (inlineResult.prefixText) {
        const cleanPrefix = inlineResult.prefixText.replace(/^(?:q(?:uestion)?\.?\s*)?\d+\s*[\.\):\-–]\s*/i, '').trim();
        if (isFlushableQuestion(currentQuestion)) {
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
        if (!currentQuestion._optionStyle) {
          currentQuestion._optionStyle = inlineResult.style;
        }
        inlineResult.parsedOptions.forEach((opt) => {
          currentQuestion.options.push({
            text: opt.text,
            is_correct: false,
            _letter: opt.letter
          });
        });
      }
      continue;
    }

    // 6. Check for a single letter/roman option line: "(a) ...", "a) ...", "a. ...", "(A) ...", "A) ...", "A. ..."
    if (singleOptionCandidate) {
      if (currentQuestion) {
        if (!currentQuestion._optionStyle) {
          currentQuestion._optionStyle = singleOptionCandidate.style;
        }
        currentQuestion.options.push({
          text: singleOptionCandidate.text,
          is_correct: false,
          _letter: singleOptionCandidate.letter
        });
      }
      continue;
    }

    // 7. Otherwise, it's continuation text or an image line:
    if (currentQuestion) {
      if (currentQuestion.options.length > 0) {
        const lastOpt = currentQuestion.options[currentQuestion.options.length - 1];
        lastOpt.text = lastOpt.text ? `${lastOpt.text}\n${line}` : line;
      } else {
        currentQuestion.question_text = currentQuestion.question_text
          ? `${currentQuestion.question_text}\n${line}`
          : line;
      }
    } else {
      const cleanText = line.replace(/^(?:q(?:uestion)?\.?\s*)?\d+\s*[\.\):\-–]\s*/i, '').trim();
      if (cleanText) {
        currentQuestion = createEmptyQuestion(cleanText);
      }
    }
  }

  flushCurrentQuestion();
  return questions.map(({ _questionNumber, ...rest }) => rest);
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
