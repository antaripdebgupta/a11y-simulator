# A11y Simulator Architecture

## Purpose and scope

A11y Simulator is a Manifest V3 browser extension for Chrome and Firefox that runs local WCAG accessibility audits (`axe-core` plus custom rules), renders non-destructive on-page accessibility visualisations, provides a manual audit checklist, crawls multiple pages on a site, and exports reports as Markdown, JSON, Compact JSON, CSV, and VPAT HTML. This document describes the runtime architecture, messaging protocol, storage schema, scan and crawl lifecycles, build pipeline, permissions model, error handling, and testing strategy as implemented in the repository.

## Folder structure

- `public/` — Chrome (`manifest.json`) and Firefox (`manifest.firefox.json`) MV3 manifests and extension icons (`icons/`).
- `scripts/` — Post-build packaging script (`finalize-build.js`) and zip helper (`build-zip.sh`).
- `src/background/` — Background service worker (`index.ts`, `service-worker.ts`), axe-core injection runner (`axe-runner.ts`), and multi-page crawler (`crawler.ts`).
- `src/content/` — Injected page content script (`index.ts`), custom rules and scan coordinator (`axe-runner.ts`), visual overlays, simulators, ARIA tree builder, component detector, highlighter, and injected CSS (`styles/`).
- `src/popup/` — React popup UI (`index.html`, `index.tsx`, `Popup.tsx`), popup components (`components/`), and export/colour/eyedropper utilities (`utils/`).
- `src/sidepanel/` — React side panel / Firefox sidebar UI (`index.html`, `index.tsx`, `SidePanel.tsx`), five tab views (`ViolationsTab`, `AriaTreeTab`, `ScoreTab`, `CrawlTab`, `ChecklistTab`), and child components (`components/`).
- `src/shared/` — Cross-context TypeScript modules for constants, messages, messaging helpers, storage wrappers, scoring, WCAG metadata, violation splitting, colour math, code-fix templates, checklist items, platform abstraction, and `RecoveryBoundary`.
- `tests/` — Vitest unit and component test suites (`accessibility/`, `background/`, `content/`, `popup/`, `shared/`, `sidepanel/`).
- `e2e/` — Playwright end-to-end test suite against `dist-chrome/` (`fixtures/`, `helpers/`, `pages/`, `data/`, `site/`, `tests/`).
- `docs/` — Architecture, feature guides (`features/`), crawler reference (`crawl.md`), and E2E testing guide (`testing.md`).

## System context

```mermaid
flowchart LR
    User["Developer / QA Engineer"]
    Browser["Chrome or Firefox Browser"]
    Ext["A11y Simulator Extension (MV3)"]
    TargetPage["Active Web Page DOM"]
    TargetSite["Crawled Site (robots.txt + pages)"]
    LocalFS["Local Downloads & Clipboard"]

    User -->|"opens popup / side panel"| Ext
    Ext -->|"injects scripts & overlays"| TargetPage
    Ext -->|"reads/writes settings & results"| Browser
    Ext -->|"fetches /robots.txt & opens background tab"| TargetSite
    Ext -->|"exports JSON/CSV/HTML/Markdown"| LocalFS
```

## Runtime contexts

The extension runs across three isolated browser contexts:

1. **Background service worker (`src/background/`)**: Built as an ES module (`background/index.js`). Registered via `background.service_worker` in Chrome (`public/manifest.json`) and `background.scripts` in Firefox (`public/manifest.firefox.json`). Owns `axe-core` injection into the page's `ISOLATED` world (`runAxeScanForTab`), action badge updates (`updateBadge`, `resetBadge`), `scanHistory` persistence (`updateScanHistory`), `chrome.alarms` interval scan scheduling, the single-instance site crawler (`startCrawl`, `stopCrawl`), `error_log` persistence, and `chrome.commands` keyboard shortcut handling (`toggle-sidepanel`).
2. **Content script (`src/content/`)**: Built as a single self-contained IIFE bundle (`content/index.js`) with six stylesheets in `content/styles/`. Runs at `document_idle` on `<all_urls>` with a duplicate-injection guard (`globalThis.__a11ySimLoaded`). Owns DOM observation (`MutationObserver`), custom accessibility rules (`src/content/axe-runner.ts`), framework component detection (`src/content/component-detector.ts`), on-page overlays and simulators (`tab-order.ts`, `contrast-overlay.ts`, `screen-reader.ts`, `keyboard-mode.ts`, `focus-indicators.ts`, `colour-blind.ts`, disabled `reading-order.ts`), element highlighting (`highlighter.ts`), ARIA tree generation (`aria-tree.ts`), and media playback suppression.
3. **Extension pages (`src/popup/`, `src/sidepanel/`)**: React 19 UI bundles (`popup/index.html`, `sidepanel/index.html`). Popup owns feature toggles, onboarding overlay, severity breakdown, contrast checker, settings view, and JSON/Compact JSON/CSV export triggers. Side Panel (Chrome `side_panel`) / Sidebar (Firefox `sidebar_action`) owns the five report tabs (Violations Report, ARIA Tree, Score, Crawl, Checklist), Markdown copy, and VPAT HTML export.

```mermaid
flowchart TD
    subgraph Pages["Extension Pages (React)"]
        Popup["Popup (src/popup/Popup.tsx)"]
        SidePanel["Side Panel / Sidebar (src/sidepanel/SidePanel.tsx)"]
    end

    subgraph SW["Background (src/background/)"]
        Worker["service-worker.ts"]
        BgAxe["axe-runner.ts (chrome.scripting)"]
        Crawler["crawler.ts"]
    end

    subgraph CS["Content Script (src/content/ - IIFE)"]
        ContentMain["index.ts (observers & router)"]
        ContentAxe["axe-runner.ts (custom rules)"]
        Overlays["Overlays & Simulators"]
        AriaTree["aria-tree.ts & highlighter.ts"]
    end

    Storage[("chrome.storage.local & sync")]
    DOM["Target Page DOM"]

    Popup -->|"chrome.tabs.sendMessage"| ContentMain
    Popup -->|"chrome.runtime.sendMessage"| Worker
    SidePanel -->|"chrome.tabs.sendMessage"| ContentMain
    SidePanel -->|"chrome.runtime.sendMessage"| Worker
    ContentMain -->|"chrome.runtime.sendMessage"| Worker
    Worker -->|"chrome.scripting.executeScript"| DOM
    Worker -->|"chrome.tabs.sendMessage"| ContentMain
    Worker --> BgAxe
    Worker --> Crawler
    ContentMain --> ContentAxe
    ContentMain --> Overlays
    ContentMain --> AriaTree
    Overlays --> DOM
    AriaTree --> DOM
    Popup <--> Storage
    SidePanel <--> Storage
    Worker <--> Storage
    ContentMain <--> Storage
```

## Message protocol

All typed message names are defined in `MessageType` (`src/shared/messages.ts`), plus string literals `PING`, `PING_SW`, and `RUN_SCAN`.

| Message type                                             | Sender                                                                        | Receiver                          | Purpose                                                                                                  |
| -------------------------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `PING`                                                   | Popup, `crawler.ts`                                                           | Content script                    | Checks whether the content script is loaded (`{ alive: true }`).                                         |
| `PING_SW`                                                | `CrawlPanel.tsx`                                                              | Service worker                    | Wakes suspended service worker before crawl start (`{ alive: true }`).                                   |
| `REQUEST_AXE_SCAN`                                       | Popup, SidePanel, `crawler.ts`, Content script                                | Content script / Service worker   | Triggers an axe-core + custom-rule scan on a tab and returns `{ violations, needsReview, tabId }`.       |
| `RUN_SCAN`                                               | Service worker (`intervalScan` alarm)                                         | Content script                    | Runs `runAndReportScan()` on the active interval-scan tab.                                               |
| `VIOLATION_COUNT`                                        | Content script                                                                | Service worker, Popup, SidePanel  | Reports completed scan count; service worker recalculates WCAG counts, score, delta, and updates badge.  |
| `SCAN_STARTED`                                           | Content script (Not confirmed in code as actively sent; handled by receivers) | Service worker, Popup, SidePanel  | Marks scanning state in UI.                                                                              |
| `SCAN_ERROR`                                             | Content script (`src/content/axe-runner.ts`)                                  | Popup, SidePanel                  | Surfaces scan execution errors in UI banners.                                                            |
| `AUTO_RESCAN_STARTED` / `AUTO_RESCAN_COMPLETE`           | Content script (`startPostLoadMutationObserver`)                              | Popup                             | Toggles the auto-rescanning indicator dot during the 10-second post-load observer window.                |
| `REQUEST_LATEST_RESULTS`                                 | SidePanel (`SidePanel.tsx`)                                                   | Service worker                    | Fetches cached `violations_<tabId>`, `needs_review_<tabId>`, and `violationCount_<tabId>` on panel open. |
| `TOGGLE_AXE`                                             | Popup (`WCAG_FEATURE`)                                                        | Content script                    | Sent by Popup settings toggle; no dedicated handler branch in `src/content/index.ts`.                    |
| `TOGGLE_TAB_ORDER`                                       | Popup (or Service worker relay)                                               | Content script                    | Enables/disables Tab Order badges (`renderTabOrder` / `clearTabOrder`).                                  |
| `TOGGLE_CONTRAST_OVERLAY`                                | Popup; Content script (`destroy()`)                                           | Content script; Service worker    | Toggles Contrast Overlay on page or syncs `contrastOverlayEnabled: false` on Escape/close.               |
| `TOGGLE_SCREEN_READER`                                   | Popup                                                                         | Content script                    | Enables/disables Screen Reader Simulator (`initScreenReader` / `destroyScreenReader`).                   |
| `TOGGLE_KEYBOARD_ONLY`                                   | Popup                                                                         | Content script                    | Enables/disables Keyboard-Only Mode (`enableKeyboardOnly` / `disableKeyboardOnly`).                      |
| `TOGGLE_FOCUS_INDICATORS`                                | Popup                                                                         | Content script                    | Enables/disables Focus Indicators (`enableFocusIndicators` / `disableFocusIndicators`).                  |
| `TOGGLE_READING_ORDER`                                   | Popup (disabled in UI)                                                        | Content script                    | Calls `readingOrderOverlay.enable()` (no-op) or `.disable()`.                                            |
| `SET_COLOUR_BLIND_MODE`                                  | Popup                                                                         | Content script                    | Applies or removes colour-blind SVG/CSS filter (`applyColourBlindFilter`).                               |
| `RESET_ALL_FEATURES`                                     | Popup (`handleResetSettings`)                                                 | Content script, Service worker    | Tears down all active features on page and clears action badge text.                                     |
| `HIGHLIGHT_ELEMENT`                                      | SidePanel (`ViolationCard`, `ViolationsTab`, `AriaTreeTab`)                   | Content script (`highlighter.ts`) | Scrolls to and highlights one or more CSS selectors for 2000 ms (toggles off if already highlighted).    |
| `REQUEST_ARIA_TREE`                                      | `AriaTreeTab.tsx`                                                             | Content script (`aria-tree.ts`)   | Builds and returns `AriaTreeNode[]` annotated with `violationSelectors`.                                 |
| `REQUEST_READING_ORDER_STATS`                            | `AriaTreeTab.tsx`                                                             | Content script                    | Polls `{ total, mismatches, active }` every 1500 ms while visible.                                       |
| `START_CRAWL` / `STOP_CRAWL`                             | `CrawlPanel.tsx`                                                              | Service worker (`crawler.ts`)     | Starts a site crawl (single-instance guard) or requests a graceful stop.                                 |
| `CRAWL_PROGRESS` / `CRAWL_COMPLETE` / `CRAWL_ERROR_PAGE` | `crawler.ts`                                                                  | `CrawlPanel.tsx`                  | Streams per-page progress, per-page errors, and final crawl summary/pages.                               |
| `LOG_ERROR`                                              | `RecoveryBoundary.tsx`                                                        | Service worker                    | Appends UI crash details to `error_log` in `chrome.storage.local` (last 20 entries).                     |
| `EXTENSION_UPDATING`                                     | Service worker (`chrome.runtime.onUpdateAvailable`)                           | Content script                    | Tears down all features and shows the reload toast (`showUpdateToast`).                                  |
| `POPUP_OPENED` / `SIDEPANEL_OPENED` / `CONTENT_ACTION`   | Defined in `MessageType`                                                      | Service worker / Content script   | Handled as no-op ack (`POPUP_OPENED`/`SIDEPANEL_OPENED`) or `scheduleRescan()` (`CONTENT_ACTION`).       |

## Storage design

### `chrome.storage.sync`

- **Feature toggles**: `axeEnabled`, `tabOrderEnabled`, `contrastOverlayEnabled`, `screenReaderEnabled`, `keyboardOnlyEnabled`, `focusIndicatorsEnabled`, `readingOrderEnabled`, `colourBlindMode` (`'none' | 'deuteranopia' | 'protanopia' | 'tritanopia' | 'achromatopsia'`).
- **User settings** (`DEFAULT_SETTINGS` in `src/shared/constants.ts`): `showBadgeCount` (`true`), `autoScan` (`true`), `persistLastScan` (`true`), `minSeverity` (`'minor'`), `intervalScanEnabled` (`false`), `intervalScanSeconds` (`30`, clamped `5`–`300`).

### `chrome.storage.local`

- **Per-tab scan data** (cleaned up on `chrome.tabs.onRemoved` and optionally on navigation if `persistLastScan === false`): `violations_<tabId>`, `needs_review_<tabId>`, `violationCount_<tabId>`.
- **Latest scan summary**: `a11y_violation_count`, `a11y_severity_counts`, `a11y_score`, `a11y_grade`, `a11y_score_label`, `a11y_best_practice_count`, `a11y_total_count`, `previousViolationCount`, `lastDeltaDirection`.
- **History and state**: `scanHistory` (`ScanHistoryEntry[]`, capped at `MAX_HISTORY_PER_URL = 10` and `MAX_HISTORY_TOTAL = 200`), `onboarding_complete` (`false` on first install via `chrome.runtime.onInstalled`), `ignoredViolations` (`Record<selector, ruleId[]>`), `checklistState` (`Record<normalisedUrl, Record<itemId, boolean>>`), `contrast-colours` (`{ fg, bg }`), `ariaTreeFilterMode` (`'smart' | 'issues' | 'all'`), `intervalScanTabId`, `activeCrawl`, `lastCrawlResult`, `error_log` (last 20 entries).

## Scan lifecycle end to end

```mermaid
sequenceDiagram
    participant Page as "Target Page DOM"
    participant CS as "Content Script (index.ts + axe-runner.ts)"
    participant SW as "Service Worker (service-worker.ts + axe-runner.ts)"
    participant Store as "chrome.storage.local"

    Page->>CS: "document_idle (autoScan !== false) or REQUEST_AXE_SCAN"
    CS->>SW: "REQUEST_AXE_SCAN { tabId }"
    SW->>SW: "resetBadge(tabId) and deduplicate activeTabScans"
    SW->>Page: "chrome.scripting.executeScript (probe & inject assets/axe.min.js once)"
    SW->>Page: "chrome.scripting.executeScript (axe.run + synthetic checks)"
    Page-->>SW: "{ violations, needsReview }"
    SW->>SW: "Filter by minSeverity, splitViolations, computeScore"
    SW->>Store: "Write violations_<tabId>, a11y_*, scanHistory"
    SW->>SW: "updateBadge(tabId, wcagCount)"
    SW-->>CS: "{ violations, needsReview, tabId }"
    CS->>Page: "detectComponent + 19 custom content rules"
    CS->>Store: "Overwrite violations_<tabId> & needs_review_<tabId>"
    CS->>SW: "VIOLATION_COUNT { count }"
    SW->>Store: "Recompute WCAG counts, score, delta from violations_<tabId>"
    SW->>SW: "updateBadge(tabId, wcagCount)"
```

## Crawl lifecycle

`startCrawl` (`src/background/crawler.ts`) enforces a single active crawl (`getCrawlStatus() === 'running'` rejects concurrent starts), validates and normalises the seed URL (`http:`/`https:` only, fragments stripped), checks `/robots.txt` when `respectRobotsTxt` is true, and opens one background tab (`active: false`, starting at `about:blank`). In a BFS loop (capped by `config.maxPages <= 50` and `MAX_QUEUE_SIZE = 50`), each page is loaded (`PAGE_LOAD_TIMEOUT_MS = 15_000`), verified ready via `PING` (with `content/index.js` fallback injection after `2000 ms`), scanned via `REQUEST_AXE_SCAN` (`PAGE_SCAN_TIMEOUT_MS = 30_000`, retried 2× Chrome / 3× Firefox on connection errors), stripped to at most 50 nodes per rule with `scrubValueAttr` applied to opening tags, and queried for `<a href>` links filtered against `DEFAULT_EXCLUDES` (`/logout`, `/signout`, `/sign-out`, `/log-out`, `/delete`, `/unsubscribe`), user `excludePatterns`, same-domain/subdomain rules, and `robots.txt`. A `800 ms` delay separates pages. The `finally` block always removes the background tab, saves `lastCrawlResult`, clears `activeCrawl`, and broadcasts `CRAWL_COMPLETE`. See [docs/crawl.md](crawl.md) and [docs/features/13-site-crawler.md](features/13-site-crawler.md).

## Build and packaging flow

```mermaid
flowchart LR
    Src["src/ + public/"]
    ViteMain["vite build (vite.config.ts)"]
    ViteContent["vite build --config vite.content.config.ts"]
    Finalize["node scripts/finalize-build.js chrome|firefox"]
    DistChrome["dist-chrome/ + a11y-simulator-chrome-v1.0.0.zip"]
    DistFirefox["dist-firefox/ + a11y-simulator-firefox-v1.0.0.zip"]

    Src -->|"popup, sidepanel, background, axe.min.js"| ViteMain
    ViteMain -->|"moves HTML from dist/src/* to dist/*"| ViteContent
    Src -->|"content/index.ts (IIFE) + 6 CSS files"| ViteContent
    ViteContent --> Finalize
    Finalize -->|"BUILD_TARGET=chrome + public/manifest.json"| DistChrome
    Finalize -->|"BUILD_TARGET=firefox + public/manifest.firefox.json"| DistFirefox
```

`vite.config.ts` injects `__BUILD_TARGET__` and `__AXE_VERSION__` (read from `axe-core/package.json`) and moves compiled HTML into `dist/popup/index.html` and `dist/sidepanel/index.html`. `vite.content.config.ts` compiles `src/content/index.ts` as an IIFE (`content/index.js`) with `emptyOutDir: false` and copies the six stylesheets from `src/content/styles/`. `scripts/finalize-build.js` copies the target manifest, deletes any stray `manifest.firefox.json`, renames `dist/` to `dist-chrome/` or `dist-firefox/`, and creates the release zip.

## Security and permissions model

| Permission         | Manifests                                                                              | Confirmed usage in code                                                                                                                        |
| ------------------ | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `activeTab`        | Chrome, Firefox                                                                        | Grants temporary access to the active tab when invoked from popup/side panel.                                                                  |
| `storage`          | Chrome, Firefox                                                                        | Persists settings/toggles (`chrome.storage.sync`) and scan/crawl/checklist/history data (`chrome.storage.local`).                              |
| `sidePanel`        | Chrome only                                                                            | Opens Chrome Side Panel via `chrome.sidePanel.open({ tabId })` (`src/shared/platform.ts`).                                                     |
| `scripting`        | Chrome, Firefox                                                                        | Injects `assets/axe.min.js` and runs scan/link/title scripts (`src/background/axe-runner.ts`, `src/background/crawler.ts`).                    |
| `tabs`             | Chrome, Firefox                                                                        | Queries active tabs, sends tab messages, creates/updates/removes the crawler background tab, listens to `onUpdated`/`onRemoved`/`onActivated`. |
| `alarms`           | Chrome, Firefox                                                                        | Schedules `intervalScan` periodic rescans and clears legacy `sw-keepalive` (`src/background/service-worker.ts`).                               |
| `host_permissions` | Chrome: `http://*/*`, `https://*/*`, `file://*/*`; Firefox: `<all_urls>`, `file://*/*` | Required for `chrome.scripting.executeScript` and `crawler.ts` `robots.txt` fetches across user-visited sites.                                 |

Extension pages enforce `content_security_policy.extension_pages`: `script-src 'self'; object-src 'self'`. All user/page strings interpolated into exported VPAT HTML are escaped via `escHtml` (`src/popup/utils/exportVpat.ts`), and crawled `<input value="...">` attributes are redacted via `scrubValueAttr` (`src/background/crawler.ts`).

## Error handling and timeouts

- **React boundaries**: `RecoveryBoundary` (`src/shared/RecoveryBoundary.tsx`) wraps individual popup sections and side panel tabs, provides a Retry button and Copy error action, and logs crashes to `error_log` via `LOG_ERROR`. `ErrorBoundary` (`src/sidepanel/components/ErrorBoundary.tsx`) wraps the full Side Panel root.
- **Orphaned extension context**: `isOrphanedError` (`src/shared/utils.ts`) detects `extension context invalidated` / `receiving end does not exist` / `could not establish connection`; content script tears down active features and renders a 12-second reload toast (`showUpdateToast`).
- **Key timeouts**: `MESSAGE_TIMEOUT = 5000 ms` (`src/shared/constants.ts`), `RESCAN_DEBOUNCE_MS = 500 ms` & `MIN_RESCAN_GAP_MS = 4000 ms` (`src/content/index.ts`), post-load observer auto-disconnect `10_000 ms` (`src/content/index.ts`), `waitForAxeIdle` default `10_000 ms` (`src/content/axe-runner.ts`), `PAGE_LOAD_TIMEOUT_MS = 15_000 ms`, `PAGE_SCAN_TIMEOUT_MS = 30_000 ms`, `robots.txt` fetch `5_000 ms`, `waitForContentScript` `6000 ms` (Chrome) / `15000 ms` (Firefox) (`src/background/crawler.ts`).

## Testing strategy

- **Unit and component tests (`tests/`)**: Vitest (`vitest.config.ts`, `jsdom` environment, React Testing Library) covers content rules, visual overlays, ARIA utils, component detection, service worker badge/message helpers, export utilities, `OnboardingOverlay`, `RecoveryBoundary`, blocked side-panel state, and self-audit checks (`npm run test`).
- **End-to-end tests (`e2e/`)**: Playwright Test (`e2e/playwright.config.ts`) loads `dist-chrome/` in persistent Chromium contexts against local static HTML fixtures (`e2e/site/`) with a localhost-only request guard (`npm run e2e`, `npm run e2e:smoke`). See [docs/testing.md](testing.md).

## Source files

- `public/manifest.json`, `public/manifest.firefox.json`
- `package.json`, `vite.config.ts`, `vite.content.config.ts`, `vitest.config.ts`, `scripts/finalize-build.js`
- `src/background/index.ts`, `src/background/service-worker.ts`, `src/background/axe-runner.ts`, `src/background/crawler.ts`
- `src/content/index.ts`, `src/content/axe-runner.ts`, `src/content/component-detector.ts`, `src/content/aria-tree.ts`, `src/content/highlighter.ts`
- `src/popup/Popup.tsx`, `src/popup/utils/exportReport.ts`, `src/popup/utils/exportVpat.ts`
- `src/sidepanel/SidePanel.tsx`, `src/sidepanel/components/ErrorBoundary.tsx`
- `src/shared/constants.ts`, `src/shared/messages.ts`, `src/shared/messaging.ts`, `src/shared/platform.ts`, `src/shared/RecoveryBoundary.tsx`, `src/shared/storage.ts`, `src/shared/utils.ts`
