import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import { z, ZodError, type ZodType } from 'zod';
import { LIMITS } from '../config.js';
import { AppError, badRequest, forbidden, payloadTooLarge, unauthorized } from '../lib/errors.js';
import type { AuthService } from '../services/auth.js';
import type { User } from '../services/users.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: User;
      sessionToken?: string;
    }
  }
}

/** Attaches `req.user` when a valid session cookie is present. Never rejects. */
export function sessionLoader(auth: AuthService): RequestHandler {
  return (req, _res, next) => {
    const token: unknown = req.cookies?.[LIMITS.sessionCookieName];
    if (typeof token === 'string' && token.length > 0) {
      const user = auth.resolveSession(token);
      if (user) {
        req.user = user;
        req.sessionToken = token;
      }
    }
    next();
  };
}

export const requireAuth: RequestHandler = (req, _res, next) => {
  if (!req.user) return next(unauthorized());
  next();
};

/** Narrowing helper for handlers mounted behind `requireAuth`. */
export function currentUser(req: Request): User {
  if (!req.user) throw unauthorized();
  return req.user;
}

/**
 * CSRF defence in depth on top of SameSite=Lax cookies: state-changing API
 * calls must carry a custom header, which a cross-site HTML form cannot set.
 */
export const requireCsrfHeader: RequestHandler = (req, _res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-requested-with') !== 'ajaia-docs') {
    return next(forbidden('Missing or invalid X-Requested-With header'));
  }
  next();
};

export function parseBody<T>(schema: ZodType<T>, req: Request): T {
  return schema.parse(req.body ?? {});
}

export function parseParams<T>(schema: ZodType<T>, req: Request): T {
  return schema.parse(req.params);
}

export const idParam = z.object({ id: z.uuid({ message: 'Invalid document id' }) });

export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: LIMITS.uploadMaxBytes, files: 1 },
}).single('file');

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: `No route for ${req.method} ${req.path}` } });
};

/** Translates any thrown error into the API's single error envelope. */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next: NextFunction) => {
  const appErr = toAppError(err);
  if (appErr.status >= 500) req.log?.error({ err }, 'Unhandled error');
  res.status(appErr.status).json({
    error: {
      code: appErr.code,
      message: appErr.message,
      ...(appErr.details !== undefined ? { details: appErr.details } : {}),
    },
  });
};

function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  if (err instanceof ZodError) {
    const first = err.issues[0];
    const message = first
      ? `${first.path.length ? `${first.path.join('.')}: ` : ''}${first.message}`
      : 'Invalid request';
    return badRequest(
      message,
      err.issues.map((i) => ({ path: i.path, message: i.message })),
    );
  }
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return payloadTooLarge(`File is too large (max ${LIMITS.uploadMaxBytes / 1024 / 1024} MB)`);
    }
    return badRequest(`Upload failed: ${err.message}`);
  }
  // body-parser / serve-static errors expose `status` and `type`.
  const e = err as { status?: number; type?: string };
  if (e.type === 'entity.too.large') return payloadTooLarge('Request body is too large');
  if (e.type === 'entity.parse.failed') return badRequest('Malformed JSON body');
  if (e.status === 404) return new AppError(404, 'NOT_FOUND', 'Not found');
  if (e.status && e.status >= 400 && e.status < 500) {
    return new AppError(e.status, 'BAD_REQUEST', 'Bad request');
  }
  return new AppError(500, 'INTERNAL', 'Something went wrong on our side');
}

export type Handler = (req: Request, res: Response) => unknown;
