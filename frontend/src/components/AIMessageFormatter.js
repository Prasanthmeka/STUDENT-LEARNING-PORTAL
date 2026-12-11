import React from 'react';

const LATEX_SYMBOLS = [
  [/\\longrightarrow|\\xrightarrow\{[^}]*\}/g, '→'],
  [/\\rightarrow|\\to\b/g, '→'],
  [/\\longleftrightarrow|\\leftrightarrow/g, '↔'],
  [/\\rightleftharpoons/g, '⇌'],
  [/\\Rightarrow/g, '⇒'],
  [/\\Delta/g, 'Δ'],
  [/\\alpha/g, 'α'],
  [/\\beta/g, 'β'],
  [/\\gamma/g, 'γ'],
  [/\\theta/g, 'θ'],
  [/\\lambda/g, 'λ'],
  [/\\mu/g, 'μ'],
  [/\\pi/g, 'π'],
  [/\\sigma/g, 'σ'],
  [/\\omega/g, 'ω'],
  [/\\Omega/g, 'Ω'],
  [/\\times/g, '×'],
  [/\\cdot/g, '·'],
  [/\\pm/g, '±'],
  [/\\leq|\\le\b/g, '≤'],
  [/\\geq|\\ge\b/g, '≥'],
  [/\\neq|\\ne\b/g, '≠'],
  [/\\approx/g, '≈'],
  [/\\infty/g, '∞'],
  [/\^\s*\{\s*\\circ\s*\}|\^\s*\\circ/g, '°'],
  [/\\circ/g, '°'],
  [/\\degree/g, '°'],
  [/\\qquad/g, '   '],
  [/\\quad/g, '  '],
  [/\\[,;:!]/g, ' '],
  [/\\left|\\right/g, '']
];

function normalizeLatexText(raw) {
  let text = raw.trim();

  // Unwrap \text{...}, \mathrm{...}, \mathbf{...}, \textbf{...}
  for (let i = 0; i < 3; i++) {
    text = text.replace(/\\(?:text|mathrm|mathbf|textbf|mathit)\{([^{}]*)\}/g, '$1');
  }

  // Handle common fractions like \frac{1}{2} or \frac{a}{b}
  text = text.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, (_, num, den) => {
    const n = num.trim();
    const d = den.trim();
    if (n === '1' && d === '2') return '½';
    if (n === '1' && d === '3') return '⅓';
    if (n === '2' && d === '3') return '⅔';
    if (n === '1' && d === '4') return '¼';
    if (n === '3' && d === '4') return '¾';
    return `(${n})/(${d})`;
  });

  // Handle \sqrt{...}
  text = text.replace(/\\sqrt\{([^{}]+)\}/g, '√($1)');

  for (const [pattern, replacement] of LATEX_SYMBOLS) {
    text = text.replace(pattern, replacement);
  }

  // Collapse extra whitespace
  return text.replace(/[ \t]{2,}/g, ' ').trim();
}

function renderMathNodes(raw, keyPrefix) {
  const isBoxed = /^\\boxed\{([\s\S]*)\}$/.test(raw.trim());
  const unwrapped = isBoxed ? raw.trim().replace(/^\\boxed\{([\s\S]*)\}$/, '$1') : raw;
  const normalized = normalizeLatexText(unwrapped);

  // Convert _{...}, _x, ^{...}, ^x into sub/sup elements
  const parts = [];
  const subSupRegex = /(\^\{[^}]+\}|\^[A-Za-z0-9+\-°]+|_\{[^}]+\}|_[-A-Za-z0-9+]+)/g;
  let lastIndex = 0;
  let match;
  let idx = 0;

  while ((match = subSupRegex.exec(normalized)) !== null) {
    if (match.index > lastIndex) {
      parts.push(normalized.slice(lastIndex, match.index));
    }
    const token = match[0];
    const isSup = token.startsWith('^');
    const inner = token.slice(1).replace(/^\{|\}$/g, '');
    parts.push(
      isSup
        ? <sup key={`${keyPrefix}-sup-${idx++}`}>{inner}</sup>
        : <sub key={`${keyPrefix}-sub-${idx++}`}>{inner}</sub>
    );
    lastIndex = match.index + token.length;
  }

  if (lastIndex < normalized.length) {
    parts.push(normalized.slice(lastIndex));
  }

  return { parts, isBoxed };
}

function renderInline(text, keyPrefix = 'in') {
  if (!text) return null;

  // Match inline code, inline math \(...\), $...$, **bold**, *italic*, [label](url)
  const tokenRegex = /(`[^`]+`|\\\([\s\S]+?\\\)|\$[^$\n]+\$|\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g;
  const nodes = [];
  let lastIndex = 0;
  let match;
  let idx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;

    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(<code key={key} className="ai-md-inline-code">{token.slice(1, -1)}</code>);
    } else if (
      (token.startsWith('\\(') && token.endsWith('\\)')) ||
      (token.startsWith('$') && token.endsWith('$'))
    ) {
      const inner = token.startsWith('\\(') ? token.slice(2, -2) : token.slice(1, -1);
      const { parts } = renderMathNodes(inner, key);
      nodes.push(<span key={key} className="ai-md-inline-math">{parts}</span>);
    } else if (
      (token.startsWith('**') && token.endsWith('**')) ||
      (token.startsWith('__') && token.endsWith('__'))
    ) {
      nodes.push(<strong key={key}>{renderInline(token.slice(2, -2), `${key}-b`)}</strong>);
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(<em key={key}>{renderInline(token.slice(1, -1), `${key}-i`)}</em>);
    } else if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(token);
      if (linkMatch) {
        nodes.push(
          <a
            key={key}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="ai-md-link"
          >
            {linkMatch[1]}
          </a>
        );
      } else {
        nodes.push(token);
      }
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function isTableSeparator(line) {
  return /^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?\s*$/.test(line);
}

function parseTableRow(line) {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map(cell => cell.trim());
}

export default function AIMessageFormatter({ text }) {
  if (!text || typeof text !== 'string') return null;

  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // 1. Fenced code block ```
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(
        <div key={`code-${blocks.length}`} className="ai-md-code-block">
          {lang && <div className="ai-md-code-lang">{lang}</div>}
          <pre><code>{codeLines.join('\n')}</code></pre>
        </div>
      );
      continue;
    }

    // 2. Display math block \[ ... \] or $$ ... $$
    if (trimmed.startsWith('\\[') || trimmed.startsWith('$$')) {
      const closeDelim = trimmed.startsWith('\\[') ? '\\]' : '$$';
      const openLen = 2;
      let mathText = '';

      if (trimmed.endsWith(closeDelim) && trimmed.length > openLen + closeDelim.length) {
        mathText = trimmed.slice(openLen, -closeDelim.length);
        i++;
      } else {
        const mathLines = [trimmed.slice(openLen)];
        i++;
        while (i < lines.length) {
          const curr = lines[i].trim();
          if (curr.endsWith(closeDelim)) {
            mathLines.push(curr.slice(0, -closeDelim.length));
            i++;
            break;
          }
          mathLines.push(curr);
          i++;
        }
        mathText = mathLines.join(' ');
      }

      const { parts, isBoxed } = renderMathNodes(mathText, `math-${blocks.length}`);
      blocks.push(
        <div
          key={`math-${blocks.length}`}
          className={`ai-md-math-block ${isBoxed ? 'boxed' : ''}`}
        >
          {parts}
        </div>
      );
      continue;
    }

    // 3. Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${blocks.length}`} className="ai-md-hr" />);
      i++;
      continue;
    }

    // 4. Headings (# .. ####)
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = renderInline(headingMatch[2], `h-${blocks.length}`);
      const Tag = level <= 2 ? 'h4' : level === 3 ? 'h5' : 'h6';
      blocks.push(
        <Tag key={`h-${blocks.length}`} className={`ai-md-heading level-${level}`}>
          {content}
        </Tag>
      );
      i++;
      continue;
    }

    // 5. Markdown table
    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = parseTableRow(line);
      i += 2; // skip header & separator
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(parseTableRow(lines[i]));
        i++;
      }

      blocks.push(
        <div key={`tbl-${blocks.length}`} className="ai-md-table-wrap">
          <table className="ai-md-table">
            <thead>
              <tr>
                {headers.map((cell, cIdx) => (
                  <th key={cIdx}>{renderInline(cell, `th-${blocks.length}-${cIdx}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {headers.map((_, cIdx) => (
                    <td key={cIdx}>
                      {renderInline(row[cIdx] || '', `td-${blocks.length}-${rIdx}-${cIdx}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // 6. Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push(
        <blockquote key={`bq-${blocks.length}`} className="ai-md-blockquote">
          {renderInline(quoteLines.join(' '), `bq-${blocks.length}`)}
        </blockquote>
      );
      continue;
    }

    // 7. Unordered list (- , * , • )
    if (/^[-*•]\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul key={`ul-${blocks.length}`} className="ai-md-list">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, `ul-${blocks.length}-${idx}`)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // 8. Ordered list (1. , 2. )
    if (/^\d+\.\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      blocks.push(
        <ol key={`ol-${blocks.length}`} className="ai-md-list ordered">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, `ol-${blocks.length}-${idx}`)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // 9. Standard paragraph (stop before next structural block)
    const paraLines = [];
    while (i < lines.length) {
      const curr = lines[i];
      const currTrimmed = curr.trim();
      if (
        !currTrimmed ||
        currTrimmed.startsWith('```') ||
        currTrimmed.startsWith('\\[') ||
        currTrimmed.startsWith('$$') ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(currTrimmed) ||
        /^(#{1,4})\s+/.test(currTrimmed) ||
        currTrimmed.startsWith('>') ||
        /^[-*•]\s+/.test(currTrimmed) ||
        /^\d+\.\s+/.test(currTrimmed) ||
        (curr.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(currTrimmed);
      i++;
    }

    if (paraLines.length > 0) {
      blocks.push(
        <p key={`p-${blocks.length}`} className="ai-md-paragraph">
          {paraLines.map((pLine, pIdx) => (
            <React.Fragment key={pIdx}>
              {pIdx > 0 && <br />}
              {renderInline(pLine, `p-${blocks.length}-${pIdx}`)}
            </React.Fragment>
          ))}
        </p>
      );
    }
  }

  return <div className="ai-md-body">{blocks}</div>;
}
