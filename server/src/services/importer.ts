import { extname } from 'node:path';
import mammoth from 'mammoth';
import { marked } from 'marked';
import { badRequest, unsupportedMedia } from '../lib/errors.js';
import { escapeHtml, sanitizeDocumentHtml } from '../lib/html.js';
import { normaliseTitle } from './documents.js';

export interface ImportedContent {
  title: string;
  html: string;
  /** Non-fatal notes for the user, e.g. images dropped from a .docx. */
  warnings: string[];
}

type Converter = (buffer: Buffer) => Promise<{ html: string; warnings: string[] }>;

/**
 * Supported formats, keyed by extension. The extension decides the converter;
 * each converter then validates the bytes, because the browser-supplied MIME
 * type is unreliable (.md is often sent as application/octet-stream).
 */
const CONVERTERS: Record<string, Converter> = {
  '.txt': async (buf) => ({ html: plainTextToHtml(decodeUtf8(buf)), warnings: [] }),
  '.md': async (buf) => ({ html: await markdownToHtml(decodeUtf8(buf)), warnings: [] }),
  '.markdown': async (buf) => ({ html: await markdownToHtml(decodeUtf8(buf)), warnings: [] }),
  '.docx': docxToHtml,
};

export const SUPPORTED_EXTENSIONS = Object.keys(CONVERTERS);

export async function importFile(originalName: string, buffer: Buffer): Promise<ImportedContent> {
  const ext = extname(originalName).toLowerCase();
  const convert = CONVERTERS[ext];
  if (!convert) {
    throw unsupportedMedia(
      `Unsupported file type "${ext || 'unknown'}". Supported: ${SUPPORTED_EXTENSIONS.join(', ')}`,
    );
  }
  if (buffer.length === 0) throw badRequest('The uploaded file is empty');

  const { html, warnings } = await convert(buffer);
  const clean = sanitizeDocumentHtml(html);
  return {
    title: normaliseTitle(originalName.slice(0, originalName.length - ext.length)),
    html: clean || '<p></p>',
    warnings,
  };
}

// ------------------------------------------------------------------ helpers

function decodeUtf8(buf: Buffer): string {
  try {
    // `fatal` rejects binary files that were merely renamed to .txt/.md.
    return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, '');
  } catch {
    throw badRequest('File is not valid UTF-8 text');
  }
}

/** Blank lines separate paragraphs; single newlines become line breaks. */
export function plainTextToHtml(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => `<p>${block.split('\n').map(escapeHtml).join('<br>')}</p>`)
    .join('');
}

async function markdownToHtml(md: string): Promise<string> {
  // Raw HTML inside markdown is allowed through here and then stripped by the
  // sanitizer, which is the single trust boundary.
  return marked.parse(md, { gfm: true, async: true });
}

async function docxToHtml(buf: Buffer): Promise<{ html: string; warnings: string[] }> {
  // .docx is a ZIP container; check the magic bytes before handing it to the parser.
  if (buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) {
    throw badRequest('File is not a valid .docx document');
  }
  try {
    const result = await mammoth.convertToHtml(
      { buffer: buf },
      {
        // Images are out of scope for the editor; drop them explicitly.
        convertImage: mammoth.images.imgElement(async () => ({ src: '' })),
        styleMap: ['u => u'],
      },
    );
    const warnings: string[] = [];
    if (/<img\b/i.test(result.value)) {
      warnings.push('Images are not supported yet and were removed.');
    }
    return { html: result.value, warnings };
  } catch {
    throw badRequest('Could not read this .docx file. It may be corrupted or password-protected.');
  }
}
