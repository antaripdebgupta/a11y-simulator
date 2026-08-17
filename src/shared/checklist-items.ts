export type ChecklistCategory =
  | 'focus'
  | 'forms'
  | 'motion'
  | 'cognitive'
  | 'media'
  | 'structure'
  | 'touch';

export interface ChecklistItem {
  id: string;
  category: ChecklistCategory;
  wcag?: string;
  level?: 'A' | 'AA' | 'AAA';
  label: string;
  description: string;
  axeCanCatch: false;
}

export const CHECKLIST_ITEMS: readonly ChecklistItem[] = [
  // FOCUS (7 items)
  {
    id: 'focus-visible-on-tab',
    category: 'focus',
    wcag: '2.4.7',
    level: 'AA',
    label: 'Visible focus indicator on every element',
    description:
      'Tab through the page. The extension auto-detects global outline:none CSS — verify custom focus styles are also visible on all interactive elements.',
    axeCanCatch: false,
  },
  {
    id: 'focus-trap-modal',
    category: 'focus',
    wcag: '2.1.2',
    level: 'A',
    label: 'Focus trapped inside open modals/dialogs',
    description:
      'Open any dialog — Tab and Shift+Tab must cycle only within it, not reach background content.',
    axeCanCatch: false,
  },
  {
    id: 'focus-restored-on-close',
    category: 'focus',
    wcag: '2.4.3',
    level: 'A',
    label: 'Focus returns to trigger after dialog closes',
    description: 'Close a modal or popover — focus must return to the element that opened it.',
    axeCanCatch: false,
  },
  {
    id: 'focus-order-logical',
    category: 'focus',
    wcag: '2.4.3',
    level: 'A',
    label: 'Tab order follows logical reading sequence',
    description:
      'Tab through the page — focus must move left-to-right, top-to-bottom without jumping unexpectedly.',
    axeCanCatch: false,
  },
  {
    id: 'focus-not-lost-on-update',
    category: 'focus',
    wcag: '2.4.3',
    level: 'A',
    label: 'Focus not lost after dynamic content updates',
    description:
      'Trigger an AJAX update or lazy-load — focus must not reset to the top of the page.',
    axeCanCatch: false,
  },
  {
    id: 'skip-to-main-link',
    category: 'focus',
    wcag: '2.4.1',
    level: 'A',
    label: 'Skip navigation link present and functional',
    description:
      'Press Tab on page load — first focusable element should be a "Skip to main content" link.',
    axeCanCatch: false,
  },
  {
    id: 'no-keyboard-trap-outside-modal',
    category: 'focus',
    wcag: '2.1.2',
    level: 'A',
    label: 'No keyboard trap outside of intentional dialogs',
    description:
      'Tab through all interactive elements — you must be able to leave every component with Tab or Escape.',
    axeCanCatch: false,
  },
  {
    id: 'link-descriptive-text',
    category: 'focus',
    wcag: '2.4.4',
    level: 'A',
    label: 'Links use descriptive text — no "click here" or "read more"',
    description:
      'Read every link on the page. Text like "click here", "read more", "learn more", or "here" fails WCAG 2.4.4. axe only catches empty links, not meaningless ones.',
    axeCanCatch: false,
  },

  // FORMS (6 items)
  {
    id: 'error-identifies-field',
    category: 'forms',
    wcag: '3.3.1',
    level: 'A',
    label: 'Error messages identify the specific field',
    description:
      'Submit a form with errors — each error message must name or be programmatically linked to the field.',
    axeCanCatch: false,
  },
  {
    id: 'error-suggests-correction',
    category: 'forms',
    wcag: '3.3.3',
    level: 'AA',
    label: 'Error messages suggest how to correct the input',
    description:
      'Trigger a validation error — the message must explain what valid input looks like, not just say "invalid".',
    axeCanCatch: false,
  },
  {
    id: 'required-fields-indicated',
    category: 'forms',
    wcag: '3.3.2',
    level: 'A',
    label: 'Required fields clearly indicated before submission',
    description:
      'Check all form fields — required fields must be labelled as required (not just with colour or asterisk alone).',
    axeCanCatch: false,
  },
  {
    id: 'label-persistent-on-focus',
    category: 'forms',
    wcag: '3.3.2',
    level: 'A',
    label: 'Labels visible when input has focus (no placeholder-only labels)',
    description:
      'Click into each input — if the label disappears on focus, it fails. Placeholder text is not a label.',
    axeCanCatch: false,
  },
  {
    id: 'autocomplete-attributes',
    category: 'forms',
    wcag: '1.3.5',
    level: 'AA',
    label: 'Personal data fields have correct autocomplete attributes',
    description:
      'Inspect name, email, address, phone fields — each must have the correct autocomplete attribute value.',
    axeCanCatch: false,
  },
  {
    id: 'timeout-warning',
    category: 'forms',
    wcag: '2.2.1',
    level: 'A',
    label: 'Session timeout warning gives at least 20 seconds to extend',
    description:
      'If the page has a session timeout, it must warn the user before expiry and allow them to extend.',
    axeCanCatch: false,
  },
  {
    id: 'form-control-contrast',
    category: 'forms',
    wcag: '1.4.11',
    level: 'AA',
    label: 'Form control boundaries meet 3:1 contrast ratio',
    description:
      'Inspect input borders, checkbox outlines, radio buttons, and focus rings — each must have at least 3:1 contrast against adjacent colours. axe-core does not check this automatically.',
    axeCanCatch: false,
  },
  {
    id: 'label-for-id-match',
    category: 'forms',
    wcag: '1.3.1',
    level: 'A',
    label: 'label for= attribute matches a real input id',
    description:
      'For every <label for="X">, verify an input with id="X" actually exists on the page. A mismatch silently breaks screen reader label association. axe only catches this when no other labelling method exists.',
    axeCanCatch: false,
  },

  // MOTION (4 items)
  {
    id: 'respects-reduced-motion',
    category: 'motion',
    wcag: '2.3.3',
    level: 'AAA',
    label: 'Animations respect prefers-reduced-motion',
    description:
      'Enable "Reduce motion" in OS settings — all non-essential animations must stop or reduce significantly.',
    axeCanCatch: false,
  },
  {
    id: 'no-flashing-content',
    category: 'motion',
    wcag: '2.3.1',
    level: 'A',
    label: 'No content flashes more than 3 times per second',
    description:
      'Watch all animated content — nothing may flash faster than 3Hz (triggers photosensitive seizures).',
    axeCanCatch: false,
  },
  {
    id: 'carousel-pauseable',
    category: 'motion',
    wcag: '2.2.2',
    level: 'A',
    label: 'Auto-playing carousels/sliders can be paused',
    description:
      'If the page has an auto-advancing carousel, there must be a visible pause/stop control.',
    axeCanCatch: false,
  },
  {
    id: 'parallax-not-disorienting',
    category: 'motion',
    label: 'Parallax scrolling does not cause disorientation',
    description:
      'Scroll the page — parallax effects must not cause content to shift in ways that lose context.',
    axeCanCatch: false,
  },

  // COGNITIVE (5 items)
  {
    id: 'instructions-before-form',
    category: 'cognitive',
    wcag: '3.3.2',
    level: 'A',
    label: 'Instructions appear before the fields they describe',
    description:
      'Check all forms — instructions, format hints, and constraints must appear before the relevant input, not after.',
    axeCanCatch: false,
  },
  {
    id: 'consistent-navigation',
    category: 'cognitive',
    wcag: '3.2.3',
    level: 'AA',
    label: 'Navigation is consistent across pages',
    description:
      'Check multiple pages — navigation menus must appear in the same relative position and order.',
    axeCanCatch: false,
  },
  {
    id: 'consistent-labelling',
    category: 'cognitive',
    wcag: '3.2.4',
    level: 'AA',
    label: 'Same function = same label across pages',
    description:
      'Find repeated components (search, login, cart) — they must have identical accessible names on every page.',
    axeCanCatch: false,
  },
  {
    id: 'error-recovery-possible',
    category: 'cognitive',
    wcag: '3.3.4',
    level: 'AA',
    label: 'Destructive actions are reversible or confirmed',
    description:
      'Test delete/submit actions — user must be able to confirm, undo, or review before data is lost.',
    axeCanCatch: false,
  },
  {
    id: 'reading-level-appropriate',
    category: 'cognitive',
    label: 'Content written at an appropriate reading level',
    description:
      'Read the main content — aim for plain language; legal/technical jargon must have a simpler summary.',
    axeCanCatch: false,
  },

  // MEDIA (4 items)
  {
    id: 'video-captions',
    category: 'media',
    wcag: '1.2.2',
    level: 'A',
    label: 'All videos have accurate closed captions',
    description:
      'Play any video — captions must be accurate, synchronised, and cover all dialogue and important sounds.',
    axeCanCatch: false,
  },
  {
    id: 'audio-transcript',
    category: 'media',
    wcag: '1.2.1',
    level: 'A',
    label: 'Audio-only content has a text transcript',
    description:
      'Check podcasts or audio clips — a full text transcript must be available nearby or linked.',
    axeCanCatch: false,
  },
  {
    id: 'video-no-autoplay-audio',
    category: 'media',
    wcag: '1.4.2',
    level: 'A',
    label: 'Auto-playing audio can be stopped within 3 interactions',
    description:
      'If audio plays on load, a stop/mute control must be among the first 3 focusable elements.',
    axeCanCatch: false,
  },
  {
    id: 'images-of-text-avoided',
    category: 'media',
    wcag: '1.4.5',
    level: 'AA',
    label: 'Text in images avoided except for logos',
    description:
      'Inspect image-heavy sections — text inside images cannot be resized or read by screen readers.',
    axeCanCatch: false,
  },

  // STRUCTURE (4 items)
  {
    id: 'landmark-regions-present',
    category: 'structure',
    wcag: '1.3.6',
    level: 'AAA',
    label: 'Page uses landmark regions (main, nav, header, footer)',
    description:
      'Check the ARIA Tree tab — page must have at least one <main> and logical landmark structure.',
    axeCanCatch: false,
  },
  {
    id: 'page-title-descriptive',
    category: 'structure',
    wcag: '2.4.2',
    level: 'A',
    label: 'Page <title> describes the current page content',
    description:
      'Check the browser tab — title must describe this specific page, not just the site name.',
    axeCanCatch: false,
  },
  {
    id: 'language-of-parts',
    category: 'structure',
    wcag: '3.1.2',
    level: 'AA',
    label: 'Passages in other languages have lang attribute',
    description:
      'If the page contains content in a different language, that section must have a lang attribute.',
    axeCanCatch: false,
  },
  {
    id: 'meaningful-sequence-reading',
    category: 'structure',
    wcag: '1.3.2',
    level: 'A',
    label: 'Reading order makes sense without CSS',
    description:
      'Use the Reading Order toggle — DOM sequence must convey the same meaning as the visual layout.',
    axeCanCatch: false,
  },
  {
    id: 'table-th-scope',
    category: 'structure',
    wcag: '1.3.1',
    level: 'A',
    label: 'Table <th> elements have scope="col" or scope="row"',
    description:
      'Inspect every data table — <th> elements must have a scope attribute. axe validates scope values but does not flag missing scope. Check manually in DevTools.',
    axeCanCatch: false,
  },

  // TOUCH (3 items)
  {
    id: 'touch-target-spacing',
    category: 'touch',
    wcag: '2.5.8',
    level: 'AA',
    label: 'Touch targets have sufficient spacing between them',
    description:
      'Check tightly packed buttons/links on mobile — adjacent targets need at least 24px separation.',
    axeCanCatch: false,
  },
  {
    id: 'no-drag-only-interactions',
    category: 'touch',
    wcag: '2.5.1',
    level: 'A',
    label: 'Drag-and-drop interactions have a pointer alternative',
    description:
      'Any draggable component must also work with a single click/tap (e.g. up/down buttons for reordering).',
    axeCanCatch: false,
  },
  {
    id: 'device-orientation-not-locked',
    category: 'touch',
    wcag: '1.3.4',
    level: 'AA',
    label: 'Content not locked to a single screen orientation',
    description:
      'Rotate the device — content must work in both portrait and landscape unless essential.',
    axeCanCatch: false,
  },
];

export const CATEGORIES: Record<ChecklistCategory, { label: string; icon: string }> = {
  focus: { label: 'Focus Management', icon: 'ti-focus-2' },
  forms: { label: 'Forms & Errors', icon: 'ti-forms' },
  motion: { label: 'Motion & Timing', icon: 'ti-player-play' },
  cognitive: { label: 'Cognitive Load', icon: 'ti-brain' },
  media: { label: 'Media', icon: 'ti-video' },
  structure: { label: 'Page Structure', icon: 'ti-layout' },
  touch: { label: 'Touch & Mobile', icon: 'ti-device-mobile' },
};
