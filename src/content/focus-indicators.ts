const STYLE_ID = 'a11y-focus-indicators-style';
const TRACKED_ATTR = 'data-a11y-focus-tracked';
const VIOLATION_ATTR = 'data-a11y-focus-violation';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable]',
].join(',');

const FOCUS_STYLE_CSS = `
  [${TRACKED_ATTR}]:focus {
    outline: 3px solid #1a73e8 !important;
    outline-offset: 2px !important;
    box-shadow: 0 0 0 5px rgba(26, 115, 232, 0.25) !important;
  }
  [${VIOLATION_ATTR}="true"]:focus {
    outline: 3px solid #dc2626 !important;
    outline-offset: 2px !important;
    box-shadow: 0 0 0 5px rgba(220, 38, 38, 0.25) !important;
  }
`.trim();

const trackedElements = new Set<HTMLElement>();

let isActive = false;
let focusinHandler: ((e: FocusEvent) => void) | null = null;
let focusoutHandler: ((e: FocusEvent) => void) | null = null;

const hasFocusStyle = (el: HTMLElement): boolean => {
  const style = window.getComputedStyle(el);

  // 1. Direct visible outline check
  if (style.outlineStyle !== 'none' && style.outlineWidth !== '0px') {
    return true;
  }

  // 2. Clone comparison to detect custom :focus styles (e.g. box-shadow rings, border/background changes)
  const clone = el.cloneNode(false) as HTMLElement;
  clone.setAttribute('data-a11y-simulator', 'clone');

  clone.style.setProperty('position', 'absolute', 'important');
  clone.style.setProperty('top', '-9999px', 'important');
  clone.style.setProperty('left', '-9999px', 'important');
  clone.style.setProperty('visibility', 'hidden', 'important');
  clone.style.setProperty('pointer-events', 'none', 'important');
  clone.style.setProperty('transition', 'none', 'important');
  clone.style.setProperty('animation', 'none', 'important');
  clone.removeAttribute('id');
  clone.removeAttribute('name');

  const parent = el.parentElement || document.body;
  parent.appendChild(clone);
  const cloneStyle = window.getComputedStyle(clone);
  const hasBoxShadowChange = style.boxShadow !== cloneStyle.boxShadow;
  const hasBorderColorChange = style.borderColor !== cloneStyle.borderColor;
  const hasBackgroundColorChange = style.backgroundColor !== cloneStyle.backgroundColor;
  const hasColorChange = style.color !== cloneStyle.color;
  parent.removeChild(clone);

  return hasBoxShadowChange || hasBorderColorChange || hasBackgroundColorChange || hasColorChange;
};

const onFocusIn = (event: FocusEvent): void => {
  const el = event.target;
  if (!(el instanceof HTMLElement)) return;
  if (!el.hasAttribute(TRACKED_ATTR)) return;
  trackedElements.add(el);
  el.removeAttribute(TRACKED_ATTR);
  const missing = !hasFocusStyle(el);
  el.setAttribute(TRACKED_ATTR, 'true');

  if (missing) {
    el.setAttribute(VIOLATION_ATTR, 'true');
  } else {
    el.removeAttribute(VIOLATION_ATTR);
  }
};

const onFocusOut = (event: FocusEvent): void => {
  const el = event.target;
  if (!(el instanceof HTMLElement)) return;

  el.removeAttribute(VIOLATION_ATTR);
};

export const enableFocusIndicators = (): void => {
  if (isActive) {
    console.debug('[Focus Indicators] Already active');
    return;
  }

  if (!document.head || !document.body) {
    console.error('[Focus Indicators] DOM not ready');
    return;
  }

  isActive = true;

  // 1. Mark all focusable elements
  const elements = document.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
  elements.forEach((el) => {
    el.setAttribute(TRACKED_ATTR, 'true');
    trackedElements.add(el);
  });

  // 2. Inject stylesheet
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = FOCUS_STYLE_CSS;
  document.head.appendChild(style);

  // 3. Attach listeners
  focusinHandler = onFocusIn;
  focusoutHandler = onFocusOut;
  document.addEventListener('focusin', focusinHandler as EventListener);
  document.addEventListener('focusout', focusoutHandler as EventListener);

  console.info(`[Focus Indicators] Enabled — tracking ${elements.length} focusable elements`);
};

export const disableFocusIndicators = (): void => {
  if (!isActive) {
    console.debug('[Focus Indicators] Already inactive');
    return;
  }

  isActive = false;

  // 1. Remove event listeners
  if (focusinHandler) {
    document.removeEventListener('focusin', focusinHandler as EventListener);
    focusinHandler = null;
  }
  if (focusoutHandler) {
    document.removeEventListener('focusout', focusoutHandler as EventListener);
    focusoutHandler = null;
  }

  // 2. Remove data attributes from all tracked elements
  trackedElements.forEach((el) => {
    el.removeAttribute(TRACKED_ATTR);
    el.removeAttribute(VIOLATION_ATTR);
  });
  trackedElements.clear();

  document.querySelectorAll(`[${TRACKED_ATTR}]`).forEach((el) => {
    el.removeAttribute(TRACKED_ATTR);
    el.removeAttribute(VIOLATION_ATTR);
  });
  document.querySelectorAll(`[${VIOLATION_ATTR}]`).forEach((el) => {
    el.removeAttribute(VIOLATION_ATTR);
  });

  // 3. Remove injected style
  document.getElementById(STYLE_ID)?.remove();

  console.debug('[Focus Indicators] Disabled — page restored');
};

export const isFocusIndicatorsActive = (): boolean => isActive;
