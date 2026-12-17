// A small, safe Markdown renderer for chat replies. It builds React elements (never raw HTML), so nothing in a
// reply can inject markup or scripts. Covers what copy replies use: headings, paragraphs, line breaks, bullet and
// numbered lists, **bold**, *italic*, `code`, fenced code blocks, > quotes, --- rules, simple tables and http(s) links.
import { Fragment } from 'react';

const INLINE_SRC = /(`[^`\n]+`)|(\*\*(?:[^*\n]|\*(?!\*))+\*\*|__[^_\n]+__)|(\*[^*\s][^*\n]*\*|_[^_\s][^_\n]*_)|(\[[^\]\n]+\]\((https?:\/\/[^\s)]+)\))|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g;

function inline(text, keyBase = 'i') {
  const out = [];
  let last = 0;
  let m;
  let k = 0;
  // A fresh regex per call: nested calls (bold inside a line) must not share lastIndex with this loop.
  const INLINE = new RegExp(INLINE_SRC.source, 'g');
  while ((m = INLINE.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const key = `${keyBase}-${k++}`;
    if (m[1]) out.push(<code key={key}>{m[1].slice(1, -1)}</code>);
    else if (m[2]) out.push(<strong key={key}>{inline(m[2].slice(2, -2), key)}</strong>);
    else if (m[3]) out.push(<em key={key}>{inline(m[3].slice(1, -1), key)}</em>);
    else if (m[4]) {
      const label = m[4].slice(1, m[4].indexOf(']('));
      out.push(
        <a key={key} href={m[5]} target="_blank" rel="noopener noreferrer">
          {label}
        </a>,
      );
    } else if (m[6])
      out.push(
        <a key={key} href={m[6]} target="_blank" rel="noopener noreferrer">
          {m[6]}
        </a>,
      );
    last = INLINE.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

// Paragraph text keeps single line breaks (copy often relies on them).
const withBreaks = (lines, key) =>
  lines.map((l, i) => (
    <Fragment key={`${key}-${i}`}>
      {i > 0 && <br />}
      {inline(l, `${key}-${i}`)}
    </Fragment>
  ));

const isTableSep = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
const cells = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

export default function Markdown({ text }) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let i = 0;
  let k = 0;
  while (i < lines.length) {
    const line = lines[i];
    const key = `b${k++}`;
    if (!line.trim()) {
      i++;
      continue;
    }
    // ``` code block (an unclosed fence while streaming runs to the end)
    if (/^\s*```/.test(line)) {
      const body = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) body.push(lines[i++]);
      i++;
      blocks.push(
        <pre key={key}>
          <code>{body.join('\n')}</code>
        </pre>,
      );
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      const Tag = `h${Math.min(h[1].length + 1, 5)}`;
      blocks.push(<Tag key={key}>{inline(h[2].replace(/\s+#+\s*$/, ''), key)}</Tag>);
      i++;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      blocks.push(<hr key={key} />);
      i++;
      continue;
    }
    if (/^\s*>/.test(line)) {
      const body = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ''));
      blocks.push(<blockquote key={key}>{withBreaks(body, key)}</blockquote>);
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const headCells = cells(line);
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(cells(lines[i++]));
      blocks.push(
        <div className="md-table" key={key}>
          <table>
            <thead>
              <tr>
                {headCells.map((c, j) => (
                  <th key={j}>{inline(c, `${key}-h${j}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri}>
                  {headCells.map((_, j) => (
                    <td key={j}>{inline(r[j] || '', `${key}-${ri}-${j}`)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    const ul = /^\s*[-*+•]\s+/;
    const ol = /^\s*(\d+)[.)]\s+/;
    if (ul.test(line) || ol.test(line)) {
      const ordered = ol.test(line);
      const re = ordered ? ol : ul;
      const items = [];
      const start = ordered ? Number(ol.exec(line)[1]) : undefined;
      while (i < lines.length && (re.test(lines[i]) || (items.length && /^\s{2,}\S/.test(lines[i]) && !ul.test(lines[i]) && !ol.test(lines[i])))) {
        if (re.test(lines[i])) items.push([lines[i].replace(re, '')]);
        else items[items.length - 1].push(lines[i].trim());
        i++;
      }
      const List = ordered ? 'ol' : 'ul';
      blocks.push(
        <List key={key} start={ordered && start !== 1 ? start : undefined}>
          {items.map((it, j) => (
            <li key={j}>{withBreaks(it, `${key}-${j}`)}</li>
          ))}
        </List>,
      );
      continue;
    }
    // Paragraph: consecutive plain lines.
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^\s*(```|#{1,4}\s|>|[-*+•]\s|\d+[.)]\s)/.test(lines[i]) && !(lines[i].includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1]))) para.push(lines[i++]);
    if (!para.length) para.push(lines[i++]); // safety: always advance
    blocks.push(<p key={key}>{withBreaks(para, key)}</p>);
  }
  return <div className="md">{blocks}</div>;
}
