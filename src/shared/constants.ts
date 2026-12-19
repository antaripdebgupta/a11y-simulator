export const STORAGE_KEYS = {
  USER_SETTINGS: 'userSettings',
  CACHE: 'cache',
  FOCUS_INDICATORS_ENABLED: 'focusIndicatorsEnabled',
  READING_ORDER_ENABLED: 'readingOrderEnabled',
  CONTRAST_OVERLAY_ENABLED: 'contrastOverlayEnabled',
} as const;

export const MESSAGE_TIMEOUT = 5000;

/**
 * Canonical CSS selectors matching every DOM element injected by A11y Simulator
 * overlays, filters, skip links, banners, and styles so axe-core, custom rules,
 * ARIA tree, and Tab Order never audit the extension's own UI.
 */
export const EXTENSION_EXCLUDE_SELECTORS = [
  '[data-a11y-simulator]',
  '[data-a11y-overlay]',
  '#a11y-contrast-overlay',
  '#a11y-inspector-tab-overlay',
  '.a11y-inspector-tab-badge',
  '#a11y-inspector-svg-filters',
  '#a11y-inspector-colour-blind-indicator',
  '#a11y-inspector-colour-blind-style',
  '#a11y-colour-blind-css-firefox',
  '#a11y-guide-panel',
  '#a11y-inspector-skip-link',
  '#a11y-inspector-keyboard-style',
  '#a11y-focus-indicators-style',
  '#a11y-sr-root',
  '#a11y-reading-order-overlay',
  '.a11y-reading-order-overlay',
  '#a11y-highlighter-style',
  '#a11y-update-toast',
] as const;

export const EXTENSION_ROOT_SELECTOR = EXTENSION_EXCLUDE_SELECTORS.join(', ');

export type MinSeverity = 'minor' | 'moderate' | 'serious' | 'critical';

export interface Settings {
  showBadgeCount: boolean;
  autoScan: boolean;
  persistLastScan: boolean;
  minSeverity: MinSeverity;
  intervalScanEnabled: boolean;
  intervalScanSeconds: number;
}

export const DEFAULT_SETTINGS: Settings = {
  showBadgeCount: true,
  autoScan: true,
  persistLastScan: true,
  minSeverity: 'minor',
  intervalScanEnabled: false,
  intervalScanSeconds: 30,
};

export const SEVERITY_ORDER: readonly string[] = ['minor', 'moderate', 'serious', 'critical'];

export const meetsThreshold = (
  impact: string | null | undefined,
  minSeverity: MinSeverity
): boolean => {
  const idx = SEVERITY_ORDER.indexOf((impact as any) || 'minor');
  const threshold = SEVERITY_ORDER.indexOf(minSeverity);
  return idx >= threshold;
};
