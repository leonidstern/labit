// Part of the comment widget. Where its script came from: the lab's parts sit beside /_lab/comments.js, and colabit's
// pictures go to the host that serves /_lab/co.js (co.vc.cv), not the page's own. (Not import.meta.url: colabit is one
// classic script, which has none.)
export const widgetBase = () => (document.querySelector('script[src*="/_lab/co.js"], script[src*="/_lab/comments.js"]') as HTMLScriptElement | null)?.src || location.href;
