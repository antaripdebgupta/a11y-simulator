import { getRole, getAccessibleName, NO_NAME } from './aria-utils';
import { MessageType } from '../shared/messages';

const KEYBOARD_STYLE_ID = 'a11y-inspector-keyboard-style';
const SKIP_LINK_ID = 'a11y-inspector-skip-link';
const TAB_OVERLAY_ID = 'a11y-inspector-tab-overlay';
const TAB_PRESSED_ATTR = 'data-a11y-tab-pressed';
const TAB_PRESSED_DURATION_MS = 200;

const GUIDE_PANEL_ID = 'a11y-guide-panel';
const GUIDE_STYLE_ID = 'a11y-guide-style';
const GUIDE_HEADER_ID = 'a11y-guide-header';
const GUIDE_TITLE_ID = 'a11y-guide-title';
const GUIDE_TOGGLE_ID = 'a11y-guide-toggle-btn';
const GUIDE_SUBTITLE_ID = 'a11y-guide-role-subtitle';
const GUIDE_ROLE_BAND_ID = 'a11y-guide-role-band';
const GUIDE_ROLE_LABEL_ID = 'a11y-guide-role-label';
const GUIDE_NAME_LABEL_ID = 'a11y-guide-name-label';
const GUIDE_KEYS_ID = 'a11y-guide-keys';
const GUIDE_CHECKLIST_SECTION_ID = 'a11y-guide-checklist-section';
const GUIDE_VERIFY_LABEL_ID = 'a11y-guide-verify-label';
const GUIDE_CHECKLIST_ID = 'a11y-guide-checklist';
const GUIDE_RESET_ID = 'a11y-guide-reset-link';

const EXISTING_SKIP_LINK_SELECTORS = [
  'a[href="#main"]',
  'a[href="#content"]',
  '[id="skip-to-content"]',
] as const;

const BLOCKED_MOUSE_EVENTS = [
  'click',
  'mousedown',
  'mouseup',
  'mouseover',
  'mouseenter',
  'contextmenu',
] as const;

type BlockedMouseEventType = (typeof BLOCKED_MOUSE_EVENTS)[number];

// Keyboard pattern data
interface KeyPattern {
  key: string;
  description: string;
}

interface RoleGuide {
  keys: KeyPattern[];
  verify: string[];
}

const ROLE_GUIDES: Readonly<Record<string, RoleGuide>> = {
  textbox: {
    keys: [
      { key: 'Tab', description: 'Move to next field' },
      { key: 'Shift+Tab', description: 'Move to previous field' },
      { key: 'Enter', description: 'Submit form (from text input)' },
    ],
    verify: [
      'Focus indicator is clearly visible',
      'Field label is announced by screen reader',
      'Error message is linked via aria-describedby',
      'Required state is announced',
    ],
  },

  searchbox: {
    keys: [
      { key: 'Tab', description: 'Move to next field' },
      { key: 'Shift+Tab', description: 'Move to previous field' },
      { key: 'Enter', description: 'Submit search' },
    ],
    verify: [
      'Focus indicator is clearly visible',
      'Search label is announced',
      'Results update is announced via live region',
    ],
  },

  button: {
    keys: [
      { key: 'Enter', description: 'Activate button' },
      { key: 'Space', description: 'Activate button' },
      { key: 'Tab', description: 'Move to next focusable element' },
    ],
    verify: [
      'Focus indicator is clearly visible',
      'Accessible name is announced',
      'Action occurs on activation',
      'Disabled state is communicated',
    ],
  },

  link: {
    keys: [
      { key: 'Enter', description: 'Follow link / activate' },
      { key: 'Tab', description: 'Move to next focusable element' },
    ],
    verify: [
      'Focus indicator is clearly visible',
      'Link destination is clear from accessible name',
      'New tab is announced if applicable',
      'Link is distinguishable from surrounding text',
    ],
  },

  checkbox: {
    keys: [
      { key: 'Space', description: 'Toggle checked state' },
      { key: 'Tab', description: 'Move to next focusable element' },
    ],
    verify: [
      'Checked/unchecked state is announced',
      'Label is associated with the checkbox',
      'Group is labelled (fieldset + legend)',
    ],
  },

  radio: {
    keys: [
      { key: '↑ ↓', description: 'Select option in group' },
      { key: 'Space', description: 'Select focused option' },
      { key: 'Tab', description: 'Move to next group' },
    ],
    verify: [
      'Group label is announced (fieldset + legend)',
      'Selected state is announced on change',
      'Only one radio in group is focusable at a time',
    ],
  },

  listbox: {
    keys: [
      { key: '↑ ↓', description: 'Navigate options' },
      { key: 'Enter', description: 'Select option' },
      { key: 'Escape', description: 'Close without selecting' },
      { key: 'Home', description: 'Jump to first option' },
      { key: 'End', description: 'Jump to last option' },
    ],
    verify: [
      'Selected option is announced',
      'List label is present (aria-label or aria-labelledby)',
      'Option count is announced',
    ],
  },

  combobox: {
    keys: [
      { key: 'Type', description: 'Filter options' },
      { key: '↓', description: 'Open list and navigate' },
      { key: 'Enter', description: 'Select highlighted option' },
      { key: 'Escape', description: 'Close and restore input' },
    ],
    verify: [
      'Expanded state is announced (aria-expanded)',
      'Options are announced as you navigate',
      'Input label is present',
    ],
  },

  dialog: {
    keys: [
      { key: 'Tab', description: 'Cycle focus within dialog only' },
      { key: 'Shift+Tab', description: 'Cycle backwards within dialog' },
      { key: 'Escape', description: 'Close dialog' },
    ],
    verify: [
      'Focus is trapped inside dialog while open',
      'Focus returns to trigger element on close',
      'Dialog title is announced on open (aria-labelledby)',
      'Close button is keyboard accessible',
    ],
  },

  alertdialog: {
    keys: [
      { key: 'Tab', description: 'Cycle focus within alert dialog' },
      { key: 'Shift+Tab', description: 'Cycle backwards within alert dialog' },
      { key: 'Escape', description: 'Dismiss if dismissible' },
    ],
    verify: [
      'Alert is announced immediately on open',
      'Focus moves into the dialog on open',
      'Action buttons are keyboard accessible',
    ],
  },

  tab: {
    keys: [
      { key: '← →', description: 'Switch between tabs' },
      { key: 'Home', description: 'Jump to first tab' },
      { key: 'End', description: 'Jump to last tab' },
      { key: 'Enter / Space', description: 'Activate tab' },
    ],
    verify: [
      'Selected tab state is announced (aria-selected)',
      'Panel content updates when tab changes',
      'Focus is managed correctly after activation',
    ],
  },

  menuitem: {
    keys: [
      { key: '↑ ↓', description: 'Navigate menu items' },
      { key: 'Enter', description: 'Activate item' },
      { key: 'Escape', description: 'Close menu' },
      { key: '→', description: 'Open submenu' },
    ],
    verify: [
      'Item label and role are announced',
      'Submenu expanded state is announced (aria-expanded)',
      'Menu closes and focus returns on Escape',
    ],
  },

  slider: {
    keys: [
      { key: '← →', description: 'Decrease / increase by step' },
      { key: 'Home', description: 'Jump to minimum value' },
      { key: 'End', description: 'Jump to maximum value' },
    ],
    verify: [
      'Current value is announced on change',
      'Min and max values are announced',
      'Slider label is present',
    ],
  },

  switch: {
    keys: [
      { key: 'Space', description: 'Toggle on / off' },
      { key: 'Tab', description: 'Move to next focusable element' },
    ],
    verify: [
      'On/off state is announced (aria-checked)',
      'Label clearly describes what is being switched',
    ],
  },

  treeitem: {
    keys: [
      { key: '↑ ↓', description: 'Navigate tree items' },
      { key: '→', description: 'Expand / move into children' },
      { key: '←', description: 'Collapse / move to parent' },
    ],
    verify: ['Expanded/collapsed state is announced', 'Level and position in tree is announced'],
  },

  heading: {
    keys: [
      { key: '(not interactive)', description: 'Headings are not natively focusable' },
      { key: 'H', description: 'Screen reader shortcut to jump to heading' },
    ],
    verify: [
      'Heading level is correct (h1–h6)',
      'Heading hierarchy is logical',
      'Text is descriptive and meaningful',
    ],
  },

  img: {
    keys: [{ key: '(no interaction)', description: 'Images have no keyboard interaction' }],
    verify: [
      'alt text is present and meaningful',
      'alt text is not redundant with surrounding text',
      'Decorative images have empty alt=""',
    ],
  },

  navigation: {
    keys: [{ key: '(landmark)', description: 'Screen reader shortcut keys navigate landmarks' }],
    verify: [
      'Landmark is labelled if multiple nav elements exist (aria-label)',
      'Skip link points to main content',
    ],
  },

  main: {
    keys: [{ key: '(landmark)', description: 'Screen reader shortcut keys navigate landmarks' }],
    verify: ['Only one main landmark per page', 'Content is correctly placed inside main'],
  },

  banner: {
    keys: [{ key: '(landmark)', description: 'Screen reader shortcut keys navigate landmarks' }],
    verify: ['Site-level header identified as banner', 'Only one banner landmark per page'],
  },

  contentinfo: {
    keys: [{ key: '(landmark)', description: 'Screen reader shortcut keys navigate landmarks' }],
    verify: ['Footer identified as contentinfo', 'Only one contentinfo per page'],
  },

  complementary: {
    keys: [{ key: '(landmark)', description: 'Screen reader shortcut keys navigate landmarks' }],
    verify: [
      'Aside is labelled if multiple exist (aria-label)',
      'Content is complementary to main content',
    ],
  },

  form: {
    keys: [
      { key: 'Tab', description: 'Navigate between fields' },
      { key: 'Enter', description: 'Submit (from text input)' },
    ],
    verify: [
      'All fields have associated labels',
      'Error messages are associated via aria-describedby',
      'Required fields are marked (aria-required)',
      'Form has an accessible name (aria-label)',
    ],
  },

  default: {
    keys: [{ key: 'Tab', description: 'Move to next focusable element' }],
    verify: ['Focus indicator is clearly visible', 'Purpose of element is clear from context'],
  },
} as const;

const KEYBOARD_MODE_CSS = `
  /* Force visible focus ring on all elements (WCAG 2.4.7).
   * Uses :focus (not :focus-visible) because keyboard-only mode blocks all
   * mouse input, so every focus event is effectively keyboard-triggered.
   * :focus also wins over page CSS that uses :focus-visible to hide outlines. */
  *:focus {
    outline: 3px solid #1D4ED8 !important;
    outline-offset: 3px !important;
    box-shadow: 0 0 0 5px rgba(29, 78, 216, 0.25) !important;
  }

  /* Red ring flags elements that hide their outline — WCAG 2.4.7 failure */
  [style*="outline: none"]:focus,
  [style*="outline:none"]:focus {
    outline: 3px solid #DC2626 !important;
    outline-offset: 3px !important;
    box-shadow: 0 0 0 5px rgba(220, 38, 38, 0.25) !important;
  }

  /* Smooth transition on the focus ring when Tab is pressed */
  [data-a11y-tab-pressed] *:focus {
    transition: outline 0.1s ease !important;
  }

  /* Keyboard guide panel must never show a focus ring */
  #a11y-guide-panel *:focus {
    outline: none !important;
    box-shadow: none !important;
  }
`.trim();

const GUIDE_PANEL_CSS = `
  #a11y-guide-panel {
    position: fixed;
    bottom: 16px;
    right: 16px;
    width: 240px;
    z-index: 2147483646;
    background: rgba(255, 255, 255, 0.97);
    border: 1px solid #D1D5DB;
    border-radius: 10px;
    box-shadow:
      0 4px 6px -1px rgba(0, 0, 0, 0.10),
      0 10px 15px -3px rgba(0, 0, 0, 0.08),
      0 0 0 1px rgba(0, 0, 0, 0.04);
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto,
      'Helvetica Neue', Arial, sans-serif;
    font-size: 11px;
    line-height: 1.4;
    color: #111827;
    overflow: hidden;
    transition: height 0.18s ease;
    pointer-events: all;
    user-select: none;
  }

  #a11y-guide-panel.a11y-guide-collapsed {
    align-items: center;
    height: 32px;
  }

  #a11y-guide-header {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 8px;
    background: #1D4ED8;
    color: #fff;
    min-height: 32px;
    flex-wrap: wrap;
    cursor: default;
  }

  #a11y-guide-title {
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.01em;
    flex: 1;
    white-space: nowrap;
  }

  #a11y-guide-toggle-btn {
    all: unset;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.18);
    color: #fff;
    font-size: 13px;
    line-height: 1;
    cursor: pointer;
    flex-shrink: 0;
    transition: background 0.15s ease;
  }

  #a11y-guide-toggle-btn:hover {
    background: rgba(255, 255, 255, 0.32);
  }

  #a11y-guide-role-subtitle {
    width: 100%;
    font-size: 10px;
    font-weight: 400;
    opacity: 0.75;
    padding-bottom: 4px;
    letter-spacing: 0.02em;
  }

  #a11y-guide-role-band {
    background: #EFF6FF;
    padding: 5px 10px;
    border-bottom: 1px solid #DBEAFE;
  }

  #a11y-guide-role-label {
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: #1a47c5;
  }

  #a11y-guide-name-label {
    font-size: 12px;
    font-weight: 400;
    color: #374151;
    margin-top: 1px;
    word-break: break-word;
    max-height: 36px;
    overflow: hidden;
  }

  #a11y-guide-name-label.a11y-guide-no-name {
    color: #B45309;
    font-style: italic;
  }

  #a11y-guide-keys {
    padding: 6px 10px 4px;
  }

  .a11y-guide-key-row {
    display: flex;
    align-items: baseline;
    gap: 6px;
    margin-bottom: 3px;
  }

  .a11y-guide-key-chip {
    display: inline-block;
    font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace;
    font-size: 12px;
    font-weight: 700;
    color: #374151;
    background: #F3F4F6;
    border: 1px solid #D1D5DB;
    border-radius: 3px;
    padding: 1px 4px;
    white-space: nowrap;
    flex-shrink: 0;
    box-shadow: 0 1px 0 #9CA3AF;
  }

  .a11y-guide-key-desc {
    font-size: 10px;
    color: #6B7280;
    flex: 1;
  }

  #a11y-guide-checklist-section {
    border-top: 1px solid #E5E7EB;
    padding: 5px 10px 8px;
  }

  #a11y-guide-verify-label {
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: #474b52;
    margin-bottom: 4px;
  }

  #a11y-guide-checklist {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .a11y-guide-checklist-item {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    margin-bottom: 3px;
    cursor: pointer;
  }

  .a11y-guide-cb-box {
    width: 12px;
    height: 12px;
    border-radius: 2px;
    border: 1px solid #9CA3AF;
    background: #fff;
    flex-shrink: 0;
    margin-top: 1px;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: background 0.12s ease, border-color 0.12s ease;
    cursor: pointer;
  }

  .a11y-guide-cb-box.a11y-guide-checked {
    background: #059669;
    border-color: #059669;
  }

  .a11y-guide-cb-box.a11y-guide-checked::after {
    content: '';
    display: block;
    width: 6px;
    height: 4px;
    border-left: 1.5px solid #fff;
    border-bottom: 1.5px solid #fff;
    transform: rotate(-45deg) translateY(-1px);
  }

  .a11y-guide-cb-text {
    font-size: 10px;
    color: #374151;
    flex: 1;
    line-height: 1.3;
  }

  .a11y-guide-cb-text.a11y-guide-checked-text {
    color: #545964;
    text-decoration: line-through;
  }

  .a11y-guide-warn-item {
    font-size: 10px;
    color: #B45309;
    display: flex;
    align-items: flex-start;
    gap: 4px;
    margin-bottom: 3px;
    padding: 2px 4px;
    background: #FFFBEB;
    border-radius: 3px;
    border-left: 2px solid #F59E0B;
  }

  #a11y-guide-reset-link {
    display: inline-block;
    margin-top: 4px;
    font-size: 10px;
    color: #525661;
    cursor: pointer;
    text-decoration: underline;
    text-decoration-color: transparent;
    transition: color 0.1s ease, text-decoration-color 0.1s ease;
    border: none;
    background: none;
    padding: 0;
  }

  #a11y-guide-reset-link:hover {
    color: #1D4ED8;
    text-decoration-color: #1D4ED8;
  }
`.trim();

let isActive = false;
let originalCursor = '';
let tabPressedTimeout: ReturnType<typeof setTimeout> | undefined;

const mouseHandlerMap = new Map<BlockedMouseEventType, EventListener>();

let activeKeydownHandler: EventListener | null = null;
let activeKeyupHandler: EventListener | null = null;

// Guide panel state
let guidePanel: HTMLElement | null = null;
let guideFocusinHandler: EventListener | null = null;
let lastGuideRole = '';
const checklistState = new Map<string, boolean[]>();
let guideCollapsed = false;

const createMouseBlocker = (eventType: BlockedMouseEventType): EventListener => {
  return (event: Event): void => {
    if (eventType === 'click' && event instanceof MouseEvent && event.detail === 0) return;
    const target = event.target;
    if (target instanceof Node) {
      // Fast containment check against guidePanel ref and tab-order overlay ID without CSS selector parsing
      if (guidePanel && guidePanel.contains(target)) {
        return;
      }
      const tabOverlay = document.getElementById(TAB_OVERLAY_ID);
      if (tabOverlay && tabOverlay.contains(target)) {
        return;
      }
    }
    event.preventDefault();
    event.stopPropagation();
  };
};

const checkFocusTrap = (): void => {
  const active = document.activeElement;
  if (!active) return;

  const dialog = active.closest('[role="dialog"]');
  if (!dialog) return;

  const closeSelector =
    '[data-dismiss], button, [aria-label*="close" i], [aria-label*="dismiss" i]';

  const hasCloseButton = dialog.querySelector(closeSelector) !== null;
  if (!hasCloseButton) {
    console.warn(
      '[A11y Simulator] Focus trap detected: dialog has no keyboard-accessible close button — WCAG 2.1.2 failure'
    );
  }
};

// Key-action helpers

const isCheckboxEl = (el: HTMLElement): boolean => {
  const tag = el.tagName.toLowerCase();
  const type = (el as HTMLInputElement).type?.toLowerCase();
  return (tag === 'input' && type === 'checkbox') || el.getAttribute('role') === 'checkbox';
};

const isLinkEl = (el: HTMLElement): boolean =>
  el.tagName.toLowerCase() === 'a' && !!(el as HTMLAnchorElement).href;

const COMPOSITE_ITEM_SELECTORS: Readonly<Record<string, string>> = {
  menu: '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]',
  listbox: '[role="option"]',
  radiogroup: '[role="radio"], input[type="radio"]',
};

const getCompositeItems = (el: HTMLElement): HTMLElement[] | null => {
  const composite = el.closest<HTMLElement>('[role="menu"], [role="listbox"], [role="radiogroup"]');
  if (!composite) return null;

  const role = composite.getAttribute('role') ?? '';
  const sel = COMPOSITE_ITEM_SELECTORS[role];
  if (!sel) return null;

  return Array.from(composite.querySelectorAll<HTMLElement>(sel)).filter(
    (item) => !item.hasAttribute('disabled') && item.getAttribute('aria-disabled') !== 'true'
  );
};

const NON_TEXT_INPUT_TYPES = [
  'button',
  'submit',
  'reset',
  'checkbox',
  'radio',
  'image',
  'file',
  'color',
  'range',
];

const usesNativeKeys = (el: HTMLElement | null): boolean => {
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName.toLowerCase();
  if (tag === 'textarea' || tag === 'select') return true;
  if (tag === 'input') {
    return !NON_TEXT_INPUT_TYPES.includes((el as HTMLInputElement).type);
  }
  return false;
};

const handleEnter = (keyEvent: KeyboardEvent, active: HTMLElement | null): void => {
  if (!active || usesNativeKeys(active)) return;
  if (isLinkEl(active)) return; // let native link activation pass through
  keyEvent.preventDefault();
  active.click(); // fires detail === 0 → passes through the mouse blocker
};

const handleSpace = (keyEvent: KeyboardEvent, active: HTMLElement | null): void => {
  if (!active || usesNativeKeys(active)) return;
  keyEvent.preventDefault(); // always stop scroll

  if (isCheckboxEl(active)) {
    if (active.getAttribute('role') === 'checkbox') {
      const checked = active.getAttribute('aria-checked') === 'true';
      active.setAttribute('aria-checked', checked ? 'false' : 'true');
    }
    active.click();
    return;
  }

  active.click();
};

const handleArrow = (keyEvent: KeyboardEvent, active: HTMLElement | null): void => {
  if (!active) return;
  if (active.tagName.toLowerCase() === 'select') return; // native behaviour is correct

  const items = getCompositeItems(active);
  if (!items || items.length === 0) return;

  keyEvent.preventDefault(); // stop page from scrolling

  const current = items.indexOf(active);
  const key = keyEvent.key;
  let next: number;

  if (key === 'ArrowDown' || key === 'ArrowRight') {
    next = current < items.length - 1 ? current + 1 : 0;
  } else {
    // ArrowUp / ArrowLeft
    next = current > 0 ? current - 1 : items.length - 1;
  }

  items[next]?.focus();
};

const handleEscape = (active: HTMLElement | null): void => {
  if (!active) return;

  const expandedAncestor = active.closest<HTMLElement>('[aria-expanded="true"]');
  if (expandedAncestor) {
    expandedAncestor.setAttribute('aria-expanded', 'false');
    expandedAncestor.focus();
    return;
  }

  if (active.getAttribute('aria-expanded') === 'true') {
    active.setAttribute('aria-expanded', 'false');
    return;
  }

  checkFocusTrap();
};

const handleHomeEnd = (keyEvent: KeyboardEvent, active: HTMLElement | null): void => {
  if (!active) return;

  const composite = active.closest<HTMLElement>('[role="menu"], [role="listbox"]');
  if (!composite) return;

  const role = composite.getAttribute('role') ?? '';
  const sel = COMPOSITE_ITEM_SELECTORS[role];
  if (!sel) return;

  const items = Array.from(composite.querySelectorAll<HTMLElement>(sel)).filter(
    (item) => !item.hasAttribute('disabled') && item.getAttribute('aria-disabled') !== 'true'
  );
  if (items.length === 0) return;

  keyEvent.preventDefault();
  if (keyEvent.key === 'Home') {
    items[0]?.focus();
  } else {
    items[items.length - 1]?.focus();
  }
};

const pageHasSkipLink = (): boolean =>
  EXISTING_SKIP_LINK_SELECTORS.some((sel) => document.querySelector(sel) !== null);

const injectSkipLink = (): void => {
  if (pageHasSkipLink()) {
    console.debug('[Keyboard Mode] Skip link already present, skipping injection');
    return;
  }

  const mainEl = document.querySelector<HTMLElement>('main, [role="main"]');
  if (mainEl && !mainEl.id) {
    mainEl.id = 'main';
  }

  const link = document.createElement('a');
  link.id = SKIP_LINK_ID;
  link.href = '#main';
  link.textContent = 'Skip to main content';
  link.setAttribute('data-a11y-simulator', 'true');

  document.body.insertBefore(link, document.body.firstChild);
  console.debug('[Keyboard Mode] Skip link injected');
};

const onKeydown: EventListener = (event: Event): void => {
  const keyEvent = event as KeyboardEvent;
  const active = document.activeElement as HTMLElement | null;

  // Keyboard shortcuts for operating the Keyboard Guide Panel without a mouse:
  // Alt+G collapses/expands the guide panel; Alt+R resets the current role checklist.
  if (keyEvent.altKey && !keyEvent.ctrlKey && !keyEvent.metaKey) {
    const lower = keyEvent.key.toLowerCase();
    if (lower === 'g' && guidePanel) {
      keyEvent.preventDefault();
      guideCollapsed = !guideCollapsed;
      const toggleBtn = document.getElementById(GUIDE_TOGGLE_ID);
      if (guideCollapsed) {
        guidePanel.classList.add('a11y-guide-collapsed');
        if (toggleBtn) toggleBtn.textContent = '+';
      } else {
        guidePanel.classList.remove('a11y-guide-collapsed');
        if (toggleBtn) toggleBtn.textContent = '−';
      }
      return;
    }
    if (lower === 'r' && guidePanel) {
      keyEvent.preventDefault();
      const resetBtn = document.getElementById(GUIDE_RESET_ID);
      resetBtn?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      return;
    }
  }

  switch (keyEvent.key) {
    case 'Tab': {
      document.body.setAttribute(TAB_PRESSED_ATTR, 'true');
      if (tabPressedTimeout !== undefined) {
        clearTimeout(tabPressedTimeout);
      }
      tabPressedTimeout = setTimeout(() => {
        document.body.removeAttribute(TAB_PRESSED_ATTR);
        tabPressedTimeout = undefined;
      }, TAB_PRESSED_DURATION_MS);
      break;
    }
    case 'Enter':
      handleEnter(keyEvent, active);
      break;
    case ' ':
      handleSpace(keyEvent, active);
      break;
    case 'ArrowUp':
    case 'ArrowDown':
    case 'ArrowLeft':
    case 'ArrowRight':
      handleArrow(keyEvent, active);
      break;
    case 'Escape':
      handleEscape(active);
      break;
    case 'Home':
    case 'End':
      handleHomeEnd(keyEvent, active);
      break;
  }
};

export function checkFocusObscuredSticky(
  activeEl: Element | null = document.activeElement
): boolean {
  if (!activeEl || activeEl === document.body || activeEl === document.documentElement)
    return false;
  if (activeEl.closest('#a11y-inspector-tab-overlay, [data-a11y-simulator]')) return false;

  const activeRect = activeEl.getBoundingClientRect();
  if (activeRect.width === 0 || activeRect.height === 0) return false;
  const activeArea = activeRect.width * activeRect.height;

  // Targeted selector for elements likely to be fixed/sticky, avoiding querySelectorAll('*') + getComputedStyle loop on every element
  const candidateSelector =
    'header, nav, footer, aside, [style*="position"], [class*="sticky"], [class*="fixed"], [class*="header"], [class*="nav"], [class*="toolbar"], [class*="topbar"], [class*="banner"]';
  const candidates = document.querySelectorAll(candidateSelector);
  let isObscured = false;

  candidates.forEach((el) => {
    if (isObscured) return;
    if (el === activeEl || el.contains(activeEl) || activeEl.contains(el)) return;
    if (el.closest('#a11y-inspector-tab-overlay, [data-a11y-simulator]')) return;

    try {
      const style = window.getComputedStyle(el);
      if (style.position === 'fixed' || style.position === 'sticky') {
        const stickyRect = el.getBoundingClientRect();
        if (stickyRect.width === 0 || stickyRect.height === 0) return;

        const overlapWidth = Math.max(
          0,
          Math.min(activeRect.right, stickyRect.right) - Math.max(activeRect.left, stickyRect.left)
        );
        const overlapHeight = Math.max(
          0,
          Math.min(activeRect.bottom, stickyRect.bottom) - Math.max(activeRect.top, stickyRect.top)
        );
        const overlapArea = overlapWidth * overlapHeight;

        if (overlapArea / activeArea > 0.5) {
          isObscured = true;
        }
      }
    } catch {
      /* skip */
    }
  });

  return isObscured;
}

const onKeyup: EventListener = (event: Event): void => {
  const keyEvent = event as KeyboardEvent;
  if (keyEvent.key === 'Tab') {
    setTimeout(() => {
      const activeEl = document.activeElement;
      if (activeEl && checkFocusObscuredSticky(activeEl)) {
        console.warn(
          '[A11y Simulator] Focus obscured by sticky/fixed element — WCAG 2.4.11 failure on',
          activeEl
        );
        try {
          chrome.runtime
            .sendMessage({
              type: MessageType.FOCUS_OBSCURED_STICKY_DETECTED,
              payload: {
                selector: activeEl.id ? `#${activeEl.id}` : activeEl.tagName.toLowerCase(),
              },
            })
            .catch(() => {});
        } catch {
          /* skip */
        }
      }
    }, 50);
  }
};

// Guide panel — checklist state management

function saveChecklistState(role: string): void {
  const list = document.getElementById(GUIDE_CHECKLIST_ID);
  if (!list) return;
  const boxes = list.querySelectorAll<HTMLElement>('.a11y-guide-cb-box');
  const states = Array.from(boxes).map((box) => box.classList.contains('a11y-guide-checked'));
  checklistState.set(role, states);
}

function loadChecklistState(role: string, count: number): boolean[] {
  const saved = checklistState.get(role);
  if (saved && saved.length === count) return saved;
  return new Array<boolean>(count).fill(false);
}

// Guide panel — DOM builder

function setChecked(box: HTMLElement, text: HTMLElement, checked: boolean): void {
  if (checked) {
    box.classList.add('a11y-guide-checked');
    text.classList.add('a11y-guide-checked-text');
  } else {
    box.classList.remove('a11y-guide-checked');
    text.classList.remove('a11y-guide-checked-text');
  }
}

function createChecklistItem(
  label: string,
  index: number,
  role: string,
  initialChecked: boolean
): HTMLLIElement {
  const li = document.createElement('li');
  li.className = 'a11y-guide-checklist-item';
  li.id = `a11y-guide-cb-item-${index}`;

  const box = document.createElement('span');
  box.className = 'a11y-guide-cb-box';
  box.setAttribute('aria-hidden', 'true');

  const text = document.createElement('span');
  text.className = 'a11y-guide-cb-text';
  text.textContent = label;

  setChecked(box, text, initialChecked);

  // Use mousedown + preventDefault to work even when keyboard mode blocks mouseup/click
  li.addEventListener('mousedown', (e: MouseEvent) => {
    e.preventDefault(); // prevent focus shift and bypass mouseup blocker
    const isChecked = box.classList.contains('a11y-guide-checked');
    setChecked(box, text, !isChecked);

    // Immediately persist so the state is saved even without a role change
    saveChecklistState(role);
  });

  li.appendChild(box);
  li.appendChild(text);
  return li;
}

function createWarningItem(message: string): HTMLDivElement {
  const div = document.createElement('div');
  div.className = 'a11y-guide-warn-item';
  div.textContent = message;
  return div;
}

function createGuidePanel(): HTMLElement {
  // Root panel
  const panel = document.createElement('div');
  panel.id = GUIDE_PANEL_ID;
  panel.setAttribute('tabindex', '-1');
  panel.setAttribute('aria-hidden', 'true');
  panel.setAttribute('role', 'presentation');
  panel.setAttribute('data-a11y-simulator', 'true');
  panel.setAttribute('data-a11y-overlay', 'true');

  // Header
  const header = document.createElement('div');
  header.id = GUIDE_HEADER_ID;

  const title = document.createElement('span');
  title.id = GUIDE_TITLE_ID;
  title.textContent = '⌨ Keyboard guide';

  const toggleBtn = document.createElement('button');
  toggleBtn.id = GUIDE_TOGGLE_ID;
  toggleBtn.setAttribute('tabindex', '-1');
  toggleBtn.setAttribute('aria-hidden', 'true');
  toggleBtn.textContent = '−';
  toggleBtn.title = 'Collapse / expand guide (Alt+G)';

  const subtitle = document.createElement('span');
  subtitle.id = GUIDE_SUBTITLE_ID;
  subtitle.textContent = 'Waiting for focus…';

  header.appendChild(title);
  header.appendChild(toggleBtn);
  header.appendChild(subtitle);

  // Toggle button logic
  toggleBtn.addEventListener('mousedown', (e: MouseEvent) => {
    e.preventDefault();
    guideCollapsed = !guideCollapsed;
    if (guideCollapsed) {
      panel.classList.add('a11y-guide-collapsed');
      toggleBtn.textContent = '+';
    } else {
      panel.classList.remove('a11y-guide-collapsed');
      toggleBtn.textContent = '−';
    }
  });

  // Role band
  const roleBand = document.createElement('div');
  roleBand.id = GUIDE_ROLE_BAND_ID;

  const roleLabel = document.createElement('div');
  roleLabel.id = GUIDE_ROLE_LABEL_ID;
  roleLabel.textContent = '—';

  const nameLabel = document.createElement('div');
  nameLabel.id = GUIDE_NAME_LABEL_ID;
  nameLabel.textContent = '';

  roleBand.appendChild(roleLabel);
  roleBand.appendChild(nameLabel);

  // Key patterns section
  const keysSection = document.createElement('div');
  keysSection.id = GUIDE_KEYS_ID;

  // Checklist section
  const checklistSection = document.createElement('div');
  checklistSection.id = GUIDE_CHECKLIST_SECTION_ID;

  const verifyLabel = document.createElement('div');
  verifyLabel.id = GUIDE_VERIFY_LABEL_ID;
  verifyLabel.textContent = 'Verify';

  const checklist = document.createElement('ul');
  checklist.id = GUIDE_CHECKLIST_ID;

  const resetLink = document.createElement('button');
  resetLink.id = GUIDE_RESET_ID;
  resetLink.setAttribute('tabindex', '-1');
  resetLink.setAttribute('aria-hidden', 'true');
  resetLink.textContent = 'Reset checklist';

  resetLink.addEventListener('mousedown', (e: MouseEvent) => {
    e.preventDefault();
    const list = document.getElementById(GUIDE_CHECKLIST_ID);
    if (!list) return;
    list.querySelectorAll<HTMLElement>('.a11y-guide-cb-box').forEach((box) => {
      const li = box.closest('li');
      const text = li?.querySelector<HTMLElement>('.a11y-guide-cb-text');
      if (text) setChecked(box, text, false);
    });
    checklistState.delete(lastGuideRole);
  });

  checklistSection.appendChild(verifyLabel);
  checklistSection.appendChild(checklist);
  checklistSection.appendChild(resetLink);

  // Assemble
  panel.appendChild(header);
  panel.appendChild(roleBand);
  panel.appendChild(keysSection);
  panel.appendChild(checklistSection);

  return panel;
}

// Guide panel — content updater

function updateGuidePanelContent(element: Element): void {
  if (!guidePanel) return;

  const role = getRole(element);
  const name = getAccessibleName(element);
  const guide: RoleGuide = ROLE_GUIDES[role] ?? (ROLE_GUIDES['default'] as RoleGuide);

  // Role band
  const roleLabel = document.getElementById(GUIDE_ROLE_LABEL_ID);
  const nameLabel = document.getElementById(GUIDE_NAME_LABEL_ID);
  const subtitle = document.getElementById(GUIDE_SUBTITLE_ID);

  if (roleLabel) roleLabel.textContent = role.toUpperCase();
  if (subtitle) subtitle.textContent = role;

  if (nameLabel) {
    const isNoName = name === NO_NAME;
    nameLabel.textContent = isNoName ? '⚠ No accessible name' : name;
    nameLabel.className = isNoName ? 'a11y-guide-no-name' : '';
  }

  // Save checklist state for previous role before switching
  const roleChanged = role !== lastGuideRole;
  if (roleChanged && lastGuideRole) {
    saveChecklistState(lastGuideRole);
  }
  lastGuideRole = role;

  // Key patterns
  const keysSection = document.getElementById(GUIDE_KEYS_ID);
  if (keysSection) {
    keysSection.innerHTML = '';
    for (const { key, description } of guide.keys) {
      const row = document.createElement('div');
      row.className = 'a11y-guide-key-row';

      const chip = document.createElement('span');
      chip.className = 'a11y-guide-key-chip';
      chip.textContent = key;

      const desc = document.createElement('span');
      desc.className = 'a11y-guide-key-desc';
      desc.textContent = description;

      row.appendChild(chip);
      row.appendChild(desc);
      keysSection.appendChild(row);
    }
  }

  // Checklist
  const checklist = document.getElementById(GUIDE_CHECKLIST_ID);
  if (checklist) {
    checklist.innerHTML = '';

    // Restore or initialise state for this role
    const verifyItems = guide.verify;
    const states = loadChecklistState(role, verifyItems.length);

    verifyItems.forEach((item, i) => {
      const li = createChecklistItem(item, i, role, states[i] ?? false);
      checklist.appendChild(li);
    });

    // Extra warning
    const checklistSection = document.getElementById(GUIDE_CHECKLIST_SECTION_ID);
    if (checklistSection) {
      // Remove any existing warning divs (not checklist li or reset button)
      checklistSection.querySelectorAll('.a11y-guide-warn-item').forEach((w) => w.remove());

      const el = element as HTMLElement;

      if (name === NO_NAME) {
        checklistSection.insertBefore(
          createWarningItem('⚠ This element has no accessible name'),
          checklist
        );
      }

      const ti = el.getAttribute('tabindex');
      if (ti !== null && parseInt(ti, 10) > 0) {
        checklistSection.insertBefore(
          createWarningItem('⚠ tabindex > 0 disrupts natural focus order'),
          checklist
        );
      }
    }
  }
}

// Guide panel — focus handler

const onGuideFocusin: EventListener = (event: Event): void => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (target === document.body || target === document.documentElement) return;
  if (guidePanel && (target === guidePanel || guidePanel.contains(target))) return;

  try {
    updateGuidePanelContent(target);
  } catch (err) {
    console.debug('[Keyboard Guide] Error updating panel:', err);
  }
};

// Guide panel — lifecycle

function attachGuidePanel(): void {
  if (!document.body) return;

  // Inject guide CSS
  if (!document.getElementById(GUIDE_STYLE_ID)) {
    const styleEl = document.createElement('style');
    styleEl.id = GUIDE_STYLE_ID;
    styleEl.textContent = GUIDE_PANEL_CSS;
    document.head.appendChild(styleEl);
  }

  // Create and attach panel
  guidePanel = createGuidePanel();
  if (guideCollapsed) {
    guidePanel.classList.add('a11y-guide-collapsed');
  }
  document.body.appendChild(guidePanel);

  // Attach focusin listener with capture to beat page handlers
  guideFocusinHandler = onGuideFocusin;
  document.addEventListener('focusin', guideFocusinHandler, { capture: true });

  // Initial state: show currently focused element if any
  const active = document.activeElement;
  if (active && active !== document.body && active !== document.documentElement) {
    updateGuidePanelContent(active);
  }

  console.debug('[Keyboard Guide] Panel attached');
}

function detachGuidePanel(): void {
  if (guideFocusinHandler) {
    document.removeEventListener('focusin', guideFocusinHandler, { capture: true });
    guideFocusinHandler = null;
  }

  guidePanel?.remove();
  guidePanel = null;

  document.getElementById(GUIDE_STYLE_ID)?.remove();

  checklistState.clear();
  lastGuideRole = '';
  guideCollapsed = false;

  console.debug('[Keyboard Guide] Panel detached');
}

// Public API
export const isKeyboardOnlyActive = (): boolean => isActive;

export const enableKeyboardOnly = (): void => {
  if (isActive) {
    console.debug('[Keyboard Mode] Already active');
    return;
  }

  if (!document.body || !document.head) {
    console.error('[Keyboard Mode] DOM not ready');
    return;
  }

  isActive = true;
  originalCursor = document.body.style.cursor;
  document.body.style.cursor = 'not-allowed';

  const style = document.createElement('style');
  style.id = KEYBOARD_STYLE_ID;
  style.setAttribute('data-a11y-simulator', 'true');
  style.textContent = KEYBOARD_MODE_CSS;
  document.body.appendChild(style);

  for (const eventType of BLOCKED_MOUSE_EVENTS) {
    const handler = createMouseBlocker(eventType);
    mouseHandlerMap.set(eventType, handler);
    document.addEventListener(eventType, handler, { capture: true });
  }

  activeKeydownHandler = onKeydown;
  document.addEventListener('keydown', onKeydown, { capture: true });

  activeKeyupHandler = onKeyup;
  document.addEventListener('keyup', onKeyup, { capture: true });

  injectSkipLink();
  attachGuidePanel();

  console.debug('[Keyboard Mode] Enabled');
};

export const disableKeyboardOnly = (): void => {
  isActive = false;

  for (const [eventType, handler] of mouseHandlerMap) {
    document.removeEventListener(eventType, handler, { capture: true });
  }
  mouseHandlerMap.clear();

  if (activeKeydownHandler !== null) {
    document.removeEventListener('keydown', activeKeydownHandler, { capture: true });
    activeKeydownHandler = null;
  }

  if (activeKeyupHandler !== null) {
    document.removeEventListener('keyup', activeKeyupHandler, { capture: true });
    activeKeyupHandler = null;
  }

  if (tabPressedTimeout !== undefined) {
    clearTimeout(tabPressedTimeout);
    tabPressedTimeout = undefined;
  }

  document.body?.removeAttribute(TAB_PRESSED_ATTR);
  document.getElementById(KEYBOARD_STYLE_ID)?.remove();
  document.getElementById(SKIP_LINK_ID)?.remove();

  if (document.body) {
    document.body.style.cursor = originalCursor;
  }

  detachGuidePanel();

  console.debug('[Keyboard Mode] Disabled');
};
