// A picture pasted or dropped into a comment box in real browsers (WebKit and Chrome's engine): the strip with its ✕, the
// picture sent smaller, the comment saved with it, the thread showing it. Not part of `npm test`; CI runs it in the `browser` job.
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, freshLab, sleep, settle, check, finish } from './harness.mjs';

const pw = playwright({ ciFails: true });
const PORT = claimPort(8420, 30);
const B = `http://localhost:${PORT}`;
// Each engine on a lab of its own: the replies the one before saved would be found as this one's.
const L = freshLab('labit-attach-', (dir) => {
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><meta charset="utf-8"><title>Home</title><h1 style="margin:80px">Home</h1><p>words</p>');
  fs.writeFileSync(path.join(dir, 'labit.json'), JSON.stringify({ port: PORT }));
}, { base: B });
const list = async () => (await (await fetch(`${B}/_lab/api/comments?page=/index`)).json()).comments || [];
// a picture as the clipboard (or a drag) carries it: drawn here at 3000 × 2000
const dataOf = (p) => p.evaluateHandle(async () => {
  const cv = Object.assign(document.createElement('canvas'), { width: 3000, height: 2000 });
  const g = cv.getContext('2d');
  g.fillStyle = '#e63'; g.fillRect(0, 0, 3000, 2000);
  const dt = new DataTransfer();
  dt.items.add(new File([await new Promise((r) => cv.toBlob(r, 'image/png'))], 'image.png', { type: 'image/png' }));
  return dt;
});
try {
  for (const eng of engines()) {
    await L.up();
    const browser = await pw[eng].launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
      await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'tester'); localStorage.setItem('lab-on', '1'); });
      const p = await ctx.newPage();
      p.on('pageerror', (e) => console.log('pageerror', e.message));
      await p.goto(B + '/');
      await p.waitForFunction(() => [...document.querySelectorAll('*')].some((n) => n.shadowRoot?.querySelector('.scrim')), null, { timeout: 8000 });
      await settle(p, 800);
      const until = async (fn, tries = 40) => { for (let i = 0; i < tries; i++) { const v = await fn(); if (v) return v; await sleep(150); } return false; };
      await p.mouse.click(300, 160);
      const area = p.locator('textarea').first();
      check(eng, 'a click opens the comment box', await until(async () => (await area.count()) > 0));
      await area.focus();
      const paste = async (words = 'image.png') => (await p.evaluate(async (words) => {
        const cv = Object.assign(document.createElement('canvas'), { width: 3000, height: 2000 });
        const g = cv.getContext('2d');
        g.fillStyle = '#e63'; g.fillRect(0, 0, 3000, 2000);
        const dt = new DataTransfer();
        dt.items.add(new File([await new Promise((r) => cv.toBlob(r, 'image/png'))], 'image.png', { type: 'image/png' }));
        dt.setData('text/plain', words);
        const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true, composed: true });
        (document.activeElement?.shadowRoot?.activeElement || document.activeElement).dispatchEvent(ev);
        return ev.defaultPrevented;
      }, words));
      const prevented = await paste('first words'); // the first paste: the part is not loaded yet, the words must still arrive
      check(eng, 'a pasted picture shows as a thumbnail above the words', await until(async () => (await p.locator('.atts .p img').count()) === 1));
      check(eng, 'and the paste is taken, its words arrive though the part loaded after the event', prevented && (await area.inputValue()) === 'first words');
      await paste();
      check(eng, 'a second one makes two', await until(async () => (await p.locator('.atts .p img').count()) === 2));
      await p.locator('.atts .p .x').first().click();
      check(eng, '✕ takes one away', await until(async () => (await p.locator('.atts .p img').count()) === 1));
      // a picture pasted with the cursor in the name field is attached too
      await p.locator('input[name=search-lab-who]').first().focus();
      await paste();
      check(eng, 'a paste in the name field attaches the picture', await until(async () => (await p.locator('.atts .p img').count()) === 2));
      await p.locator('.atts .p .x').last().click();
      await area.focus();
      // the widget draws its boxes again when a comment comes in: the picture (and the words) are put back
      await area.fill('half a thought');
      await fetch(`${B}/_lab/api/comments`, { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ page: '/index', name: 'Other', text: 'a comment from someone else', anchor: { kind: 'element', selector: 'p', x: 0.5, y: 0.5, docX: 0.1, docY: 300, width: 1000, element: '<p>' } }) });
      await sleep(2500);
      check(eng, 'a comment coming in does not wipe the picture or the words in the box', (await p.locator('.atts .p img').count()) === 1 && (await p.locator('textarea').first().inputValue()) === 'half a thought');
      // "+ picture": the file picker's input
      await p.locator('.composer input[type=file]').first().setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAEklEQVR4nGPg31PMQAAMtUoDAAXdAWG+IDI/AAAAAElFTkSuQmCC', 'base64') });
      check(eng, 'a file picked with "+ picture" is a second thumbnail', await until(async () => (await p.locator('.atts .p img').count()) === 2));
      await p.locator('.atts .p .x').last().click();
      await area.fill('the header overlaps');
      await area.press('Enter');
      let saved;
      for (let i = 0; i < 40 && !saved; i++) { await sleep(150); saved = (await list()).find((c) => c.text === 'the header overlaps'); }
      const im = saved?.images?.[0];
      check(eng, 'the comment is saved with its one picture, sent at 2000 px on its long side', saved?.images?.length === 1 && Math.max(im.w, im.h) === 2000, JSON.stringify(saved?.images));
      const file = saved && path.join(L.dir, '.lab/attachments', `${saved.id}-1.${im.type}`);
      check(eng, 'its file is in .lab/attachments under the comment id', Boolean(file) && fs.existsSync(file));
      check(eng, 'the agent reads its path', saved && (await (await fetch(`${B}/_lab/agent/index`)).text()).includes(`image: .lab/attachments/${saved.id}-1.${im.type} (${im.w}×${im.h})`));
      // the thread says the picture is there, in one line, no thumbnail and nothing that opens a tab (#424)
      await settle(p, 500);
      await p.keyboard.press('Escape');
      const pinsN = await p.locator('button.pin').count();
      for (let i = 0; i < pinsN; i++) { // ours is the one whose thread has a picture
        await p.locator('button.pin').nth(i).click();
        await settle(p, 700);
        if (await p.locator('.att').count()) break;
        await p.keyboard.press('Escape');
      }
      const att = (sel) => p.evaluate((s) => { const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector(s))?.shadowRoot; const a = r?.querySelector(s); return a && { text: a.textContent, label: a.getAttribute('aria-label'), h: a.getBoundingClientRect().height, img: Boolean(a.closest('.msg')?.querySelector('img:not(.atts img)')), link: Boolean(a.closest('.msg')?.querySelector('a[target="_blank"]')) }; }, sel);
      let seen;
      await until(async () => (seen = await att('.att'))?.text);
      check(eng, 'the thread says "1 image attached" in one short line, no thumbnail, no new-tab link', seen?.text === '1 image attached' && seen.h <= 20 && !seen.img && !seen.link, JSON.stringify(seen));
      // A tap on the line shows the picture in the message (loaded, no tab), a second tap hides it.
      const tapAtt = () => p.evaluate(() => [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.att'))?.shadowRoot.querySelector('.att').click());
      const pic = () => p.evaluate(() => { const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.att'))?.shadowRoot; const i = r?.querySelector('.att-pics img'); return { shown: Boolean(i && i.offsetHeight > 0 && i.naturalWidth > 0), expanded: r?.querySelector('.att')?.getAttribute('aria-expanded'), link: Boolean(r?.querySelector('.att-pics a, a[target="_blank"]')) }; });
      await tapAtt();
      let opened;
      await until(async () => (opened = await pic()).shown);
      check(eng, 'a tap on the line shows the picture in the message, loaded, no link', opened?.shown && opened.expanded === 'true' && !opened.link, JSON.stringify(opened));
      await tapAtt();
      const closed = await pic();
      check(eng, 'a second tap hides it again', !closed.shown && closed.expanded === 'false', JSON.stringify(closed));
      // a drop on a reply box carries one too
      const reply = p.locator('textarea').first();
      await reply.focus();
      const dropped = await p.evaluate(async () => {
        const cv = Object.assign(document.createElement('canvas'), { width: 400, height: 300 });
        cv.getContext('2d').fillRect(0, 0, 400, 300);
        const dt = new DataTransfer();
        dt.items.add(new File([await new Promise((r) => cv.toBlob(r, 'image/png'))], 'drop.png', { type: 'image/png' }));
        const box = (document.activeElement?.shadowRoot?.activeElement || document.activeElement).closest('.box');
        const over = new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true, composed: true });
        box.dispatchEvent(over);
        box.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, composed: true }));
        return over.dataTransfer?.files.length === 1; // the engine carried the files on a made-up event
      }).catch(() => null);
      // Only an engine that drops a made-up event's files is skipped: one that carries them and gets no thumbnail fails.
      if (!dropped) console.log(`skip ${eng}   this engine did not carry a synthetic drop`);
      else {
        check(eng, 'a drop on the reply box adds a thumbnail', await until(async () => (await p.locator('.atts .p img').count()) === 1, 15));
        await reply.fill('and this');
        await reply.press('Enter');
        let withReply;
        for (let i = 0; i < 40 && !withReply; i++) { await sleep(150); withReply = (await list()).find((c) => c.parent === saved?.id && c.text === 'and this' && c.images?.length); }
        check(eng, 'the reply is saved with it', Boolean(withReply), JSON.stringify((await list()).map((c) => c.images)));
      }
      // Leo, 23 Nov: "sends but image stuck there like doubled". The page redraws its boxes while a send with a picture is
      // on its way (a reply comes in on the same thread): the box drawn again took the picture back, and the send emptied only the old box.
      // The send is held till the reply that came in shows: the thread was drawn again while it was on its way.
      let redrew = null;
      await ctx.route('**/_lab/api/comments', async (r) => {
        if (r.request().method() !== 'POST') return r.continue();
        await fetch(`${B}/_lab/api/comments`, { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ page: '/index', name: 'Other', text: 'meanwhile', parent: saved?.id }) });
        redrew = await until(() => p.evaluate(() => Boolean([...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim'))?.shadowRoot.textContent.includes('meanwhile'))), 40);
        await settle(p, 500);
        return r.continue();
      });
      await reply.focus();
      await paste();
      await until(async () => (await p.locator('.atts .p img').count()) === 1);
      await reply.fill('sent while redrawn');
      await reply.press('Enter');
      let redrawn;
      for (let i = 0; i < 60 && !redrawn; i++) { await sleep(150); redrawn = (await list()).find((c) => c.text === 'sent while redrawn'); }
      await sleep(1200);
      check(eng, 'the reply that came in meanwhile shows while the send is on its way', redrew === true, String(redrew));
      check(eng, 'a picture sent while the boxes are drawn again goes with the comment and leaves no box', redrawn?.images?.length === 1 && (await p.locator('.atts .p img').count()) === 0, `saved ${JSON.stringify(redrawn?.images)}, left in boxes ${await p.locator('.atts .p img').count()}`);
      await ctx.unroute('**/_lab/api/comments');
      // a send that fails keeps the words and the picture
      await ctx.route('**/_lab/api/comments', (r) => (r.request().method() === 'POST' ? r.abort() : r.continue()));
      await reply.focus();
      await p.evaluate(async () => {
        const cv = Object.assign(document.createElement('canvas'), { width: 100, height: 100 });
        cv.getContext('2d').fillRect(0, 0, 100, 100);
        const dt = new DataTransfer();
        dt.items.add(new File([await new Promise((r) => cv.toBlob(r, 'image/png'))], 'p.png', { type: 'image/png' }));
        (document.activeElement?.shadowRoot?.activeElement || document.activeElement).dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true, composed: true }));
      });
      await until(async () => (await p.locator('.atts .p img').count()) === 1);
      await reply.fill('will not go');
      await reply.press('Enter');
      await sleep(6000);
      check(eng, 'a send that fails keeps the words and the picture in the box', (await reply.inputValue()) === 'will not go' && (await p.locator('.atts .p img').count()) === 1);
      await ctx.unroute('**/_lab/api/comments');
      // the chat takes pictures too
      await p.keyboard.press('Escape');
      await p.evaluate(() => [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.chat-btn')).shadowRoot.querySelector('.chat-btn').click());
      const chatBox = p.locator('.chat textarea').first();
      check(eng, 'the chat opens with its box', await until(async () => (await chatBox.count()) > 0));
      await chatBox.focus();
      await paste();
      check(eng, 'a picture pasted in the chat box is a thumbnail there', await until(async () => (await p.locator('.chat .atts .p img').count()) === 1));
      await chatBox.fill('this is the whole page');
      await chatBox.press('Enter');
      let said;
      for (let i = 0; i < 40 && !said; i++) { await sleep(150); said = (await list()).find((c) => c.text === 'this is the whole page'); }
      check(eng, 'the chat message is saved with the picture', said?.images?.length === 1 && said.anchor?.kind === 'page', JSON.stringify(said?.images));
      let inChat;
      await until(async () => (inChat = await att('.chatwin .att'))?.text);
      check(eng, 'and the chat says so the same way', inChat?.text === '1 image attached' && !inChat.img && !inChat.link, JSON.stringify(inChat));
      check(eng, 'the agent reads it as an image: line under the message', Boolean(said) && (await (await fetch(`${B}/_lab/agent/index`)).text()).includes(`image: .lab/attachments/${said.id}-1.`));
      // Enter right after a paste, on a fresh page (the picture part not loaded yet): the picture goes with the comment
      // and the box is empty after, not a comment without it and the picture left in the box.
      const q = await ctx.newPage();
      await q.route('**/_lab/attach.js*', async (r) => { await sleep(1200); return r.continue(); }); // a part that takes a moment to come
      await q.goto(B + '/');
      await q.waitForFunction(() => [...document.querySelectorAll('*')].some((n) => n.shadowRoot?.querySelector('.scrim')), null, { timeout: 8000 });
      await settle(p, 800);
      await q.mouse.click(600, 120);
      const quick = q.locator('textarea').first();
      await until(async () => (await quick.count()) > 0);
      await quick.fill('pasted and sent at once');
      await quick.focus();
      await q.evaluate(async () => {
        const cv = Object.assign(document.createElement('canvas'), { width: 300, height: 200 });
        cv.getContext('2d').fillRect(0, 0, 300, 200);
        const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
        const dt = new DataTransfer();
        dt.items.add(new File([blob], 'image.png', { type: 'image/png' }));
        const at = document.activeElement?.shadowRoot?.activeElement || document.activeElement;
        at.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true, composed: true }));
      });
      await quick.press('Enter');
      let fast;
      for (let i = 0; i < 60 && !fast; i++) { await sleep(150); fast = (await list()).find((c) => c.text === 'pasted and sent at once'); }
      await sleep(1500);
      const leftOver = await q.locator('.atts .p img').count();
      check(eng, 'Enter right after a paste: the comment goes with its picture and the box keeps none', fast?.images?.length === 1 && leftOver === 0, `saved ${JSON.stringify(fast?.images)}, left in boxes ${leftOver}, last ${JSON.stringify((await list()).slice(-2).map((c) => [c.text, c.images?.length]))}`);
      await q.close();
      await p.keyboard.press('Escape');
    } finally {
      await browser.close();
    }
  }
} finally {
  await L.stop();
}
finish();
