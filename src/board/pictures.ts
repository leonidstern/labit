// The frames' pictures: fetched, decoded at the size they are shown and handed to the renderer (draw.ts), near the view
// first. One part of a board (state.ts).
import type { Tex } from './draw.ts';
import { previewWidth } from '../../lib/images.mjs';
import type { Card, Ctx, Frame, Pic } from './state.ts';

// A picture, in a worker (its own source: String(job)): fetched, decoded at the width asked, no side over max, and handed
// back as an ImageBitmap. Safari decoded on the page's own thread, 11 to 32 ms a picture, and a zoom decodes many (Leo,
// 5 Dec: "steel lagging on zoom without pins"). WebGPU copies it on the GPU (copyExternalImageToTexture): writing its
// pixels from the page in strips held Chrome's zoom frames up to 14 ms at 4x CPU, the bitmap 2.7 (bench/boardfps.mjs).
type Px = { w: number; h: number; b: ImageBitmap };
const job = async ({ data: { id, url, w, max } }: MessageEvent) => {
  try {
    const b = await (await fetch(url)).blob();
    let bmp: ImageBitmap;
    try {
      bmp = await createImageBitmap(b, { resizeWidth: w, resizeQuality: 'high' });
    } catch {
      bmp = await createImageBitmap(b);
    }
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const [W, H] = [Math.max(1, Math.floor(bmp.width * k)), Math.max(1, Math.floor(bmp.height * k))];
    if (k === 1) return (self as unknown as Worker).postMessage({ id, w: W, h: H, b: bmp }, [bmp]);
    const o = new OffscreenCanvas(W, H);
    const g = o.getContext('2d')!;
    g.drawImage(bmp, 0, 0, W, H);
    bmp.close();
    const b2 = o.transferToImageBitmap();
    (self as unknown as Worker).postMessage({ id, w: W, h: H, b: b2 }, [b2]);
  } catch {
    (self as unknown as Worker).postMessage({ id });
  }
};

// A picture is drawn at the size it is shown (Leo, 4 Dec: "Resize in the browser"): fetched, decoded off
// the main thread at the frame's width on the screen × devicePixelRatio (createImageBitmap's resize) and handed to the
// renderer, the full-size decode never kept (32 screenshots held whole at 2880 px were 150 megapixels, and Safari lagged:
// Leo, 4 Dec). A page's picture is the lab's screenshot of it, a pasted one its own file. Only a picture near the view has
// one (near, from wake()); one far off lets it go once the camera rests. Sizes go in steps, so a zoom decodes a picture
// again only now and then: a bigger one as soon as the zoom passes a step (the one there is scaled till it comes), a
// smaller one once the camera rests and it is under half the one drawn. Never over the picture's own width, nor taller than the renderer takes.
// Shown no wider than its preview (lib/images.mjs previewWidth: 160 to 320 px), a picture is its preview, fetched instead
// of the whole file: zoomed out on a phone, a shared board of 369 screenshots fetched 39 MB of full pictures for frames
// 30 px wide, and stood as empty outlines over 5G. Shown bigger, the picture itself, the preview drawn till it is there.
const STEPS = [256, 512, 1024, 1536, 2048, 3072, 4096];
type Src = { url: string; small: string; pw: number; iw: number; ih: number }; // url: the picture (and which one it is), small: its preview, pw wide
const picOf = (f: Frame): Src | null => {
  if (f.kind === 'image') {
    const [iw, ih] = [f.iw || 0, f.ih || 0];
    return { url: `${f.src}${f.v ? `?v=${f.v}` : ''}`, small: f.previewSrc || `${f.src}?preview${f.v ? `&v=${f.v}` : ''}`, pw: previewWidth(iw, ih), iw, ih }; // (v: when the picture was written: a new one is fetched anew)
  }
  const s = f.shot;
  return s ? { url: `/_lab/shot/${s.key}?v=${s.v}`, small: s.preview || `/_lab/shot/${s.key}?preview&v=${s.v}`, pw: previewWidth(s.iw, s.ih), iw: s.iw, ih: s.ih } : null;
};

export function pictures(b: Ctx) {
  const widthFor = (fw: number, p: Src, k = 1) => {
    const need = fw * b.cam.z * devicePixelRatio * k;
    if (need <= p.pw) return p.pw; // (its preview is sharp enough)
    const s = STEPS.find((n) => n >= need) ?? STEPS[STEPS.length - 1];
    const tallest = b.gl && p.iw && p.ih ? Math.floor((b.gl.max * p.iw) / p.ih) : s; // (a long page: as wide as its height lets it be)
    return Math.max(1, Math.min(p.iw || s, s, tallest));
  };
  // The worker, while it works: none where a page's rules forbid one (its pictures are decoded here then, as before).
  let worker: Worker | null = null;
  try {
    worker = new Worker(URL.createObjectURL(new Blob([`onmessage=${String(job)}`], { type: 'text/javascript' })));
  } catch {}
  const replies = new Map<number, (p: Px | null) => void>();
  let asks = 0;
  if (worker) {
    worker.onmessage = ({ data }) => (replies.get(data.id)?.(data.b ? data : null), replies.delete(data.id));
    worker.onerror = () => {
      worker = null;
      for (const f of replies.values()) f(null);
      replies.clear();
    };
  }
  const inWorker = (url: string, w: number, max: number) =>
    new Promise<Px | null>((ok) => {
      if (!worker) return ok(null);
      replies.set(++asks, ok);
      worker.postMessage({ id: asks, url: new URL(url, location.href).href, w, max });
    });
  let decoding = 0; // pictures being fetched and decoded (six at a time: over wifi, 60 pictures came in 0.7 s, not 1.3)
  const queued: (() => void)[] = [];
  const later: (() => void)[] = []; // a far picture's small one: after every one near the view, in board order
  let jobs = 0;
  const release = (c: Pic) => {
    b.gl?.drop(c.tex);
    c.tex = c.v = c.from = undefined;
    c.at = c.job = 0;
  };
  // url says which picture it is (c.v, c.wantV); from is what is fetched: its preview when it is drawn no wider than that.
  const paintPicture = (c: Pic, p: Src, w: number, far = false) => {
    const url = p.url;
    const from = p.pw && w <= p.pw ? p.small : url;
    const job = (c.job = ++jobs);
    c.want = w;
    c.wantV = url;
    const r = b.gl!;
    let held = true; // its turn among the three: given up as soon as it is decoded
    const free = () => held && ((held = false), decoding--, (queued.pop() || later.shift())?.()); // (the newest first: what the view shows now)
    // Still worth showing: the one asked for last, or an earlier one sharper than the one there (a fast zoom asks again at
    // each step, and each was thrown away for the next: blurred till the zoom stopped, Leo 5 Dec "blur on fast zoom in").
    const useful = () => b.gl === r && (far || Boolean(c.near)) && (c.job === job || (w > (c.at || 0) && c.wantV === url));
    const run = async () => {
      try {
        if (c.job !== job || b.signal.aborted || b.gl !== r) return;
        const px = await inWorker(from, w, r.max);
        if (px?.b) {
          if (!useful()) return void px.b.close();
          return show(r.texture(px.b));
        }
        let res = await fetch(from, { signal: b.signal });
        if (!res.ok && from !== url) res = await fetch(url, { signal: b.signal }); // (no preview there: the picture itself)
        const blob = res.ok ? await res.blob() : null;
        if (!blob || !useful()) return;
        let bmp: ImageBitmap;
        try {
          bmp = await createImageBitmap(blob, { resizeWidth: w, resizeQuality: 'high' }); // (its own shape, kept)
        } catch {
          bmp = await createImageBitmap(blob); // (no resize here: made smaller below if the renderer can't take it whole)
        }
        if (!useful()) return void bmp.close();
        let pic: ImageBitmap | HTMLCanvasElement = bmp;
        if (bmp.width > r.max || bmp.height > r.max) {
          const k = r.max / Math.max(bmp.width, bmp.height);
          pic = Object.assign(document.createElement('canvas'), { width: Math.floor(bmp.width * k), height: Math.floor(bmp.height * k) });
          pic.getContext('2d')?.drawImage(bmp, 0, 0, pic.width, pic.height);
          bmp.close();
        }
        show(r.texture(pic));
      } catch (e) {
        if (c.job === job) c.job = 0;
        if (!b.signal.aborted) console.warn('[lab] picture', e);
      } finally {
        free();
      }
    };
    const show = (t: Tex) => {
      r.drop(c.tex); // (the one there stayed on the screen till now)
      c.tex = t;
      c.at = w;
      c.v = url;
      c.from = from;
      if (c.job === job) c.job = 0;
      b.paint();
    };
    const go = () => (decoding++, void run());
    if (decoding < 6) go();
    else (far ? later : queued).push(go);
  };
  // A page's picture far from the view is still there, small (small: its width, 256 px or less), so a pan never shows an
  // empty frame, only one getting sharper (Leo, 5 Dec: "and loading/lazyloading"): asked for once the camera rests, after
  // the near ones; a sharp one far off is made small again.
  // ask: the width asked for when one is (zooming in, a step ahead: ahead); want, the one the screen needs now, says when.
  const keep = (c: Pic, near: boolean | undefined, p: Src, want: number, settled: boolean, small = 0, ask = want) => {
    const url = p.url;
    c.near = near;
    if (!near) {
      if (!settled) return;
      if (!small) return void ((c.tex || c.job) && release(c));
      const has = c.job ? c.want || 0 : c.at || 0;
      if (has !== small || (c.job ? c.wantV : c.v) !== url) paintPicture(c, p, small, true);
      return;
    }
    const have = c.job ? c.want || 0 : c.at || 0;
    if (!have) return paintPicture(c, p, ask); // nothing there yet: at once, moving or not
    // Written again since (a page saved, its screenshot taken anew): drawn again at any size, the old one on the screen till then.
    // A sharper one is asked for mid-zoom, as soon as the one there is a step too small (Leo, 5 Dec: "zoom sometimes is
    // blurry"); a smaller one only once the camera rests.
    const old = (c.job ? c.wantV : c.v) !== url;
    if (want > have) paintPicture(c, p, Math.max(want, ask));
    else if (settled && (old || want * 2 <= have)) paintPicture(c, p, want);
  };
  // ahead: zooming in, a step ahead of the zoom, so the sharper one is there as it gets there (move.ts paintCam).
  const pictureOf = (c: Card, settled: boolean, ahead = 1) => {
    const p = picOf(c.f);
    if (!p || !b.gl) return;
    keep(c, c.near, p, widthFor(c.f.w, p), settled, p.pw || Math.min(STEPS[0], p.iw || STEPS[0]), widthFor(c.f.w, p, ahead));
  };
  return { release, pictureOf, stop: () => worker?.terminate() };
}
