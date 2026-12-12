# Options of a screen, by edits

You get a screen's outline (its named blocks and the words in each). Write each option as edits to it; don't read or
write the .lay file yourself. All options in ONE shell call, then stop:

```
cd /Users/leonidstern/claude_reserved_folder/labit-race-demo/lay
node edit.mjs <screen>.lay opt/o1.lay 'edit; edit; …' && node lay.mjs opt/o1.lay
node edit.mjs <screen>.lay opt/o2.lay '…' && node lay.mjs opt/o2.lay
…
```

A target is a block name (`order-size`) or a "quoted text" on the screen.

| edit | does |
|---|---|
| `text "Sign in" "Buy SPCX"` | changes words |
| `color "Max" yellow` | words' colour |
| `set "Buy SPCX" bg=green` | on a text: the box round it; on a name: that block (`set market gap=4`) |
| `move execution-quote before order-size` | moves a block (`after` too) |
| `copy fee-settings after sign-in` · `drop 24h-vol` | |
| `add before sign-in row gap=8 w=316 / box h=34 r=6 bg=quiet w=154 justify=center align=center / > text "$10" 14` | new lines; ` / ` = a child line, ` / > ` = its child |

Lines for `add`: `row` / `col` / `box` (gap= p= px= py= bg= r= h= w= line= align=center justify=center), `text "…" 14 500 dim`,
`spacer`, `icon <name> 16`. Nothing else: no ready-made pieces. A screen is 316 wide inside.

Colours: fg dim faint green red yellow purple blue bg card raise input quiet line. Sizes: text 12–16, weight 400/500/600.
Report one line per option: what it changes.
