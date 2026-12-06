# Code map prototype (reference only, not part of labit)

The standalone code map built as an artifact on 2026-12-05 (v17). Kept here only as a source to port from:
the map is to become a labit board that reuses labit's own board renderer, menus, pins and comment box.

- extract.mjs + waste.mjs + citimes.mjs + css.mjs: read the repo into map data (areas, parts, files, lines, waste, CI times).
- inject.mjs: adds the agent review notes (review-2026-12-05.json, 68 notes) to the data.
- build3.mjs: data + head6.html + body6.js -> one HTML page.
- body6.js: the renderer (zoom levels, crossfades, fly path, look-here pins, waste list). gpu.js: its own WebGPU layer.

Delete this folder once the board version lands.
