export const STORAGE_KEYS = {
  USER_SETTINGS: 'userSettings',
  CACHE: 'cache',
  FOCUS_INDICATORS_ENABLED: 'focusIndicatorsEnabled',
  READING_ORDER_ENABLED: 'readingOrderEnabled',
  CONTRAST_OVERLAY_ENABLED: 'contrastOverlayEnabled',
} as const;

export const MESSAGE_TIMEOUT = 5000;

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
