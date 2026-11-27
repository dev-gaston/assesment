import { describe, expect, it } from 'vitest';
import { initials } from '../components/Avatar';
import { safeFilename } from './export';
import { timeAgo, validateImportFile } from './format';

const file = (name: string, size: number) => new File([new Uint8Array(size)], name);

describe('validateImportFile', () => {
  it('accepts supported types regardless of case', () => {
    expect(validateImportFile(file('notes.TXT', 10))).toBeNull();
    expect(validateImportFile(file('readme.md', 10))).toBeNull();
    expect(validateImportFile(file('report.docx', 10))).toBeNull();
  });
  it('rejects unsupported, empty and oversized files', () => {
    expect(validateImportFile(file('image.png', 10))).toMatch(/Unsupported/);
    expect(validateImportFile(file('noext', 10))).toMatch(/Unsupported/);
    expect(validateImportFile(file('empty.txt', 0))).toMatch(/empty/);
    expect(validateImportFile(file('big.txt', 5 * 1024 * 1024 + 1))).toMatch(/5 MB/);
  });
});

describe('formatting helpers', () => {
  it('timeAgo handles recent and older timestamps', () => {
    const now = new Date('2026-01-10T12:00:00Z');
    expect(timeAgo('2026-01-10T11:59:50Z', now)).toBe('just now');
    expect(timeAgo('2026-01-10T11:55:00Z', now)).toMatch(/5 minutes ago/);
    expect(timeAgo('2026-01-09T12:00:00Z', now)).toMatch(/yesterday|1 day ago/);
  });
  it('initials and safe filenames', () => {
    expect(initials('Alice Johnson')).toBe('AJ');
    expect(initials('cher')).toBe('C');
    expect(safeFilename('Q3: plan/v2?')).toBe('Q3 planv2');
    expect(safeFilename('   ')).toBe('document');
  });
});
