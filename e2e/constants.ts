import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_SETTINGS,
  MESSAGE_TIMEOUT,
  SEVERITY_ORDER,
  STORAGE_KEYS,
} from '../src/shared/constants';
import { CHECKLIST_ITEMS } from '../src/shared/checklist-items';
import { MAX_HISTORY_PER_URL } from '../src/shared/utils';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const REPO_ROOT = path.resolve(__dirname, '..');
export const DIST_CHROME_DIR = path.resolve(REPO_ROOT, 'dist-chrome');
export const E2E_TMP_DIR = path.resolve(__dirname, '.tmp');
export const FIXTURE_SITE_DIR = path.resolve(__dirname, 'site');

/** Verified output paths inside dist-chrome/ (public/manifest.json + scripts/finalize-build.js). */
export const EXTENSION_PATHS = {
  manifest: 'manifest.json',
  popup: 'popup/index.html',
  sidepanel: 'sidepanel/index.html',
  serviceWorker: 'background/index.js',
  contentScript: 'content/index.js',
  axeAsset: 'assets/axe.min.js',
} as const;

export const SERVER_CONFIG = {
  host: '127.0.0.1',
  /** Base port for per-worker primary fixture server (base + workerIndex * 2). */
  basePort: Number(process.env.E2E_BASE_PORT ?? 41730),
  /** Default delay (ms) for the slow/timeout crawl endpoint (exceeds PAGE_LOAD_TIMEOUT_MS = 15_000). */
  defaultSlowDelayMs: 20_000,
} as const;

export const TIMEOUTS = {
  test: 60_000,
  slowTest: 120_000,
  expect: 10_000,
  scan: 15_000,
  serviceWorker: 10_000,
  crawl: 60_000,
  download: 10_000,
  pollIntervals: [100, 250, 500] as number[],
} as const;

/**
 * Product limits imported directly from src/ where exported, or mirrored from
 * non-exported constants with exact file:line citations.
 */
export const PRODUCT_LIMITS = {
  /** Imported from src/shared/utils.ts:101 */
  maxHistoryPerUrl: MAX_HISTORY_PER_URL,
  /** Non-exported: src/background/service-worker.ts:94 (MAX_HISTORY_TOTAL = 200) */
  maxHistoryTotal: 200,
  /** Non-exported: src/content/index.ts:113 (RESCAN_DEBOUNCE_MS = 500) */
  rescanDebounceMs: 500,
  /** Non-exported: src/content/index.ts:114 (MIN_RESCAN_GAP_MS = 4000) */
  minRescanGapMs: 4_000,
  /** Non-exported: src/background/crawler.ts:19 (PAGE_LOAD_TIMEOUT_MS = 15_000) */
  crawlPageLoadTimeoutMs: 15_000,
  /** Non-exported: src/background/crawler.ts:21 (BETWEEN_PAGES_DELAY_MS = 800) */
  crawlBetweenPagesDelayMs: 800,
  /** Non-exported: src/background/crawler.ts:22 (MAX_QUEUE_SIZE = 50) */
  crawlMaxPages: 50,
  /** Non-exported: src/background/crawler.ts:260 (.slice(0, 50)) */
  crawlMaxNodesPerViolation: 50,
  /** Imported from src/shared/checklist-items.ts:14 */
  checklistItemCount: CHECKLIST_ITEMS.length,
  /** Imported from src/shared/constants.ts:9 */
  messageTimeoutMs: MESSAGE_TIMEOUT,
} as const;

export const SECRET_TEST_VALUE = 'secret-token-123';

export { DEFAULT_SETTINGS, SEVERITY_ORDER, STORAGE_KEYS, CHECKLIST_ITEMS };
