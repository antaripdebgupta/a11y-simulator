export enum MessageType {
  POPUP_OPENED = 'POPUP_OPENED',
  SIDEPANEL_OPENED = 'SIDEPANEL_OPENED',
  CONTENT_LOADED = 'CONTENT_LOADED',
  CONTENT_ACTION = 'CONTENT_ACTION',
  REQUEST_AXE_SCAN = 'REQUEST_AXE_SCAN',
  VIOLATION_COUNT = 'VIOLATION_COUNT',
  TOGGLE_AXE = 'TOGGLE_AXE',
  TOGGLE_TAB_ORDER = 'TOGGLE_TAB_ORDER',
  TOGGLE_SCREEN_READER = 'TOGGLE_SCREEN_READER',
  SET_COLOUR_BLIND_MODE = 'SET_COLOUR_BLIND_MODE',
  TOGGLE_KEYBOARD_ONLY = 'TOGGLE_KEYBOARD_ONLY',
  TOGGLE_FOCUS_INDICATORS = 'TOGGLE_FOCUS_INDICATORS',
  TOGGLE_READING_ORDER = 'TOGGLE_READING_ORDER',
  /** Scroll to and flash a red outline on an element by CSS selector */
  HIGHLIGHT_ELEMENT = 'HIGHLIGHT_ELEMENT',
  /** Request a serialised ARIA/accessibility tree of the active page */
  REQUEST_ARIA_TREE = 'REQUEST_ARIA_TREE',
  REQUEST_READING_ORDER_STATS = 'REQUEST_READING_ORDER_STATS',
  RESET_ALL_FEATURES = 'RESET_ALL_FEATURES',
  SCAN_ERROR = 'SCAN_ERROR',
  SCAN_STARTED = 'SCAN_STARTED',
  AUTO_RESCAN_STARTED = 'AUTO_RESCAN_STARTED',
  AUTO_RESCAN_COMPLETE = 'AUTO_RESCAN_COMPLETE',
  REQUEST_LATEST_RESULTS = 'REQUEST_LATEST_RESULTS',
}

export interface ScanErrorPayload {
  error: string;
  details?: string;
}

export interface Message<T = unknown> {
  type: MessageType | string;
  payload?: T;
}

export interface ViolationCountPayload {
  count: number;
}

export interface RequestAxeScanPayload {
  tabId?: number;
}

export interface ToggleAxePayload {
  enabled: boolean;
}

export interface ToggleTabOrderPayload {
  enabled: boolean;
}

export interface ToggleScreenReaderPayload {
  enabled: boolean;
}

export interface ToggleKeyboardOnlyPayload {
  enabled: boolean;
}

export interface ToggleFocusIndicatorsPayload {
  enabled: boolean;
}

export interface ToggleReadingOrderPayload {
  enabled: boolean;
}

export interface SetColourBlindModePayload {
  mode: ColourBlindMode;
}

export type ColourBlindMode =
  | 'none'
  | 'deuteranopia'
  | 'protanopia'
  | 'tritanopia'
  | 'achromatopsia';

export interface HighlightElementPayload {
  /** Valid CSS selector string for the element to highlight */
  selector?: string;
  /** Multiple CSS selectors to highlight simultaneously */
  selectors?: string[];
}

export interface RequestAriaTreePayload {
  violationSelectors?: string[];
}

export interface AriaTreeNode {
  tagName: string;
  role: string;
  /** Computed accessible name (aria-label / text content / alt …) */
  name: string;
  depth: number;
  hasIssue: boolean;
  /** CSS selector path usable to re-locate this element for highlighting */
  selector: string;
  children: AriaTreeNode[];
}

/** Framework detected by the component-detector. */
export type ComponentFramework = 'react' | 'vue' | 'angular' | 'unknown';

export interface EnrichedAxeNode {
  componentName?: string | null;
  componentFramework?: ComponentFramework | null;
  componentFile?: string | null;
}
