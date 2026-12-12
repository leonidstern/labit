// What lay writes, mapped as browsers map what they render (as blitz.is/status): each CSS property and HTML element lay's
// pages use, what in lay makes it, how much of CSS it covers, its spec and its web-platform-tests folder. support.mjs shows
// these beside its own board-vs-browser checks. full: every value lay needs, as CSS reads it; part: what is missing said.
const css = (mod, prop, v = 1) => `https://drafts.csswg.org/${mod}${v ? `-${v}` : ''}/#propdef-${prop}`;
const fx = (mod, prop) => `https://drafts.fxtf.org/${mod}/#propdef-${prop}`;
const wpt = (dir) => `https://wpt.fyi/results/css/${dir}`;
// [property, lay that makes it, full|part, what is missing (part), spec, wpt]
export const CSS = [
  ['Box and flex', [
    ['display', 'row col box grid, lines=N', 'part', 'flex, grid, -webkit-box only: no block, inline, none, contents', css('css-display', 'display', 3), wpt('css-display')],
    ['flex-direction', 'row, col', 'part', 'no row-reverse, column-reverse', css('css-flexbox', 'flex-direction'), wpt('css-flexbox')],
    ['flex', 'w=fill, spacer, a grid in a row', 'part', 'grow only: 1, none, 1 1 0, 1 1 auto', css('css-flexbox', 'flex'), wpt('css-flexbox')],
    ['flex-shrink', 'every sized box', 'full', 'a too-full row shrinks its boxes as flex does, none under its insides; ratio= and parts keep their size', css('css-flexbox', 'flex-shrink'), wpt('css-flexbox')],
    ['flex-wrap', 'row wrap=1', 'part', 'wrap only: no wrap-reverse', css('css-flexbox', 'flex-wrap'), wpt('css-flexbox')],
    ['align-items', 'align=start|center|end, a row\'s centre', 'part', 'no baseline', css('css-align', 'align-items', 3), wpt('css-align')],
    ['align-self', 'w=fill in a col, align= on a child', 'part', 'no baseline', css('css-align', 'align-self', 3), wpt('css-align')],
    ['justify-content', 'justify=center|end, center', 'part', 'no space-between/around/evenly (between puts spacers)', css('css-align', 'justify-content', 3), wpt('css-align')],
    ['gap', 'gap=, grid gapy=', 'full', '', css('css-align', 'gap', 3), wpt('css-align/gaps')],
    ['grid-template-columns', 'grid cols=N', 'part', 'equal columns only (minmax(0,1fr) each): no tracks by size, rows, areas', css('css-grid', 'grid-template-columns', 2), wpt('css-grid')],
    ['isolation', 'z= on a child', 'full', '', fx('compositing-1', 'isolation'), wpt('compositing')],
  ]],
  ['Size and space', [
    ['width', 'w=, WxH', 'part', 'px only: no %, min-width, max-width', css('css-sizing', 'width', 3), wpt('css-sizing')],
    ['height', 'h=, WxH', 'part', 'px only: no %, max-height', css('css-sizing', 'height', 3), wpt('css-sizing')],
    ['min-height', 'a screen\'s height', 'part', 'the screen only', css('css-sizing', 'min-height', 3), wpt('css-sizing')],
    ['aspect-ratio', 'ratio=', 'full', '', css('css-sizing', 'aspect-ratio', 4), wpt('css-sizing/aspect-ratio')],
    ['padding', 'p= px= py= pt= pl=', 'full', 'p=6,10 or up to 4 values as CSS reads them; or px= py= pt= pr= pb= pl=', css('css-box', 'padding', 4), wpt('css-box')],
    ['margin-top, margin-left', 'gap= under 0 (kids that overlap)', 'part', 'only for a gap under 0: CSS gap can\'t be negative', css('css-box', 'margin-top', 4), wpt('css-box')],
  ]],
  ['Place', [
    ['position', 'at=x,y', 'part', 'absolute only: no relative offsets, fixed, sticky', css('css-position', 'position', 3), wpt('css-position')],
    ['left, top', 'at=x,y', 'part', 'no right, bottom, inset', css('css-position', 'left', 3), wpt('css-position')],
    ['z-index', 'z=', 'full', '', 'https://www.w3.org/TR/CSS22/visuren.html#z-index', wpt('CSS2/zindex')],
  ]],
  ['Look', [
    ['background', 'bg=, bg=name/NN, grad=linear', 'part', 'one colour or one linear gradient: no images, radial, conic, layers', css('css-backgrounds', 'background', 3), wpt('css-backgrounds')],
    ['border-radius', 'r=, r=a,b,c,d, r=full', 'full', 'no elliptical corners', css('css-backgrounds', 'border-radius', 3), wpt('css-backgrounds')],
    ['box-shadow', 'shadow=', 'part', 'one outer shadow: no inset, no list', css('css-backgrounds', 'box-shadow', 3), wpt('css-backgrounds')],
    ['outline, outline-offset', 'line= lw= dash= (a line inside its box)', 'part', 'solid and dashed: no dotted, double', css('css-ui', 'outline', 4), wpt('css-ui')],
    ['color', 'a text\'s colour', 'full', '', css('css-color', 'color', 4), wpt('css-color')],
    ['overflow', 'clip=1', 'part', 'visible and hidden: no scroll, auto, clip', css('css-overflow', 'overflow', 3), wpt('css-overflow')],
    ['backdrop-filter', 'backdrop=', 'part', 'blur only', fx('filter-effects-2', 'backdrop-filter'), wpt('filter-effects')],
  ]],
  ['Text', [
    ['font', 'text size weight, a theme\'s font', 'part', 'weight, size, line-height, family: no italic, letter-spacing, features', css('css-fonts', 'font', 4), wpt('css-fonts')],
    ['white-space', 'wrap', 'part', 'nowrap, or normal with wrap: no pre', css('css-text', 'white-space', 4), wpt('css-text/white-space')],
    ['text-overflow', 'ellipsis w=', 'full', '', css('css-overflow', 'text-overflow', 3), wpt('css-overflow')],
    ['-webkit-line-clamp', 'wrap lines=N', 'full', '', css('css-overflow', 'line-clamp', 4), wpt('css-overflow/line-clamp')],
  ]],
];
// [element, what in lay writes it, note]
export const HTML = [
  ['div', 'row, col, box, grid, screen', 'every box'],
  ['span', 'text', 'its words; a span inside for {colour|words}'],
  ['b', 'text "**bold**"', 'bold words in a text'],
  ['i', 'spacer', 'flex:1, empty'],
  ['svg, path, rect, circle, polygon, polyline', 'icon, chart, spark, art, draw', 'drawn shapes, inline'],
  ['linearGradient, stop', 'chart fills', 'in an inline svg'],
  ['img, input, button, a, …', 'none', 'a mockup has no form or link elements: a button is a box with a text'],
];
// [event, lay, note]
export const EVENTS = [
  ['click, pointerdown/up', 'no', 'screens are still: a pressed look is a state (if pressed / match state)'],
  [':hover, pointerenter/leave', 'no', 'a hover look is a state; the board shows each state as its own frame'],
  ['focus, blur, :focus-visible', 'no', 'as states'],
  ['input, change, keydown', 'no', 'no form elements'],
  ['scroll, wheel', 'no', 'a screen is its full height; nothing scrolls'],
  ['transitionend, animation', 'no', 'no motion in lay (left out on purpose)'],
];
