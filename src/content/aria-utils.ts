/**
 * Shared ARIA utility functions.
 *
 * Provides a single, authoritative implementation of role computation and
 * accessible-name computation.  Imported by aria-tree.ts, screen-reader.ts,
 * and keyboard-mode.ts (Keyboard Guide panel).
 *
 * All logic follows the ARIA in HTML specification and the accessible-name
 * computation algorithm (accname-1.1) at a practical subset level.
 */

// Role maps

const HTML_ROLE_MAP: Readonly<Record<string, string>> = {
  A: 'link',
  BUTTON: 'button',
  H1: 'heading',
  H2: 'heading',
  H3: 'heading',
  H4: 'heading',
  H5: 'heading',
  H6: 'heading',
  NAV: 'navigation',
  MAIN: 'main',
  HEADER: 'banner',
  FOOTER: 'contentinfo',
  FORM: 'form',
  TABLE: 'table',
  UL: 'list',
  OL: 'list',
  LI: 'listitem',
  IMG: 'img',
  DIALOG: 'dialog',
  ASIDE: 'complementary',
  SECTION: 'region',
  ARTICLE: 'article',
  TEXTAREA: 'textbox',
  SELECT: 'combobox',
} as const;

const INPUT_TYPE_ROLE_MAP: Readonly<Record<string, string>> = {
  button: 'button',
  submit: 'button',
  reset: 'button',
  checkbox: 'checkbox',
  radio: 'radio',
  search: 'searchbox',
  range: 'slider',
  email: 'textbox',
  tel: 'textbox',
  url: 'textbox',
  text: 'textbox',
  password: 'textbox',
  number: 'spinbutton',
  date: 'textbox',
  time: 'textbox',
  file: 'textbox',
} as const;

export const NO_NAME = '(no name)' as const;
const MAX_TEXT_CONTENT_LENGTH = 100;

export function getRole(element: Element): string {
  const explicit = element.getAttribute('role')?.trim();
  if (explicit) return explicit;

  if (element.tagName === 'INPUT') {
    const type = ((element as HTMLInputElement).type ?? 'text').toLowerCase();
    return INPUT_TYPE_ROLE_MAP[type] ?? 'textbox';
  }

  return HTML_ROLE_MAP[element.tagName] ?? 'generic';
}

function nameFromAriaLabelledBy(el: HTMLElement): string | null {
  const ids = el.getAttribute('aria-labelledby')?.trim();
  if (!ids) return null;

  const text = ids
    .split(/\s+/)
    .map((id) => document.getElementById(id)?.textContent?.trim() ?? '')
    .filter(Boolean)
    .join(' ');

  return text || null;
}

function nameFromAriaLabel(el: HTMLElement): string | null {
  return el.getAttribute('aria-label')?.trim() || null;
}

const LABELABLE_TAGS = new Set([
  'INPUT',
  'BUTTON',
  'SELECT',
  'TEXTAREA',
  'METER',
  'OUTPUT',
  'PROGRESS',
]);

function nameFromLabel(el: HTMLElement): string | null {
  // 1. Explicit label[for] — requires the element to have an id
  if (el.id && LABELABLE_TAGS.has(el.tagName)) {
    const explicit = document.querySelector<HTMLLabelElement>(`label[for="${CSS.escape(el.id)}"]`);
    if (explicit) return explicit.textContent?.trim() || null;
  }

  // 2. Wrapping label — works even without an id
  if (LABELABLE_TAGS.has(el.tagName)) {
    const wrapping = el.closest('label');
    if (wrapping) return wrapping.textContent?.trim() || null;
  }

  return null;
}

function nameFromAlt(el: HTMLElement): string | null {
  if (el.tagName !== 'IMG') return null;
  const alt = el.getAttribute('alt');
  // Explicit empty alt means decorative — signal that with a specific string.
  return alt !== null ? alt.trim() || '(decorative)' : null;
}

function nameFromPlaceholder(el: HTMLElement): string | null {
  return (el as HTMLInputElement).placeholder?.trim() || null;
}

function nameFromTitle(el: HTMLElement): string | null {
  return el.getAttribute('title')?.trim() || null;
}

function nameFromTextContent(el: HTMLElement): string | null {
  const text = el.textContent?.trim() ?? '';
  if (!text) return null;
  return text.length > MAX_TEXT_CONTENT_LENGTH
    ? `${text.slice(0, MAX_TEXT_CONTENT_LENGTH)}…`
    : text;
}

export function getAccessibleName(element: Element): string {
  const el = element as HTMLElement;

  return (
    nameFromAriaLabelledBy(el) ??
    nameFromAriaLabel(el) ??
    nameFromLabel(el) ??
    nameFromAlt(el) ??
    nameFromPlaceholder(el) ??
    nameFromTitle(el) ??
    nameFromTextContent(el) ??
    NO_NAME
  );
}
