import { z } from 'zod';
import { LIMITS } from '../config.js';

// Normalise first, then validate: z.email() alone would reject " a@b.c ".
const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ message: 'Enter a valid email address' }).max(254));

export const LoginBody = z.object({
  email,
  password: z.string().min(1, 'Password is required').max(200),
});

export const RegisterBody = z.object({
  email,
  name: z.string().trim().min(1, 'Name is required').max(80),
  password: z.string().min(8, 'Password must be at least 8 characters').max(200),
});

const title = z.string().max(LIMITS.titleMaxLength * 2, 'Title is too long');
// Byte-size enforcement happens in the service; this is a cheap first guard.
const content = z.string().max(LIMITS.contentMaxBytes);

export const CreateDocumentBody = z.object({
  title: title.optional(),
  content: content.optional(),
});

export const UpdateDocumentBody = z
  .object({
    title: title.optional(),
    content: content.optional(),
    baseVersion: z.number().int().positive(),
  })
  .refine((b) => b.title !== undefined || b.content !== undefined, {
    message: 'Provide a title or content to update',
  });

export const ShareBody = z.object({
  email,
  role: z.enum(['editor', 'viewer']),
});

export const ShareParams = z.object({
  id: z.uuid(),
  userId: z.uuid(),
});
