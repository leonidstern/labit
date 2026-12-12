# ci/: a deterministic gate

A deterministic judge decides. You merge. CI has no secrets.

## The gate (`.github/workflows/gates.yml`)

Every PR, forks included, is measured against its own base commit. Takes seconds; tests stay in `test.yml`.

| Metric | Rule | Why |
|---|---|---|
| `pageScriptGzipBytes` | may grow 2 KB per PR, never past 85 KB | every commented page loads `comments.js` |
| `npmPackBytes` | may grow 4 KB per PR, never past 220 KB | what `npx` users download, README.md left out |
| `oxlintProblems` | never more | pinned `oxlint@1.93.0` over lib, api, local.mjs, src/comments.js |
| `typeErrors` | never more | TypeScript (pinned 5.9.3) over the plain JS via `tsconfig.json`; `npm run typecheck` lists them |
| `staleBuild` | must be 0 | `public/_lab/comments.js` must equal a fresh `npm run build` of `src/comments.js`; on a release PR (a new version), `co/co.js` (kept in git) a fresh `npm run build:co` |
| `runtimeDependencies` | never more (it's 0) | the README promises none |
| `readmeClaimsWrong` | never more | the README's size and file-count claims vs what was measured |
| `unprovenClaims` | never more | speed and comparison claims in README.md and docs/ ("N ms", "N× faster", "N% less") without proof in their paragraph: `<!-- measured: <command> -->`, rerun here, one printed number within 10% (or `±N%`), or `<!-- source: <url> -->`; `npm run claims` lists them |

- A release needs a fresh `co/co.js`: `npm run build:co`, and commit it. Colabits load it from the release (`@latest`), so
  only a release PR checks it (`RELEASE=1`, set on the PR side); other PRs needn't rebuild it.
- Over a per-PR budget on purpose? Add the `size-approved` label. Hard caps still apply;
  raising one means editing `ci/metrics.mjs`.
- Both sides are measured with the **base** branch's `ci/`, so a PR can't change how it's judged.
- Both sides use the **PR's** `tsconfig.json`, so tightening a type rule doesn't fail the PR that does it.

## Tests (`.github/workflows/test.yml`)

Built so a PR, mostly opened by agents, hears back in about 3 minutes, and a failure says what broke.

- **Only what the PR can break.** `ci/affected.mjs` picks the browser tests from the files a PR changes (the plan job's
  summary says why). Docs and CI-only PRs run none; a release runs all of them in both engines.
- **The reach map.** Each night `reach.yml` runs every browser test in Chromium (but anchoring-torture, too many pages
  to follow: it runs when `src/widget/anchoring.ts` changes) and every unit file on GitHub's runners
  (`ci/reach.mjs`, eight jobs side by side, about 3 min); after a merge it only carries the map to the new commit
  (lines moved through the diff, no test run, seconds). It keeps which lines of `src/`, `local.mjs` and `lib/` each one ran, and which widget CSS
  classes it showed. A PR's change to those files runs the tests that reached its changed lines or CSS rules. Every
  test runs when the map can't say: no map, a widget line no test ran (it may be WebKit's alone), a CSS change with
  no class in it. A server line no browser test runs is left to the unit tests. Code more than a quarter of the tests run (the lab
  starting, a pin drawn) picks five of them: the three that run most of that file and the two quickest. Locally: `node ci/reach.mjs` writes
  `ci/reach-map.json`, which `ci/affected.mjs` and `npm run check` use.
- **Even shards.** `ci/browser-tests.json` lists every browser test CI runs with its WebKit time on a CI runner (seconds).
  The plan packs the picked tests into shards of about a minute: WebKit on up to 6 macOS jobs on Leo's Mac Studio (5 on GitHub's macOS runners when `MAC_RUNNERS` is off), Chromium on Linux. A new browser test goes in
  this list, or it never runs in CI; refresh a time from a run's log ("<test> took N s") when it drifts. A test CI runs
  in parts (`SPLIT` in `ci/affected.mjs`, e.g. `anchoring-torture@1/3`) logs each part: its time is the parts' sum.
- **Unit tests by the map too.** The map also keeps the lines each unit test file runs (its labs' included). A PR
  runs the unit files that reach its changed lines (a few for code most of them run), a changed test file itself, and
  the files that name a changed non-code file; over up to three jobs (`node --test-shard`). Main runs them all.
- **Failures by name.** `ci/unit-run.mjs` and `ci/browser-run.mjs` put each failing test, with its error or its FAIL
  lines, on the PR's checks page (at the file and line) and in the job summary.
- **One retry, then quarantine.** A browser file that fails runs once more (a warning). One that keeps failing on
  timing, not on a real break, can go in `ci/flaky.json` (`{"areacard": "#123: card opens late on a busy Mac"}`): it
  still runs, but its failure is a warning. Keep the list short and fix what is in it: a quarantined test guards nothing.
- **The same before a push.** `npm run check` runs the quick checks, the unit tests and the browser tests CI would pick
  for your changes against origin/main (WebKit, needs `npm i --no-save playwright@1.65.1`; `--no-browser` skips them).

## Merging and releasing

- **main's rule.** A PR merges by squash only, once `gate`, `checks`, `windows`, `unit` and `browser` are green (each a
  single check, whatever the plan picked). No review and no "up to date with main" step, so nothing waits on a rebase.
  Leo can merge past it.
- **Auto-merge.** Open the PR, then `gh pr merge <n> --auto --squash`: GitHub merges it the moment the checks are green
  and deletes the branch. No one waits on the checks by hand.
- **A red check.** Rerun it once (`gh run rerun <run> --failed`). A second failure is real: fix it, or quarantine the
  test in `ci/flaky.json` with its reason, in the same PR.
- **A release** is a PR that bumps `package.json`'s version (a patch, with its CHANGELOG section). That PR runs every
  browser test in WebKit and Chromium and every unit test on Node 22, 24 and 26. Once it merges, `publish.yml` puts it
  on npm as `latest` in about a minute, with no test run of its own.

## Waste check (`.github/workflows/waste.yml`)

On every release tag (and on demand), `npm run waste` reports duplicated blocks, long functions, unused CSS custom
properties, listeners added per redraw, state nothing reads, and the page script's gzip size with its biggest files. It
only reports; it fails when `comments.js` is over its gzip cap.

## Speed check (`.github/workflows/speed.yml`)

On a PR that changes the widget, the lab or the build (and on demand), `npm run speed` puts four tools' findings in the
job's summary: what the page script and the lab are made of (esbuild's analyzer), the lab's CPU for a wait, a pin's
round trip and a page's agent text with 500 pins and with 4,000, Chrome's selector stats for pin mode on a
12,600-element page, and Lighthouse on a lab page (score, blocking time, layout shift, the widget's unused bytes). It
fails only when 8 times the pins cost more than 24 times the CPU (a loop over every pin for every pin); a pin-mode rule
tried on every element, blocking time or layout shift is a warning. `ONLY=size,server` runs some of them.

## Numbers when this was set up (2026-11-16)

| | before | now |
|---|---|---|
| `comments.js` gzipped | 67.7 KB | 49.4 KB (code comments stripped from the shipped file; minified with its stylesheet since, see the CHANGELOG) |
| npm package | 139 kB | 121 kB, 11 files |
| oxlint problems | 27 | 0 |
| type errors | — | 180 (from here only down) |
| runtime dependencies | 0 | 0 |
| README claims that don't match | 4 | 0 |

## Native features (`ci/native.mjs`, in `test.yml`)

What Safari's engine (WebKit) and Chrome's (Chromium) can do natively that labit could use: 36 features (anchor
positioning, popover, invoker commands, field-sizing, scroll-driven animations, `if()`, customizable select…), each
probed in both engines and searched for in `src/`. The table goes to the job's summary, with two lists: in both
engines and not used yet (candidates), and used but missing in an engine. Only the second fails the job. Run it
locally with `node ci/native.mjs` (needs playwright). A new candidate is one line in `FEATURES`.
