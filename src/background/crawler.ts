import {
  MessageType,
  type StartCrawlPayload,
  type CrawlProgressPayload,
  type CrawlCompletePayload,
  type CrawlErrorPagePayload,
} from '../shared/messages';
import type {
  CrawlState,
  CrawlPageResult,
  CrawlViolationSummary,
  CrawlSummary,
  CrawlStatus,
} from '../shared/crawl';
import { computeScore, countsFromViolations } from '../shared/score';
import { splitViolations } from '../shared/violation-utils';
import { IS_FIREFOX } from '../shared/platform';

const PAGE_LOAD_TIMEOUT_MS = 15_000;
const PAGE_SCAN_TIMEOUT_MS = 30_000;
const BETWEEN_PAGES_DELAY_MS = 800;
const MAX_QUEUE_SIZE = 50;
let activeCrawl: CrawlState | null = null;
let activeCrawlTabId: number | null = null;
let stopRequested = false;
const INJECT_FALLBACK_AFTER_MS = 2000;

// Crawls run in the user's real session — never follow destructive links.
const DEFAULT_EXCLUDES = [
  '/logout',
  '/signout',
  '/sign-out',
  '/log-out',
  '/delete',
  '/unsubscribe',
];

export function scrubValueAttr(openingTag: string): string {
  return openingTag.replace(/\svalue=("[^"]*"|'[^']*')/gi, ' value="…"');
}

// Parsed robots.txt disallow prefixes, cached per origin
const robotsCache = new Map<string, string[]>();
async function waitForContentScript(tabId: number, timeoutMs: number = 8000): Promise<void> {
  const start = Date.now();
  const POLL_INTERVAL = 300;

  while (Date.now() - start < timeoutMs) {
    const alive = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), 600);
      chrome.tabs.sendMessage(tabId, { type: 'PING' }, () => {
        clearTimeout(timer);
        resolve(!chrome.runtime.lastError);
      });
    });

    if (alive) return;

    if (Date.now() - start >= INJECT_FALLBACK_AFTER_MS) {
      try {
        await chrome.scripting.executeScript({
          target: { tabId },
          files: ['content/index.js'],
        });
      } catch {
        /* ignore — may already be injecting */
      }
    }

    await new Promise((r) => setTimeout(r, POLL_INTERVAL));
  }

  throw new Error('Content script did not become ready within timeout');
}

async function sendScanMessageWithRetry(
  tabId: number,
  maxAttempts: number = IS_FIREFOX ? 3 : 2
): Promise<{ violations?: unknown[] }> {
  let lastError: Error = new Error('SCAN_FAILED');

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const response = await new Promise<{ violations?: unknown[] }>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('TIMEOUT')), PAGE_SCAN_TIMEOUT_MS);
        chrome.tabs.sendMessage(
          tabId,
          { type: MessageType.REQUEST_AXE_SCAN, payload: { tabId } },
          (res) => {
            clearTimeout(timer);
            if (chrome.runtime.lastError) {
              reject(new Error(chrome.runtime.lastError.message));
            } else {
              resolve(res as { violations?: unknown[] });
            }
          }
        );
      });
      return response;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      const isConnErr =
        String(err).includes('Could not establish connection') ||
        String(err).includes('Receiving end does not exist');

      if (isConnErr && attempt < maxAttempts - 1) {
        // One more wait + retry
        await new Promise((r) => setTimeout(r, IS_FIREFOX ? 800 : 500));
        continue;
      }
    }
  }
  throw lastError;
}

function generateCrawlId(): string {
  return `crawl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function normaliseUrl(url: string, base: string): string | null {
  try {
    const u = new URL(url, base);
    if (!['http:', 'https:'].includes(u.protocol)) return null;
    // Strip fragment
    u.hash = '';
    // Normalise trailing slash (except root "/")
    const path = u.pathname.endsWith('/') ? u.pathname.slice(0, -1) || '/' : u.pathname;
    u.pathname = path;
    return u.toString();
  } catch {
    return null;
  }
}

function isSameDomain(url: string, startUrl: string, includeSubdomains: boolean): boolean {
  try {
    const u = new URL(url);
    const s = new URL(startUrl);
    if (includeSubdomains) {
      return u.hostname.endsWith(`.${s.hostname}`) || u.hostname === s.hostname;
    }
    return u.hostname === s.hostname;
  } catch {
    return false;
  }
}

const MAX_EXCLUDE_PATTERN_LENGTH = 200;
const MAX_URL_MATCH_LENGTH = 2048;

/**
 * Detects regex constructs prone to catastrophic backtracking (nested quantifiers
 * such as `(a+)+`, `(.*)*`, `([a-z]+)*`, or quantified groups with inner quantifiers).
 */
function hasUnsafeBacktrackingRegex(pattern: string): boolean {
  if (pattern.length > MAX_EXCLUDE_PATTERN_LENGTH) return true;
  // Reject nested quantifiers: a group containing a quantifier that is itself quantified,
  // or adjacent quantifiers after group close.
  if (/\([^()]*[+*?{][^()]*\)\s*(?:[+*?]|\{\d+)/.test(pattern)) {
    return true;
  }
  // Reject overlapping wildcard sequences like .*.*.*+
  if (/(?:\.\*){4,}/.test(pattern)) {
    return true;
  }
  return false;
}

export function matchesExcludePattern(url: string, patterns: string[]): boolean {
  const boundedUrl = url.length > MAX_URL_MATCH_LENGTH ? url.slice(0, MAX_URL_MATCH_LENGTH) : url;
  return patterns.some((rawPattern) => {
    const p = rawPattern.trim();
    if (!p) return false;
    if (boundedUrl.includes(p)) return true;
    if (hasUnsafeBacktrackingRegex(p)) {
      return false;
    }
    try {
      return new RegExp(p).test(boundedUrl);
    } catch {
      // Invalid regex — plain substring check above already ran
      return false;
    }
  });
}

async function getDisallowedPrefixes(origin: string): Promise<string[]> {
  const cached = robotsCache.get(origin);
  if (cached) return cached;
  const prefixes: string[] = [];
  try {
    const res = await fetch(`${origin}/robots.txt`, { signal: AbortSignal.timeout(5_000) });
    if (res.ok) {
      const text = await res.text();
      const lines = text.split('\n').map((l) => l.trim().toLowerCase());
      let applicable = false;
      for (const line of lines) {
        if (line.startsWith('user-agent:')) {
          applicable = line.includes('*') || line.includes('a11y-simulator');
        }
        if (applicable && line.startsWith('disallow:')) {
          const disallowed = line.slice('disallow:'.length).trim();
          if (disallowed) prefixes.push(disallowed);
        }
      }
    }
  } catch {
    // Network error — assume allowed
  }
  robotsCache.set(origin, prefixes);
  return prefixes;
}

async function isAllowedByRobots(url: string): Promise<boolean> {
  try {
    const u = new URL(url);
    const prefixes = await getDisallowedPrefixes(u.origin);
    return !prefixes.some((p) => u.pathname.startsWith(p));
  } catch {
    return true;
  }
}

async function extractLinks(tabId: number, baseUrl: string): Promise<string[]> {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () =>
        Array.from(document.querySelectorAll('a[href]')).map((a) => (a as HTMLAnchorElement).href),
    });
    const rawLinks: string[] = results?.[0]?.result ?? [];
    return rawLinks
      .map((link) => normaliseUrl(link, baseUrl))
      .filter((u): u is string => u !== null);
  } catch {
    return [];
  }
}

async function extractTitle(tabId: number): Promise<string> {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => document.title || document.location.pathname,
    });
    return String(results?.[0]?.result ?? '');
  } catch {
    return '';
  }
}

//Single-page scan
async function scanPage(tabId: number, url: string, loadTimeMs: number): Promise<CrawlPageResult> {
  // Use retry-aware send
  const response = await sendScanMessageWithRetry(tabId);

  const rawViolations = response?.violations ?? [];

  // Reuse the same split logic as regular scans so custom rules are included
  const { wcag } = splitViolations(rawViolations as never);
  const counts = countsFromViolations(wcag);
  const { score, grade } = computeScore(counts);

  type RawNode = {
    target?: unknown[];
    html?: string;
    outerHTML?: string;
    failureSummary?: string;
  };

  type RawViolation = {
    id: string;
    impact?: string | null;
    help?: string;
    nodes?: RawNode[];
    tags?: string[];
  };

  const violationSummaries: CrawlViolationSummary[] = (wcag as RawViolation[]).map((v) => ({
    ruleId: v.id,
    impact: v.impact ?? 'unknown',
    description: v.help ?? '',
    nodeCount: (v.nodes ?? []).length,
    wcag: (v.tags ?? []).find((t: string) => /^wcag\d+$/.test(t)) ?? '',
    level:
      (v.tags ?? []).find((t: string) =>
        ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'].includes(t)
      ) ?? '',
    nodes: (v.nodes ?? []).slice(0, 50).map((n: RawNode) => {
      const rawTarget = n.target?.[0];
      const selector = Array.isArray(rawTarget)
        ? String(rawTarget[0] ?? '')
        : String(rawTarget ?? '');

      // Only store the opening tag — never full HTML (security + size)
      const fullHtml = n.html ?? n.outerHTML ?? '';
      const openingTag = fullHtml.match(/^<[^>]+>/)?.[0] ?? fullHtml.slice(0, 100);

      return {
        selector,
        html: scrubValueAttr(openingTag).slice(0, 300),
        failureSummary: (n.failureSummary ?? '').slice(0, 300),
      };
    }),
  }));

  const title = await extractTitle(tabId);

  return {
    url,
    title,
    score,
    grade,
    violationCount: wcag.length,
    severityCounts: counts,
    violations: violationSummaries,
    loadTimeMs,
    error: null,
  };
}

// Tab navigation
function loadUrl(tabId: number, url: string): Promise<number> {
  const startTime = Date.now();
  return new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error('LOAD_FAILED'));
    }, PAGE_LOAD_TIMEOUT_MS);

    // Ignore any 'complete' from a previous navigation until ours starts loading
    let sawLoading = false;
    const listener = (updatedTabId: number, changeInfo: { status?: string }) => {
      if (updatedTabId !== tabId) return;
      if (changeInfo.status === 'loading') sawLoading = true;
      if (changeInfo.status === 'complete' && sawLoading) {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve(Date.now() - startTime);
      }
    };

    chrome.tabs.onUpdated.addListener(listener);
    chrome.tabs.update(tabId, { url }).catch((err: Error) => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(listener);
      reject(err);
    });
  });
}

// Event broadcasting
function broadcastProgress(payload: CrawlProgressPayload): void {
  chrome.runtime.sendMessage({ type: 'CRAWL_PROGRESS', payload }).catch(() => {
    /* No side panel open — silently ignore */
  });
}

function broadcastError(payload: CrawlErrorPagePayload): void {
  chrome.runtime.sendMessage({ type: 'CRAWL_ERROR_PAGE', payload }).catch(() => {});
}

function broadcastComplete(payload: CrawlCompletePayload): void {
  chrome.runtime.sendMessage({ type: 'CRAWL_COMPLETE', payload }).catch(() => {});
}

// Summary builder
function buildSummary(
  crawlId: string,
  startUrl: string,
  startedAt: string,
  pages: CrawlPageResult[],
  errors: CrawlErrorPagePayload[],
  durationMs: number
): CrawlSummary {
  const successPages = pages.filter((p) => !p.error);
  const scores = successPages.map((p) => p.score);

  const avgScore = scores.length
    ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
    : 0;
  const minScore = scores.length ? Math.min(...scores) : 0;
  const maxScore = scores.length ? Math.max(...scores) : 0;
  const minPage = successPages.find((p) => p.score === minScore);

  // Count how many pages each rule appears on
  const rulePageCount: Record<string, number> = {};
  for (const page of successPages) {
    const seen = new Set<string>();
    for (const v of page.violations) {
      if (!seen.has(v.ruleId)) {
        rulePageCount[v.ruleId] = (rulePageCount[v.ruleId] ?? 0) + 1;
        seen.add(v.ruleId);
      }
    }
  }
  const mostCommonRule = Object.entries(rulePageCount).sort(([, a], [, b]) => b - a)[0]?.[0] ?? '';

  const aggregateCounts = {
    critical: successPages.reduce((n, p) => n + p.severityCounts.critical, 0),
    serious: successPages.reduce((n, p) => n + p.severityCounts.serious, 0),
    moderate: successPages.reduce((n, p) => n + p.severityCounts.moderate, 0),
    minor: successPages.reduce((n, p) => n + p.severityCounts.minor, 0),
  };

  // Compute site grade from the per-page average counts
  const pageCount = Math.max(successPages.length, 1);
  const { grade } = computeScore({
    critical: Math.round(aggregateCounts.critical / pageCount),
    serious: Math.round(aggregateCounts.serious / pageCount),
    moderate: Math.round(aggregateCounts.moderate / pageCount),
    minor: Math.round(aggregateCounts.minor / pageCount),
  });

  return {
    crawlId,
    startUrl,
    startedAt,
    finishedAt: new Date().toISOString(),
    durationMs,
    pagesScanned: successPages.length,
    pagesErrored: errors.length,
    avgScore,
    minScore,
    maxScore,
    minScoreUrl: minPage?.url ?? '',
    totalViolations: successPages.reduce((n, p) => n + p.violationCount, 0),
    totalNodes: successPages.reduce(
      (n, p) => n + p.violations.reduce((s, v) => s + v.nodeCount, 0),
      0
    ),
    mostCommonRule,
    siteGrade: grade,
    severityCounts: aggregateCounts,
  };
}

// Main crawl loop
export async function startCrawl(
  config: StartCrawlPayload,
  onProgress?: (payload: CrawlProgressPayload) => void
): Promise<void> {
  if (activeCrawl?.status === 'running') {
    throw new Error('A crawl is already running. Stop it first.');
  }

  stopRequested = false;
  const crawlId = generateCrawlId();
  const startedAt = new Date().toISOString();
  const startTime = Date.now();

  const visited = new Set<string>();
  const queue: string[] = [];
  const pages: CrawlPageResult[] = [];
  const errors: CrawlErrorPagePayload[] = [];

  // Validate + normalise the seed URL
  const seedUrl = normaliseUrl(config.startUrl, config.startUrl);
  if (!seedUrl) throw new Error(`Invalid start URL: ${config.startUrl}`);
  queue.push(seedUrl);

  // Check robots.txt for the seed domain upfront
  if (config.respectRobotsTxt) {
    const allowed = await isAllowedByRobots(seedUrl);
    if (!allowed) throw new Error(`robots.txt disallows crawling ${seedUrl}`);
  }

  // Open a dedicated background tab — never steals focus. Start on about:blank so
  // loadUrl() owns the first navigation and its 'complete' event is unambiguous.
  const tab = await chrome.tabs.create({ url: 'about:blank', active: false, pinned: false });
  const tabId = tab.id!;
  activeCrawlTabId = tabId;

  activeCrawl = {
    crawlId,
    status: 'running',
    config,
    pages: [],
    queue: [...queue],
    visited: [],
    errors: [],
    startedAt,
    crawlTabId: tabId,
  };

  try {
    // Persist state so the side panel can restore after an extension reload
    await chrome.storage.local.set({ activeCrawl });

    while (queue.length > 0 && pages.length < config.maxPages) {
      if (stopRequested) {
        activeCrawl.status = 'stopped';
        break;
      }

      const url = queue.shift()!;
      if (visited.has(url)) continue;
      visited.add(url);

      // Broadcast "scanning" progress
      const progressPayload: CrawlProgressPayload = {
        crawlId,
        pagesDone: pages.length,
        pagesTotal: Math.min(visited.size + queue.length, config.maxPages),
        currentUrl: url,
        currentScore: 0,
        currentGrade: '?',
        currentCount: 0,
        status: 'scanning',
      };
      broadcastProgress(progressPayload);
      onProgress?.(progressPayload);

      // Load the page
      let loadTimeMs = 0;
      try {
        loadTimeMs = await loadUrl(tabId, url);
      } catch (loadErr) {
        const errMsg = String(loadErr).includes('LOAD_FAILED')
          ? 'Page load timed out'
          : `Page failed to load: ${String(loadErr)}`;
        const errorPayload: CrawlErrorPagePayload = {
          crawlId,
          url,
          error: errMsg,
          code: 'LOAD_FAILED',
        };
        errors.push(errorPayload);
        broadcastError(errorPayload);
        pages.push({
          url,
          title: '',
          score: 0,
          grade: 'F',
          violationCount: 0,
          severityCounts: { critical: 0, serious: 0, moderate: 0, minor: 0 },
          violations: [],
          loadTimeMs: 0,
          error: errMsg,
        });
        continue;
      }

      try {
        await waitForContentScript(tabId, IS_FIREFOX ? 15000 : 6000);
      } catch {
        errors.push({
          crawlId,
          url,
          code: 'SCAN_FAILED',
          error: 'Content script did not initialise in time',
        });
        pages.push({
          url,
          title: '',
          score: 0,
          grade: 'F',
          violationCount: 0,
          severityCounts: { critical: 0, serious: 0, moderate: 0, minor: 0 },
          violations: [],
          loadTimeMs: 0,
          error: 'Content script timeout',
        });
        continue;
      }

      // Scan the page
      let pageResult: CrawlPageResult;
      try {
        pageResult = await scanPage(tabId, url, loadTimeMs);
      } catch (scanErr) {
        const isTimeout = String(scanErr).includes('TIMEOUT');
        const errMsg = isTimeout ? 'Scan timed out' : `Scan failed: ${String(scanErr)}`;
        const code = isTimeout ? 'TIMEOUT' : 'SCAN_FAILED';
        const errorPayload: CrawlErrorPagePayload = { crawlId, url, error: errMsg, code };
        errors.push(errorPayload);
        broadcastError(errorPayload);
        pages.push({
          url,
          title: '',
          score: 0,
          grade: 'F',
          violationCount: 0,
          severityCounts: { critical: 0, serious: 0, moderate: 0, minor: 0 },
          violations: [],
          loadTimeMs,
          error: errMsg,
        });
        continue;
      }

      pages.push(pageResult);

      // Broadcast "done" progress for this page
      broadcastProgress({
        crawlId,
        pagesDone: pages.length,
        pagesTotal: Math.min(visited.size + queue.length, config.maxPages),
        currentUrl: url,
        currentScore: pageResult.score,
        currentGrade: pageResult.grade,
        currentCount: pageResult.violationCount,
        status: 'done',
      });

      // Discover new links
      if (pages.length < config.maxPages && !stopRequested) {
        const links = await extractLinks(tabId, url);
        for (const link of links) {
          if (queue.length >= MAX_QUEUE_SIZE) break;
          if (visited.has(link) || queue.includes(link)) continue;
          if (config.sameDomainOnly && !isSameDomain(link, seedUrl, config.includeSubdomains))
            continue;
          if (matchesExcludePattern(link, [...DEFAULT_EXCLUDES, ...config.excludePatterns]))
            continue;
          if (config.respectRobotsTxt) {
            const allowed = await isAllowedByRobots(link);
            if (!allowed) continue;
          }
          queue.push(link);
        }
      }

      // Checkpoint crawl progress to storage after each page (also resets MV3 SW idle timer)
      activeCrawl = {
        crawlId,
        status: 'running',
        config,
        pages: [...pages],
        queue: [...queue],
        visited: [...visited],
        errors: [...errors],
        startedAt,
        crawlTabId: tabId,
      };
      await chrome.storage.local.set({ activeCrawl }).catch(() => {});

      // Rate-limit — be polite to the target server
      if (queue.length > 0) {
        await new Promise((r) => setTimeout(r, BETWEEN_PAGES_DELAY_MS));
      }
    }
  } finally {
    // Always close the crawl tab, even if an unexpected error occurs
    try {
      await chrome.tabs.remove(tabId);
    } catch {
      /* Tab may have already been closed */
    }

    const durationMs = Date.now() - startTime;
    const summary = buildSummary(crawlId, seedUrl, startedAt, pages, errors, durationMs);

    // Persist the completed result so CrawlPanel can restore it after reopening
    await chrome.storage.local.set({
      lastCrawlResult: { summary, pages, errors, durationMs },
      activeCrawl: null,
    });
    activeCrawl = null;
    activeCrawlTabId = null;

    broadcastComplete({ crawlId, summary, pages, durationMs });
  }
}

/** Returns the background tab ID currently owned by an active crawl, if any. */
export function getActiveCrawlTabId(): number | null {
  return activeCrawlTabId;
}

/** Request a graceful stop. The crawl loop will halt after the current page. */
export function stopCrawl(): void {
  stopRequested = true;
  if (activeCrawl) activeCrawl.status = 'stopped';
}

/** Returns the current crawl lifecycle status. */
export function getCrawlStatus(): CrawlStatus {
  return activeCrawl?.status ?? 'idle';
}

/**
 * Closes any orphaned background crawl tab left behind if the MV3 service worker
 * or browser terminated mid-crawl, and clears stale `activeCrawl` state.
 */
export async function recoverOrCleanupStaleCrawl(): Promise<void> {
  if (activeCrawl?.status === 'running') return;
  try {
    const stored = await chrome.storage.local.get('activeCrawl');
    const saved = stored.activeCrawl as CrawlState | null | undefined;
    if (!saved) return;
    if (typeof saved.crawlTabId === 'number' && saved.crawlTabId > 0) {
      await chrome.tabs.remove(saved.crawlTabId).catch(() => {});
    }
    await chrome.storage.local.set({ activeCrawl: null });
  } catch {
    // Storage unavailable during teardown — ignore
  }
}
