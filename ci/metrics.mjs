#!/usr/bin/env node
// The judge for labit: deterministic metrics, measured the same way in CI and locally.
//
//   collect <out.json>                                 measure the current tree
//   compare <current.json> <reference.json>            exit 1 if the gate fails
//   types                                              list TypeScript errors (npm run typecheck)
//   claims [files]                                     speed and comparison claims without proof (npm run claims)
//
// Fails closed: if a tool can't run, that's an error, never "0 problems".

import { execSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { gzipSync } from "node:zlib";

const OXLINT = "oxlint@1.93.0"; // pinned, so the count only changes when the code or the rules do
const TYPES = ["typescript@5.9.3", "@types/node@22.20.5"]; // pinned for the same reason
const LINTED = "lib local.mjs src"; // the commented sources (JS and TS); the shipped file is generated
const PAGE_SCRIPT = "public/_lab/comments.js"; // what pages load: built from src/comments.js by npm run build
const CO_SCRIPT = "co/co.js"; // what colabits load: built from the same source by npm run build:co, kept in git

// ratchet: may never get worse. budget: may grow by perPr per PR, never past max.
// ALLOW_GROWTH=1 (the size-approved label) lifts perPr; raising max means editing this file.
const METRICS = {
  pageScriptGzipBytes: {
    kind: "budget", dir: "down", perPr: 2048, max: 85_000,
    hint: "Shrink src/comments.js without changing behaviour: remove dead code and duplication, then npm run build. No new dependencies.",
  },
  npmPackBytes: {
    kind: "budget", dir: "down", perPr: 4096, max: 255_000, // (Leo, 11 Dec: 240 → 245 KB for speed fixes, then 250 KB for the board tools; 12 Dec: 255 KB for the drawing speed-ups)
    hint: "Shrink the published package (npm pack): remove dead code from the shipped files.",
  },
  oxlintProblems: {
    kind: "ratchet", dir: "down", ideal: 0,
    hint: `Fix oxlint problems (npx --yes ${OXLINT} ${LINTED}), starting with the file that has the most.`,
  },
  runtimeDependencies: {
    kind: "ratchet", dir: "down", ideal: 0,
    hint: "labit promises zero dependencies. Remove the new one, or decide to drop the promise.",
  },
  typeErrors: {
    kind: "ratchet", dir: "down", ideal: 0,
    hint: "Fix TypeScript errors in the JS (npm run typecheck lists them) with JSDoc types, e.g. /** @type {HTMLTextAreaElement} */ (el). Start with the file that has the most. Never any, @ts-ignore or @ts-nocheck.",
  },
  staleBuild: {
    kind: "ratchet", dir: "down", ideal: 0,
    hint: "public/_lab/comments.js doesn't match a fresh build of src/comments.js (npm run build; those files are not kept in git), or, on a release, co/co.js doesn't match a fresh build: a release needs a fresh co/co.js: npm run build:co (and commit it).",
  },
  sharedScriptCopies: {
    kind: "ratchet", dir: "down", ideal: 0,
    hint: "Code is built into more than one shipped script (public/_lab/bundles.json lists which): load it from the script that has it (part() in src/comments.js, import() of that script) instead of importing it into another.",
  },
  readmeClaimsWrong: {
    kind: "ratchet", dir: "down", ideal: 0,
    hint: "README size claims no longer match. Shrink back, or update the README.",
  },
  unprovenClaims: {
    kind: "ratchet", dir: "down", ideal: 0,
    hint: "A speed or comparison claim in README.md or docs/ (\"N ms\", \"N× faster\", \"N% less\") needs proof in its paragraph: <!-- measured: <command> --> (rerun here; one of the numbers it prints must be within 10% of the claim, or <!-- measured: <command> ±30% -->), or <!-- source: <url> --> for a number that isn't ours. Or take the claim out.",
  },
};

const read = (f) => JSON.parse(readFileSync(f, "utf8"));
const write = (f, o) => writeFileSync(f, JSON.stringify(o, null, 2) + "\n");
const fail = (msg) => { console.error(msg); process.exit(2); };

function run(cmd) {
  try {
    return { out: execSync(cmd, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), err: "", status: 0 };
  } catch (e) {
    return { out: e.stdout ?? "", err: e.stderr ?? "", status: e.status ?? 1 };
  }
}

// Size and count claims in the README, checked against what was measured.
// Sizes may be off by 10% (rounding, "about"); file counts must be exact.
function checkReadme(m) {
  const text = readFileSync("README.md", "utf8");
  const claims = [];
  for (const [, n] of text.matchAll(/(\d+(?:\.\d+)?)\s*KB gzipped/gi)) {
    claims.push({ claim: `${n} KB gzipped`, claimed: +n, measured: m.pageScriptGzipBytes / 1000, unit: "KB", tolerance: 0.1 });
  }
  for (const [, n] of text.matchAll(/about (\d+(?:\.\d+)?)\s*kB on npm/gi)) {
    claims.push({ claim: `about ${n} kB on npm`, claimed: +n, measured: m.npmPackBytes / 1000, unit: "kB", tolerance: 0.1 });
  }
  for (const [, n] of text.matchAll(/kB on npm, (\d+) files/gi)) {
    claims.push({ claim: `${n} files`, claimed: +n, measured: m.npmPackFiles, unit: "files", tolerance: 0 });
  }
  return claims
    .filter((c) => Math.abs(c.claimed - c.measured) > c.measured * c.tolerance)
    .map((c) => `"${c.claim}" in README.md, measured ${Math.round(c.measured * 10) / 10} ${c.unit}`);
}

// Speed and comparison claims in what people read (README.md, docs/), each with its proof in the same paragraph:
// <!-- measured: <command> [±N%] --> is rerun from the tree's root and one number it prints must be within N% (10) of
// the claim; <!-- source: <url> --> stands for a number that isn't ours. A claim with neither is unproven.
// (CHANGELOG and test reports say what one run measured, on a named machine: not claims.)
const TIMED = /\b(?:in|under|within|about|takes?|took)\s+(\d+(?:\.\d+)?)\s*(?:ms|s)\b/gi;
function claimsIn(text) {
  const out = [];
  for (const para of text.replace(/```[\s\S]*?```/g, "").split(/\n\s*\n/)) {
    const nums = [];
    for (const m of para.matchAll(/(\d+(?:\.\d+)?)\s*(?:(?:×|x|times)|%)\s+(?:faster|slower|smaller|bigger|larger|quicker|less|more|fewer)\b/gi)) nums.push([m[0], +m[1]]);
    for (const m of para.matchAll(TIMED)) nums.push([m[0], +m[1]]);
    if (!nums.length) continue;
    const proofs = [...para.matchAll(/<!--\s*(measured|source):\s*(.+?)\s*-->/g)].map((m) => ({ kind: m[1], arg: m[2] }));
    out.push({ claims: nums, proofs });
  }
  return out;
}
export function checkClaims(files, runCmd = run) {
  const problems = [];
  for (const f of files) {
    for (const { claims, proofs } of claimsIn(readFileSync(f, "utf8"))) {
      if (proofs.some((p) => p.kind === "source" && /^https?:\/\//.test(p.arg))) continue;
      const measured = proofs.filter((p) => p.kind === "measured");
      if (!measured.length) { for (const [c] of claims) problems.push(`"${c}" in ${f}: no <!-- measured: … --> or <!-- source: … --> in its paragraph`); continue; }
      const got = [];
      for (const p of measured) {
        const [, cmd, tol] = p.arg.match(/^(.*?)(?:\s+±(\d+(?:\.\d+)?)%)?$/);
        const r = runCmd(cmd);
        if (r.status !== 0) { problems.push(`"${cmd}" (proof in ${f}) failed: ${(r.err || r.out).trim().split("\n").pop()}`); continue; }
        for (const [n] of r.out.matchAll(/-?\d+(?:\.\d+)?/g)) got.push({ n: +n, tol: (tol ? +tol : 10) / 100 });
      }
      for (const [c, n] of claims) if (!got.some((g) => Math.abs(g.n - n) <= Math.abs(g.n) * g.tol)) problems.push(`"${c}" in ${f}: its proof printed ${got.map((g) => g.n).join(", ") || "no number"}`);
    }
  }
  return problems;
}
const claimFiles = () => ["README.md", ...(existsSync("docs") ? readdirSync("docs").filter((f) => f.endsWith(".md")).map((f) => join("docs", f)) : [])].filter((f) => existsSync(f));

function collect() {
  const m = {};

  // The script every commented page loads, gzipped.
  m.pageScriptGzipBytes = gzipSync(readFileSync(PAGE_SCRIPT), { level: 9 }).length;

  // What npm users download.
  // The package ships the built server (dist/, from build:cli): build it so the size is what npm users get.
  if (read("package.json").scripts?.["build:cli"]) {
    const cli = run("npm run --silent build:cli");
    if (cli.status !== 0) fail(`npm run build:cli failed:\n${cli.out}${cli.err}`);
  }
  const pack = run("npm pack --dry-run --json --ignore-scripts");
  let packInfo;
  try { packInfo = JSON.parse(pack.out)[0]; } catch { fail(`npm pack did not run:\n${pack.err}`); }
  // The README ships too (npm always includes it), but it is docs, not code: it is left out of the cap so pictures and
  // words in it never compete with the code for room. Its gzip size is taken off the tarball's.
  const readme = packInfo.files.find((f) => /^readme(\.md)?$/i.test(f.path));
  m.npmPackBytes = packInfo.size - (readme ? gzipSync(readFileSync(readme.path), { level: 9 }).length : 0);
  m.npmPackFiles = packInfo.entryCount; // informational, used by the README check

  // Runtime dependencies (devDependencies don't reach users).
  const pkg = read("package.json");
  m.runtimeDependencies = ["dependencies", "optionalDependencies", "peerDependencies"]
    .reduce((n, k) => n + Object.keys(pkg[k] ?? {}).length, 0);

  // oxlint, one line per diagnostic in unix format.
  const ox = run(`npx --yes ${OXLINT} ${LINTED} --format unix`);
  const oxCount = ox.out.split("\n").filter((l) => /^.+:\d+:\d+: /.test(l)).length;
  if (ox.status !== 0 && oxCount === 0) fail(`oxlint did not run cleanly:\n${ox.out}${ox.err}`);
  m.oxlintProblems = oxCount;

  // TypeScript over the plain JS (tsconfig.json). Counted only where the tree has a tsconfig.
  if (existsSync("tsconfig.json")) {
    const out = typeCheck();
    m.typeErrors = out.split("\n").filter((l) => /error TS\d+/.test(l)).length;
  }

  // The shipped script must be exactly what npm run build makes from the source.
  m.staleBuild = 0;
  const build = read("package.json").scripts?.build ?? "";
  if (existsSync("src/comments.js") && build.includes(`--outfile=${PAGE_SCRIPT}`)) {
    const fresh = join(mkdtempSync(join(tmpdir(), "build-")), "comments.js");
    const b = run(build.replace(`--outfile=${PAGE_SCRIPT}`, `--outfile=${fresh}`));
    if (b.status !== 0 || !existsSync(fresh)) fail(`npm run build failed:\n${b.out}${b.err}`);
    // …and so must the parts it loads later, built beside it (public/_lab/<part>.js).
    const parts = readdirSync(dirname(fresh)).filter((f) => f !== "comments.js");
    m.staleBuild = [readFileSync(fresh).equals(readFileSync(PAGE_SCRIPT)), ...parts.map((f) => existsSync(join(dirname(PAGE_SCRIPT), f)) && readFileSync(join(dirname(fresh), f)).equals(readFileSync(join(dirname(PAGE_SCRIPT), f))))].every(Boolean) ? 0 : 1;
  }
  // Colabit's one script is kept in git and colabits load it from a release (@latest), so a release's copy must be what
  // npm run build:co makes from the same source, byte for byte. Only on a release (RELEASE=1, gates.yml sets it on the
  // PR side when the version changes): other PRs need not rebuild it.
  const buildCo = read("package.json").scripts?.["build:co"] ?? "";
  if (process.env.RELEASE === "1" && existsSync(CO_SCRIPT) && buildCo.includes(`--outfile=${CO_SCRIPT}`)) {
    const fresh = join(mkdtempSync(join(tmpdir(), "build-co-")), "co.js");
    const b = run(buildCo.replace(`--outfile=${CO_SCRIPT}`, `--outfile=${fresh}`));
    if (b.status !== 0 || !existsSync(fresh)) fail(`npm run build:co failed:\n${b.out}${b.err}`);
    if (!readFileSync(fresh).equals(readFileSync(CO_SCRIPT))) m.staleBuild = 1;
  }

  // Code built into more than one shipped script (scripts/build-widget.mjs writes bundles.json as it builds).
  const bundles = join(dirname(PAGE_SCRIPT), "bundles.json");
  if (existsSync(bundles)) m.sharedScriptCopies = read(bundles).copies;

  m.readmeClaims = checkReadme(m);
  m.readmeClaimsWrong = m.readmeClaims.length;
  m.unprovenClaimList = checkClaims(claimFiles());
  m.unprovenClaims = m.unprovenClaimList.length;
  return m;
}

// Pinned TypeScript, installed once into a temp folder (labit itself has no dependencies).
function typeCheck() {
  const dir = join(tmpdir(), `labit-ci-${TYPES.join("_").replace(/[^\w.-]/g, "-")}`);
  const tsc = join(dir, "node_modules", "typescript", "bin", "tsc");
  if (!existsSync(tsc)) {
    const i = run(`npm install --prefix "${dir}" --no-save --no-audit --no-fund --silent ${TYPES.join(" ")}`);
    if (!existsSync(tsc)) fail(`could not install ${TYPES.join(", ")}:\n${i.err}`);
  }
  const r = run(`node "${tsc}" -p tsconfig.json --pretty false --typeRoots "${join(dir, "node_modules", "@types")}"`);
  // tsc exits 2 when it finds errors; anything without error lines but a failure is a broken setup.
  if (r.status !== 0 && !/error TS\d+/.test(r.out)) fail(`TypeScript did not run:\n${r.out}${r.err}`);
  if (/error TS(2688|5\d{3}|6\d{3}):/.test(r.out)) fail(`TypeScript setup is broken:\n${r.out.split("\n").filter((l) => /error TS(2688|5\d{3}|6\d{3})/.test(l)).join("\n")}`);
  return r.out;
}

const isBetter = (name, cur, ref) => (METRICS[name].dir === "down" ? cur < ref : cur > ref);

// null if the metric passes the gate, or the reason it fails.
function gateProblem(name, cur, ref) {
  const def = METRICS[name];
  if (cur === undefined) return "missing";
  if (def.kind === "ratchet") return isBetter(name, ref, cur) ? `worse than ${ref}` : null;
  if (cur > def.max) return `over the hard cap of ${def.max}`;
  if (process.env.ALLOW_GROWTH !== "1" && cur > ref + def.perPr) return `grew ${cur - ref}, budget is +${def.perPr} per PR`;
  return null;
}

function compare(curFile, refFile) {
  const cur = read(curFile);
  const ref = read(refFile);
  let ok = true;

  console.log("| metric | reference | current | verdict |\n|---|---|---|---|");
  for (const name of Object.keys(METRICS)) {
    if (!(name in ref)) continue;
    const c = cur[name];
    const problem = gateProblem(name, c, ref[name]);
    let verdict;
    if (problem) { verdict = `**FAIL**: ${problem}`; ok = false; }
    else if (isBetter(name, c, ref[name])) verdict = "better";
    else if (c === ref[name]) verdict = "same";
    else if (c - ref[name] > METRICS[name].perPr) verdict = `approved growth (+${c - ref[name]})`;
    else verdict = `within budget (+${c - ref[name]})`;
    console.log(`| ${name} | ${ref[name]} | ${c ?? "missing"} | ${verdict} |`);
  }

  if (cur.readmeClaims?.length) {
    console.log("\nREADME claims that don't match:");
    for (const line of cur.readmeClaims) console.log(`- ${line}`);
  }
  if (cur.unprovenClaimList?.length) {
    console.log("\nClaims without proof:");
    for (const line of cur.unprovenClaimList) console.log(`- ${line}`);
  }
  if (process.env.ALLOW_GROWTH === "1") console.log("\nPer-PR growth budgets lifted by the size-approved label. Hard caps still apply.");
  process.exit(ok ? 0 : 1);
}

const [cmd, ...args] = import.meta.filename === process.argv[1] ? process.argv.slice(2) : ["(imported)"];

switch (cmd) {
  case "collect": write(args[0] ?? fail("usage: collect <out.json>"), collect()); break;
  case "compare": compare(args[0], args[1]); break;
  case "types": { const out = typeCheck(); process.stdout.write(out || "No type errors.\n"); process.exit(/error TS\d+/.test(out) ? 1 : 0); }
  case "(imported)": break;
  case "claims": { const p = checkClaims(args.length ? args : claimFiles()); for (const l of p) console.log(`- ${l}`); console.log(p.length ? `${p.length} claims without proof.` : "Every claim has its proof."); process.exit(p.length ? 1 : 0); }
  default: fail("commands: collect | compare | types | claims");
}
