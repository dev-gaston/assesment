import compression from 'compression';
import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pino, type Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import { LIMITS, type Config } from './config.js';
import type { Db } from './db/database.js';
import { errorHandler, notFoundHandler, requireCsrfHeader, sessionLoader } from './http/middleware.js';
import { apiRouter } from './http/routes.js';
import { spaRouter } from './http/static.js';
import { AuthService } from './services/auth.js';
import { DocumentService } from './services/documents.js';
import { UserRepository } from './services/users.js';

export interface AppContext {
  app: Express;
  services: { auth: AuthService; users: UserRepository; documents: DocumentService };
  logger: Logger;
}

/**
 * Builds the app from its dependencies without binding a port, so tests can
 * drive it in-process against an in-memory database.
 */
export function createApp(config: Config, db: Db, logger?: Logger): AppContext {
  const log = logger ?? pino({ level: config.LOG_LEVEL });
  const users = new UserRepository(db);
  const auth = new AuthService(db, users, config.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  const documents = new DocumentService(db, users);

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // behind the platform's load balancer in production

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          // TipTap/ProseMirror set inline styles on some nodes.
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          // Only force HTTPS when we are actually served over it.
          upgradeInsecureRequests: config.cookieSecure ? [] : null,
        },
      },
      strictTransportSecurity: config.cookieSecure,
    }),
  );
  if (config.NODE_ENV !== 'test') {
    app.use(
      pinoHttp({
        logger: log,
        autoLogging: { ignore: (req) => req.url === '/api/health' },
        customLogLevel: (_req, res, err) =>
          err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
      }),
    );
  }

  app.get('/api/health', (_req, res) => {
    db.prepare('SELECT 1').get();
    res.json({ status: 'ok' });
  });

  app.use(
    '/api',
    // Brotli/gzip for JSON. A 133 KB document list compresses to roughly 15 KB.
    compression({ threshold: 1024 }),
    // API reads must revalidate: with the ETag Express already sets, an
    // unchanged poll costs a body-less 304 instead of a full payload.
    (req, res, next) => {
      if (req.method === 'GET') res.setHeader('Cache-Control', 'private, no-cache');
      next();
    },
    express.json({ limit: LIMITS.contentMaxBytes + 64 * 1024 }),
    cookieParser(),
    requireCsrfHeader,
    sessionLoader(auth),
    apiRouter({ config, auth, users, documents }),
  );
  app.use('/api', notFoundHandler);

  // Serve the built SPA when present (production / Docker).
  const spa = config.CLIENT_DIST ? spaRouter(config.CLIENT_DIST) : undefined;
  if (spa) app.use(spa);

  app.use(errorHandler);

  return { app, services: { auth, users, documents }, logger: log };
}
