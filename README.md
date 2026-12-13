# A11y Simulator

A Manifest V3 browser extension for Chrome and Firefox that runs local WCAG accessibility audits (`axe-core` plus custom rules), renders non-destructive page simulation overlays, provides a manual audit checklist, crawls multiple pages on a site, and exports reports in Markdown, JSON, Compact JSON, CSV, and VPAT HTML formats.

---

## Features

### Page simulation tools

| Feature                        | Description                                                                                                                      | Docs                                                                         |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| **Tab Order Visualiser**       | Overlays numbered focus-sequence badges on visible focusable elements and flags positive `tabindex` and visual order jumps.      | [Tab Order Visualiser](docs/features/02-tab-order-visualiser.md)             |
| **Contrast Overlay**           | Highlights failing AA and AAA text contrast elements on the page with bounding boxes, toolbar filters, and suggested hex fixes.  | [Contrast Overlay](docs/features/03-contrast-overlay.md)                     |
| **Screen Reader Simulator**    | Speaks focused element name, ARIA role, heading level, and interactive states via the Web Speech API.                            | [Screen Reader Simulator](docs/features/04-screen-reader-simulator.md)       |
| **Keyboard-Only Mode**         | Blocks pointer events on page content, enforces focus rings, injects a skip link if absent, and shows a floating keyboard guide. | [Keyboard-Only Mode](docs/features/05-keyboard-only-mode.md)                 |
| **Focus Indicators**           | Marks focusable elements and highlights visible vs missing focus styles on `focusin`.                                            | [Focus Indicators](docs/features/06-focus-indicators.md)                     |
| **Reading Order**              | **Coming soon (disabled)** — UI switch is disabled and `ReadingOrderOverlay.enable()` is a no-op.                                | [Reading Order (Disabled)](docs/features/07-reading-order-disabled.md)       |
| **Colour Blindness Emulation** | Applies deuteranopia, protanopia, tritanopia, or achromatopsia visual filters with an on-page mode badge.                        | [Colour Blindness Emulation](docs/features/08-colour-blindness-emulation.md) |

### Other popup tools

| Feature                         | Description                                                                                                                  | Docs                                                                            |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| **Contrast Checker**            | Interactive foreground/background hex contrast calculator with WCAG AA/AAA/UI badges, colour swap, and `EyeDropper` support. | [Contrast Checker](docs/features/09-contrast-checker.md)                        |
| **Live Badge, Score & History** | Shows per-tab toolbar badge counts, popup severity breakdown, score (0–100) and grade (A–F), and per-URL scan history.       | [Live Badge, Score & History](docs/features/10-live-badge-score-and-history.md) |

### Side panel tabs

| Feature                              | Description                                                                                                                          | Docs                                                                                   |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| **WCAG Scanner & Violations Report** | Runs `axe-core` and custom rules, groups by WCAG 2.0/2.1/2.2 or component/page section, filters, highlights, and ignores violations. | [WCAG Scanner & Violations Report](docs/features/01-wcag-scanner-violations-report.md) |
| **ARIA Tree**                        | Displays an interactive accessibility tree (capped at 300 nodes / depth 6) with Smart, Issues only, and All filters.                 | [ARIA Tree](docs/features/11-aria-tree.md)                                             |
| **Score Tab**                        | Renders the circular score ring, severity penalty table, and per-page scan history with score deltas.                                | [Score Tab](docs/features/12-score-tab.md)                                             |
| **Site Crawler**                     | Crawls up to 50 pages in a background tab in BFS order with `robots.txt`, exclude patterns, and destructive-link guards.             | [Site Crawler](docs/features/13-site-crawler.md)                                       |
| **Manual Checklist**                 | 37 manual WCAG checks across 7 categories with per-URL progress tracking and reset.                                                  | [Manual Checklist](docs/features/14-manual-checklist.md)                               |

### Output features

| Feature                                     | Description                                                                                                                      | Docs                                                                                |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| **Export (Markdown, JSON, CSV, VPAT HTML)** | Copies audit summaries as Markdown, downloads JSON / Compact JSON / CSV reports, and exports standalone VPAT HTML crawl reports. | [Export: Markdown, Reports & VPAT](docs/features/15-export-markdown-report-vpat.md) |

### Code-fix suggestions

Supported violation cards include an expandable **How to fix** panel with copyable HTML, CSS, or JavaScript remediation snippets for 26 rules (guidance only, not automatic DOM edits). See [Code-Fix Suggestions](docs/features/17-code-fix-suggestions.md).

| Feature                        | Description                                                                                                                      | Docs                                                                         |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| **Tab Order Visualiser**       | Overlays numbered focus-sequence badges on visible focusable elements and flags positive `tabindex` and visual order jumps.      | [Tab Order Visualiser](docs/features/02-tab-order-visualiser.md)             |
| **Contrast Overlay**           | Highlights failing AA and AAA text contrast elements on the page with bounding boxes, toolbar filters, and suggested hex fixes.  | [Contrast Overlay](docs/features/03-contrast-overlay.md)                     |
| **Screen Reader Simulator**    | Speaks focused element name, ARIA role, heading level, and interactive states via the Web Speech API.                            | [Screen Reader Simulator](docs/features/04-screen-reader-simulator.md)       |
| **Keyboard-Only Mode**         | Blocks pointer events on page content, enforces focus rings, injects a skip link if absent, and shows a floating keyboard guide. | [Keyboard-Only Mode](docs/features/05-keyboard-only-mode.md)                 |
| **Focus Indicators**           | Marks focusable elements and highlights visible vs missing focus styles on `focusin`.                                            | [Focus Indicators](docs/features/06-focus-indicators.md)                     |
| **Reading Order**              | **Coming soon (disabled)** — UI switch is disabled and `ReadingOrderOverlay.enable()` is a no-op.                                | [Reading Order (Disabled)](docs/features/07-reading-order-disabled.md)       |
| **Colour Blindness Emulation** | Applies deuteranopia, protanopia, tritanopia, or achromatopsia visual filters with an on-page mode badge.                        | [Colour Blindness Emulation](docs/features/08-colour-blindness-emulation.md) |

### Other popup tools

| Feature                         | Description                                                                                                                  | Docs                                                                            |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| **Contrast Checker**            | Interactive foreground/background hex contrast calculator with WCAG AA/AAA/UI badges, colour swap, and `EyeDropper` support. | [Contrast Checker](docs/features/09-contrast-checker.md)                        |
| **Live Badge, Score & History** | Shows per-tab toolbar badge counts, popup severity breakdown, score (0–100) and grade (A–F), and per-URL scan history.       | [Live Badge, Score & History](docs/features/10-live-badge-score-and-history.md) |

### Side panel tabs

| Feature                              | Description                                                                                                                          | Docs                                                                                   |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| **WCAG Scanner & Violations Report** | Runs `axe-core` and custom rules, groups by WCAG 2.0/2.1/2.2 or component/page section, filters, highlights, and ignores violations. | [WCAG Scanner & Violations Report](docs/features/01-wcag-scanner-violations-report.md) |
| **ARIA Tree**                        | Displays an interactive accessibility tree (capped at 300 nodes / depth 6) with Smart, Issues only, and All filters.                 | [ARIA Tree](docs/features/11-aria-tree.md)                                             |
| **Score Tab**                        | Renders the circular score ring, severity penalty table, and per-page scan history with score deltas.                                | [Score Tab](docs/features/12-score-tab.md)                                             |
| **Site Crawler**                     | Crawls up to 50 pages in a background tab in BFS order with `robots.txt`, exclude patterns, and destructive-link guards.             | [Site Crawler](docs/features/13-site-crawler.md)                                       |
| **Manual Checklist**                 | 37 manual WCAG checks across 7 categories with per-URL progress tracking and reset.                                                  | [Manual Checklist](docs/features/14-manual-checklist.md)                               |

### Output features

| Feature                                     | Description                                                                                                                      | Docs                                                                                |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| **Export (Markdown, JSON, CSV, VPAT HTML)** | Copies audit summaries as Markdown, downloads JSON / Compact JSON / CSV reports, and exports standalone VPAT HTML crawl reports. | [Export: Markdown, Reports & VPAT](docs/features/15-export-markdown-report-vpat.md) |

### Code-fix suggestions

Supported violation cards include an expandable **How to fix** panel with copyable HTML, CSS, or JavaScript remediation snippets for 26 rules (guidance only, not automatic DOM edits). See [Code-Fix Suggestions](docs/features/17-code-fix-suggestions.md).

---

## Browser support

A11y Simulator runs in **Chrome** (using the native Side Panel via `side_panel`) and **Firefox** (`109.0+` per `public/manifest.firefox.json`, using the Sidebar via `sidebar_action`). No minimum Chrome version is declared in `public/manifest.json`. See [Chrome and Firefox Support](docs/features/16-chrome-and-firefox-support.md) for all platform differences.

---

## Architecture

The extension is split across three Manifest V3 runtime contexts: a background service worker (`src/background/`) that injects `axe-core`, updates badges/history, and runs the site crawler; an IIFE content script (`src/content/`) that runs custom DOM rules, observes mutations, builds the ARIA tree, and renders page overlays; and React 19 extension pages (`src/popup/` and `src/sidepanel/`) backed by shared TypeScript utilities (`src/shared/`). Contexts communicate through typed `chrome.runtime` / `chrome.tabs` messages and persist preferences in `chrome.storage.sync` and scan/crawl/checklist data in `chrome.storage.local`. See [docs/architecture.md](docs/architecture.md) for full details.

```text
src/
├── background/   # Service worker, axe-core scripting runner, multi-page crawler
├── content/      # Injected IIFE script, custom rules, overlays, simulators, ARIA tree, CSS
├── popup/        # React popup UI, settings, contrast checker, export utilities
├── sidepanel/    # React side panel / sidebar with 5 report tabs
└── shared/       # Constants, message types, storage, scoring, WCAG maps, code fixes, platform
```

```mermaid
flowchart LR
    Pages["Extension Pages (Popup & Side Panel / Sidebar)"]
    SW["Background Service Worker"]
    CS["Content Script (Isolated World IIFE)"]
    Storage[("chrome.storage (sync & local)")]
    DOM["Target Page DOM"]

    Pages <-->|"chrome.runtime / chrome.tabs messages"| SW
    Pages <-->|"chrome.tabs.sendMessage"| CS
    SW <-->|"chrome.scripting & chrome.tabs"| CS
    Pages <--> Storage
    SW <--> Storage
    CS <--> Storage
    CS <-->|"reads / overlays"| DOM
```

---

## Documentation

- [Architecture](docs/architecture.md) — Runtime contexts, message protocol, storage schema, scan/crawl lifecycles, build pipeline, and security model.
- [01 — WCAG Scanner & Violations Report](docs/features/01-wcag-scanner-violations-report.md) — `axe-core`, custom rules, WCAG 2.0/2.1/2.2 grouping, component/section views, highlighting, and ignore persistence.
- [02 — Tab Order Visualiser](docs/features/02-tab-order-visualiser.md) — Focusable element ordering, positive `tabindex` badges, and visual order mismatch detection.
- [03 — Contrast Overlay](docs/features/03-contrast-overlay.md) — On-page AA/AAA contrast boxes, inspector card, suggested fixes, and Escape dismissal sync.
- [04 — Screen Reader Simulator](docs/features/04-screen-reader-simulator.md) — Web Speech API focus announcements and platform-adjusted speech rate.
- [05 — Keyboard-Only Mode](docs/features/05-keyboard-only-mode.md) — Pointer blocking, keyboard activation, skip-link injection, and floating Keyboard Guide panel.
- [06 — Focus Indicators](docs/features/06-focus-indicators.md) — Focus ring tracking and missing focus-style detection via off-screen clone comparison.
- [07 — Reading Order (Disabled)](docs/features/07-reading-order-disabled.md) — Current disabled status ("Coming soon") and existing dormant overlay code.
- [08 — Colour Blindness Emulation](docs/features/08-colour-blindness-emulation.md) — Chrome SVG `feColorMatrix` filters and Firefox CSS approximations.
- [09 — Contrast Checker](docs/features/09-contrast-checker.md) — Popup foreground/background contrast calculator and `EyeDropper` integration.
- [10 — Live Badge, Score & History](docs/features/10-live-badge-score-and-history.md) — Toolbar badge states, score formula, severity breakdown, and 200-entry scan history.
- [11 — ARIA Tree](docs/features/11-aria-tree.md) — Collapsible accessibility tree with Smart/Issues/All filters and element highlighting.
- [12 — Score Tab](docs/features/12-score-tab.md) — Circular score badge, severity penalty table, and per-URL history deltas.
- [13 — Site Crawler](docs/features/13-site-crawler.md) — Multi-page background BFS crawler, `robots.txt`, safety excludes, and node scrubbing.
- [14 — Manual Checklist](docs/features/14-manual-checklist.md) — 37 manual WCAG checks across 7 categories persisted per normalised URL.
- [15 — Export: Markdown, Reports & VPAT](docs/features/15-export-markdown-report-vpat.md) — Clipboard Markdown, JSON / Compact JSON / CSV downloads, and VPAT HTML reports.
- [16 — Chrome and Firefox Support](docs/features/16-chrome-and-firefox-support.md) — Manifest differences, `platform.ts`, and target build/packaging pipeline.
- [17 — Code-Fix Suggestions](docs/features/17-code-fix-suggestions.md) — Copyable remediation snippets for 26 rules in `src/shared/code-fixes.ts`.
- [Multi-Page Crawl Reference](docs/crawl.md) — User guide and walkthrough for the site-wide crawler.
- [End-to-End Testing Guide](docs/testing.md) — Playwright E2E architecture, commands, fixtures, and conventions.

---

## Getting started

```bash
# 1 — Clone
git clone https://github.com/antaripdebgupta/a11y-simulator.git
cd a11y-simulator

# 2 — Install dependencies
npm install

# 3 — Build for Chrome (dist-chrome/) or Firefox (dist-firefox/)
npm run build:chrome
# or: npm run build:firefox
# or: npm run build:all
```

### Load the extension

- **Chrome**: Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the `dist-chrome/` folder.
- **Firefox**: Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select `dist-firefox/manifest.json`.

---

## Development

### Available scripts (`package.json`)

```bash
npm run dev            # Vite watch build for main bundle (vite build --watch)
npm run build          # Alias for npm run build:chrome
npm run build:chrome   # Build Chrome extension into dist-chrome/ and zip
npm run build:firefox  # Build Firefox extension into dist-firefox/ and zip
npm run build:all      # Build both Chrome and Firefox packages
npm run test           # Run Vitest unit and component tests
npm run e2e            # Run Playwright E2E suite against dist-chrome/
npm run e2e:smoke      # Run @smoke Playwright E2E tests
npm run e2e:ui         # Open Playwright interactive UI mode
npm run e2e:headed     # Run Playwright tests in headed mode
npm run lint           # Run ESLint on src and e2e
npm run type-check     # Run TypeScript strict checks on src, tests, and e2e
npm run format:check   # Check Prettier formatting
npm run format         # Format files with Prettier
```

Reload the extension in `chrome://extensions` (or `about:debugging`) after rebuilding.

---

## Privacy

- All accessibility scans, overlays, and report exports run locally inside the browser.
- User settings and feature toggles are stored in `chrome.storage.sync`; scan results, scan history, ignored violations, manual checklist progress, contrast checker colours, and the latest crawl result are stored in `chrome.storage.local`.
- The only network request performed by extension code is `fetch("${origin}/robots.txt")` in `src/background/crawler.ts` when crawling a site with **Respect robots.txt** enabled.

---

## Permissions

Permissions declared in `public/manifest.json` (Chrome):

| Permission                                                     | Used for                                                                                                                                          |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `activeTab`                                                    | Temporary access to the active tab when triggered from the popup or side panel.                                                                   |
| `storage`                                                      | Persisting settings (`chrome.storage.sync`) and scan/crawl/checklist/history state (`chrome.storage.local`).                                      |
| `sidePanel`                                                    | Opening the Chrome Side Panel (`chrome.sidePanel.open` in `src/shared/platform.ts`). Not requested in Firefox.                                    |
| `scripting`                                                    | Injecting `assets/axe.min.js` and running scan, link-extraction, and title scripts (`src/background/axe-runner.ts`, `src/background/crawler.ts`). |
| `tabs`                                                         | Querying active tabs, messaging content scripts, managing the crawler background tab, and cleaning up per-tab storage on navigation/close.        |
| `alarms`                                                       | Scheduling `intervalScan` periodic rescans and clearing legacy `sw-keepalive` (`src/background/service-worker.ts`).                               |
| `host_permissions` (`http://*/*`, `https://*/*`, `file://*/*`) | Allowing `chrome.scripting.executeScript` and crawler `/robots.txt` fetches on user-visited sites.                                                |

| Permission                                                     | Used for                                                                                                                                          |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `activeTab`                                                    | Temporary access to the active tab when triggered from the popup or side panel.                                                                   |
| `storage`                                                      | Persisting settings (`chrome.storage.sync`) and scan/crawl/checklist/history state (`chrome.storage.local`).                                      |
| `sidePanel`                                                    | Opening the Chrome Side Panel (`chrome.sidePanel.open` in `src/shared/platform.ts`). Not requested in Firefox.                                    |
| `scripting`                                                    | Injecting `assets/axe.min.js` and running scan, link-extraction, and title scripts (`src/background/axe-runner.ts`, `src/background/crawler.ts`). |
| `tabs`                                                         | Querying active tabs, messaging content scripts, managing the crawler background tab, and cleaning up per-tab storage on navigation/close.        |
| `alarms`                                                       | Scheduling `intervalScan` periodic rescans and clearing legacy `sw-keepalive` (`src/background/service-worker.ts`).                               |
| `host_permissions` (`http://*/*`, `https://*/*`, `file://*/*`) | Allowing `chrome.scripting.executeScript` and crawler `/robots.txt` fetches on user-visited sites.                                                |

---

## Known limitations

- Automated checks detect ~30% of WCAG issues; manual evaluation is still required.
- **Reading Order** is currently disabled in the popup (**Coming soon**).
- Screen Reader Simulator listens only to DOM `focusin` events and does not replace NVDA or VoiceOver (no virtual cursor or full ARIA spec support).
- ARIA Tree is capped at 300 nodes and depth 6; larger DOMs display a truncated view.
- Colour blindness emulation is a visual approximation, and Firefox uses CSS filter approximations instead of SVG `feColorMatrix`.
- Browser internal pages (`chrome://`, `chrome-extension://`, `edge://`, `about:`, `brave://`, `opera://`, `moz-extension://`) cannot be scanned.

---

## Contributing

```bash
git checkout -b feat/your-feature-name
npm install
npm run test
npm run type-check
npm run lint
```

---

## License

MIT © 2026
