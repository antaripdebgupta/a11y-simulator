export const STORAGE_KEYS = {
  USER_SETTINGS: 'userSettings',
  CACHE: 'cache',
  FOCUS_INDICATORS_ENABLED: 'focusIndicatorsEnabled',
} as const;

export const MESSAGE_TIMEOUT = 5000;

export const DEFAULT_SETTINGS = {
  theme: 'light',
  notifications: true,
} as const;
