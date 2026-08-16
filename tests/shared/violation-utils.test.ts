import { describe, it, expect } from 'vitest';
import type { Result } from 'axe-core';
import { isBestPractice } from '../../src/shared/violation-utils';
import { isBestPracticeViolation, splitViolations } from '../../src/shared/wcag-criteria';

describe('Shared Violation Utilities', () => {
  describe('isBestPractice & isBestPracticeViolation', () => {
    it('promotes rules with both best-practice tag and wcag criterion tag to WCAG', () => {
      const promotedViolation = {
        id: 'duplicate-id',
        tags: ['best-practice', 'wcag411', 'wcag2a'],
      } as unknown as Result;

      expect(isBestPractice(promotedViolation)).toBe(false);
      expect(isBestPracticeViolation(promotedViolation)).toBe(false);
    });

    it('keeps pure best practice rules in best practice', () => {
      const bpViolation = {
        id: 'tabindex',
        tags: ['best-practice', 'cat.keyboard'],
      } as unknown as Result;

      expect(isBestPractice(bpViolation)).toBe(true);
      expect(isBestPracticeViolation(bpViolation)).toBe(true);
    });

    it('returns false for standard WCAG rules', () => {
      const wcagViolation = {
        id: 'color-contrast',
        tags: ['cat.color', 'wcag2aa', 'wcag143'],
      } as unknown as Result;

      expect(isBestPractice(wcagViolation)).toBe(false);
      expect(isBestPracticeViolation(wcagViolation)).toBe(false);
    });
  });

  describe('splitViolations', () => {
    it('splits promoted rules into wcag and pure best practice into bp', () => {
      const violations = [
        { id: 'duplicate-id', tags: ['best-practice', 'wcag411'] },
        { id: 'tabindex', tags: ['best-practice'] },
        { id: 'color-contrast', tags: ['wcag2aa'] },
      ] as unknown as Result[];

      const { wcag, bp } = splitViolations(violations);

      expect(wcag.map(v => v.id)).toContain('duplicate-id');
      expect(wcag.map(v => v.id)).toContain('color-contrast');
      expect(bp.map(v => v.id)).toContain('tabindex');
      expect(bp.map(v => v.id)).not.toContain('duplicate-id');
    });
  });
});
