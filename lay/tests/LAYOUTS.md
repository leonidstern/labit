# 3 layouts of the whole trade page, from its real pieces

lay/tests/trade-page.lay is Cooking's live trade page (1024 wide), read from the page by a script: every block is real
(header, chart toolbar + chart, order panel, positions/transactions table, trades list). lay/tests/trade-page-real.png is
what it looks like. Make one new layout of the whole page as lay/tests/layout-<x>.lay by MOVING and RESIZING these real
blocks (copy their lines; change w=/h=, order and nesting; drop or merge blocks). Don't redraw blocks from scratch unless
your idea needs a new one; then use lay's parts (lay/README.md: tabs, table, chart, kv, cta, select, check, icon...).

lay basics: one line per thing, children indented 2 spaces. `row` = side by side, `col` = stacked; `w= h=` px;
`gap=`, `p= px= py= pl= pr= pt= pb=` padding; `bg=card|raise|input|bg`, `r=` radius; `justify=center|end`,
`align=start|center`; `spacer` pushes things apart; `at=x,y` lays a block over its parent. Exact sizes from the page are
fine to keep; when you resize a block, loosen inner w= values that no longer fit (or delete them in columns: a column's
child fills its width). Charts: `chart candles w= h= n= seed=7`.

Compile: `node lay/lay.mjs lay/tests/layout-<x>.lay` (writes .html for the GPU board and .web.html). Fix errors until it
compiles. You may look at your result once or twice: `node /tmp/claude-502/s/504526038541/scratchpad/big2.mjs
$PWD/lay/tests/layout-<x>.html /tmp/claude-502/s/504526038541/scratchpad/layout-<x>.png` (needs the viewport width
argument? no: 1024×800 shot) and Read the png. Don't start servers or labs. Write only your own layout file.
Report: what you changed, line count, and anything lay made hard.
