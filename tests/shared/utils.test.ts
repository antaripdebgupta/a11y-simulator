import { describe, it, expect } from 'vitest';
import { isOrphanedError } from '../../src/shared/utils';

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
