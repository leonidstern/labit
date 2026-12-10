// Builds the command line and server into dist/local.mjs (what npm ships): local.mjs and lib/ bundled and minified by
// esbuild, then every local name given again by terser (the same step the page script gets, scripts/build-widget.mjs):
// the shortest names, gzip packs the result about 2% smaller (1.5 KB of the package). terser's compress runs too, in two
// passes (it folds what esbuild leaves: 0.6 KB of the package, 21 Nov; three passes come out larger).
//   npx -p esbuild@<pinned> -p terser@<pinned> node scripts/build-cli.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { tool } from './npx-tools.mjs';

const esbuild = tool('esbuild');
const terser = tool('terser');
fs.rmSync('dist', { recursive: true, force: true });
const { outputFiles } = await esbuild.build({
  entryPoints: ['local.mjs'],
  bundle: true,
  minify: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  outdir: 'dist',
  outExtension: { '.js': '.mjs' },
  logLevel: 'warning',
  write: false,
});
// npm packs with gzip; brotli at its best packs this text 13 KB smaller (the package's size cap, Leo 10 Dec: "trim"). So npm
// ships it as dist/labit.mjs.br, and dist/local.mjs (the bin) is a few lines that unpack it once into a file and run that.
for (const f of outputFiles) {
  const { code } = await terser.minify(f.text, { compress: { passes: 2 }, mangle: true, module: true, format: { comments: /^!/, ascii_only: true } });
  fs.mkdirSync('dist', { recursive: true });
  const z = zlib.constants;
  const body = code.replace(/^#!.*\n/, '') + '\n';
  fs.writeFileSync(path.join(path.dirname(f.path), 'labit.mjs.br'), zlib.brotliCompressSync(body, { params: { [z.BROTLI_PARAM_QUALITY]: 11, [z.BROTLI_PARAM_LGWIN]: 24, [z.BROTLI_PARAM_MODE]: z.BROTLI_MODE_TEXT, [z.BROTLI_PARAM_SIZE_HINT]: body.length } }));
  const bin = await terser.minify(fs.readFileSync('scripts/unpack.mjs', 'utf8'), { module: true, compress: true, mangle: true, format: { comments: false } }); // (its comments are for this repo)
  fs.writeFileSync(f.path, `${bin.code}\n`); // (terser keeps the #! line)
  fs.chmodSync(f.path, 0o755);
}
