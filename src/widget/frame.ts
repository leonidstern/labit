// A page the lab takes a board's picture of (lib/shots.ts sets window.__labShot): it draws nothing and binds nothing. No bar,
// no pill, no pins, no live updates (the picture is taken once and the page closed). What the lab asks of it: what a point
// of the page is on, as a page's own pin keeps it (a new pin on the board's frame of this page), and where each board pin's
// element is now (so a pin goes with its element when the page changes: Leo, 26 Nov: "points on boards doesnt find their
// location after changes"). Found the way a page's own pins are (anchoring.ts).
// Its own file (public/_lab/frame.js), loaded only here: the page script hands it its anchoring, so it is not built in twice.
type Anchoring = typeof import('./anchoring.ts');
type Given = Pick<Anchoring, 'anchorAt' | 'bindAnchoring' | 'position'>;

export function startFrame({ anchorAt, bindAnchoring, position }: Given) {
  const host = document.createElement('div');
  host.attachShadow({ mode: 'open' });
  bindAnchoring({ host, layer: host, el: (tag) => document.createElement(tag) });
  // A board pin keeps the page's anchor flat on itself; its kind on the page is text when it quoted words.
  const spot = (a: Record<string, unknown>) => {
    const s = position({ ...a, kind: a.quote ? 'text' : 'element' });
    return s.moved || s.hidden ? null : { left: s.left, top: s.top };
  };
  Object.assign(window, { __labSpot: { anchor: (x: number, y: number) => anchorAt(x, y), spot } });
}
