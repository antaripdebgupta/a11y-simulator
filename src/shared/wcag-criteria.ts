import type { Result } from 'axe-core';

const WCAG_CRITERIA_VERSION: Readonly<Record<string, '2.0' | '2.1' | '2.2'>> = {
  // WCAG 2.0
  '1.1.1': '2.0',
  '1.2.1': '2.0',
  '1.2.2': '2.0',
  '1.2.3': '2.0',
  '1.2.4': '2.0',
  '1.2.5': '2.0',
  '1.3.1': '2.0',
  '1.3.2': '2.0',
  '1.3.3': '2.0',
  '1.4.1': '2.0',
  '1.4.2': '2.0',
  '1.4.3': '2.0',
  '1.4.4': '2.0',
  '1.4.5': '2.0',
  '1.4.6': '2.0',
  '1.4.7': '2.0',
  '1.4.8': '2.0',
  '1.4.9': '2.0',
  '2.1.1': '2.0',
  '2.1.2': '2.0',
  '2.2.1': '2.0',
  '2.2.2': '2.0',
  '2.3.1': '2.0',
  '2.4.1': '2.0',
  '2.4.2': '2.0',
  '2.4.3': '2.0',
  '2.4.4': '2.0',
  '2.4.5': '2.0',
  '2.4.6': '2.0',
  '2.4.7': '2.0',
  '2.4.8': '2.0',
  '2.4.9': '2.0',
  '2.4.10': '2.0',
  '3.1.1': '2.0',
  '3.1.2': '2.0',
  '3.2.1': '2.0',
  '3.2.2': '2.0',
  '3.2.3': '2.0',
  '3.2.4': '2.0',
  '3.2.5': '2.0',
  '3.3.1': '2.0',
  '3.3.2': '2.0',
  '3.3.3': '2.0',
  '3.3.4': '2.0',
  '3.3.5': '2.0',
  '3.3.6': '2.0',
  '4.1.1': '2.0',
  '4.1.2': '2.0',

  // WCAG 2.1 additions
  '1.3.4': '2.1',
  '1.3.5': '2.1',
  '1.4.10': '2.1',
  '1.4.11': '2.1',
  '1.4.12': '2.1',
  '1.4.13': '2.1',
  '2.1.4': '2.1',
  '2.5.1': '2.1',
  '2.5.2': '2.1',
  '2.5.3': '2.1',
  '2.5.4': '2.1',
  '4.1.3': '2.1',

  // WCAG 2.2 additions
  '2.4.11': '2.2',
  '2.4.12': '2.2',
  '2.4.13': '2.2',
  '2.5.7': '2.2',
  '2.5.8': '2.2',
  '3.2.6': '2.2',
  '3.3.7': '2.2',
  '3.3.8': '2.2',
  '3.3.9': '2.2',
};

export function getWcagVersion(criterionCode: string): '2.0' | '2.1' | '2.2' | null {
  return WCAG_CRITERIA_VERSION[criterionCode] ?? null;
}

// Maps specific axe-core rule IDs to their primary WCAG success criterion code.

const RULE_TO_CRITERION: Readonly<Record<string, string>> = {
  'button-name': '4.1.2',
  'select-name': '4.1.2',
  'color-contrast': '1.4.3',
  'color-contrast-enhanced': '1.4.6',
  'heading-order': '2.4.6',
  'aria-input-field-name': '4.1.2',
  'image-alt': '1.1.1',
  'input-image-alt': '1.1.1',
  'svg-img-alt': '1.1.1',
  'link-name': '2.4.4',
  label: '1.3.1',
  'input-button-name': '4.1.2',
  'aria-label': '4.1.2',
  'aria-labelledby': '4.1.2',
  'aria-required-attr': '4.1.2',
  'aria-required-children': '1.3.1',
  'aria-required-parent': '1.3.1',
  'aria-roles': '4.1.2',
  'aria-valid-attr': '4.1.2',
  'aria-valid-attr-value': '4.1.2',
  'aria-hidden-body': '4.1.2',
  'aria-hidden-focus': '4.1.2',
  'aria-toggle-field-name': '4.1.2',
  'aria-allowed-attr': '4.1.2',
  'aria-prohibited-attr': '4.1.2',
  'presentation-role-conflict': '4.1.2',
  'duplicate-id': '4.1.1',
  'duplicate-id-active': '4.1.1',
  'duplicate-id-aria': '4.1.1',
  'frame-title': '4.1.2',
  'link-in-text-block': '1.4.1',
  listitem: '1.3.1',
  'definition-list': '1.3.1',
  dlitem: '1.3.1',
  list: '1.3.1',
  marquee: '2.2.2',
  'meta-refresh': '2.2.1',
  'meta-viewport': '1.4.4',
  'object-alt': '1.1.1',
  'role-img-alt': '1.1.1',
  'scope-attr-valid': '1.3.1',
  'scrollable-region-focusable': '2.1.1',
  bypass: '2.4.1',
  'skip-link': '2.4.1',
  region: '1.3.1',
  'landmark-one-main': '1.3.1',
  'page-has-heading-one': '2.4.6',
  'document-title': '2.4.2',
  tabindex: '2.4.3',
  'td-headers-attr': '1.3.1',
  'th-has-data-cells': '1.3.1',
  'table-duplicate-name': '1.3.1',
  'form-field-multiple-labels': '1.3.1',
  'autocomplete-valid': '1.3.5',
  'label-content-name-mismatch': '2.5.3',
  'nested-interactive': '4.1.2',
  'landmark-unique': '1.3.1',
  'landmark-banner-is-top-level': '1.3.1',
  'landmark-no-duplicate-banner': '1.3.1',
  'landmark-no-duplicate-contentinfo': '4.1.2',
  'landmark-contentinfo-is-top-level': '4.1.2',
  'valid-lang': '3.1.2',
  'valid-lang-missing': '3.1.2',
  'html-has-lang': '3.1.1',
  'html-lang-valid': '3.1.1',
  'html-xml-lang-mismatch': '3.1.1',
  'video-caption': '1.2.2',
  'audio-caption': '1.2.1',
  'no-autoplay-audio': '1.4.2',
  'video-autoplay-audio': '1.4.2',
  blink: '2.2.2',
  'css-animation-no-stop': '2.2.2',
  'color-only-meaning': '1.4.1',
  'radio-buttons-ungrouped': '1.3.1',
  'fieldset-missing-legend': '1.3.1',
  'link-opens-new-window': '3.2.2',
  'text-spacing-whitespace': '1.3.2',
  'viewport-text-resize': '1.4.4',
  'focus-obscured-sticky': '2.4.11',
  'select-options-grouped': '1.3.1',
  'color-contrast-unknown': '1.4.3',
  'table-headers-exists': '1.3.1',
  'target-size': '2.5.8',
  'autocomplete-missing': '1.3.5',
  'skip-link-functional': '2.4.1',
  'heading-hierarchy-skip': '1.3.1',
  'aria-label-matches-visible-text': '2.5.3',
  'link-text-generic': '2.4.4',
  'focus-order-dom-visual-mismatch': '1.3.2',
};

export interface RuleWcagInfo {
  wcagVersion: '2.0' | '2.1' | '2.2';
  criterion: string;
  level: 'A' | 'AA' | 'AAA';
  note?: string;
}

export const WCAG_RULE_MAP: Readonly<Record<string, RuleWcagInfo>> = {
  tabindex: {
    wcagVersion: '2.0',
    criterion: '2.4.3',
    level: 'A',
  },
  region: {
    wcagVersion: '2.0',
    criterion: '1.3.1',
    level: 'A',
  },
  'landmark-one-main': {
    wcagVersion: '2.0',
    criterion: '1.3.1',
    level: 'A',
  },
  'duplicate-id': {
    wcagVersion: '2.0',
    criterion: '4.1.1',
    level: 'A',
    note: 'WCAG 4.1.1 retired in WCAG 2.2 but duplicate IDs still cause AT failures',
  },
  'duplicate-id-active': {
    wcagVersion: '2.0',
    criterion: '4.1.1',
    level: 'A',
    note: 'WCAG 4.1.1 retired in WCAG 2.2 but duplicate active element IDs break keyboard navigation',
  },
};

export function getCriterionForRule(ruleId: string): string | null {
  return RULE_TO_CRITERION[ruleId] ?? null;
}

export const BEST_PRACTICE_RULES = new Set(['page-has-heading-one', 'skip-link', 'empty-heading']);

export const PROMOTE_TO_WCAG_IDS = new Set([
  // These rules have best-practice axe tags but are confirmed WCAG violations.
  // isBestPracticeViolation() returns false for all of these.
  'color-contrast-enhanced',
  'target-size',
  'css-animation-no-stop',
  'color-only-meaning',
  'video-caption',
  'heading-order',
  'landmark-unique',
  'landmark-banner-is-top-level',
  'landmark-no-duplicate-banner',
]);

export const WCAG_TAGGED_BEST_PRACTICE_IDS = PROMOTE_TO_WCAG_IDS;

export function isBestPracticeViolation(violation: Result): boolean {
  const tags = violation.tags ?? [];

  // Promote any rule that has BOTH best-practice tag AND a WCAG criterion tag (e.g., wcag411)
  const hasWcagCriterion = tags.some((t) => /^wcag\d{3,4}$/.test(t));
  if (hasWcagCriterion) {
    return false; // Promote to WCAG
  }

  if (PROMOTE_TO_WCAG_IDS.has(violation.id)) {
    return false;
  }
  if (violation.id === 'best-practice') {
    return true;
  }
  if (tags.includes('best-practice')) {
    return true;
  }
  if (BEST_PRACTICE_RULES.has(violation.id)) {
    return true;
  }
  return false;
}

export function splitViolations(violations: Result[]) {
  const wcag: Result[] = [];
  const bp: Result[] = [];
  for (const v of violations) {
    (isBestPracticeViolation(v) ? bp : wcag).push(v);
  }
  return { wcag, bp };
}
