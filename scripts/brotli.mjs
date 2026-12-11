// Brotli at its best for one file: the same bytes packed with each way of coding distances (and the font mode, which
// suits some scripts), the smallest kept. Any of them unpacks to the same bytes; the choice only moves the size, by up
// to 0.1 KB for the big scripts.
import zlib from 'node:zlib';

const z = zlib.constants;
const WAYS = [{}, { [z.BROTLI_PARAM_MODE]: z.BROTLI_MODE_FONT }, ...[0, 1, 2, 3].flatMap((p) => [0, 15 << p].map((d) => ({ [z.BROTLI_PARAM_NPOSTFIX]: p, [z.BROTLI_PARAM_NDIRECT]: d })))];
export const smallestBrotli = (plain) =>
  WAYS.map((way) => zlib.brotliCompressSync(plain, { params: { [z.BROTLI_PARAM_QUALITY]: 11, [z.BROTLI_PARAM_LGWIN]: 24, [z.BROTLI_PARAM_SIZE_HINT]: plain.length, ...way } })).reduce((a, b) => (b.length < a.length ? b : a));
