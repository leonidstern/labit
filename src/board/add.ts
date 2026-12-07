// Pictures put on the board: paste, drop, or "+ image" put one on the board as a frame (on a shared board, co.vc.cv keeps it till the owner's next share). One
// part of a board (state.ts).
import { text } from './state.ts';
import type { Ctx, Frame } from './state.ts';
import { typing } from './keys.ts';

export function adder(b: Ctx) {
  const { on } = b;
  // One picture to the board at a world point (its centre; corner: its top left), a ghost there while it goes; the board is
  // read again as soon as it is there. Gives the frame as placed, or null.
  const put = async (file: Blob, wx: number, wy: number, pin = false, corner = false) => {
    const ghost = text('div', 'adding image…', b.world);
    Object.assign(ghost.style, { left: `${wx}px`, top: `${wy}px` }, corner ? { margin: '0' } : {});
    ghost.className = 'ghost';
    try {
      const out = await (await import(new URL('pics.js', import.meta.url).href) as typeof import('../widget/pics.ts')).send<{ frame: Frame }>(`?board=${encodeURIComponent(b.name)}${b.of ? `&page=${encodeURIComponent(b.of)}` : ''}&x=${Math.round(wx)}&y=${Math.round(wy)}${corner ? '&corner=1' : ''}`, file, 25 * 1024 * 1024, 2400);
      await b.load();
      const c = b.find(out.frame.id);
      const r = pin && c?.box.getBoundingClientRect();
      if (r) b.widget()?.place(r.left + r.width / 2, r.top + r.height / 2);
      return out.frame;
    } catch (err) {
      b.note((err as Error).message);
      return null;
    } finally {
      ghost.remove();
    }
  };
  // Pictures one after another, the first centred where asked and each next one beside the one before, in the order given,
  // tops in line (Leo, 23 Nov: pasted pictures "pile up"). The first error stops it.
  const putAll = async (files: Blob[], at?: { x: number; y: number }, pin = false) => {
    if (!files.length) return; // (a dropped file that is no picture)
    b.measure();
    const { cam, view } = b;
    const [wx, wy] = at ? [(at.x - b.ox) / cam.z - cam.x, (at.y - b.oy) / cam.z - cam.y] : [view.w / 2 / cam.z - cam.x, view.h / 2 / cam.z - cam.y];
    let prev = await put(files[0], wx, wy, pin);
    for (const f of files.slice(1, 6)) {
      if (!prev) break;
      prev = await put(f, prev.x + prev.w + 80, prev.y, false, true);
    }
  };
  const pictures = (dt: DataTransfer | null) => [...(dt?.files || [])].filter((f) => f.type.startsWith('image/'));
  on('paste', (e: ClipboardEvent) => {
    if (typing(e, false)) return; // a text box has its own paste
    const got = pictures(e.clipboardData);
    if (!got.length) return; // a text paste stays untouched
    b.measure();
    if (!b.last) return; // the pointer was never on the board: the paste is the page's
    b.eat(e);
    void putAll(got, b.last || undefined, b.alt); // every picture pasted, not only the first (Leo, 23 Nov)
  }, true);
  const files = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
  on('dragover', (e: DragEvent) => {
    if (!b.mine(e) || !files(e)) return;
    e.preventDefault();
    e.dataTransfer!.dropEffect = 'copy';
    b.root.classList.add('drop');
  }, true);
  on('dragleave', (e: DragEvent) => b.mine(e) && b.root.classList.remove('drop'), true);
  on('drop', (e: DragEvent) => {
    b.root.classList.remove('drop');
    if (!b.mine(e) || !files(e)) return;
    e.preventDefault();
    void putAll(pictures(e.dataTransfer), { x: e.clientX, y: e.clientY }, e.altKey);
  }, true);
  const pick = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  pick.addEventListener('change', () => {
    void putAll([...(pick.files || [])]);
    pick.value = '';
  });
  const add = Object.assign(document.createElement('button'), { type: 'button', className: 'zi', textContent: '+ image' });
  add.addEventListener('click', () => pick.click());
  b.zoomBox.append(add, pick);
}
