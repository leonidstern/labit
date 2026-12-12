// Edits by name or by text, many in one call (one per line, or split by ;):
//   node edit.mjs <in.lay> [<out.lay>] "<edits>"        (no edits given: read from stdin)
// A target is a block name (dom2lay's name=order-size) or a "quoted text" on the screen.
//   move <target> before|after <target>      copy <target> before|after <target>      drop <target>
//   text "<old>" "<new>"                      the words change (and its measured width goes)
//   color "<text>" <colour>                   the words' colour
//   set <target> k=v [k=v…]                   on a name: that block; on a text: the box round it (the nearest with a bg)
//   add before|after|in <target> <lay line>   a new line there (in: as its last child); ` / ` starts a child line, ` / > ` a grandchild
// A block is its line and every line indented under it. Moved or copied, it takes the indent of where it lands.
import fs from 'node:fs';

const [inFile, ...rest] = process.argv.slice(2);
const outFile = rest.length > 1 ? rest[0] : rest.length === 1 && rest[0].endsWith('.lay') ? rest[0] : inFile;
const given = rest.length > 1 ? rest[1] : rest.length === 1 && !rest[0].endsWith('.lay') ? rest[0] : null;
if (!inFile) {
  console.error('node edit.mjs <in.lay> [<out.lay>] "<edits>"');
  process.exit(1);
}
// --outline: what the agent needs to know of a screen, short: its named blocks and the words in each
if (rest[0] === '--outline') {
  const src = fs.readFileSync(inFile, 'utf8').split('\n');
  const out = [];
  let cur = null;
  for (const l of src) {
    const nm = /\sname=([\w-]+)/.exec(l)?.[1];
    if (nm) out.push((cur = { d: (l.length - l.trimStart().length) / 2, nm, words: [] }));
    const t = /^\s*text "([^"]*)"/.exec(l)?.[1];
    if (t && cur && cur.words.length < 8) cur.words.push(t);
  }
  console.log(out.map((b) => `${'  '.repeat(Math.max(0, b.d - 1))}${b.nm}: ${b.words.map((w) => `"${w}"`).join(' ')}`).join('\n'));
  process.exit(0);
}
const edits = (given ?? fs.readFileSync(0, 'utf8')).split(/\n|;(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
let lines = fs.readFileSync(inFile, 'utf8').split('\n');
const ind = (l) => l.length - l.trimStart().length;
const toks = (s) => [...s.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => (m[1] !== undefined ? { s: m[1] } : m[2]));
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const names = () => lines.map((l) => /\sname=([\w-]+)/.exec(l)?.[1]).filter(Boolean);
const lineOf = (t) => {
  const i = typeof t === 'object'
    ? lines.findIndex((l) => new RegExp(`^\\s*text "${esc(t.s)}"`).test(l))
    : lines.findIndex((l) => new RegExp(`\\sname=${esc(t)}(\\s|$)`).test(l));
  if (i < 0) throw new Error(typeof t === 'object' ? `no text "${t.s}"` : `no block named ${t} (names: ${names().join(', ')})`);
  return i;
};
const blockAt = (i) => {
  let j = i + 1;
  while (j < lines.length && lines[j].trim() && ind(lines[j]) > ind(lines[i])) j++;
  return [i, j];
};
// on a text: the box round it (its nearest parent line with a bg), else its parent
const boxOf = (i) => {
  for (let k = i - 1, d = ind(lines[i]); k >= 0; k--) if (ind(lines[k]) < d) {
    if (/\sbg=/.test(lines[k]) || ind(lines[k]) < d - 4) return k;
    d = ind(lines[k]);
  }
  return i;
};
const setOpt = (l, k, v) => (new RegExp(`\\s${esc(k)}=\\S+`).test(l) ? l.replace(new RegExp(`(\\s)${esc(k)}=\\S+`), `$1${k}=${v}`) : `${l} ${k}=${v}`);
const place = (block, where, t) => {
  const [ti, tj] = blockAt(lineOf(t));
  const depth = where === 'in' ? ind(lines[ti]) + 2 : ind(lines[ti]);
  const shift = depth - ind(block[0]);
  const moved = block.map((l) => (shift >= 0 ? ' '.repeat(shift) + l : l.slice(-shift)));
  lines.splice(where === 'before' ? ti : tj, 0, ...moved);
};
const done = [];
for (const e of edits) {
  const [op, ...a] = toks(e);
  if (op === 'move' || op === 'copy') {
    const [i, j] = blockAt(lineOf(a[0]));
    const block = lines.slice(i, j);
    if (op === 'move') lines.splice(i, j - i);
    else block[0] = block[0].replace(/\sname=([\w-]+)/, ' name=$1-copy');
    place(block, a[1], a[2]);
  } else if (op === 'drop') {
    const [i, j] = blockAt(lineOf(a[0]));
    lines.splice(i, j - i);
  } else if (op === 'text') {
    const i = lineOf(a[0]);
    lines[i] = lines[i].replace(`"${a[0].s}"`, `"${a[1].s}"`).replace(/\sw=[\d.]+/, '');
  } else if (op === 'color') {
    const i = lineOf(a[0]);
    const m = /^(\s*text "[^"]*" [\d.]+(?: \d{3})?)((?: [a-z#][\w#-]*)?)(.*)$/.exec(lines[i]);
    lines[i] = m ? `${m[1]} ${a[1]}${m[3]}` : `${lines[i]} c=${a[1]}`;
  } else if (op === 'set') {
    const i = typeof a[0] === 'object' ? boxOf(lineOf(a[0])) : lineOf(a[0]);
    for (const kv of a.slice(1)) { const [k, v] = kv.split('='); lines[i] = setOpt(lines[i], k, v); }
  } else if (op === 'add') {
    const [where, t] = a;
    const body = e.replace(/^add\s+\S+\s+("[^"]*"|\S+)\s+/, '').split(' / ');
    // (a child line may start with > for each level deeper: `row / box bg=quiet / > text "$10" 14`)
    place(body.map((l, n) => { const d = /^>+/.exec(l)?.[0].length || 0; return (n ? '  '.repeat(1 + d) : '') + l.replace(/^>+\s*/, ''); }), where, t);
  } else throw new Error(`unknown edit: ${e}`);
  done.push(op);
}
if (done.some((d) => d === 'add' || d === 'copy')) lines = lines.map((l, n) => (n === 1 ? l.replace(/\sh=[\d.]+/, '') : l)); // (more in it: its height grows)
if (outFile !== inFile) lines = lines.map((l) => l.replace(/^screen "[^"]*"/, `screen "${outFile.split('/').pop().replace(/\.lay$/, '')}"`)); // (its own name: its own output files)
fs.writeFileSync(outFile, lines.join('\n'));
console.log(`${done.length} edits: ${done.join(', ')} → ${outFile}`);
