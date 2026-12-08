// What labit puts in every page it serves: the same in the local lab (local.mjs) and on co.vc.cv (co/cf/worker.mjs, from
// a copy the build puts in co/api/_lib). One place, so a fix to how pages are served is made once for both (Leo, 8 Dec:
// co.vc.cv lacked the viewport tag the lab had added since #609, and a phone showed its pages as shrunk desktop pages).

// A page with no viewport tag opens on a phone 980 px wide and zoomed out: a pin made there lands on that layout and
// moves once the page gets the tag (#609), and Safari zooms in on a comment's field. The tag goes in, as the page meant.
export const VIEWPORT = '<meta name="viewport" content="width=device-width, initial-scale=1">';
// A tab wears labit's mark unless the page names its own icon: put in the page, so it shows from the first paint.
export const LAB_ICON = '<link rel="icon" href="/_lab/favicon.svg">';

/** Whether a <meta name> is the viewport's, and a <link rel> an icon's: for a streaming reader (HTMLRewriter). */
export const isViewportName = (name) => /^\s*viewport\s*$/i.test(name || '');
export const isIconRel = (rel) => /(^|\s)icon(\s|$)/i.test(rel || '');

/** What a whole page already has, read from its text. */
export const pageHas = (html) => ({
  viewport: /<meta\b[^>]*\bname\s*=\s*["']?viewport\b/i.test(html),
  icon: /<link\b[^>]*\brel=["']?(?:[^"'>]*\s)?icon[\s"'>/]/i.test(html),
});

/** The tags a page gets, given what it has ({ viewport, icon }): nothing it has already. */
export const headTags = (has) => (has.viewport ? '' : VIEWPORT) + (has.icon ? '' : LAB_ICON);
