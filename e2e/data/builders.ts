import type { StartCrawlPayload } from '../../src/shared/messages';
import type { ScanHistoryEntry } from '../../src/shared/storage';
import type { CrawlFormOptions } from '../pages/CrawlPanel';

/** Builds a typed CrawlFormOptions object with deterministic defaults. */
export function buildCrawlConfig(
  startUrl: string,
  overrides: Partial<Omit<CrawlFormOptions, 'startUrl'>> = {}
): CrawlFormOptions {
  return {
    startUrl,
    maxPages: 4,
    sameDomainOnly: true,
    includeSubdomains: false,
    respectRobotsTxt: true,
    excludePatterns: [],
    ...overrides,
  };
}

/** Builds a typed StartCrawlPayload for service-worker-level crawl messages. */
export function buildStartCrawlPayload(
  startUrl: string,
  overrides: Partial<Omit<StartCrawlPayload, 'startUrl'>> = {}
): StartCrawlPayload {
  return {
    startUrl,
    maxPages: 4,
    sameDomainOnly: true,
    includeSubdomains: false,
    respectRobotsTxt: true,
    excludePatterns: [],
    ...overrides,
  };
}

/** Builds a deterministic ScanHistoryEntry for storage seeding tests. */
export function buildScanHistoryEntry(
  index: number,
  overrides: Partial<ScanHistoryEntry> = {}
): ScanHistoryEntry {
  return {
    url: `http://127.0.0.1/page-${index}`,
    timestamp: new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString(),
    violationCount: (index % 5) + 1,
    severityCounts: { critical: 0, serious: 1, moderate: 0, minor: index % 4 },
    score: 95 - (index % 5),
    grade: 'A',
    ...overrides,
  };
}

/** Builds a list of N deterministic ScanHistoryEntry items. */
export function buildScanHistoryList(count: number): ScanHistoryEntry[] {
  return Array.from({ length: count }, (_, i) => buildScanHistoryEntry(i));
}
