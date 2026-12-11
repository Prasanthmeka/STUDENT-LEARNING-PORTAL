const fs = require('fs');
const os = require('os');
const path = require('path');
const AdmZip = require('adm-zip');
const {
  extractTextFromDocument,
  parseQuestionsFromText
} = require('../utils/documentParser');

describe('documentParser utility', () => {
  test('parses standard numbered questions with A)/B)/C)/D) options and Answer lines', () => {
    const sample = `
Quiz Questions - Chapter 5: Photosynthesis

1. What is the primary function of photosynthesis in plants?
A) To break down glucose for energy
B) To convert light energy into chemical energy stored in glucose
C) To produce oxygen for respiration only
D) To absorb water from the soil
Answer: B

2. Which of the following is NOT a requirement for photosynthesis?
A) Chlorophyll
B) Water
C) Carbon dioxide
D) Nitrogen
Answer: D
`;
    const questions = parseQuestionsFromText(sample);
    expect(questions).toHaveLength(2);
    expect(questions[0].question_text).toBe('What is the primary function of photosynthesis in plants?');
    expect(questions[0].options).toHaveLength(4);
    expect(questions[0].options[1].is_correct).toBe(true);
    expect(questions[0].correct_answer).toBe('B');
    expect(questions[1].options[3].is_correct).toBe(true);
  });

  test('parses Q.1, standalone 1., markdown bold, and ignores decimal numbers in stems', () => {
    const text = `
**Q.1** A sample contains
1.5 g of NaCl dissolved in water.
A: 0.1 M
B: 0.5 M
Answer: B apple-like clarity

2.
What is the boiling point of water?
[A] 50 C
[B] 100 C
Sol. (b) Water boils at 100 C at 1 atm.
`;
    const questions = parseQuestionsFromText(text);
    expect(questions).toHaveLength(2);
    expect(questions[0].question_text).toContain('1.5 g of NaCl');
    expect(questions[0].correct_answer).toBe('B');
    expect(questions[0].options[0].is_correct).toBe(false);
    expect(questions[0].explanation).toBe('apple-like clarity');
    expect(questions[1].question_text).toBe('What is the boiling point of water?');
    expect(questions[1].options[1].is_correct).toBe(true);
    expect(questions[1].explanation).toBe('Water boils at 100 C at 1 atm.');
  });

  test('parses inline options without spaces and 2-column top-to-bottom (a)/(c) and (b)/(d)', () => {
    const text = `
1. Pick colors:
(a)Red (c)Green
(b)Blue (d)Yellow
Answer: B

2. Compute 2+2? A)3 B)4 C)5 D)6
Answer: B
`;
    const questions = parseQuestionsFromText(text);
    expect(questions).toHaveLength(2);
    expect(questions[0].options.map((o) => o.text)).toEqual(['Red', 'Blue', 'Green', 'Yellow']);
    expect(questions[0].options[1].is_correct).toBe(true);
    expect(questions[1].options.map((o) => o.text)).toEqual(['3', '4', '5', '6']);
    expect(questions[1].options[1].is_correct).toBe(true);
  });

  test('distinguishes numeric options (1)-(4) under 1. from numbered 1)/2) questions', () => {
    const numericOptsText = `
1. Which gas is most abundant in air?
(1) Oxygen
(2) Nitrogen
(3) Carbon dioxide
(4) Argon
Answer: 2

2. What is 5 + 5?
1) 8
2) 10
3) 12
4) 15
Answer: (2)
`;
    const qNumeric = parseQuestionsFromText(numericOptsText);
    expect(qNumeric).toHaveLength(2);
    expect(qNumeric[0].options.map((o) => o.text)).toEqual(['Oxygen', 'Nitrogen', 'Carbon dioxide', 'Argon']);
    expect(qNumeric[0].options[1].is_correct).toBe(true);
    expect(qNumeric[1].options.map((o) => o.text)).toEqual(['8', '10', '12', '15']);
    expect(qNumeric[1].options[1].is_correct).toBe(true);

    const parenQuestionsText = `
1) Capital of India?
A) Mumbai
B) New Delhi
Answer: B

2) Capital of Japan?
A) Tokyo
B) Osaka
Answer: A
`;
    const qParen = parseQuestionsFromText(parenQuestionsText);
    expect(qParen).toHaveLength(2);
    expect(qParen[0].question_text).toBe('Capital of India?');
    expect(qParen[1].question_text).toBe('Capital of Japan?');
  });

  test('parses end-of-document Answer Key and True/False questions', () => {
    const text = `
1. Water boils at 100 C.
Answer: True

2. What is the chemical symbol for gold?
(i) Ag
(ii) Au
(iii) Fe
(iv) Cu

Answer Key:
2. (b)
`;
    const questions = parseQuestionsFromText(text);
    expect(questions).toHaveLength(2);
    expect(questions[0].question_type).toBe('true_false');
    expect(questions[0].options[0]).toEqual({ text: 'True', is_correct: true });
    expect(questions[1].options.map((o) => o.text)).toEqual(['Ag', 'Au', 'Fe', 'Cu']);
    expect(questions[1].options[1].is_correct).toBe(true);
    expect(questions[1].correct_answer).toBe('B');
  });

  test('extractFromDocx resolves Word auto-numbering (<w:numPr>), tabs, breaks, math, and images', async () => {
    const zip = new AdmZip();

    const numberingXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="10">
    <w:lvl w:ilvl="0">
      <w:start w:val="1"/>
      <w:numFmt w:val="decimal"/>
      <w:lvlText w:val="%1."/>
    </w:lvl>
    <w:lvl w:ilvl="1">
      <w:start w:val="1"/>
      <w:numFmt w:val="lowerLetter"/>
      <w:lvlText w:val="(%2)"/>
    </w:lvl>
  </w:abstractNum>
  <w:num w:numId="1">
    <w:abstractNumId w:val="10"/>
  </w:num>
</w:numbering>`;

    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
            xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"
            xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
            xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
            xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">
  <w:body>
    <w:p>
      <w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>
      <w:r><w:t>What is </w:t></w:r>
      <m:oMath><m:r><m:t>H2O</m:t></m:r></m:oMath>
      <w:r><w:t>?</w:t></w:r>
      <mc:AlternateContent>
        <mc:Choice Requires="wps"><w:r><a:blip r:embed="rId1"/></w:r></mc:Choice>
        <mc:Fallback><w:r><w:t>What is H2O?</w:t></w:r></mc:Fallback>
      </mc:AlternateContent>
    </w:p>
    <w:p>
      <w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr></w:pPr>
      <w:r><w:t>Water</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr></w:pPr>
      <w:r><w:t>Salt</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t>Answer: A</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>
      <w:r><w:t>Which is a metal?</w:t><w:br/><w:t>A) Iron</w:t><w:tab/><w:t>B) Oxygen</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t>Answer: A</w:t></w:r>
    </w:p>
  </w:body>
</w:document>`;

    const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/img1.png"/>
</Relationships>`;

    zip.addFile('word/numbering.xml', Buffer.from(numberingXml, 'utf8'));
    zip.addFile('word/document.xml', Buffer.from(documentXml, 'utf8'));
    zip.addFile('word/_rels/document.xml.rels', Buffer.from(relsXml, 'utf8'));
    zip.addFile('word/media/img1.png', Buffer.from([137, 80, 78, 71]));

    const tmpPath = path.join(os.tmpdir(), `test-quiz-${Date.now()}.docx`);
    zip.writeZip(tmpPath);

    try {
      const extractedText = await extractTextFromDocument(tmpPath, 'application/octet-stream');
      const questions = parseQuestionsFromText(extractedText);

      expect(questions).toHaveLength(2);
      expect(questions[0].question_text).toContain('What is H2O?');
      expect(questions[0].question_text).toContain('![diagram](data:image/png;base64,');
      expect(questions[0].options.map((o) => o.text)).toEqual(['Water', 'Salt']);
      expect(questions[0].options[0].is_correct).toBe(true);

      expect(questions[1].question_text).toBe('Which is a metal?');
      expect(questions[1].options.map((o) => o.text)).toEqual(['Iron', 'Oxygen']);
      expect(questions[1].options[0].is_correct).toBe(true);
    } finally {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    }
  });
});
