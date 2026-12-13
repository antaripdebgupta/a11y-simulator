# Export: Markdown, Reports (JSON / Compact JSON / CSV), and VPAT HTML

## Overview

A11y Simulator supports three export workflows for sharing audit findings in tickets, spreadsheets, and conformance reviews: copying the active page's findings as Markdown from the Side Panel, downloading single-page JSON / Compact JSON / CSV reports from the Popup, and downloading a standalone VPAT HTML conformance report from a completed site crawl.

## How to use it

- **Copy as Markdown**: Open the Side Panel on a scanned page and click **Copy as Markdown** in the header. The button displays **Copied!** on success or **Failed — try again** if clipboard access is denied.
- **Report Export (JSON, Compact JSON, CSV)**: Open the Popup on a scanned page, click the **Export report** icon button in the footer, and choose **Export JSON**, **Export Compact JSON**, or **Export CSV**.
- **VPAT HTML Export**: Complete a crawl in the Side Panel's **Crawl** tab (see [13-site-crawler.md](13-site-crawler.md)) and click **Export Report** (`Export accessibility report as HTML`) to download a standalone `.html` file.

## How it works

### Copy as Markdown

`src/sidepanel/components/CopyMarkdownButton.tsx` calls `exportAsMarkdown(violations, pageUrl, scanTime ?? new Date(), needsReview)` from `src/popup/utils/exportReport.ts` and writes the string via `navigator.clipboard.writeText(markdown)`. The Markdown output begins with `## Accessibility Report`, includes page URL, timestamp, browser (`IS_FIREFOX ? 'Firefox' : 'Chrome'`), `axe-core`, score/grade/formula, severity counts, tables grouped by severity (`Critical`, `Serious`, `Moderate`, `Minor`), Best Practice and Needs Review sections, and escapes `<` and `>` inside text via `escapeHtmlInText`. Button state resets to `'idle'` after `2000 ms`.

### Report Export (JSON, Compact JSON, CSV)

`src/popup/Popup.tsx` wires the three menu items to `exportAsJSON`, `exportAsCompact`, and `exportAsCSV` in `src/popup/utils/exportReport.ts`. Each function reads `violations_<tabId>` and `needs_review_<tabId>` from `chrome.storage.local` for the active tab, computes WCAG-only score and summary via `splitViolations`, `countsFromViolations`, and `computeScore`, builds the formatted payload, and calls `triggerDownload(content, filename, mimeType)` (creates a `Blob`, temporary `<a download>`, clicks it, and revokes the object URL):

- **JSON (`exportAsJSON`)**: Filename `a11y-report-{hostname}-{YYYY-MM-DD}.json`. Contains `url`, `timestamp`, `browser`, `axeVersion` (`__AXE_VERSION__`), `score`, `summary`, severity-sorted `violations` (enriched with `wcagLevel`, `contrastRatio`, `fgColor`, `bgColor`, `component`, `framework`), and `needsReview`.
- **Compact JSON (`exportAsCompact`)**: Filename `a11y-report-compact-{hostname}-{YYYY-MM-DD}.json`. Deduplicates identical fix messages per rule (`buildCompactViolations`) and trims HTML examples to 100 characters.
- **CSV (`exportAsCSV`)**: Filename `a11y-report-{hostname}-{YYYY-MM-DD}.csv`. Outputs a quoted summary block (`\r\n` line endings), score rows, a 14-column violations table, and an optional `--- NEEDS REVIEW ---` table.

### VPAT HTML Export

`src/sidepanel/components/CrawlPanel.tsx` calls `exportVpat(summary, pages, IS_FIREFOX ? 'Firefox' : 'Chrome')` in `src/popup/utils/exportVpat.ts` (`exportSinglePageVpat` also exists in `exportVpat.ts` but is not wired to a UI button). `exportVpat` evaluates 51 WCAG 2.1/2.2 Level A and AA criteria (`WCAG_CRITERIA`, mapped via `RULE_TO_WCAG`) into `Supports`, `Partially Supports (K/N pages)`, or `Does Not Support`, generates a self-contained HTML document with an SVG score ring, severity breakdown bar, top 5 issues, pages overview table, collapsible WCAG conformance tables, and per-page expandable element-detail rows (`element-detail-row`), escapes all dynamic strings with `escHtml`, and downloads `vpat-{safeHostname}-{YYYY-MM-DD}.html` via `triggerDownload`.

## High-level design

```mermaid
flowchart TD
    Local[("chrome.storage.local (violations_<tabId>, needs_review_<tabId>, lastCrawlResult)")]
    Popup["Popup Export Menu (Popup.tsx)"] -->|"exportAsJSON / exportAsCompact / exportAsCSV"| ExpRep["src/popup/utils/exportReport.ts"]
    SP["SidePanel Header (CopyMarkdownButton.tsx)"] -->|"exportAsMarkdown"| ExpRep
    Crawl["CrawlPanel.tsx (Export Report)"] -->|"exportVpat"| ExpVpat["src/popup/utils/exportVpat.ts"]
    Local --> ExpRep
    Local --> ExpVpat
    ExpRep -->|"triggerDownload"| Download["Browser Download (.json / .csv)"]
    ExpRep -->|"navigator.clipboard.writeText"| Clip["System Clipboard (.md)"]
    ExpVpat -->|"triggerDownload"| VpatFile["Browser Download (vpat-*.html)"]
```

## Messages and storage

| Item                                         | Kind    | Area / Direction | Purpose                                                         |
| -------------------------------------------- | ------- | ---------------- | --------------------------------------------------------------- |
| None                                         | Message | —                | Reads directly from component props and `chrome.storage.local`. |
| `violations_<tabId>`, `needs_review_<tabId>` | Storage | `local`          | Source data for JSON, Compact JSON, and CSV exports.            |
| `lastCrawlResult`                            | Storage | `local`          | Restores crawl `summary` and `pages` used by VPAT HTML export.  |

## Limits and edge cases

- **XSS escaping in VPAT HTML**: All page titles, URLs, selectors, HTML snippets, and rule descriptions are passed through `escHtml` (`&`, `<`, `>`, `"`, `'`) before HTML interpolation.
- **Missing node data**: If `exportVpat` is given old crawl results without per-node details, it logs a warning and renders a fallback row instructing the user to re-run the crawl.
- **Clipboard denial**: `CopyMarkdownButton` catches `navigator.clipboard.writeText` errors, logs `console.error`, and transitions to `'error'` (`Failed — try again`) for `2000 ms` without crashing.
- **Disabled state**: **Copy as Markdown** is disabled when `violations.length === 0`, while scanning, or on blocked pages; **Export Report** in `CrawlPanel` is disabled when `!summary || pages.length === 0`.

## Tests

- Unit: `tests/popup/exportReport.test.ts`, `tests/popup/exportVpat.test.ts`
- E2E: `e2e/tests/export.spec.ts` (JSON, Compact JSON, CSV, blocked download, VPAT HTML + XSS escape check), `e2e/tests/sidepanel.spec.ts` (Copy as Markdown success and denied paths)

## Source files

- `src/popup/utils/exportReport.ts`
- `src/popup/utils/exportVpat.ts`
- `src/popup/Popup.tsx`
- `src/sidepanel/components/CopyMarkdownButton.tsx`
- `src/sidepanel/components/CrawlPanel.tsx`
- `src/shared/score.ts`, `src/shared/violation-utils.ts`, `src/shared/platform.ts`
