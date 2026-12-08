// Phones: scrolling the page down tucks the bar away, leaving only the rabbit; scrolling up, or a tap on the rabbit,
// brings it back. The page moving just after a press on labit's own parts (a jump to a pin) leaves the bar alone, and so
// does a computer. No touch events are sent: iOS Safari often sends none for a swipe that scrolls.
// Not part of `npm test`; CI runs it in the `browser` job. Run: node test/browser/tuck.mjs (needs playwright; NODE_PATH
// can point at a node_modules that has it). One line per check; exits 1 if any fails.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { claimPort } from './port.mjs';
import { stopLab } from './harness.mjs';

const require = createRequire(import.meta.url);
const pw = (() => {
  for (const paths of [undefined, (process.env.NODE_PATH || '').split(path.delimiter)]) {
    try {
      return require(require.resolve('playwright', paths && { paths }));
    } catch {}
  }
  console.log(`playwright is not installed: ${process.env.CI ? 'failed (CI)' : 'skipped'}`);
  process.exit(process.env.CI ? 1 : 0);
})();

const LAB = fileURLToPath(new URL('../../local.mjs', import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (eng, name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${eng.padEnd(8)} ${name}${detail ? ` (${detail})` : ''}`);
};
const until = async (ok, ms = 6000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(60)) if (await ok()) return true;
  return false;
};

async function lab(n) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labit-tuck-'));
  const port = String(claimPort(7900 + n * 40, 30));
  const B = `http://localhost:${port}`;
  const env = { ...process.env, LAB_SETTLE_MS: '0', LABIT_HOME: fs.mkdtempSync(path.join(os.tmpdir(), 'labit-home-')), LABIT_NO_UPDATE_CHECK: '1', LABIT_EXIT_WITH_PARENT: '1' };
  fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>p</title><body style="margin:0">${'<p style="height:300px">row</p>'.repeat(20)}</body>`);
  const server = spawn(process.execPath, [LAB, '.', '--new', '--no-open', '--port', port], { cwd: dir, env });
  for (let i = 0; i < 80; i++) {
    try {
      await fetch(B + '/');
      break;
    } catch {
      await sleep(100);
    }
  }
  // An agent listening, so the rabbit shows.
  const wait = execFile(process.execPath, [LAB, 'wait', '--timeout', '60'], { cwd: dir, env });
  return { B, stop: async () => (wait.kill(), await stopLab(server), fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })) }; // gone before its folder is
}

for (const [n, eng] of (process.env.ENGINES || 'webkit,chromium').split(',').entries()) {
  const L = await lab(n);
  const browser = await pw[eng].launch();
  try {
    for (const phone of [true, false]) {
      const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: eng === 'chromium' } : { viewport: { width: 1000, height: 700 } });
      await ctx.addInitScript(() => localStorage.setItem('lab-name', 'leo'));
      const p = await ctx.newPage();
      await p.goto(L.B + '/');
      await until(() => p.evaluate(() => [...document.querySelectorAll('*')].some((n) => n.shadowRoot?.querySelector('.scrim'))), 3000);
      const shadow = (fn) => p.evaluate((f) => new Function('r', f)([...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot), fn.toString().replace(/^[^{]*{|}$/g, ''));
      const shown = () => shadow(() => { return [...r.querySelector('.bar').children].filter((b) => getComputedStyle(b).display !== 'none' && b.getBoundingClientRect().width > 1 && getComputedStyle(b).opacity !== '0').map((b) => b.className.split(' ')[0] || b.tagName); });
      const rabbit = () => shadow(() => { const l = r.querySelector('.bar > .listener'); return Boolean(l && !l.hidden); });
      check(eng, `${phone ? 'phone' : 'computer'}: the rabbit shows while an agent listens`, await until(rabbit, 8000));
      const before = (await shown()).length;
      // A swipe: the page moves in steps.
      const swipe = async (dy) => {
        for (let i = 0; i < 6; i++) await p.evaluate((d) => scrollBy(0, d), dy / 6), await sleep(30);
        await sleep(450); // the bar's tuck runs 300 ms
      };
      await swipe(400);
      const down = await shown();
      if (!phone) {
        check(eng, 'computer: scrolling down leaves the bar as it is', down.length === before, JSON.stringify(down));
        await ctx.close();
        continue;
      }
      check(eng, 'phone: scrolling down leaves only the rabbit', down.length === 1 && down[0] === 'listener', JSON.stringify(down));
      const look = await shadow(() => { const b = getComputedStyle(r.querySelector('.bar')); return { bg: b.backgroundColor, shadow: b.boxShadow, mark: getComputedStyle(r.querySelector('.bar > .listener .mark')).filter }; });
      check(eng, 'phone: tucked, no tile behind the rabbit, its own shadow instead', /rgba\(0, 0, 0, 0\)|transparent/.test(look.bg) && look.shadow === 'none' && /drop-shadow/.test(look.mark), JSON.stringify(look));
      await swipe(-200);
      check(eng, 'phone: scrolling up brings the bar back', (await shown()).length === before, JSON.stringify(await shown()));
      await swipe(400);
      await shadow(() => { r.querySelector('.bar > .listener').click(); });
      await sleep(450);
      check(eng, 'phone: a tap on the rabbit brings the bar back', (await shown()).length === before, JSON.stringify(await shown()));
      check(eng, 'phone: and the tap opened nothing else', (await p.context().pages()).length === 1 && !(await shadow(() => { return r.host.hasAttribute('data-sheet'); })));
      // A press on the bar, then the page moves (a jump to a pin): the bar stays.
      await shadow(() => { r.querySelector('.bar > .listener').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true })); });
      for (let i = 0; i < 6; i++) await p.evaluate(() => scrollBy(0, 100)), await sleep(30);
      await sleep(450);
      check(eng, 'phone: the page moving just after a press on the bar leaves it alone', (await shown()).length === before, JSON.stringify(await shown()));
      await ctx.close();
    }
  } finally {
    await browser.close();
    await L.stop();
  }
}
process.exit(failed ? 1 : 0);
