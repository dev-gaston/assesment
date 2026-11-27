const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

const UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
];

export function timeAgo(iso: string | Date, now: Date = new Date()): string {
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  const seconds = Math.round((date.getTime() - now.getTime()) / 1000);
  if (Math.abs(seconds) < 45) return 'just now';
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
  }
  return rtf.format(Math.round(seconds / 60), 'minute');
}

/** Product-wide upload rules, shown in the UI. The server enforces the same list. */
export const IMPORT_ACCEPT = '.txt,.md,.markdown,.docx';
export const IMPORT_HINT = '.txt, .md or .docx, up to 5 MB';
export const IMPORT_MAX_BYTES = 5 * 1024 * 1024;

export function validateImportFile(file: File): string | null {
  const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
  if (!IMPORT_ACCEPT.split(',').includes(ext)) return `Unsupported file type. Use ${IMPORT_HINT}.`;
  if (file.size === 0) return 'That file is empty.';
  if (file.size > IMPORT_MAX_BYTES) return 'That file is larger than 5 MB.';
  return null;
}
