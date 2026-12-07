// colabit's link cards are drawn by resvg (an SVG renderer, as WebAssembly), pinned here and fetched from npm into
// co/cf/vendor/ (not kept in git, 2.5 MB): npm pack checks it against the registry's own hash. labit itself depends on
// nothing; only the Worker (co/cf) uses it.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const RESVG = '@resvg/resvg-wasm@2.6.2';
const out = path.join('co', 'cf', 'vendor');
const stamp = path.join(out, 'version');
if (fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === RESVG) process.exit(0);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'co-vendor-'));
execFileSync('npm', ['pack', RESVG, '--silent', '--pack-destination', tmp], { stdio: ['ignore', 'ignore', 'inherit'] });
const tgz = fs.readdirSync(tmp).find((f) => f.endsWith('.tgz'));
execFileSync('tar', ['xzf', path.join(tmp, tgz), '-C', tmp]);
fs.mkdirSync(out, { recursive: true });
fs.copyFileSync(path.join(tmp, 'package', 'index_bg.wasm'), path.join(out, 'resvg.wasm'));
fs.copyFileSync(path.join(tmp, 'package', 'index.mjs'), path.join(out, 'resvg.mjs'));
fs.writeFileSync(stamp, RESVG);
fs.rmSync(tmp, { recursive: true, force: true });
