import { describe, it, expect } from 'vitest';
import { getCodeFix, hasCodeFix, RULES_WITH_FIXES } from '../../src/shared/code-fixes';

const baseCtx = {
  outerHTML: '<img src="hero.jpg" width="200">',
  selector: 'img.hero',
  impact: 'critical',
};

describe('getCodeFix', () => {
  it('returns null for unknown rule', () => {
    expect(getCodeFix('unknown-rule', baseCtx)).toBeNull();
  });

  it('never throws on any rule', () => {
    for (const ruleId of RULES_WITH_FIXES) {
      expect(() => getCodeFix(ruleId, baseCtx)).not.toThrow();
    }
  });

  it('returns code for image-alt', () => {
    const fix = getCodeFix('image-alt', baseCtx);
    expect(fix).not.toBeNull();
    expect(fix!.language).toBe('html');
    expect(fix!.code).toContain('alt=');
    expect(fix!.explanation).toBeTruthy();
    expect(fix!.docsUrl).toMatch(/^https:\/\//);
  });

  it('includes contrast values for color-contrast', () => {
    const fix = getCodeFix('color-contrast', {
      ...baseCtx,
      outerHTML: '<p style="color:#767676">text</p>',
      contrastRatio: 4.46,
      fgColor: '#767676',
      bgColor: '#ffffff',
      expectedContrastRatio: '4.5:1',
    });
    expect(fix).not.toBeNull();
    expect(fix!.code).toContain('4.46');
    expect(fix!.code).toContain('#767676');
  });

  it('includes for= value in label-for-id-mismatch', () => {
    const fix = getCodeFix('label-for-id-mismatch', {
      ...baseCtx,
      outerHTML: '<label for="email-wrong">Email</label>',
      labelFor: 'email-wrong',
    });
    expect(fix).not.toBeNull();
    expect(fix!.code).toContain('email-wrong');
  });

  it('hasCodeFix returns true for known rules', () => {
    expect(hasCodeFix('image-alt')).toBe(true);
    expect(hasCodeFix('button-name')).toBe(true);
    expect(hasCodeFix('html-has-lang')).toBe(true);
  });

  it('hasCodeFix returns false for unknown rules', () => {
    expect(hasCodeFix('nonexistent-rule')).toBe(false);
  });

  it('all fixes have required fields', () => {
    for (const ruleId of RULES_WITH_FIXES) {
      const fix = getCodeFix(ruleId, baseCtx);
      if (!fix) continue;
      expect(fix.language).toMatch(/^(html|css|js)$/);
      expect(fix.code.length).toBeGreaterThan(0);
      expect(fix.explanation.length).toBeGreaterThan(0);
      expect(fix.docsUrl).toMatch(/^https:\/\//);
    }
  });
});
