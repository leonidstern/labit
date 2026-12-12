# lay — a real screen as short lines, to make versions of it fast

Three steps:
1. **Read** a live page: `node dom2lay.mjs <url> --find "<text>" --w 350 --name x [--theme cooking] > x.lay` (about 3 s). Its blocks carry
   names (`name=order-size`, `name=network-fee`: the page's own test id or label, else its first words), and a row whose
   last part sits at its edge (a label and its value) gets a `spacer`, not a fixed gap.
2. **Edit** it by name, one line a change: `node edit.mjs x.lay y.lay 'move execution-quote before order-size; drop 24h-vol'`
   (move, copy, drop, text, color, set, add: see OPTIONS.md). `node edit.mjs x.lay --outline` lists its blocks and words.
3. **Draw** it: `node lay.mjs y.lay` writes `y.html` (shapes the GPU board draws) and `y.web.html` (HTML/CSS), in under 1 ms.
   Save it in a watched folder (`node <lay>/watch.mjs live`, from the project's folder) and it is on the board at once.
   Each save also writes `.out/<file>-N.boxes.json`: every box of screen N as `[kind, text, x, y, w, h, line]`, the line
   that made it (`"14"`, or `"parts/row.lay:3"` for an included part). An agent finds what is at a spot, or what a pin is
   on, and the line to change, without a browser.

## The lines
One line per thing; children indented two spaces under their parent. Laid out like flex.
`screen "Name" [width]` starts a screen (one frame each).

- `row` (left to right) · `col` (top to bottom) · `box` (a rectangle, or a container)
  options: `gap= p= px= py= pt= pl= r= bg= line= w= h= align=start|center|end justify=start|center|end at=x,y name=`
- `text "words" [size] [weight] [colour] [w=]`, e.g. `text "Order size" 12 dim`
- `spacer`: takes the room left in a row
- `grid cols=N gap= gapy=`: N equal columns (CSS grid's repeat(N, 1fr)), each row as tall as its tallest
- sizes: `w=fill` takes the room there is, `w=hug` only its own; a row with `wrap=1` goes onto more lines
- text: `ellipsis` with `w=` cuts one line with "…"; `wrap w= lines=N` cuts after N lines
- `def name prop=default …` (top level): a component; its lines use `$prop`, `set prop=value other=…` lines are variants.
  Used as `name prop=…`, on the board one shape set drawn at every place
- `var name dark-value light-value` (top level): a colour by name, a CSS custom property, light and dark
- `each "data.json" [limit=N]`: the lines under it once per item of that list (beside the .lay), each item's keys as `$key`, `$i` its number
- `cases <component> [prop prop…] [cols=N] ["file.json"]`: the component in every state, a grid, each under its props.
  With props: every mix of the values its `set` lines give them. None: one per `set` line. A file: one per item (`case` names it)
- `id=name` names a box; `w=@name`, `h=@name.h`, `at=@name.right+8,@name.top` tie a box to another's size or edges
  (left right top bottom cx cy w h, then + - * / a number), solved in a few passes: what flex can't say


Shorter ways to say the same (each turns into the lines above, so the shapes and the HTML come out as if written long):
- `box 44x44`: `w=44 h=44` (`screen "Name" 393x852`: its width and height)
- `r=full`: round ends, half the box's shorter side once placed (`r=22` on a 44 × 44)
- `center` on a box or row: `justify=center` (in the middle both ways); on a col: `align=center`
- `row between`: its children pushed apart, a `spacer` between each
- `style label 14 dim` (top level, or in a theme): then `text "Order size" label`. The style's words first, a line's own after
- `.chip = h=28 px=12 r=full bg=tile center` (anywhere at top level, or in a theme): then `box .chip`; the line's own options win
- `box … > icon search 20`: what follows ` > ` is the line's one child (`a > b > c` nests)
- `"Tokens" title`: a line starting with a quote is a `text` line
- `bg=mint/15`: a colour at 15% (`#3ddc84/15` is `#3ddc8426`; a name stays a name, light and dark)

New things (each checked board against browser, as the rest):
- `z=2`: drawn over its siblings (CSS z-index; its parent isolates, so it is over them only)
- `scroll=x` / `scroll=y`: the box scrolls instead of shrinking or growing (a row of chips, a list in a set height); the
  board shows the part in view, the HTML twin is `overflow-x:auto` / `overflow-y:auto`
- `p=6,10`: padding as CSS reads 1 to 4 values (top right bottom left); `px= py= pt=…` on the same line win
- a component's lines can hold a `slot` line: what is indented under the component goes there (`card t="Hi"` then its
  lines under it). Lines under a component with no `slot` are an error, not dropped
- a phone screen: `screen "Phone" 390x844 safe=59,34 keyboard=336`: `safe=` is the room kept clear at the top and bottom
  (status bar, home bar), `keyboard=` the keyboard's height, drawn edge to edge at the bottom with the content above it
- `include parts/card.lay title="Tokens"`: that file's lines here. Its `props title="Card"` line gives defaults, `$title` in it;
  what is indented under the include fills its `slot` line. Its var, style, def and `.bundle` lines are the file's too. Keep
  parts in a folder of their own (watch.mjs draws each .lay in its folder; a saved part redraws the files that include it)
- states: `if loading` (`if !loading`, `else`) and `match state` with an arm per state (`loading > …`, `_` any other). A screen
  with them is one frame per state, "Name · loading" (its `states=a,b` say which; else default and each one named)
- in a component, `if` and `match` read its props: `if on` (set and not 0, false, no, off), `if !on`, `if size=lg`, `else`;
  `match size` with an arm a value (`lg > …`) and `_` any other. A prop its def line doesn't have is an error.
- `as=button` (link, input, checkbox, switch, tab, tabs, dialog, menu, item, list, row): what a box is, for screen readers
  and keys, as Base UI's roles. The HTML twin says it (role=, tabindex=); the layout is the same.
- `is=checked` (pressed, open, closed, disabled, active, selected, highlighted, invalid…; several: `is=pressed,disabled`):
  the state a box is shown in, by Base UI's names. The HTML twin writes data-checked …; how it looks is still its own
  options. An agent rebuilding the screen reads the state instead of guessing it from colours.
- `for t in tokens`: the lines under it once per item of tokens.json, `$t.name` an item's name (as `each`): smooth corners, a line's place (a line is inside, as a CSS border), second fills or
lines, blend modes, masks, tiled pictures, radial and conic gradients (grad=linear only), turned or flipped boxes, inner
shadows. Using one is an error that says what to use instead.
- parts (parts/, what a page read writes): `icon <name> [size] [colour]` (the theme's icon pack, else lay's few line icons), `chart candles w= h= n=`,
  `spark`, `art "<key>" w= h=` (an SVG copied from the page)

Colours by name: the theme's `var` lines (a project's themes/, see measure.mjs), or a file's own. lay has none of its own.

No ready-made pieces (buttons, tabs, tables…): a screen comes from a real page, and a new piece is a few row/box/text lines.
An unknown line kind is an error that says what there is.
An unknown option is an error too, with the nearest name (`pading=` → p=, CSS's `padding=` → p=, `mt=` → gap on the
parent or at=); so is a number that isn't one (`gap=wide`, a NaN) and a `$prop` no props line or def line gives. A
component takes its def line's props and any box's options. `node lay.mjs --schema` writes every kind and option, with
what each value is, as JSON Schema (`SCHEMA` in lay.mjs is the list): the same for every project.

## Motion between screens: flow
A `flow` block at the end of a .lay plays its screens as an iOS app moves between them, one loop:
```
flow "Gym" wait=1
  push "Today" "History"        then pop
  sheet "Exercise" "Rest timer" then dismiss
  cover "Exercise" "Live set"   then uncover
  zoom "Workout" "Exercise" "Bench press"   (iOS 18 zoom out of the card with those words; unzoom)
  hero "Today" "Workout" "Push day"         (matched geometry: the card flies, its words ride on it at their size)
  tab "Today" "Progress"                    (cross-fade)
  bounce "Exercise" "PR"                    (the card with those words pops in)
```
Each step takes `spring=duration,bounce` (SwiftUI's `.spring(duration:bounce:)`) and `wait=` (seconds held before it).
`flow "Gym" bar=83`: the bottom 83 px of each screen is its tab bar, which stays put while screens push and pop over it (as
UITabBarController's does); a tab step switches it at once.
`node flow.mjs gym.lay [out]` writes `gym.flow.html` (one SVG: each screen a `<g>` with `<animateTransform>` translate and
scale and `<animate>` opacity, sampled 60 a second; the GPU board plays it, lay-gpu), `gym.flow.web.html` (lay's own HTML of
each screen moved by Web Animations from the same keys; `?t=seconds` holds it) and `gym.flow.json` (each step's start,
settle time and its spring as CSS `linear()`). lay itself is unchanged: the block is taken out before the screens compile.

`node flow-profile.mjs gym.lay --board <url>` writes the whole profile of a flow on the board, every step down
(`<gym>.profile/profile.html`, `profile.json`, `frames/`): the machine, Node, Chromium, its flags and the GPU; the time lay
takes to lay out the screens, make the timeline, the board's SVG and the twin (first run, and the median of 5 more); the
time the board takes to read the file into shapes, put them on the GPU and draw its words, from the page's start (3 loads);
frame gaps over one loop and what the moves cost the board a frame; and each step on the board beside the twin at the same
instant (held, then 10, 25, 45 and 70% through its spring: both screenshots, pixels within 40/255). `--board` is a labit
board whose frame a plays the `.flow.html` (lay-gpu's drawer); it checks the frame is the file it made. Example screens:
`examples/gym/` (`gym.lay`, and `rep.lay`, a workout log).

## Themes, fonts and the check
- lay has no theme, font file or icon pack of its own: they are the project's. A project keeps them in a `themes/` folder
  (the nearest one up from the .lay file): `<name>.lay` holds its `font`, `var` colours and `icons "<pack>.json"`.
- `theme=<name>` on a screen reads `themes/<name>.lay`; no theme= reads `themes/default.lay` when the project has one,
  else nothing (the system font, the file's own colours). A file whose screens use another theme takes its pack with `icons <theme>`.
- `node <lay>/measure.mjs` (from the project) measures each of its themes' font in Chromium (10–48 px, 400–700) into `themes/<name>.fonts.json`; lay sizes
  text from that, not a guess. Run it again after changing a theme's font.
- `node check.mjs <file.lay>…` lays the page's HTML out in Chromium and compares every box with the one lay placed for the
  board's shapes; it lists each box more than 2 px off, the box of another size first (its parents only follow it).

`node support.mjs [page.html]` (from the project's folder): every line and option lay reads, each as a small screen, its
picture, the HTML it becomes and whether board and browser agree on every box; known gaps and what is left out on
purpose. Fails if a row drifts, so it runs as a test. Internal, not in the package.

## Tokens from formulas
- type: `text "…" t2` = a step of the theme's type scale (`type 14 1.2`: 14 × 1.2²); t0 the body, t-1 smaller
- space: `gap=s3`, `p=s4`… = n × the theme's step (`space 4`)
- `ramp name #rrggbb` (top level): name-1…name-9, name, name-hover, name-press, name-tint and on-name (white or near
  black by contrast), each in OKLCH at an even lightness, light and dark
- `alpha name [#dark #light]` (top level): name-1…name-9, greys as opacity (white on dark, black on light) that work over
  any background
- `ratio=16:9` (1:1, 4:5, 21:9…): a box as tall as its width makes it, CSS aspect-ratio: pictures keep their shape
- `r=auto`: the parent's radius less its padding (concentric corners)
- `lift=1…5`: a shadow from a height
- `grid cols=2:1` or `cols=golden`: columns in that ratio
- fluid: `gap=12..24`, `p=16..32`, `text "…" 14..20`: the first on a phone (375), the second on a desktop (1280), CSS clamp()
