import { getRole, getAccessibleName } from './aria-utils';

interface ComputedAccessibility {
  name: string;
  role: string;
  level?: number;
  states: string[];
}

export const getSpeechRate = (): number => {
  const ua = navigator.userAgent;
  // Linux TTS engines (espeak, speech-dispatcher) run inherently faster
  // than Windows SAPI or macOS AVSpeechSynthesizer at the same rate value.
  const isLinux = /Linux/.test(ua) && !/Android/.test(ua);
  return isLinux ? 1.0 : 1.4;
};

const HEADING_LEVEL_MAP: Record<string, number> = {
  H1: 1,
  H2: 2,
  H3: 3,
  H4: 4,
  H5: 5,
  H6: 6,
};

let focusListener: ((event: Event) => void) | null = null;
let lastAnnouncement = '';
// Reset dedupe when focus leaves an element, so re-focusing it is announced again
const handleFocusOut = (): void => {
  lastAnnouncement = '';
};
let isInitialized = false;

const getHeadingLevel = (element: HTMLElement): number | undefined => {
  const tagName = element.tagName;
  const role = element.getAttribute('role');
  if (role === 'heading') {
    const ariaLevel = element.getAttribute('aria-level');
    if (ariaLevel) {
      const level = parseInt(ariaLevel, 10);
      if (!isNaN(level) && level > 0) {
        return level;
      }
    }
  }
  return HEADING_LEVEL_MAP[tagName];
};

const computeStates = (element: HTMLElement): string[] => {
  const states: string[] = [];

  if (element.getAttribute('aria-required') === 'true' || (element as HTMLInputElement).required) {
    states.push('required');
  }
  if (element.getAttribute('aria-invalid') === 'true') {
    states.push('invalid');
  }
  if (
    element.getAttribute('aria-disabled') === 'true' ||
    (element as HTMLInputElement | HTMLButtonElement).disabled
  ) {
    states.push('disabled');
  }
  const ariaChecked = element.getAttribute('aria-checked');
  if (ariaChecked === 'true') {
    states.push('checked');
  } else if (ariaChecked === 'false') {
    states.push('not checked');
  } else if ((element as HTMLInputElement).checked !== undefined) {
    const inputElement = element as HTMLInputElement;
    if (inputElement.type === 'checkbox' || inputElement.type === 'radio') {
      states.push(inputElement.checked ? 'checked' : 'not checked');
    }
  }

  const ariaExpanded = element.getAttribute('aria-expanded');
  if (ariaExpanded === 'true') {
    states.push('expanded');
  } else if (ariaExpanded === 'false') {
    states.push('collapsed');
  }

  if (element.getAttribute('aria-pressed') === 'true') {
    states.push('pressed');
  }

  const ariaSelected = element.getAttribute('aria-selected');
  if (ariaSelected === 'true') {
    states.push('selected');
  } else if (ariaSelected === 'false') {
    states.push('not selected');
  }

  return states;
};

const computeAccessibility = (element: HTMLElement): ComputedAccessibility => {
  const name = getAccessibleName(element);
  const role = getRole(element);
  const level = getHeadingLevel(element);
  const states = computeStates(element);

  const result: ComputedAccessibility = { name, role, states };

  if (level !== undefined) {
    result.level = level;
  }

  return result;
};

const formatAnnouncement = (computed: ComputedAccessibility): string => {
  const parts: string[] = [];

  if (computed.name) {
    parts.push(computed.name);
  }
  if (computed.role && computed.role !== 'generic') {
    parts.push(computed.role);
  }
  if (computed.level !== undefined) {
    parts.push(`level ${computed.level}`);
  }
  if (computed.states.length > 0) {
    parts.push(...computed.states);
  }

  return parts.join(', ');
};

const speak = (text: string): void => {
  if (!text) {
    return;
  }

  if (text === lastAnnouncement) {
    console.debug('[Screen Reader] Skipping duplicate announcement:', text);
    return;
  }

  lastAnnouncement = text;

  try {
    if (!window.speechSynthesis) {
      console.warn('[Screen Reader] Web Speech API not available');
      return;
    }
    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = getSpeechRate();
    utterance.volume = 1;
    utterance.pitch = 1;

    console.debug('[Screen Reader] Speaking:', text);
    window.speechSynthesis.speak(utterance);
  } catch (error) {
    console.error('[Screen Reader] Speech synthesis error:', error);
  }
};

const handleFocusIn = (event: Event): void => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) {
    return;
  }
  if (target === document.body || target === document.documentElement) {
    return;
  }

  try {
    const computed = computeAccessibility(target);
    const announcement = formatAnnouncement(computed);

    if (announcement) {
      speak(announcement);
    }
  } catch (error) {
    console.error('[Screen Reader] Error computing accessibility:', error);
  }
};

export const initScreenReader = (): void => {
  if (isInitialized) {
    console.debug('[Screen Reader] Already initialized');
    return;
  }

  console.info('[Screen Reader] Initializing');
  focusListener = handleFocusIn;
  document.addEventListener('focusin', focusListener, { capture: true });
  document.addEventListener('focusout', handleFocusOut, { capture: true });

  isInitialized = true;
  lastAnnouncement = '';
  console.info('[Screen Reader] Initialized successfully');
};

export const destroyScreenReader = (): void => {
  if (!isInitialized) {
    console.debug('[Screen Reader] Not initialized, nothing to destroy');
    return;
  }

  console.info('[Screen Reader] Destroying');
  if (window.speechSynthesis) {
    window.speechSynthesis.cancel();
  }

  if (focusListener) {
    document.removeEventListener('focusin', focusListener, { capture: true });
    focusListener = null;
  }
  document.removeEventListener('focusout', handleFocusOut, { capture: true });

  isInitialized = false;
  lastAnnouncement = '';
  console.info('[Screen Reader] Destroyed successfully');
};

export const isScreenReaderActive = (): boolean => {
  return isInitialized;
};
