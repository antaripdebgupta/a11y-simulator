import type { Result } from 'axe-core';
import type { CrawlPageResult, CrawlSummary } from './crawl';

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
  TOGGLE_CONTRAST_OVERLAY = 'TOGGLE_CONTRAST_OVERLAY',
  HIGHLIGHT_ELEMENT = 'HIGHLIGHT_ELEMENT',
  REQUEST_ARIA_TREE = 'REQUEST_ARIA_TREE',
  REQUEST_READING_ORDER_STATS = 'REQUEST_READING_ORDER_STATS',
  RESET_ALL_FEATURES = 'RESET_ALL_FEATURES',
  SCAN_ERROR = 'SCAN_ERROR',
  SCAN_STARTED = 'SCAN_STARTED',
  AUTO_RESCAN_STARTED = 'AUTO_RESCAN_STARTED',
  AUTO_RESCAN_COMPLETE = 'AUTO_RESCAN_COMPLETE',
  REQUEST_LATEST_RESULTS = 'REQUEST_LATEST_RESULTS',
  START_CRAWL = 'START_CRAWL',
  STOP_CRAWL = 'STOP_CRAWL',
  CRAWL_PROGRESS = 'CRAWL_PROGRESS',
  CRAWL_COMPLETE = 'CRAWL_COMPLETE',
  CRAWL_ERROR_PAGE = 'CRAWL_ERROR_PAGE',
  LOG_ERROR = 'LOG_ERROR',
  EXTENSION_UPDATING = 'EXTENSION_UPDATING',
  RESOLVE_COMPONENTS = 'RESOLVE_COMPONENTS',
  FOCUS_OBSCURED_STICKY_DETECTED = 'FOCUS_OBSCURED_STICKY_DETECTED',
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

export interface ScanResultPayload {
  violations: Result[];
  needsReview: Result[];
  tabId: number;
  url: string;
  scannedAt: number;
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

export interface ToggleContrastOverlayPayload {
  enabled: boolean;
}

export interface SetColourBlindModePayload {
  mode: ColourBlindMode;
}

export type ColourBlindMode =
  'none' | 'deuteranopia' | 'protanopia' | 'tritanopia' | 'achromatopsia';

export interface HighlightElementPayload {
  selector?: string;
  selectors?: string[];
}

export interface RequestAriaTreePayload {
  violationSelectors?: string[];
}

export interface AriaTreeNode {
  tagName: string;
  role: string;
  name: string;
  depth: number;
  hasIssue: boolean;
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

export interface ResolveComponentsPayload {
  selectors: string[];
  tabId?: number;
}

export interface StartCrawlPayload {
  startUrl: string;
  maxPages: number;
  sameDomainOnly: boolean;
  includeSubdomains: boolean;
  respectRobotsTxt: boolean;
  excludePatterns: string[];
}

export interface CrawlProgressPayload {
  crawlId: string;
  pagesDone: number;
  pagesTotal: number;
  currentUrl: string;
  currentScore: number;
  currentGrade: string;
  currentCount: number;
  status: 'scanning' | 'queued' | 'done';
}

export interface CrawlCompletePayload {
  crawlId: string;
  summary: CrawlSummary;
  pages: CrawlPageResult[];
  durationMs: number;
}

export interface CrawlErrorPagePayload {
  crawlId: string;
  url: string;
  error: string;
  code: 'TIMEOUT' | 'CSP' | 'LOAD_FAILED' | 'SCAN_FAILED' | 'BLOCKED';
}
