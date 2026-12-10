#!/usr/bin/env node
// labit's command line and server as npm ships it: packed with brotli beside this file (dist/labit.mjs.br, 13 KB smaller in
// the package than plain text: scripts/build-cli.mjs). Unpacked once into a file named by its contents, then run from there.
// The file goes beside this one, or, when the package's folder can't be written (a global install), into the user's own
// cache folder; never a shared temp folder, where another user could put a file of theirs under that name first.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { brotliDecompressSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

const me = fileURLToPath(import.meta.url);
const packed = fs.readFileSync(path.join(path.dirname(me), 'labit.mjs.br'));
const name = `labit-${createHash('sha256').update(packed).digest('hex').slice(0, 16)}.mjs`;
const cache = process.env.XDG_CACHE_HOME || (process.platform === 'win32' ? process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local') : path.join(os.homedir(), '.cache'));
let file = '';
for (const dir of [path.dirname(me), path.join(cache, 'labit')]) {
  const at = path.join(dir, name);
  if (fs.existsSync(at)) {
    file = at;
    break;
  }
  try {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${at}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, brotliDecompressSync(packed));
    fs.renameSync(tmp, at);
    file = at;
    // An older version's unpacked copy goes (one that runs now was read whole already).
    for (const old of fs.readdirSync(dir)) if (/^labit-[0-9a-f]{16}\.mjs$/.test(old) && old !== name) fs.rmSync(path.join(dir, old), { force: true });
    break;
  } catch {}
}
if (!file) throw new Error(`labit: could not unpack ${name} beside ${me} or in ${path.join(cache, 'labit')}`);
globalThis.__labitBin = me; // where labit is (its package folder, how to run it again): this file, not the unpacked one
await import(pathToFileURL(file).href);
