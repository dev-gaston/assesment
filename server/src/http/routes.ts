import { Router, type CookieOptions, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { LIMITS, type Config } from '../config.js';
import { badRequest } from '../lib/errors.js';
import type { AuthService } from '../services/auth.js';
import type { DocumentService } from '../services/documents.js';
import { importFile, SUPPORTED_EXTENSIONS } from '../services/importer.js';
import type { UserRepository } from '../services/users.js';
import { currentUser, idParam, parseBody, parseParams, requireAuth, upload } from './middleware.js';
import {
  CreateDocumentBody,
  LoginBody,
  RegisterBody,
  ShareBody,
  ShareParams,
  UpdateDocumentBody,
} from './schemas.js';

export interface RouteDeps {
  config: Config;
  auth: AuthService;
  users: UserRepository;
  documents: DocumentService;
}

export function apiRouter(deps: RouteDeps): Router {
  const router = Router();
  router.use('/auth', authRouter(deps));
  router.use('/users', requireAuth, usersRouter(deps));
  router.use('/documents', requireAuth, documentsRouter(deps));
  router.use('/imports', requireAuth, importsRouter());
  return router;
}

// -------------------------------------------------------------------- auth

function authRouter({ config, auth }: RouteDeps): Router {
  const r = Router();
  const cookieOpts: CookieOptions = {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
  };
  const startSession = (res: Response, userId: string) => {
    const { token, expiresAt } = auth.createSession(userId);
    res.cookie(LIMITS.sessionCookieName, token, { ...cookieOpts, expires: expiresAt });
  };

  // Brute-force protection on credential endpoints only.
  const credentialLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: config.NODE_ENV === 'test' ? 1000 : 20,
    // Only failed attempts count, so switching between demo accounts never locks anyone out.
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: { code: 'RATE_LIMITED', message: 'Too many attempts, try again later' } },
  });

  r.post('/login', credentialLimiter, async (req, res) => {
    const { email, password } = parseBody(LoginBody, req);
    const user = await auth.login(email, password);
    startSession(res, user.id);
    res.json({ user });
  });

  r.post('/register', credentialLimiter, async (req, res) => {
    const body = parseBody(RegisterBody, req);
    const user = await auth.register(body);
    startSession(res, user.id);
    res.status(201).json({ user });
  });

  r.post('/logout', (req, res) => {
    if (req.sessionToken) auth.destroySession(req.sessionToken);
    res.clearCookie(LIMITS.sessionCookieName, cookieOpts);
    res.status(204).end();
  });

  /** Session probe: 200 with `user: null` when signed out, so it is never an "error". */
  r.get('/me', (req, res) => {
    res.json({ user: req.user ?? null });
  });

  return r;
}

// ------------------------------------------------------------------- users

function usersRouter({ users }: RouteDeps): Router {
  const r = Router();
  r.get('/', (req, res) => {
    res.json({ users: users.listOthers(currentUser(req).id) });
  });
  return r;
}

// --------------------------------------------------------------- documents

function documentsRouter({ documents }: RouteDeps): Router {
  const r = Router();

  r.get('/', (req, res) => {
    res.json(documents.listForUser(currentUser(req).id));
  });

  r.post('/', (req, res) => {
    const body = parseBody(CreateDocumentBody, req);
    res.status(201).json({ document: documents.create(currentUser(req).id, body) });
  });

  /** Upload a file and turn it into a new document owned by the caller. */
  r.post('/import', upload, async (req, res) => {
    if (!req.file) throw badRequest('Attach a file in the "file" field');
    const imported = await importFile(req.file.originalname, req.file.buffer);
    const document = documents.create(currentUser(req).id, {
      title: imported.title,
      content: imported.html,
    });
    res.status(201).json({ document, warnings: imported.warnings });
  });

  r.get('/:id', (req, res) => {
    const { id } = parseParams(idParam, req);
    res.json({ document: documents.get(id, currentUser(req).id) });
  });

  r.patch('/:id', (req, res) => {
    const { id } = parseParams(idParam, req);
    const body = parseBody(UpdateDocumentBody, req);
    res.json({ document: documents.update(id, currentUser(req).id, body) });
  });

  r.delete('/:id', (req, res) => {
    const { id } = parseParams(idParam, req);
    documents.delete(id, currentUser(req).id);
    res.status(204).end();
  });

  r.get('/:id/collaborators', (req, res) => {
    const { id } = parseParams(idParam, req);
    res.json({ collaborators: documents.listCollaborators(id, currentUser(req).id) });
  });

  r.post('/:id/collaborators', (req, res) => {
    const { id } = parseParams(idParam, req);
    const { email, role } = parseBody(ShareBody, req);
    res.status(201).json({ collaborator: documents.share(id, currentUser(req).id, email, role) });
  });

  r.delete('/:id/collaborators/:userId', (req, res) => {
    const { id, userId } = parseParams(ShareParams, req);
    documents.unshare(id, currentUser(req).id, userId);
    res.status(204).end();
  });

  return r;
}

// ----------------------------------------------------------------- imports

function importsRouter(): Router {
  const r = Router();

  r.get('/formats', (_req, res) => {
    res.json({ extensions: SUPPORTED_EXTENSIONS, maxBytes: LIMITS.uploadMaxBytes });
  });

  /** Convert a file to sanitized HTML without persisting, for "insert into this doc". */
  r.post('/convert', upload, async (req, res) => {
    if (!req.file) throw badRequest('Attach a file in the "file" field');
    res.json(await importFile(req.file.originalname, req.file.buffer));
  });

  return r;
}
