// The drift check without a browser: each screen's HTML laid out by Blitz (a Rust HTML/CSS engine: Stylo, Taffy, Parley;
// on the CPU, no window) and each box compared with lay's, as check.mjs does with Chromium. On all 54 screens Blitz's
// boxes are within 0.5 px of Chromium's (texts within 0.05 px), and one screen takes ~30 ms in all, against ~330 ms to
// start Chromium for it: fast enough for every save (watch.mjs). Chromium (check.mjs) stays the judge for a full run.
// The binary: blitz's examples/laybox.rs (in lay-speed/7-blitz), built with cargo; LAYBOX names it, else the build below.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
export const LAYBOX = process.env.LAYBOX || path.join(os.homedir(), 'claude_reserved_folder/blitz/target/release/examples/laybox');
export const hasBlitz = () => fs.existsSync(LAYBOX);
const TOL = 2;
// (Blitz's SVG takes no CSS: an icon's or a chart's stroke="var(--mint)" is drawn black. Its copy gets the colour itself,
// the page's :root values (dark), as the browser would resolve it; the page lay writes keeps its var())
const svgColours = (html) => {
  const v = {}; // (each :root in order, the first value of a name kept: the dark one, before the light media query's)
  for (const [, root] of html.matchAll(/:root\{([^}]*)\}/g)) for (const d of root.split(';')) { const [k, ...x] = d.split(':'); if (x.length) v[k.trim()] ??= x.join(':').trim(); }
  return html.replace(/([\w-]+)="var\((--[\w-]+)\)"/g, (m, a, k) => (v[k] ? `${a}="${v[k]}"` : m));
};
// screens: compile(…, { mark: true })'s. Gives, per screen, its boxes more than 2 px off (worst first) and the ms it took.
// png: a folder for each screen's picture too (name(i): its file's name, scale: 2 for a sharp one), drawn by Vello on the CPU
export const blitzCheck = (screens, { png, name = (i) => `s${i}`, scale = 1 } = {}) => new Promise((ok, no) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'laybox-'));
  const specs = screens.map((sc, i) => { const f = path.join(dir, `${name(i)}.html`); fs.writeFileSync(f, svgColours(sc.html)); return `${f}:${Math.ceil(sc.w)}:${Math.ceil(sc.h)}`; });
  execFile(LAYBOX, [...(png ? ['--png', png, '--scale', String(scale)] : []), ...specs], { maxBuffer: 1 << 28 }, (e, out) => {
    fs.rmSync(dir, { recursive: true, force: true });
    if (e) return no(e);
    const res = out.trim().split('\n').map((l) => JSON.parse(l));
    ok(screens.map((sc, i) => {
      const got = new Map(res[i].boxes.map((b) => [b[0], b.slice(1)]));
      const off = [];
      sc.marks.forEach((m, k) => {
        const b = got.get(k);
        const d = b ? Math.max(Math.abs(m.x - b[0]), Math.abs(m.y - b[1]), Math.abs(m.w - b[2]), Math.abs(m.h - b[3])) : Infinity;
        if (!(d <= TOL)) off.push({ d, k, m, b });
      });
      return { name: sc.name, ms: res[i].layout_ms, boxes: got.size, off: off.sort((a, b) => b.d - a.d) };
    }));
  });
});
