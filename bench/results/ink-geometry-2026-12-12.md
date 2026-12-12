# Board drawing geometry, 2026-12-12 (branch perf/ink-geometry)

`src/board/ink.ts` only: how a drawing's Catmull-Rom curves become the straight pieces the GPU draws (one instance each, 12 bytes), and the hit test. The packed format (3 × u32 a piece) and draw.ts are unchanged.

Bench: `node bench/drawings/geometry.mjs [ink.ts] [--real <lab comment files>]`. It makes 1,822 drawings, 8,016 strokes and 330,878 points, laid down the way a pointer lays them (60/120 Hz): cursive, printed letters, scribbles (thinned to 500 points the way the widget does it), long hand-drawn straight lines, rings, arrows and dots, half of them with pen widths. "Stray" is the distance from the page's exact curve (each span sampled 16 times) to the nearest piece, in board px at 100 % (multiply by 4 at the 400 % maximum zoom). "Real" is the 23 drawings (833 points) in Leo's local lab comment files. Their areas are taken as 1000 px, and their data is not committed. Timings are on the Mac Studio, minimum of 3–5 runs.

**Tolerance:** every point of the page's curve stays within **CUT + JOIN = 0.25 px** of a piece on the board at 100 % (1 px at 400 %), whatever the size of the drawing's area.

## Loops (8,000 made-up strokes)

| loop | change | pieces (a stroke) | bytes a stroke | pack | hit a query | stray max | stray mean | kept |
|---|---|---|---|---|---|---|---|---|
| 0 | baseline: cut by length, 1–4 pieces a span | 590,639 (73.7) | 884 | 29–37 ms | 13.5–15.8 µs | **10.22 px** (88 units) | 0.039 px | — |
| 1 | Wang's bound per span, 0.2 units | 1,609,807 (200.8) | 2,410 | 60 ms | 25.7 µs | 0.107 px | 0.005 px | only together with 2 (on its own it gives 2.7× the pieces) |
| 2 | + join straight runs (direction cone, O(1) a point), 0.1 + 0.35 units | 331,298 (41.3) | 496 | 132 ms | 71 µs | 0.334 px | 0.066 px | yes, 0af65548 |
| 3 | inkHit reads the packed pieces, squared distances, stops at the first hit | = | = | = | **1.7 µs** | = | = | yes, 7c233f7a |
| 4 | pieces go into one growing Float64Array, joining state kept out of closures | = | = | **54 ms** | = | = | = | yes, 99b64016 |
| 5 | tolerance in board px (0.06 + 0.19 px), not area units | **271,809 (33.9)** | **407** | 50 ms | 1.7 µs | **0.235 px** | 0.075 px | yes, 2db60941 |
| 6 | cut points by forward differences | = | = | 40–43 ms | = | = | = | yes, 4471abe8 |

**End to end:** 54 % fewer GPU instances and bytes. Worst stray goes from 10.2 px to 0.24 px. Hit tests are 6–8× faster. Packing is 1.4× slower (5.0 µs a stroke, against 3.6), and it runs once per drawing.

Per kind, pieces a stroke and worst stray, before → after:

| kind | before | after |
|---|---|---|
| straight | 99.2, 0.96 px | 82.9, 0.20 px |
| ring | 199.0, 0.53 px | 102.6, 0.24 px |
| cursive | 324.8, 10.22 px | 121.5, 0.21 px |
| scribble | 366.9, 7.64 px | 258.6, 0.22 px |
| arrow | 27.1, 0.56 px | 16.3, 0.20 px |
| printed | 14.9, 1.07 px | 7.0, 0.21 px |

**Real drawings** (23, sparse fast mouse strokes, ~36 points across a 1000-unit area): 2,055 → 2,743 pieces (+33 %), worst stray 30.96 → 0.21 px. The old cut was badly wrong on these: about 31 px off on a 1000 px area. Getting them right costs pieces.

## Tried and reverted

- **The whole span at once when the piece can take its handles** (convex hull): 0 % fewer pieces, under 5 % faster. Not worth the code.
- **Starting a new piece for a whole span when the current one can't take it:** +15 % pieces.
- **Recursive de Casteljau halving with a hull flatness test**, instead of Wang's bound: +7 % pieces and slower.
- **RDP simplification of the raw points before fitting** (eps 0.05 / 0.1 / 0.2 px): only −2 / −1 / −6 % pieces, but the worst stray from the page's curve rose to 1.7–2.5 px (Catmull-Rom swings differently through fewer points), and packing got slower. Joining the output pieces does the same job, with a guaranteed bound.
- **Tolerance sweeps** (CUT / JOIN, in units, before loop 5): 0.1 / 0.1 → 678k pieces; 0.05 / 0.15 → 507k; 0.1 / 0.25 → 401k; 0.1 / 0.35 → 331k; 0.2 / 0.25 → 425k; 0.3 / 0.15 → 532k; 0.45 / 0 → 1.13M. JOIN does most of the work, and a fine CUT helps the join. In px (loop 5), totals of 0.25 / 0.35 / 0.45 px gave 272k / 230k / 205k pieces.
- **LOD per zoom:** not done. The tolerance is already 1 px at the maximum zoom, and a coarser level for zoomed-out views needs a second buffer or a re-upload, which belongs to draw.ts.

## Checks

- **Tests:** `node --import ./test/setup.mjs --test test/boardink.test.mjs test/ink.test.mjs test/board.test.mjs` → 34 / 34 pass. The new `test/boardink.test.mjs` checks the bound on tight loops (also on a small area), that a straight line is one piece, dots, width changes, the packed size, and hit tests against the exact curve.
- **Typecheck:** `npm run typecheck`: no type errors.
- **Build (`npm run build`):**
  - `public/_lab/comments.js`: unchanged at 257,147 B, gzip 84,745, brotli 74,260. The board's code is not in it.
  - `boardview.js`: 127,023 → 128,454 B (+1,431), gzip 46,008 → 46,748 (+740), brotli 40,955 → 41,636 (+681).
- No browser check of the WebGPU drawing was run. No browser test covers board ink pixels. The pieces are the same kind (round-capped segments, drawn with max blending), in the same format.

## Loops 7–8: adding a stroke, and the main thread during a camera move (perf/ink-all)

Measured with `bench/inkfps.mjs` in headless Chrome with WebGPU, 1 run each, on the Mac Studio.

| 10,000 strokes | before (8c6da70e) | after (cca2a2e8) |
|---|---|---|
| add one stroke: longest task | 1,160–1,225 ms | 98–106 ms |
| add one stroke: main thread total | 1,206–1,252 ms | 172–182 ms |
| pan: main thread per frame, p50 / p95 | 5.2 / 5.5 ms | 0.8 / 1.1 ms |
| pan zoomed in: p50 | 5.1 ms | 0.8 ms |
| zoom: p50 / p95 | 10.1 / 12.8 ms | 7.6 / 8.7 ms |
| KB written to the GPU per frame (pan) | 320 | 0.1 |

**Loop 7, fcc9ac74 (src/comments.js `onBoard`).**
- **Cause:** a trace of the add showed 20,001 `UpdateLayoutTree` events in one 1.27 s microtask. `onBoard` read `scrollX`/`scrollY` for each board pin, right after the previous pin's classes were toggled, so every read forced a style recalc of the whole layer.
- **Fix:** the scroll is now read once per turn.
- **Why it only showed after a pan or zoom:** before one, an add took about 125 ms.

**Loop 8, cca2a2e8 (`ink.ts` and the INK parts of `draw.ts`).**
- **Zones on the GPU:** drawings' areas go to the GPU in board px and are uploaded only when they change. The camera (x, y, zoom), the dragged drawing and "shown" go in a 32-byte uniform, and the shader puts the areas on the screen.
- **No per-frame CPU work:** the 320 KB zones array is no longer rebuilt every frame, and `classList.contains('dragging')` is no longer called per drawing (a live `getElementsByClassName` list is used instead).
- **Adds:** drawings added at the end get only their own area worked out.
- **Hit tests:** the screen areas are worked out lazily, when one is asked for.
- **Pixels:** screenshots of the same 2,000-stroke board at 4 cameras, before vs after, show at most 1/255 difference on up to 961 of 5.2 M pixels (the camera is now applied in f32 on the GPU instead of f64 on the CPU).

**Left in the 100 ms add:**
- **Widget render, about 80 ms:** `render()` in src/comments.js re-places every comment's pin, 10,000 drawing pins included (`placePin`/`onBoard` about 31 ms, boardcam `syncInk`/`park` about 20 ms).
- **Board:** inkScene is now about 3 ms (it was 17 ms).
- **What it would take:** getting the add under 16 ms needs `render()` to skip pins that are parked (drawn by the GPU) and unchanged. That is a widget render change, not done here.

**Zoom:** it is still 7.6 ms per frame. The cause was not profiled. Bind groups are made again 1.8 times per frame there, and the pan cases make none.

**Checks:**
- **Node tests:** the 14 ink/board test files, 120 tests, all pass.
- **Browser tests (Chromium):** boardgpu, boardcanvas, boarddraw, boardzones and boardselect all pass.

**Size:**
- **boardview.js:** 129,220 → 130,486 B (+1,266); gzip +498, brotli +472.
- **comments.js:** +74 B; gzip +28, brotli +40.

## Drawings' 2D canvas fallback removed (af2ae106)

- **Removed:** `pathsOf`, the scene's 2D-only fields (`lines`, `from`, `moving`), the repaint when the camera rests, the canvas renderer's ink layers and `ink()`, and inkfps `GPU=2d`.
- **Without WebGPU:** the board says it can't draw drawings (`inks` returns false), so boardcam leaves them as the page's own SVG lines. Checked on `?gpu=2d` with a 200-stroke board: 200 SVG lines, 0 drawn by the board.
- **Size:** boardview.js 130,486 → 128,542 B (−1,944); gzip −739, brotli −686.
- **Tests:** none changed. The 120 node tests and the 5 Chromium board tests pass.

## Loop 9: adding one stroke at 10,000 drawings

These are main-thread times of the third add, from a trace with no profiler, after the pan and zoom scenarios. Runs vary ±5 ms (other work was running on the Mac).

| per add | before (af2ae106) | after |
|---|---|---|
| widget render (one microtask) | 93 ms | 20–26 ms |
| style recalc after it | 58 ms | none over 2 ms |
| boardcam syncInk | in render | 2–5 ms (its own task) |
| pins list classes (pins.js) | 8 ms | 0.6–0.8 ms |

**What changed:**
- **render() (src/comments.js):** a drawing pin that is parked (drawn by the GPU) and unchanged since the last render is kept as it is, with no classes, title, ring, SVG or placement written. "Unchanged" means the same thread object and drawing, the same place and area, and the same open, picked, agent-state, needs-reply, posted, resolved, number and window width. Page pins and anything open, picked, dragged or changed go through the full path as before.
- **boardcam syncInk:** a pin already parked with the same drawing and classes is not looked at again (that was 15 ms).
- **pins.ts:** a board pin's `apart`/`inm` classes are written only when they change.
- **board/api.ts spot:** the page scroll is read once a turn instead of four times per pin (10,000 calls: 6.7 → 1.2 ms).

**Not reached:** the add is still above 16 ms. What is left is per-pin work done for every thread on every render:
- `placeOf` for all pins: about 8 ms, including GC.
- Copying the old pins and clearing the layer: 3 ms.
- patchKids: 2.5 ms.
- drawList: 3 ms.
- readPins: 1.7 ms.
- The loop itself: 4 ms.

Going further means a render that leaves parked drawings out of these passes altogether.

**Checks:**
- **Node tests:** the 14 ink/board files, 120 tests, all pass.
- **Browser tests (Chromium):** boardgpu, boardcanvas, boarddraw, boardzones, boardselect, draw, boardpins, boardhidepins, nativeboard, needreply, togglepins and boarddone all pass.
- **Typecheck:** clean.

**Size vs af2ae106:**
- **comments.js:** +913 B; gzip +396, brotli +367.
- **boardview.js:** +19 B; gzip +29, brotli +43.
- **pins.js:** +92 B; gzip +33, brotli +30.

## On lay-gpu: perf/ink-lay vs a92b097

All 22 commits of perf/ink-all that are not on origin/main, without the merges, were cherry-picked in order onto lay-gpu a92b097.
- **Conflicts:** two, both in src/board/draw.ts. 7b78bdad (runs of drawings) and cca2a2e8 (camera uniform) were fitted to lay's renderer: `own.uniform`, `own.gone()`, `g.canvas`, `g.draw(…, enc => ink pass)`, `g.destroy()`. Nothing in packages/lay was touched.

**Geometry bench**, real drawings (1,822 drawings, 8,016 strokes):

| | a92b097 | perf/ink-lay |
|---|---|---|
| pieces | 590,639 | 271,809 |
| bytes | 7.09 MB | 3.26 MB |
| pack time | 32–35 ms | 46–49 ms |
| hit test | 15.7–16.1 µs | 2.5–2.7 µs |

**inkfps at 10,000 strokes**, one run each, headless Chromium (WebGPU):

| | a92b097 | perf/ink-lay |
|---|---|---|
| pan: work p50 | 5.5 ms | 0.7 ms |
| zoom: work p50 | 12.7 ms | 6.3 ms |
| pan zoomed in: work p50 | 5.3 ms | 0.6 ms |
| KB written per pan frame | 312 | 3.5 |
| GPU p50, pan | 5.7 ms | 3.5 ms |
| GPU p50, zoom | 7.9 ms | 6.0 ms |
| add a stroke: main-thread task total | 1,299–1,349 ms | 35–49 ms |
| add a stroke: longest task | 1,247–1,311 ms | none ≥ 50 ms |

**Checks:**
- **Build and typecheck:** clean.
- **Node tests:** 124 of 125 pass (the 14 ink/board files plus pen). The one that fails is boardpreview: `location` is read at load in src/board/pictures.ts (NO_SHAPES). That comes from lay-gpu and fails the same way on a92b097.
- **Browser tests (Chromium):** boardcanvas, boarddraw, boardzones, boardselect, draw, boardpins, boardhidepins, nativeboard, needreply, togglepins and boarddone pass.
  - boardgpu fails 2 checks, "no page has an iframe" and "each page frame shows its screenshot". It fails the same 2 on a92b097.

**Size vs a92b097:**
- **comments.js:** +2,194 B; gzip +1,064, brotli +790.
- **boardview.js:** +1,514 B; gzip +1,118, brotli +938.
- **pins.js:** +92 B; gzip +33, brotli +30.

## Loop 10: a zoom at 10,000 drawings (perf/ink-lay)

**Cause (CPU profile of the zoom):** boardcam's camera follow went through every pin on every frame of a zoom:
- `canSlide` twice;
- `ghost`;
- `place`, which ran `classList.contains('dragging')` on each drawing's pin;
- `floatBox`, which ran `matches()` on each of the layer's 10,000 children.

Together that was about 7 ms of the 7.9 ms main-thread time per frame.

**Fix:** the pins the camera moves itself (every pin except the drawings the board draws) are listed once per render. The open, near and dragged drawings are added to `place` from small lists. The `.float` and `.dragging` lookups use the layer's live collections.

| zoom at 10k (inkfps, 2 runs) | before | after |
|---|---|---|
| main thread p50 / p95 | 6.3 / 7.1 ms | 0.8 / 1.0 ms |
| GPU p50 | 6.0 ms | 3.1 ms |
| ink pass (GPU) p50 | 1.18 ms | 1.25 ms |

The ink pass itself didn't change. The rest of the zoom's GPU time is frames and pictures.

**Checks:** typecheck is clean. Of the Chromium board tests, these pass: boardcanvas, boarddraw, boardzones, boardselect, boardpins, boardhidepins, nativeboard, boardview, boardbig and boarddone. Three fail, and they fail the same way on the commit before:
- boardgpu: 2 checks.
- board: 2 checks.
- boardframes: 1 check.

All five failing checks are about page pictures and iframes.

**Size:** comments.js +274 B (gzip +88, brotli +87).

## Loop 11: render() leaves parked, unchanged drawings out (perf/ink-lay)

**What changed in `render()`:**
- **Skipped drawings:** a drawing that is parked, with the same thread, lines and state (on, show-done, open, picked, agent state, needs-reply, posted, resolved, number, window width) and its frame still on the board, is left out of `placeOf`, `readPins` and the loop body. It is only put back in `pinsById` and in the order. Its place is not kept up to date while it is parked.
- **Placed again when it shows:** boardcam places a drawing again when it comes back into the page.
  - Under the pointer, `near()` places it with the board's camera.
  - When there is no WebGPU any more, `syncInk` un-parks all and asks for a render.
  - Open and picked drawings go through the full path, as before.
- **patchKids:** for the layer, removes the old pins that weren't drawn again and trims what is left past the last one, so there is no set of 10,000 pins and no copy of the children.

**Adding a stroke at 10k:** times are from in-page timing around `render()` and a trace of the third add. The Mac was busy, so runs vary by ±2 ms.

| | before (loop 9) | after |
|---|---|---|
| render() | 20–26 ms | 13.5–17 ms |
| its microtask (with /changes and the sort) | 25–40 ms | 20 ms |

**Left in render:** these are passes over every thread that aren't about where pins are:
- the head (boardWorking, the agent line-up): 2 ms
- `asWas` (one comparison per thread): 3–5 ms
- clear: 2 ms
- `drawList`: 2–3 ms
- `drawPins`: 1 ms
- patch walk: 2 ms

**Checks:**
- Typecheck is clean.
- Node: 124 of 125 pass. boardpreview fails as before; that is fixed on lay-gpu.
- Chromium: all of these pass: boardcanvas, boarddraw, boardzones, boardselect, draw, boardpins, boardhidepins, nativeboard, needreply, togglepins, boarddone, boardview, boardbig, edge-draw1, nativepins, undo.

**Size:** comments.js +366 B (gzip +76, brotli +91).

## Loop 12: render's per-thread passes trimmed (perf/ink-lay on origin/lay-gpu 8f66452)

**What changed:**
- **changesSince:**
  - The list is rebuilt in one pass, and only the comments that came in are looked up.
  - It is sorted only when something is out of order. The times are ISO strings of one shape, so character order is time order.
- **`threads()`:** kept for the pass. A render asked for the 10,000 threads about a dozen times, each a new filter. Each caller now gets a copy.
- **`workState` / `needsReply` (list.ts):** a thread's last person word and the agent's last answer are found in one loop, with nothing made. Before, every thread built, filtered and sorted lists. The results are the same, ties included.
- **Parked check:** each frame is asked of the board once per render (it was once per drawing).
- **Clearing the layer:** the browser finds the layer's non-pin children (`querySelectorAll`) instead of a JS walk over 10,000 pins.
- **syncInk:** a parked drawing that this render left as it was keeps last time's entry. Its classes aren't read again, and it isn't looked at for parking. (1.9–2.6 → 1.0 ms)

**Adding a stroke at 10k:** these are the microtask checkpoints of the third add (`/changes` arrives → `render()` → syncInk → pins list), from traces.

| Mac state | loop 11 | loop 12 |
|---|---|---|
| Quiet-ish (load 3–5) | 15.2–16.0 ms | 14.3–15.8 ms |
| Busy (load 9–16), A/B on the same lab, alternating | 23.0 / 24.5 ms | 16.8 / 18.7 / 19.9 ms |

`render()` alone is 11–12 ms quiet.

**Not reached:** "reliably under 16 ms". Under load it is still 17–20 ms. What's left is one call per thread in each of these:
- lineUp build: 1.5–2 ms
- parked check: 3 ms
- clear: 1.3–1.8 ms
- the loop: 1.3 ms
- patch walk: 1–1.7 ms
- drawList and counts: 1.5–2 ms

Getting under 16 ms with margin means dropping the drawings from the passes that don't use them (lineUp, drawList, counts, pins list), or keeping per-thread results across renders and only touching the change set.

**Checks:**
- Typecheck is clean.
- Node: 128/128 (ink/board/pen), plus boardhome and done-over-unread, 12/12.
- Chromium: all pass. That covers agentpins, boardcanvas, boarddone, boarddraw, boardgpu, boardpins, boardselect, boardview, boardzones, draw, nativeboard, nativepins, needreply, progress, threadnew, togglepins and undo.

**Size:** comments.js +349 B (gzip +209, brotli +177).

## PR 844 page-script cap: the camera's part moved into the board's script

CI's hard cap on the page script is 85,000 B (gzip -9 of `public/_lab/comments.js`). This branch was at 86,421 B.

The fix moves the board-only widget code out of `boardcam.ts` into a new `src/widget/boardfollow.ts`, which is built into `boardview.js`, the same way `pagezoom.ts` is. That code is: the camera following the pins (slide, place, sizes), the ghosted pins while zooming (and `pinghost.ts` with it), and the parked WebGPU drawings (syncInk, park, near). `overlay.ts` puts `bindFollow` on `window.__labFollow` as the board's script loads. `boardcam.ts` binds it the first time it is there and hands it the widget's `position`, `boxTo`, `fitInk` and `heldPin`, so nothing is built in twice (sharedScriptCopies 0). Behaviour is unchanged: all of that code only runs while a board is shown.

| | before | after |
|---|---|---|
| comments.js, gzip -9 | 86,421 | 83,232 (−3,189) |
| comments.js, raw | 260,330 | 252,207 |
| boardview.js, gzip -9 | 46,131 | 49,417 (+3,286) |
| boardview.js, raw | 125,184 | 133,709 |
| npm pack (metrics) | 249,626 | 249,989 (cap 250,000) |

After rebasing onto origin/main (846 and 847 merged), comments.js is 83,242 B gzip -9.

npm pack is now 250,024 B, which is over its 250,000 hard cap. It was about 249,661 before the move. The cause is that brotli packs the moved code about 312 B worse in its own file than inside comments.js (comments.js.br −2,557, boardview.js.br +2,869). That loss is the same whether pinghost.ts moves or not, and small trims (patchKids reuse, a dead W getter) move the brotli total by less than its noise (±60 B).

The add-a-stroke path is the same code, plus one memoised lookup per render and one extra closure call per `inkParked`. That was not re-benchmarked.
