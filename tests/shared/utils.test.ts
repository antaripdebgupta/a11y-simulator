import { describe, it, expect } from 'vitest';
import { isOrphanedError, safeHttpUrl, sanitizeCsvCell } from '../../src/shared/utils';

describe('isOrphanedError', () => {
  it('identifies receiving end does not exist error', () => {
    const err = new Error('Could not establish connection. Receiving end does not exist.');
    expect(isOrphanedError(err)).toBe(true);
  });

  it('identifies extension context invalidated error', () => {
    const err = new Error('Extension context invalidated.');
    expect(isOrphanedError(err)).toBe(true);
  });

  it('identifies non-Error string messages', () => {
    expect(isOrphanedError('Could not establish connection')).toBe(true);
  });

  it('returns false for unrelated errors', () => {
    expect(isOrphanedError(new Error('Network error'))).toBe(false);
    expect(isOrphanedError('Something else')).toBe(false);
    expect(isOrphanedError(null)).toBe(false);
  });
});

describe('safeHttpUrl (SEC-04)', () => {
  it('allows https and http URLs', () => {
    expect(safeHttpUrl('https://dequeuniversity.com/rules/axe/4.11/image-alt')).toBe(
      'https://dequeuniversity.com/rules/axe/4.11/image-alt'
    );
    expect(safeHttpUrl('http://127.0.0.1:4173/broken.html')).toBe(
      'http://127.0.0.1:4173/broken.html'
    );
  });

  it('blocks javascript:, data:, and malformed URLs', () => {
    expect(safeHttpUrl('javascript:alert(1)', '#')).toBe('#');
    expect(safeHttpUrl('  JAVASCRIPT:fetch("//evil")', '#')).toBe('#');
    expect(safeHttpUrl('data:text/html,<script>alert(1)</script>', '#')).toBe('#');
    expect(safeHttpUrl('', '#')).toBe('#');
    expect(safeHttpUrl(null, '#')).toBe('#');
  });
});

describe('sanitizeCsvCell (SEC-04)', () => {
  it('prefixes spreadsheet formula triggers with a single quote', () => {
    expect(sanitizeCsvCell("=CMD|' /C calc'!A0")).toBe(`"'=CMD|' /C calc'!A0"`);
    expect(sanitizeCsvCell('+SUM(A1:A2)')).toBe(`"'+SUM(A1:A2)"`);
    expect(sanitizeCsvCell('-1+2')).toBe(`"'-1+2"`);
    expect(sanitizeCsvCell('@HYPERLINK("https://evil.example")')).toBe(
      `"'@HYPERLINK(""https://evil.example"")"`
    );
    expect(sanitizeCsvCell('  =1+1')).toBe(`"'  =1+1"`);
    expect(sanitizeCsvCell('\t=1+1')).toBe(`"'\t=1+1"`);
  });

  it('leaves normal strings and numbers unprefixed while escaping quotes', () => {
    expect(sanitizeCsvCell('color-contrast')).toBe('"color-contrast"');
    expect(sanitizeCsvCell('<img alt="hero">')).toBe('"<img alt=""hero"">"');
    expect(sanitizeCsvCell(42)).toBe('"42"');
  });
});
