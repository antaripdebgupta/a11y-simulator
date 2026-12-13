import type { SeverityCounts } from '../../src/shared/score';

/**
 * Expected scan outcomes derived from running the built extension against
 * each static fixture and confirmed against the fixture HTML and scanner code.
 */
export const CLEAN_EXPECTED = {
  wcagCount: 0,
  score: 100,
  grade: 'A',
  severityCounts: { critical: 0, serious: 0, moderate: 0, minor: 0 } satisfies SeverityCounts,
} as const;

/**
 * e2e/site/broken.html contains 8 confirmed WCAG violations:
 *  - image-alt (critical): #missing-alt-img
 *  - button-name (critical): #nameless-btn
 *  - label (critical): #unlabelled-input
 *  - role-button-keyboard (critical): #fake-button (div[role="button"] without tabindex)
 *  - color-contrast (serious): #low-contrast-text & #low-contrast-link (#aaa on #fff)
 *  - duplicate-id-active (serious): #dup-id buttons
 *  - link-text-generic (serious): #generic-link ("click here")
 *  - skip-link-functional (moderate): no skip link on page
 * Score = 100 - (4*10 + 3*5 + 1*2 + 0*1) = 43 (Grade D).
 */
export const BROKEN_EXPECTED = {
  wcagCount: 8,
  score: 43,
  grade: 'D',
  severityCounts: { critical: 4, serious: 3, moderate: 1, minor: 0 } satisfies SeverityCounts,
  ruleIds: [
    'button-name',
    'color-contrast',
    'duplicate-id-active',
    'image-alt',
    'label',
    'role-button-keyboard',
    'skip-link-functional',
    'link-text-generic',
  ] as const,
} as const;

/**
 * e2e/site/empty.html has an empty <body>.
 * src/background/axe-runner.ts:210-212 tags landmark-one-main as wcag2a,
 * producing 1 moderate WCAG violation and 0 focusable elements.
 */
export const EMPTY_EXPECTED = {
  wcagCount: 1,
  ruleIds: ['landmark-one-main'] as const,
  focusableCount: 0,
} as const;

/**
 * e2e/site/many-nodes.html injects 310 <img> elements without alt.
 * Direct scan captures all 310 nodes on image-alt; crawler.ts:260 caps nodes to 50.
 */
export const MANY_NODES_EXPECTED = {
  ruleId: 'image-alt',
  totalNodes: 310,
} as const;
