import React from 'react';
import { getApiUrl } from '../services/api';

const IMAGE_MD_REGEX = /!\[([^\]]*)\]\(([^)]+)\)/g;

/**
 * Resolve relative backend image paths against the API origin.
 */
function resolveImageSrc(src) {
  if (!src) return '';
  const trimmed = src.trim();
  if (trimmed.startsWith('data:') || trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  if (trimmed.startsWith('/')) {
    const base = getApiUrl().replace(/\/api\/?$/, '');
    return `${base}${trimmed}`;
  }
  return trimmed;
}

/**
 * Render simple ^{sup} and _{sub} chemistry/math tokens safely as React nodes.
 */
function renderFormattedLine(line, keyPrefix) {
  const tokenRegex = /(\^\{[^}]+\}|_\{[^}]+\})/g;
  const parts = line.split(tokenRegex);

  return parts.map((part, idx) => {
    if (part.startsWith('^{') && part.endsWith('}')) {
      return <sup key={`${keyPrefix}-sup-${idx}`}>{part.slice(2, -1)}</sup>;
    }
    if (part.startsWith('_{') && part.endsWith('}')) {
      return <sub key={`${keyPrefix}-sub-${idx}`}>{part.slice(2, -1)}</sub>;
    }
    return <React.Fragment key={`${keyPrefix}-txt-${idx}`}>{part}</React.Fragment>;
  });
}

/**
 * Split a combined Markdown text+image string into { text, image } for editing forms.
 */
export function splitRichTextAndImage(raw) {
  if (!raw || typeof raw !== 'string') {
    return { text: '', image: '' };
  }
  const match = raw.match(/!\[[^\]]*\]\(([^)]+)\)/);
  const image = match ? match[1].trim() : '';
  const text = raw.replace(/!\[[^\]]*\]\([^)]+\)/g, '').replace(/\n{2,}/g, '\n').trim();
  return { text, image };
}

/**
 * Merge plain text and optional diagram image URL/dataURI back into Markdown format.
 */
export function mergeRichTextAndImage(text, image) {
  const cleanText = (text || '').trim();
  const cleanImg = (image || '').trim();
  if (!cleanImg) return cleanText;
  const imgTag = `![diagram](${cleanImg})`;
  return cleanText ? `${cleanText}\n${imgTag}` : imgTag;
}

function groupTextLinesWithTables(lines) {
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    if (lines[i].includes(' | ')) {
      const tableRows = [];
      let j = i;
      while (j < lines.length && lines[j].includes(' | ')) {
        tableRows.push(lines[j].split(' | ').map((cell) => cell.trim()));
        j++;
      }
      if (tableRows.length >= 2) {
        blocks.push({ type: 'table', rows: tableRows });
        i = j;
        continue;
      }
    }

    const textLines = [];
    while (i < lines.length && !(lines[i].includes(' | ') && i + 1 < lines.length && lines[i + 1].includes(' | '))) {
      textLines.push(lines[i]);
      i++;
    }
    if (textLines.length > 0) {
      blocks.push({ type: 'lines', lines: textLines });
    }
  }

  return blocks;
}

/**
 * Renders question stems, options, and explanations that may contain:
 * - Multi-line text & chemical formulas (with ^{...} / _{...} or Unicode sub/superscripts)
 * - Pipe-delimited Match-the-Following tables (e.g. LIST-I | LIST-II)
 * - Embedded Markdown diagram images ![diagram](data:image/... or URL)
 */
const RichQuizContent = ({ content, className = '', imageClassName = '' }) => {
  if (!content || typeof content !== 'string') {
    return null;
  }

  const segments = [];
  let lastIndex = 0;
  let match;
  const regex = new RegExp(IMAGE_MD_REGEX.source, 'g');

  while ((match = regex.exec(content)) !== null) {
    if (match.index > lastIndex) {
      const textChunk = content.slice(lastIndex, match.index).trim();
      if (textChunk) {
        segments.push({ type: 'text', value: textChunk });
      }
    }
    segments.push({
      type: 'image',
      alt: match[1] || 'Diagram',
      src: resolveImageSrc(match[2])
    });
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < content.length) {
    const trailing = content.slice(lastIndex).trim();
    if (trailing) {
      segments.push({ type: 'text', value: trailing });
    }
  }

  if (segments.length === 0) {
    return null;
  }

  return (
    <div className={`space-y-2 ${className}`}>
      {segments.map((seg, idx) => {
        if (seg.type === 'image') {
          return (
            <div key={`img-${idx}`} className="my-1">
              <img
                src={seg.src}
                alt={seg.alt}
                loading="lazy"
                className={`max-w-full max-h-60 rounded-xl border border-slate-200 dark:border-slate-700 bg-white p-1.5 object-contain shadow-sm ${imageClassName}`}
              />
            </div>
          );
        }

        const lines = seg.value.split('\n');
        const blocks = groupTextLinesWithTables(lines);

        return (
          <div key={`txt-${idx}`} className="space-y-2 leading-relaxed">
            {blocks.map((block, bIdx) => {
              if (block.type === 'table') {
                return (
                  <div key={`tbl-${idx}-${bIdx}`} className="overflow-x-auto my-2">
                    <table className="w-full border-collapse border border-slate-300 dark:border-slate-600 text-sm">
                      <tbody>
                        {block.rows.map((cells, rIdx) => (
                          <tr
                            key={`tr-${idx}-${bIdx}-${rIdx}`}
                            className={rIdx === 0 ? 'font-semibold bg-slate-100/70 dark:bg-slate-800/70' : ''}
                          >
                            {cells.map((cell, cIdx) => (
                              <td
                                key={`td-${idx}-${bIdx}-${rIdx}-${cIdx}`}
                                className="border border-slate-300 dark:border-slate-600 px-3 py-1.5 align-top"
                              >
                                {renderFormattedLine(cell, `${idx}-${bIdx}-${rIdx}-${cIdx}`)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              }

              return (
                <div key={`lines-${idx}-${bIdx}`} className="whitespace-pre-wrap break-words">
                  {block.lines.map((line, lIdx) => (
                    <React.Fragment key={`line-${idx}-${bIdx}-${lIdx}`}>
                      {renderFormattedLine(line, `${idx}-${bIdx}-${lIdx}`)}
                      {lIdx < block.lines.length - 1 && <br />}
                    </React.Fragment>
                  ))}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
};

export default RichQuizContent;
