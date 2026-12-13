# Site Crawler

## Overview

The Site Crawler visits multiple pages of a website starting from a seed URL in a dedicated background tab (never stealing focus), runs the full WCAG scanner on each page, discovers links in breadth-first order, and aggregates scores, violation counts, per-page results, and errors into a site-wide report that can be exported as a VPAT HTML document. See also [docs/crawl.md](../crawl.md) for the user-facing crawler reference.

## How to use it

1. Open the Side Panel (Chrome) or Sidebar (Firefox) and select the **Crawl** tab (`tab-crawl`).
2. Review or edit **Start URL** (pre-filled from the active tab), **Max pages (1–50)** (default `10`), **Same domain only** (default on), **Include subdomains** (default off), **Respect robots.txt** (default on), and **Exclude URL patterns (one per line)**.
3. Click **Start crawl**. Watch live progress and per-page scores, or click **Stop** to halt early and preserve pages scanned so far.
4. Once complete, filter by grade (`All grades`, `A`–`F`), sort by worst score / most violations / URL, expand `+N more` rule chips per page, click **Export Report** to download a VPAT HTML report (see [15-export-markdown-report-vpat.md](15-export-markdown-report-vpat.md)), or click **New crawl**.

## How it works

1. **Validation and start (`src/sidepanel/components/CrawlPanel.tsx`)**: `validate()` checks `new URL(startUrl)` and `1 <= maxPages <= 50`. `handleStart` pings `PING_SW` to wake the service worker, then sends `MessageType.START_CRAWL` with `StartCrawlPayload` (retrying up to 2× in Chrome / 4× in Firefox on connection errors). If the service worker rejects or an `init` `CRAWL_ERROR_PAGE` arrives, `CrawlPanel` returns to `phase === 'config'` and displays the alert.
2. **Engine (`src/background/crawler.ts`, `startCrawl`)**:
   - Rejects concurrent runs (`activeCrawl?.status === 'running'`).
   - Validates and normalises `startUrl` (`normaliseUrl`: `http:`/`https:` only, strips `#hash` and trailing slash).
   - If `respectRobotsTxt` is enabled, fetches `${origin}/robots.txt` (`AbortSignal.timeout(5_000)`), parses `Disallow:` prefixes for `User-agent: *` or `a11y-simulator` (`getDisallowedPrefixes`), caches per origin in `robotsCache`, and aborts immediately if the seed URL is disallowed.
   - Opens one background tab (`chrome.tabs.create({ url: 'about:blank', active: false, pinned: false })`) and persists `activeCrawl` to `chrome.storage.local`.
3. **BFS page loop**:
   - Pops the next URL from `queue`, broadcasts `CRAWL_PROGRESS` (`status: 'scanning'`), navigates the background tab (`loadUrl`, `PAGE_LOAD_TIMEOUT_MS = 15_000`), waits for the content script via `PING` (`waitForContentScript`: `6000 ms` Chrome / `15000 ms` Firefox, injecting `content/index.js` fallback after `INJECT_FALLBACK_AFTER_MS = 2000`), and runs `scanPage` (`sendScanMessageWithRetry`: `PAGE_SCAN_TIMEOUT_MS = 30_000`, 2 attempts Chrome / 3 Firefox).
   - `scanPage` splits WCAG rules (`splitViolations`), computes score/grade, caps stored nodes to `.slice(0, 50)` per rule, extracts only the opening tag (`/^<[^>]+>/`), and redacts input values with `scrubValueAttr` (`value="..."` -> `value="…"`).
   - `extractLinks` reads `a[href]` via `chrome.scripting.executeScript` and enqueues links up to `MAX_QUEUE_SIZE = 50` after checking `visited`, `isSameDomain`, `matchesExcludePattern` (combines `DEFAULT_EXCLUDES` — `/logout`, `/signout`, `/sign-out`, `/log-out`, `/delete`, `/unsubscribe` — with user patterns, falling back to substring match if a regex is invalid), and `isAllowedByRobots`.
   - Waits `BETWEEN_PAGES_DELAY_MS = 800` before the next URL.
4. **Teardown (`finally`)**: Always closes the background tab (`chrome.tabs.remove`), builds `CrawlSummary` (`buildSummary`), persists `lastCrawlResult` and clears `activeCrawl` in `chrome.storage.local`, and broadcasts `CRAWL_COMPLETE`.

## High-level design

```mermaid
sequenceDiagram
    participant UI as "CrawlPanel.tsx"
    participant SW as "service-worker.ts + crawler.ts"
    participant Tab as "Background Tab (active: false)"
    participant Store as "chrome.storage.local"

    UI->>SW: "PING_SW then START_CRAWL"
    SW->>SW: "Check robots.txt (5s timeout)"
    SW->>Tab: "chrome.tabs.create({ url: about:blank, active: false })"
    loop "BFS while queue > 0 and pages < maxPages"
        SW->>UI: "CRAWL_PROGRESS (scanning)"
        SW->>Tab: "loadUrl (15s) -> PING -> REQUEST_AXE_SCAN (30s)"
        Tab-->>SW: "violations + links + title"
        SW->>SW: "scrubValueAttr + cap 50 nodes + filter links"
        SW->>UI: "CRAWL_PROGRESS (done)"
    end
    SW->>Tab: "chrome.tabs.remove(tabId)"
    SW->>Store: "set { lastCrawlResult, activeCrawl: null }"
    SW->>UI: "CRAWL_COMPLETE"
```

## Messages and storage

| Item                                                     | Kind    | Area / Direction                   | Purpose                                                            |
| -------------------------------------------------------- | ------- | ---------------------------------- | ------------------------------------------------------------------ |
| `PING_SW`                                                | Message | `CrawlPanel.tsx` -> Service worker | Wakes suspended service worker before crawl start.                 |
| `START_CRAWL` / `STOP_CRAWL`                             | Message | `CrawlPanel.tsx` -> Service worker | Starts crawl or requests graceful stop (`stopCrawl()`).            |
| `CRAWL_PROGRESS` / `CRAWL_COMPLETE` / `CRAWL_ERROR_PAGE` | Message | `crawler.ts` -> `CrawlPanel.tsx`   | Streams progress, per-page errors, and final summary.              |
| `PING` / `REQUEST_AXE_SCAN`                              | Message | `crawler.ts` -> Background tab CS  | Checks content script readiness and runs page scan.                |
| `activeCrawl`, `lastCrawlResult`                         | Storage | `local`                            | Persists in-progress state and most recent completed crawl result. |

## Limits and edge cases

- **Hard limits (`src/background/crawler.ts`)**: `maxPages` 1–50, `MAX_QUEUE_SIZE = 50`, `PAGE_LOAD_TIMEOUT_MS = 15_000`, `PAGE_SCAN_TIMEOUT_MS = 30_000`, `BETWEEN_PAGES_DELAY_MS = 800`, 50 nodes per violation rule (`.slice(0, 50)`), single concurrent crawl.
- **Safety protections**: Destructive URLs in `DEFAULT_EXCLUDES` are always skipped; `<input value="...">` attributes are redacted by `scrubValueAttr`; non-`http:`/`https:` schemes are rejected by `normaliseUrl`; invalid regex patterns in `excludePatterns` fall back to plain substring matching.
- **No crawl history list**: Only `lastCrawlResult` is stored; starting a new crawl overwrites the previous result.

## Tests

- Unit: No dedicated unit test file for `src/background/crawler.ts`.
- E2E: `e2e/tests/crawl.spec.ts`, `e2e/tests/regressions.spec.ts` (H5, H7), `e2e/tests/export.spec.ts` (VPAT HTML from crawl).

## Source files

- `src/background/crawler.ts`
- `src/background/service-worker.ts`
- `src/sidepanel/CrawlTab.tsx`, `src/sidepanel/components/CrawlPanel.tsx`
- `src/shared/crawl.ts`, `src/shared/messages.ts`, `src/shared/score.ts`, `src/shared/violation-utils.ts`
