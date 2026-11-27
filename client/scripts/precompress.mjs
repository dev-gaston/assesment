#!/usr/bin/env node
/**
 * Post-build: write .br and .gz siblings for every compressible asset in
 * dist/assets. Done once at build time with maximum settings, so the server
 * never compresses static files per request (see server/src/http/static.ts).
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

// fileURLToPath, not URL.pathname: the latter keeps %20 for paths with spaces.
const dir = fileURLToPath(new URL('../dist/assets/', import.meta.url));
const COMPRESSIBLE = /\.(js|css|svg|json|html)$/;
let raw = 0;
let br = 0;

for (const name of readdirSync(dir)) {
  if (!COMPRESSIBLE.test(name)) continue;
  const file = join(dir, name);
  const data = readFileSync(file);
  if (data.length < 1024) continue;
  const b = brotliCompressSync(data, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
      [constants.BROTLI_PARAM_SIZE_HINT]: data.length,
    },
  });
  writeFileSync(`${file}.br`, b);
  writeFileSync(`${file}.gz`, gzipSync(data, { level: 9 }));
  raw += statSync(file).size;
  br += b.length;
}
console.log(`precompressed assets: ${(raw / 1024).toFixed(0)} KB -> ${(br / 1024).toFixed(0)} KB (brotli)`);
