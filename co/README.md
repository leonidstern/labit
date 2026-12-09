# colabit

Your own lab for the people you work with: one lab address, a path per person (`lab.yourstudio.com/anna/…` shows Anna's site), and labit's pins and comment threads on every page. No agent: people pin a comment on a spot under a name they type and reply in its thread; you, and each person on their own pages, resolve or delete.

## 1. Deploy your colabit

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fleonidstern%2Flabit&root-directory=co&project-name=colabit&repository-name=colabit&env=LAB_COMMENTS_ADMIN_TOKEN&envDescription=Your%20admin%20key%3A%20a%20long%20random%20string&stores=%5B%7B%22type%22%3A%22integration%22%2C%22integrationSlug%22%3A%22upstash%22%2C%22productSlug%22%3A%22upstash-kv%22%7D%5D)

The button copies labit into a repository of yours, makes a Vercel project from its `co` folder, adds an Upstash Redis store for the comments and asks for `LAB_COMMENTS_ADMIN_TOKEN`: a long random string, your admin key. Then give the project a domain (`lab.yourstudio.com`).

Nothing is built or installed on Vercel, and the `co` folder needs nothing outside it: the API and its few files are in `co/api`, with no dependencies, so a deploy is one function and a rewrite. **The widget updates itself**: `/_lab/co.js` is labit's own built file (`co/co.js` in labit's latest release, through jsDelivr), so a new widget reaches your colabit within minutes of a labit release, with no deploy. Changes merged between releases don't reach it. To stay on one version, change `@latest` in that rewrite in `co/vercel.json` to a release tag (`@v0.8.5`); to follow every merge, `@main`.

## 2. Add a person

In your copy of the repository:

```bash
node co/colabit.mjs add anna https://anna-site.vercel.app --lab https://lab.yourstudio.com
```

It adds `/anna` to `co/vercel.json` (two rewrites to Anna's site) and prints a prompt for Anna's agent: serve her site under the base path `/anna`, and one script tag in its root layout (`<lab>/_lab/co.js`, `data-site="lab"`).

**Fastest:** add `--deploy`. It commits the change and deploys the `co` folder straight from your computer with the Vercel CLI, live in seconds; push to git whenever you like, for history. It stops if anything else in `co/` isn't committed, so what goes live is always a commit, and Vercel lists each deploy with it (roll back from there). `node co/colabit.mjs deploy` deploys as it stands. Without `--deploy`: commit and push, and Vercel deploys from git.

`node co/colabit.mjs list` shows everyone, `remove anna` takes Anna out.

## 3. People comment

Anyone with a page's address clicks **comments** at the bottom right (or presses M), clicks a spot and types; the first comment asks their name. New comments are limited to `CO_PER_HOUR` (default 60) per address and hour. Your own link, `<lab>/<any page>#lab-admin=<LAB_COMMENTS_ADMIN_TOKEN>`, resolves and deletes everywhere.

## Try it on this computer

```bash
node co/dev.mjs
```

The lab on `localhost:4600` with an in-memory store and everyone in `co/vercel.json` proxied as on Vercel; with no one added yet, a demo site stands in as `/demo`. It prints your link and a guest's (on `127.0.0.1`, so two people in one browser).

## On a site without a lab path

The script also works on any site of yours as it is: the same script tag with `data-site="<site name>"` instead of `"lab"`. That site's comments are kept apart under its name, so its Vercel previews share production's.

## Beside a labit lab

When labit serves one of these sites on your computer, the lab's own widget is the one on the page: the lab takes colabit's tag out, and colabit's script stays off wherever it finds a lab's widget, so pins never split between the two. Each keeps its own pins; nothing is copied across.

## What it leaves out

Everything that works with an agent: the listening pill, agent status and rings, hand-offs, the agent's text, boards, actions, choices to try, the labs switcher and update. Pictures are left out too. Drawings are in (hold D and draw; the drawing goes as a pin when you lift), and so is motion: pause and slow-down from a right-click or ⋯ → motion, and a pin on a video or animation keeps its moment. There's no live stream: an open page picks up others' comments every 15 seconds and when you come back to the tab.

## Hosted: co.vc.cv

The same comments for anyone, with nothing to deploy, as the OOZE lab: your agent shares pages and you hand out the link.

```bash
npx @leonidstern/labit share page.html --name "pricing"
```

Sharing on co.vc.cv is invite-only for now: only the GitHub accounts in `SHARERS` (`co/cf/wrangler.jsonc`, account numbers) share; anyone else is told so at sign-in and by `labit share`. Pins and replies on a shared page stay open to anyone with its link.

The first time on a computer it opens GitHub sign-in in the browser, then uploads and prints `co.vc.cv/<secret>/`: 11 letters and digits that keep it to people who have the link (shares made before 7 Dec keep their `co.vc.cv/<you>/<name>/<10 hex digits>/` link). Sharing again under the same name replaces the files; the link and its pins stay. `labit share --board <name>` shares a lab board: the same board view (pan, zoom, pins on its frames); with the lab running its pages' pictures go up too. Visitors can paste, drop or "+ image" pictures onto it (co.vc.cv keeps them, up to 20; Cloudflare turns away more than 30 writes a minute from one address); your next `labit share --board` takes them into your board as frames and clears them there. `labit unshare <name>` deletes it. Anyone with the link pins, replies and edits their own pins. Signed in, ⌘K on any of your shared pages lists what you shared (on someone else's share the page carries nothing of yours: not your name, not your list, since its own scripts could read them); [co.vc.cv](https://co.vc.cv) itself is the mark and Sign out, as the sign-in page is the mark and Sign in.

`labit unshare` and Delete take everything of a share: its files, pictures pasted on it, its pins and their pictures. A GitHub login that changes hands doesn't take its shares with it: an account is the GitHub account that first signed in under the name.

Shared pages are served in a browser sandbox (`Content-Security-Policy: sandbox`, without `allow-same-origin`): each runs as an opaque origin, so its scripts can't read co.vc.cv's cookies or reach your pages there. As Claude's artifacts, nothing on a shared page can leave for another site: scripts, styles and fonts load from co.vc.cv and a few public CDNs (cdnjs, jsDelivr, unpkg, esm.sh, Tailwind, jQuery, Plotly, Google Fonts), pictures and media only from the share, fetches only to co.vc.cv and those CDNs, and forms don't send. A page made to look like a sign-in can't collect anything. Inside a shared page `localStorage` and cookies don't work, and a commenter's name is kept for the visit. Links that start with `/` are moved under the share's address.

It runs on Cloudflare (`co/cf`): one Worker, and a Durable Object per page for the comments, running colabit's comments API unchanged. To run your own: set `CO_HOST`, `SHARERS` (or take it out to let everyone share), the route and an R2 bucket in `co/cf/wrangler.jsonc`, put the four secrets it lists, then `npm run build && npm run build:co && npx wrangler deploy -c co/cf/wrangler.jsonc`: the Worker sends the widget and the board view as that build made them. On top of the self-hosted widget it has everything of labit that doesn't need your computer: boards (pan, zoom, pins on frames), pictures in comments (kept in R2), the pins panel, component names, copy link (the page's comments as text for an agent, `/_lab/co/comments?format=text&page=…`). Not here: listening agents, live sync, live reload, trying a choice in place, labs & pages.
