// Part of the comment widget (boardcam.ts uses it). A board's pins drawn by the board itself while it zooms (Leo, 5 Dec:
// "safari feels laggy on zoom"): a zoom moves every pin to a place of its own, and each pin's place written had its style
// worked out again, 10 to 20 µs a pin (480 pins: 10 ms of Safari's frame). So as a zoom starts each pin's look is drawn
// once into a small picture, as the page draws it (its shape, fill, edge and shadow, its letter or mark, its outline, its
// faded or smaller kinds), the pins' layer goes see-through, and the board draws those pictures where the pins are, in its
// own frame (board/mount.ts ghost). Once the camera rests the pins are placed again and shown, the pictures gone.

/** A pin as the board draws it: its anchor, its picture (pad px of shadow room round the pin), and its place on it (k: its
 * scale as its kind has it, the zoom's size not in it: the board puts that in, as it zooms). */
export type Ghost = { a: unknown; s: HTMLCanvasElement; pad: number; dx: number; dy: number; w: number; h: number; k: number; ox: number; oy: number; alpha: number };

const PAD = 14;
const px = (v: string, of = 0) => (v.endsWith('%') ? (parseFloat(v) / 100) * of : parseFloat(v) || 0);
// A box-shadow as the browser gives it back: "rgba(…) 0px 2px 8px 0px, …" (colour first in Chrome and Safari).
const shadows = (v: string) =>
  v === 'none' ? [] : v.split(/,(?![^(]*\))/).map((s) => {
    const color = /(rgba?|color)\([^)]*\)|#[0-9a-f]+/i.exec(s)?.[0] || 'transparent';
    const [x = 0, y = 0, blur = 0, spread = 0] = (s.replace(color, '').match(/-?[\d.]+px/g) || []).map(parseFloat);
    return { color, x, y, blur, spread, inset: s.includes('inset') };
  });
const marks = new Map<string, HTMLImageElement>(); // an agent's mark, by its colour: decoded once

/** Its picture, or null when it can't be drawn yet (an agent's mark still decoding) or isn't a plain pin. */
const look = (pin: HTMLElement, dpr: number): Omit<Ghost, 'a'> | null => {
  const cs = getComputedStyle(pin);
  const [w, h] = [pin.offsetWidth, pin.offsetHeight];
  const cv = document.createElement('canvas');
  [cv.width, cv.height] = [Math.ceil((w + PAD * 2) * dpr), Math.ceil((h + PAD * 2) * dpr)];
  const x = cv.getContext('2d');
  if (!x || !w) return null;
  const r = [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius].map((v) => Math.min(px(v.split(' ')[0], w), w / 2));
  const shape = (c: CanvasRenderingContext2D, o: number, ex = 0) => {
    c.beginPath();
    c.roundRect(o - ex, o - ex, w + ex * 2, h + ex * 2, r.map((v) => Math.max(0, v + ex)));
  };
  x.scale(dpr, dpr);
  // Its shadows, back to front, each cut out under the pin as the page draws them (drawn off to the side, the shadow alone kept).
  const FAR = 4000;
  for (const s of shadows(cs.boxShadow).reverse()) {
    if (s.inset) continue;
    x.save();
    x.shadowColor = s.color;
    x.shadowBlur = s.blur * dpr;
    x.shadowOffsetX = (s.x + FAR) * dpr;
    x.shadowOffsetY = s.y * dpr;
    x.fillStyle = 'black'; // (any opaque fill: only its shadow is kept)
    x.beginPath();
    x.roundRect(PAD - FAR - s.spread, PAD - s.spread, w + s.spread * 2, h + s.spread * 2, r.map((v) => Math.max(0, v + s.spread)));
    x.fill();
    x.restore();
  }
  x.save();
  shape(x, PAD);
  x.clip();
  x.clearRect(PAD, PAD, w, h);
  x.restore();
  shape(x, PAD);
  x.fillStyle = cs.backgroundColor;
  x.fill();
  if (cs.outlineStyle !== 'none' && px(cs.outlineWidth)) {
    const ow = px(cs.outlineWidth);
    x.setLineDash(cs.outlineStyle === 'dashed' ? [ow * 3, ow * 2] : []);
    x.lineWidth = ow;
    x.strokeStyle = cs.outlineColor;
    shape(x, PAD, px(cs.outlineOffset) + ow / 2);
    x.stroke();
    x.setLineDash([]);
  }
  // Its letter, or an agent's mark (an svg, drawn as a picture of itself in the pin's colour).
  const svg = pin.querySelector(':scope > svg.agentmark');
  if (svg) {
    const key = cs.color;
    let img = marks.get(key);
    if (!img) {
      img = new Image();
      const s = new XMLSerializer().serializeToString(svg).replace('<svg', `<svg style="color:${cs.color}" width="64" height="64"`);
      img.src = `data:image/svg+xml,${encodeURIComponent(s)}`;
      marks.set(key, img);
    }
    if (!img.complete || !img.naturalWidth) return null;
    const m = svg.getBoundingClientRect().width / (parseFloat(cs.scale) || 1);
    x.drawImage(img, PAD + (w - m) / 2, PAD + (h - m) / 2, m, m);
  } else {
    x.fillStyle = cs.color;
    x.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText([...pin.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim(), PAD + w / 2, PAD + h / 2 + 0.5);
  }
  // A new one's dot (its ::after).
  const dot = pin.classList.contains('new') && getComputedStyle(pin, '::after');
  if (dot && dot.content !== 'none') {
    const d = px(dot.width);
    // its ring (a spread shadow in the pin's own colour, as it sits over the pin's edge), then the dot
    for (const [color, e] of [...shadows(dot.boxShadow).map((v) => [v.color, v.spread] as const).reverse(), [dot.backgroundColor, 0] as const]) {
      x.fillStyle = color;
      x.beginPath();
      x.arc(PAD + w - px(dot.right) - d / 2, PAD + px(dot.top) + d / 2, d / 2 + e, 0, Math.PI * 2);
      x.fill();
    }
  }
  const [ox, oy] = cs.transformOrigin.split(' ').map((v, i) => px(v, i ? h : w));
  return { s: cv, pad: PAD, dx: px(cs.marginLeft), dy: px(cs.marginTop), w, h, k: (parseFloat(cs.scale) || 1) / (parseFloat(cs.getPropertyValue('--lab-pk')) || 1), ox, oy, alpha: parseFloat(cs.opacity) };
};

// Pins drawn as they look: any other kind (a drawing, one being dragged, one turning its ring, one with a hover tip
// showing) keeps the zoom on the pins themselves.
const plain = (pin: HTMLElement) => !pin.matches('.ink, .dragging, .open, :hover') && !pin.getAnimations({ subtree: true }).some((a) => a.playState === 'running');
const cache = new Map<string, Omit<Ghost, 'a'>>();
/** Every pin as the board draws it, or null when one of them can't be. */
export function ghostsOf(pins: [HTMLElement, unknown][]): Ghost[] | null {
  const dpr = devicePixelRatio || 1;
  const out: Ghost[] = [];
  for (const [pin, a] of pins) {
    if (!plain(pin)) return null;
    const key = `${dpr} ${pin.className} ${pin.textContent} ${Boolean(pin.querySelector('svg'))}`;
    let g = cache.get(key);
    if (!g) {
      const made = look(pin, dpr);
      if (!made) return null;
      cache.set(key, (g = made));
    }
    out.push({ a, ...g });
  }
  return out;
}
