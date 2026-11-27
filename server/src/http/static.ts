import { existsSync, readdirSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import express, { Router } from 'express';

const TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};

/**
 * Serves the built SPA.
 *  - /assets/* are content-hashed: cached for a year, immutable.
 *  - Brotli/gzip variants are produced once at build time (client/scripts/
 *    precompress.mjs) and served as-is, so there is no per-request compression CPU
 *    and the maximum compression level is free.
 *  - index.html is always revalidated, so a deploy is picked up immediately.
 */
export function spaRouter(clientDist: string): Router | undefined {
  const root = resolve(clientDist);
  if (!existsSync(resolve(root, 'index.html'))) return undefined;
  const assetsDir = resolve(root, 'assets');
  const available = new Set(existsSync(assetsDir) ? readdirSync(assetsDir) : []);

  const router = Router();

  router.use('/assets', (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const name = req.path.slice(1);
    const accept = req.get('accept-encoding') ?? '';
    res.vary('Accept-Encoding');
    const variant =
      /\bbr\b/.test(accept) && available.has(`${name}.br`)
        ? 'br'
        : /\bgzip\b/.test(accept) && available.has(`${name}.gz`)
          ? 'gz'
          : null;
    if (variant) {
      res.setHeader('Content-Encoding', variant === 'br' ? 'br' : 'gzip');
      res.setHeader('Content-Type', TYPES[extname(name)] ?? 'application/octet-stream');
      req.url = `/${name}.${variant}`;
    }
    next();
  });
  router.use(
    '/assets',
    express.static(assetsDir, { immutable: true, maxAge: '1y', index: false, fallthrough: false }),
  );

  router.use(express.static(root, { index: false, maxAge: '1h' }));
  router.get(/^(?!\/api\/).*/, (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(resolve(root, 'index.html'));
  });
  return router;
}
