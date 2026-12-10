// A frame Claude is changing right now shows it: a faint glow over the screen (opacity only: no repaint while it fades), from the
// moment it answers a pin on that frame "on it" (or sends a progress line) until its answer is in (Leo, 10 Dec: "add
// placeholder for screens, so user would know it would be there while waiting"). The widget works it out from the pins
// (boardcam.ts) and hands it over; a frame changed with --replaces clears it when the pin is answered.
import type { Ctx } from './state.ts';

export type Working = Map<string, { line: string; stale: boolean }>;

const STALE_MS = 20 * 60000; // a placeholder with no picture after this: "not built yet", grey

export function applyWorking(b: Ctx) {
  for (const c of b.cards) {
    // A placeholder (board add <board> placeholder): a dashed box saying it is being built, grey once it waits too long.
    const at = c.f.building ? Date.parse(c.f.building) : 0;
    const late = at > 0 && Date.now() - at > STALE_MS;
    c.box.classList.toggle('bld', at > 0);
    let bl = c.box.querySelector<HTMLElement>(':scope > .bldl');
    if (!at) bl?.remove();
    else {
      if (!bl) c.box.append((bl = Object.assign(document.createElement('div'), { className: 'bldl' })));
      const t = late ? `Not built yet · ${c.f.label || ''}` : `Claude is building · ${c.f.label || ''}`;
      if (bl.textContent !== t) bl.textContent = t;
    }
    const w = b.working?.get(c.f.id);
    c.box.classList.toggle('upd', Boolean(w) || (at > 0 && !late));
    c.box.classList.toggle('upd-stale', Boolean(w?.stale));
    c.box.querySelector(':scope > .updl')?.remove(); // no line over the screen: it hid the screen (Leo, 10 Dec: "dont do this green message")
  }
}
