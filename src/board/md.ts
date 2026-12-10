// A text frame's words as HTML: headings, paragraphs, lists, quotes, code, **bold**, *italic*, `code`. Everything is escaped
// first, so the words never make HTML of their own; a link keeps only its words (a board's text opens nothing).
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const inline = (s: string) =>
  esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*\w])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');

/** The word that makes an option the recommended one. */
export const REC = /\brecommended\b/i;
/** An option's words without "recommended" (its tag says it), the punctuation round it tidied. */
const unrec = (t: string) =>
  t.replace(REC, '').replace(/\(\s*,\s*/g, '(').replace(/\s*,\s*\)/g, ')').replace(/\(\s*\)/g, '').replace(/\s+([.,;:!])/g, '$1')
    .replace(/([,;:])\s*([.!])/g, '$2').replace(/([.!])\s*\./g, '$1').replace(/^\s*[,;:.\-–]\s*/, '').replace(/\s{2,}/g, ' ').trim();
export function md(text: string): string {
  const out: string[] = [];
  let n = 0; // (each numbered item is an option, counted from 1 through the whole text: the one ticked on the board)
  let list: 'ul' | 'ol' | '' = '';
  let para: string[] = [];
  let code: string[] | null = null;
  const flush = () => {
    if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`);
    para = [];
    if (list) out.push(`</${list}>`);
    list = '';
  };
  for (const line of text.split('\n')) {
    if (code) {
      if (line.startsWith('```')) {
        out.push(`<pre>${esc(code.join('\n'))}</pre>`);
        code = null;
      } else code.push(line);
      continue;
    }
    if (line.startsWith('```')) {
      flush();
      code = [];
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    const li = /^\s*(?:([-*+])|(\d+)[.)])\s+(.*)$/.exec(line);
    if (h) {
      flush();
      const n = Math.min(h[1].length, 3);
      out.push(`<h${n}>${inline(h[2])}</h${n}>`);
    } else if (li) {
      if (para.length) flush();
      const kind = li[1] ? 'ul' : 'ol';
      if (list !== kind) {
        if (list) out.push(`</${list}>`);
        out.push(kind === 'ol' && li[2] !== '1' ? `<ol start="${+li[2]}">` : `<${kind}>`);
        list = kind;
      }
      // An option that says it is recommended is marked so (Leo, 10 Dec: "also highlight recs?"): its tag, not the word.
      const rec = kind === 'ol' && REC.test(li[3]);
      const words = rec ? unrec(li[3]) : li[3];
      out.push(kind === 'ol' ? `<li data-o="${++n}"${rec ? ' class="rec"' : ''}><span class="ck">${n}</span>${inline(words)}${rec ? ' <span class="rt">Recommended</span>' : ''}</li>` : `<li>${inline(li[3])}</li>`);
    } else if (/^>\s?/.test(line)) {
      flush();
      out.push(`<blockquote>${inline(line.replace(/^>\s?/, ''))}</blockquote>`);
    } else if (!line.trim()) flush();
    else if (list && /^\s{2,}/.test(line)) out[out.length - 1] = out[out.length - 1].replace(/<\/li>$/, ` ${inline(line.trim())}</li>`);
    else {
      if (list) flush();
      para.push(line.trim());
    }
  }
  if (code) out.push(`<pre>${esc(code.join('\n'))}</pre>`);
  flush();
  return out.join('');
}
