# Board drawings: the WebGPU render pipeline, 2026-12-12

Branch perf/ink-render, from c146d7dd. Apple M5 Max, Chrome headless with WebGPU, window 1440 x 900 at 2x, drawings made as the pen saves them (30-90 points each, about 60 pieces a stroke, 10,000 strokes = 590,000 pieces) on a board of ten frames.
Measured with `bench/inkfps.mjs` (a lab, the page, Chrome's real GPU; the GPU's own clock per render pass by timestamp queries) and `bench/inkgpu.mjs` (the strokes' pass alone, no lab: steady to 0.5 %, so it is the number to trust for shader work; the lab's runs shift 10-20 % with whatever else the Mac is doing). Full tables: `inkfps-2026-12-12-{before,after}-{random,frame}.txt`.
"ink pass" = GPU ms of the lines' own pass. "random" = strokes saved all over the board; "frame" = saved frame by frame (a user drawing on one frame at a time).

## Loops

| loop | change | measure | before | after | kept |
|---|---|---|---|---|---|
| 1 | the quad of a piece reaches 0.6 device px past its line (the smoothing ends at 0.5), not 1 css px; a piece of a drawing off the screen leaves the vertex shader before its points are read | ink pass, 10,000 strokes, in the lab, pan, all on the screen | 3.43 ms | 2.94 ms | yes |
| 2 | each drawing's first and last piece are kept as the pieces arrive; a frame draws only the runs of drawings on the screen (`draw(4, n, 0, first)`, runs under 1,024 pieces apart as one), and no lines' pass and no picture when none is on the screen | ink pass, zoomed in 3x, pan: random / frame order | 1.58 / 1.58 ms | 0.58 / 0.32 ms | yes |
| 3 | each pixel shaded in its piece's own frame (place along and across the piece; no division, no dot product per pixel); the colour read in the fragment from the zone, not carried by four corners; 5 values passed on instead of 12 | ink pass alone, all 10,000 strokes on the screen (inkgpu) | 1.47 ms | 1.00 ms | yes |
| 4 | 2D fallback: every drawing's lines of one colour and width in one path | 2D rest redraw, 10,000 strokes | 36-55 ms | 38-77 ms | reverted (and dropped: the owner does not need the 2D work) |
| 4 | the vertex shader's points as one multiply-add | inkgpu | 0.990 ms | 0.990 ms | reverted (no change) |

Also tried while measuring: GAP (how far apart two runs may be to be drawn as one). A draw call costs about 3 us in the page (about 1,500 pieces of GPU), so 1,024. With 32 the lab showed 2,100 draw calls a frame and +4 ms on the main thread; reverted to 1,024. No `discard` (no change), colour in the fragment (-5 % GPU, kept in loop 3).

## End to end, in the lab (10,000 strokes, ms per camera frame)

| | before | after |
|---|---|---|
| ink pass, pan, all on screen (random / frame order) | 3.45 / 3.64 | 2.71 / 2.18 |
| ink pass, zoom in and out | 2.29 / 2.23 | 1.99 / 1.28 |
| ink pass, pan zoomed in 3x | 1.62 / 1.61 | 0.57 / 0.32 |
| GPU, submit to done, p50, pan (random / frame) | 5.7 / 5.9 | 4.8 / 4.3 |
| GPU, submit to done, p50, pan zoomed in | 3.7 / 3.6 | 2.6 / 2.5 |
| main thread work per camera frame p50, pan / zoom / pan in | 5.1 / 10.7 / 5.2 | 5.1 / 10.9 / 4.8 (same; the draw calls and the loop over the drawings do not show) |
| pieces drawn a frame, pan zoomed in (of 594,000) | 594,000 | 142,000 random / 60,000 frame |
| draw calls for the lines, pan zoomed in | 1 | 110 (random order), 1 (frame order) |
| 1,000 strokes, ink pass pan / pan in | 0.45 / 0.27 | 0.38 / 0.16 |

The lines' pass alone, in the pass's own clock with no lab (bench/inkgpu.mjs): all 10,000 on the screen 1.47 -> 1.00 ms (-32 %); zoomed in 5x (1,350 strokes on the screen, strokes saved all over the board) 0.39 -> 0.28 ms.

Upload: already incremental (one stroke added = 1.2 KB of pieces, 4 writes, no new buffer, 313 KB of zones a frame as before); the first upload of 10,000 strokes is 14 MB in 3 ms of calls. Nothing to win there. Bind groups are made only when a buffer grows (0 a frame).

## Not mine, but the benchmark shows it
- Adding ONE stroke to a board of 10,000 holds the main thread 1.1-1.2 s (one long task; the renderer's part of it is under 1 ms). 1,000 strokes: 40 ms. It is the page side (comments, pins, ink.ts `same()`/lists), for the geometry or pen helper.
- Main thread per camera frame is 5 ms (pan) to 10 ms (zoom) at 10,000 strokes whatever the GPU does: `inkScene` in ink.ts makes a new 320 KB Float32Array and calls `classList.contains('dragging')` for every drawing each frame (the largest remaining cost; not touched, ink.ts was out of my slice). It could hand the renderer the board-space areas once and the camera as a uniform instead.
- Drawings of one opacity are drawn with `max`: two overlapping drawings of the same colour show 0.6, not the 0.84 the page's SVG gave, and two of different colours overlap as the per-channel maximum of the two. Unchanged by this branch; a design choice of the GPU drawing.

## What the owner will see
- Strokes look the same: same picture to within 1 of 255 on about 0.3 % of the edge pixels (`ink-render-shots/before.png` vs `after.png`, 760 x 560 css px at deviceScaleFactor 2; swirl, thin and thick curves, a dot; also checked at three other camera positions, partly off the screen: identical to the pixel with and without the shader culling). AA, joins, round caps and alpha are as before.
- Nothing visible changes in the 2D fallback (not touched).

## Tests
`node --import ./test/setup.mjs --test test/board*.test.mjs test/packed.test.mjs test/ink*.test.mjs`: 95 pass. Chromium: test/browser boardgpu, boardcanvas, boarddraw, boardzones, boardselect: all passed. `npm run typecheck`: no errors.

## Size (npm run build)
public/_lab/comments.js: 257,147 B, gzip 84,745, brotli 74,358: unchanged (the board's code is not in it).
public/_lab/boardview.js (where draw.ts is): 127,023 -> 127,788 B (+765), gzip 46,008 -> 46,412 (+404), brotli 40,978 -> 41,393 (+415). Well under the +4 KB allowance.

## Commits (perf/ink-render)
See `git log`: shader quad + cull, runs of drawings, own-frame shading, and this report with the bench. Not pushed.
