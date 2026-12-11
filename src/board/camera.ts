// The board's camera: cam = { x, y, z }, screen = (world + cam) * z, world = screen / z - cam (the view's top-left is at
// world (-x, -y)). Zoom about a point keeps the world point under it still. Pure functions: nothing here touches the page.
export type Cam = { x: number; y: number; z: number };
export type Box = { x: number; y: number; w: number; h: number };
const MAX_Z = 4;
const PAD = 96; // room left round everything when it is all fitted into the view

// (kept by the list: a wheel event asks for it three times, and with 30 000 frames each was 1 ms; mount.ts boxes gives the
// same list till the frames change)
const extents = new WeakMap<Box[], Box>();
const extent = (b: Box[]) => {
  const had = extents.get(b);
  if (had) return had;
  let [l, t, r, bt] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const f of b) {
    if (f.x < l) l = f.x;
    if (f.y < t) t = f.y;
    if (f.x + f.w > r) r = f.x + f.w;
    if (f.y + f.h > bt) bt = f.y + f.h;
  }
  const e = { x: l, y: t, w: r - l, h: bt - t };
  extents.set(b, e);
  return e;
};
/** The zoom that fits all of them with room round, never above 100%. A view no wider than the room still gets a zoom (1%), never 0 or less. */
const fitZ = (b: Box[], v: { w: number; h: number }) => {
  if (!b.length) return 1;
  const e = extent(b);
  return Math.max(0.01, Math.min(1, (v.w - PAD) / e.w, (v.h - PAD) / e.h));
};
// Further out than everything fitted (Leo, 19 Nov: "do more zoom out"): to 10 %, or a quarter of the fit when that is less.
const minZ = (b: Box[], v: { w: number; h: number }) => Math.min(0.1, fitZ(b, v) / 4);
export const fitAll = (b: Box[], v: { w: number; h: number }): Cam => {
  if (!b.length) return { x: 0, y: 0, z: 1 };
  const e = extent(b);
  const z = fitZ(b, v);
  return { z, x: v.w / 2 / z - (e.x + e.w / 2), y: v.h / 2 / z - (e.y + e.h / 2) };
};
/** One frame fills the view (a phone's first view), with room over it for its name under the board's bar (Leo, 10 Dec:
 *  ⌘F flew to a frame and its name, the words it marks, was under the bar). */
const NAME = 64;
export const fitFrame = (f: Box, v: { w: number; h: number }): Cam => {
  const z = Math.min(MAX_Z, (v.w - 24) / f.w, (v.h - 24 - NAME) / f.h);
  return { z, x: v.w / 2 / z - (f.x + f.w / 2), y: (v.h + NAME) / 2 / z - (f.y + f.h / 2) };
};
// Finite edges: with margin m = view / 2 / z each axis is held to -(lo + len) - m + view / z <= cam <= -lo + m; when the
// content plus margin is smaller than the view the axis centres.
// From was (the camera before, at the same zoom) the edges only stop it, never push it: frames moved in from the edge make
// the board smaller, and the view the person had panned to stays where it is (Leo, 23 Nov: "moving several images after
// panned canvas right or left" moved the camera with them); the way back in is open, the way further out is not.
const hold = (c: number, lo: number, len: number, view: number, z: number, was?: number) => {
  const m = view / 2 / z;
  let [min, max] = [-(lo + len) - m + view / z, -lo + m];
  if (was !== undefined) [min, max] = [Math.min(min, was), Math.max(max, was)];
  return min > max ? (min + max) / 2 : Math.min(max, Math.max(min, c));
};
// The zoom is held to its limits only when it changes: a zoom already below the least one (the view grew, frames went) stays
// as it was for a pan or a resize, until the person zooms.
export const clamp = (c: Cam, b: Box[], v: { w: number; h: number }, was?: Cam): Cam => {
  if (!b.length) return c;
  const z = was && c.z === was.z ? Math.min(MAX_Z, c.z) : Math.min(MAX_Z, Math.max(minZ(b, v), c.z));
  const e = extent(b);
  const same = was && Math.abs(was.z - z) < 1e-9 ? was : undefined;
  return { z, x: hold(c.x, e.x, e.w, v.w, z, same?.x), y: hold(c.y, e.y, e.h, v.h, z, same?.y) };
};
// A board pin's size at a zoom (1: as on a page): from 15 % down it shrinks with the board, and under 40 % of its size (about
// 6 % zoom) it is not shown (0), as the frames' names are (Leo, 5 Dec: the phone opened a board at 2 % with every pin piled
// in one row over frames smaller than a pin). The widget sizes its pins by it (boardcam.ts), the board its drawn ones (mount.ts).
export const pinScale = (z: number) => {
  const k = Math.min(1, z / 0.15);
  return k < 0.4 ? 0 : k;
};
export const panBy = (c: Cam, dx: number, dy: number): Cam => ({ ...c, x: c.x + dx / c.z, y: c.y + dy / c.z });
/** Zoom to z2 with the world point under screen (sx, sy) staying there: cam' = s / z' - (s / z - cam). */
export const zoomAt = (c: Cam, sx: number, sy: number, z2: number, b: Box[], v: { w: number; h: number }): Cam => {
  const z = Math.min(MAX_Z, Math.max(minZ(b, v), z2));
  return { z, x: sx / z - (sx / c.z - c.x), y: sy / z - (sy / c.z - c.y) };
};
