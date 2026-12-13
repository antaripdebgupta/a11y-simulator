# WCAG Scanner and Violations Report

## Overview

The WCAG Scanner runs `axe-core` together with custom DOM rules on the active page and displays results in the Side Panel's **Violations Report** tab. Violations are grouped by WCAG 2.0, 2.1, or 2.2 success criterion (By Rule view) or by detected React/Vue/Angular component or page section (By Component view). Users can filter by impact severity, search by rule ID or description, inspect Needs Review and Best Practice items separately, highlight offending elements on the page, and ignore specific violations per selector.

## How to use it

1. Navigate to any `http://`, `https://`, or `file://` page. With **Auto-scan on page load** enabled (default), scanning starts automatically at `document_idle`.
2. Click the extension icon to view the summary count and severity breakdown in the popup, or open **Settings** to toggle **Auto-scan on page load**, set **Minimum severity to report** (`minor`, `moderate`, `serious`, `critical`), or configure **Scan on interval** (5–300 seconds).
3. Click **Open Full Report** in the popup (or press `Ctrl+Shift+Y` / `Command+Shift+Y` in Chrome, `Alt+Shift+A` in Firefox) to open the **Violations Report** tab.
4. Use the filter bar (`All`, `Critical`, `Serious`, `Moderate`, `Minor`, `Best Practice`, `Needs Review`), the search input, and the **By Rule** / **By Component** toggle to inspect findings.
5. Click **Highlight** on a card (or **Highlight all N elements** in a section card) to scroll to and outline elements on the page, or click **Ignore** / **Unignore** to hide or restore a violation.

## How it works

1. **Trigger and injection**: `src/content/index.ts` (`runAndReportScan`) calls `requestAxeScanForCurrentTab` (`src/content/axe-runner.ts`), which sends `REQUEST_AXE_SCAN` to `src/background/service-worker.ts` (`handleAxeScanRequest`). `runAxeScanForTab` (`src/background/axe-runner.ts`) deduplicates concurrent scans via `activeTabScans`, probes the tab's `ISOLATED` world for `globalThis.axe.run`, and injects `assets/axe.min.js` once per page load via `chrome.scripting.executeScript`.
2. **axe-core and background synthetic checks**: `axe.run()` runs with tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22a`, `wcag22aa`, and `best-practice`, excluding simulator DOM nodes (`[data-a11y-simulator]`, `[data-a11y-overlay]`, `.a11y-reading-order-overlay`, `.a11y-tab-order-badge`, `#a11y-sr-root`, `#a11y-filter-svg`, `#a11y-highlighter-style`). `src/background/axe-runner.ts` also extracts contrast-uncertain `incomplete` items into `needsReview` and appends synthetic background checks (`video-caption`, `video-autoplay-audio`, `valid-lang-missing`, `css-animation-no-stop`, `color-only-meaning`).
3. **Filtering and custom content-script rules**: `service-worker.ts` filters axe-core results by `meetsThreshold(v.impact, minSeverity)`. Back in the content script, `requestAxeScanForCurrentTab` enriches each node with `detectComponent` (`src/content/component-detector.ts`: checks React fiber keys `__reactFiber$`/`__reactInternalInstance$`/`_reactFiber`/`__reactFiber` and `_debugSource`, Vue 3 `__vueParentComponent` and Vue 2 `__vue__`, and Angular `__ngContext__` custom element tags, up to `MAX_ANCESTOR_DEPTH = 25` with a `WeakMap` cache) and appends custom rules: `svg-img-alt`, `placeholder-label-only`, `role-button-keyboard`, `focus-style-removed`, `label-for-id-mismatch`, `radio-buttons-ungrouped`, `fieldset-missing-legend`, `link-opens-new-window`, `text-spacing-whitespace`, `viewport-text-resize`, `select-options-grouped`, `table-headers-exists`, `color-contrast-unknown` (routed to `needsReview`), `autocomplete-missing`, `skip-link-functional`, `heading-hierarchy-skip`, `aria-label-matches-visible-text`, `link-text-generic`, `focus-order-dom-visual-mismatch`, plus `findMissedContrastElements` (including same-origin iframes, SVG text, placeholders, and `::before`/`::after` pseudos).
4. **Grouping and views (`src/sidepanel/ViolationsTab.tsx`)**:
   - **WCAG 2.0 / 2.1 / 2.2 grouping**: `extractWcagTag` maps each rule via `getCriterionForRule` and `getWcagVersion` (`src/shared/wcag-criteria.ts`) to display `WCAG X.Y.Z` headers and `WCAG 2.0` / `2.1` / `2.2` version badges.
   - **Best Practice and Needs Review**: `splitViolations` (`src/shared/wcag-criteria.ts`) separates best-practice rules (`BEST_PRACTICE_RULES` and `best-practice` tag) from WCAG rules while promoting rules in `PROMOTE_TO_WCAG_IDS` or rules carrying a `wcag\d{3,4}` tag. Best-practice rules appear only under the **Best Practice** filter; `needsReview` items appear under **Needs Review**.
   - **By Rule vs By Component**: By Rule groups cards by WCAG criterion sorted by impact (`critical`, `serious`, `moderate`, `minor`). By Component groups nodes by `componentName` (`ComponentGroupCard.tsx`); when every node resolves to `Unknown Component` (`isAllUnknownComponents`), `ViolationsTab` falls back to semantic page-section grouping (`getSectionLabel`: Navigation, Form Controls, Links, Images, Media, Tables, Headings, Embedded Content, Page Root, Other) with section filter pills and **Highlight all** buttons.
   - **Highlight and Ignore**: `HIGHLIGHT_ELEMENT` is handled by `src/content/highlighter.ts` (outlines elements for `HIGHLIGHT_DURATION_MS = 2000`, scrolls the first into view, and toggles off if already highlighted). `ViolationCard.tsx` toggles ignore entries in `chrome.storage.local.ignoredViolations` (`selector -> ruleId[]`) and dispatches `a11y:ignored-updated`.

## High-level design

```mermaid
sequenceDiagram
    participant SP as "SidePanel / ViolationsTab"
    participant CS as "Content Script (index.ts + axe-runner.ts)"
    participant SW as "Service Worker (service-worker.ts + axe-runner.ts)"
    participant Store as "chrome.storage.local"

    SP->>SW: "REQUEST_LATEST_RESULTS"
    SW->>Store: "get violations_<tabId>, needs_review_<tabId>"
    SW-->>SP: "Cached results (or null -> trigger REQUEST_AXE_SCAN)"
    CS->>SW: "REQUEST_AXE_SCAN"
    SW->>SW: "runAxeScanForTab (inject axe.min.js + axe.run)"
    SW-->>CS: "Filtered axe results"
    CS->>CS: "detectComponent + custom rules"
    CS->>Store: "set violations_<tabId>, needs_review_<tabId>"
    CS->>SW: "VIOLATION_COUNT"
    Store-->>SP: "chrome.storage.onChanged updates ViolationsTab"
    SP->>CS: "HIGHLIGHT_ELEMENT { selector | selectors }"
```

## Messages and storage

| Item                                                                                       | Kind    | Area / Direction                   | Purpose                                                               |
| ------------------------------------------------------------------------------------------ | ------- | ---------------------------------- | --------------------------------------------------------------------- |
| `REQUEST_AXE_SCAN`                                                                         | Message | Popup/SidePanel/CS -> CS/SW        | Starts a scan and returns violations and needsReview.                 |
| `RUN_SCAN`                                                                                 | Message | SW -> CS                           | Triggers full scan and `VIOLATION_COUNT` reporting on interval alarm. |
| `VIOLATION_COUNT`                                                                          | Message | CS -> SW / Popup / SidePanel       | Syncs WCAG count, severity counts, score, and badge.                  |
| `REQUEST_LATEST_RESULTS`                                                                   | Message | SidePanel -> SW                    | Loads cached scan results for the active tab.                         |
| `HIGHLIGHT_ELEMENT`                                                                        | Message | SidePanel -> CS (`highlighter.ts`) | Highlights one or more selectors on the page.                         |
| `SCAN_ERROR` / `AUTO_RESCAN_STARTED` / `AUTO_RESCAN_COMPLETE`                              | Message | CS -> Popup / SidePanel            | Reports scan errors and post-load rescan activity.                    |
| `violations_<tabId>`, `needs_review_<tabId>`, `violationCount_<tabId>`                     | Storage | `local`                            | Per-tab enriched violations, needs-review items, and count.           |
| `ignoredViolations`                                                                        | Storage | `local`                            | Map of CSS selector to ignored rule IDs.                              |
| `autoScan`, `persistLastScan`, `minSeverity`, `intervalScanEnabled`, `intervalScanSeconds` | Storage | `sync`                             | Scanner trigger and filtering preferences.                            |

## Limits and edge cases

- **Protected URLs**: `SidePanel.tsx` blocks scanning on `chrome://`, `chrome-extension://`, `edge://`, `about:`, `brave://`, `opera://`, and `moz-extension://` prefixes. `src/background/axe-runner.ts` returns `[]` on `chrome://` and `edge://`.
- **Rescan throttling and media suppression**: `src/content/index.ts` enforces `RESCAN_DEBOUNCE_MS = 500`, `MIN_RESCAN_GAP_MS = 4000`, ignores extension-owned DOM nodes (`isExtensionNode`), suppresses rescans while any `HTMLMediaElement` is playing, and disconnects `postLoadObserver` after `10000 ms`.
- **False-positive protections**: `isSuspiciousLightOnWhite` (`src/shared/utils.ts`) routes light-on-white contrast traversal failures (ratio `<= 1.5`, background luminance `> 0.85`, foreground luminance `> 0.7`) to `needsReview` instead of confirmed violations. `findMissedContrastElements` caps candidates (500 general elements, 100 SVG texts, 100 placeholders, 200 pseudos, 10 same-origin iframes × 100 elements).
- **`minSeverity` scope**: `src/background/service-worker.ts` applies `meetsThreshold` to axe-core results; `src/content/axe-runner.ts` appends custom content-script rules without re-filtering by `minSeverity`.
- **Automated coverage disclaimer**: UI text notes automated checks detect ~30% of WCAG issues; manual testing is still required.

## Tests

- Unit: `tests/content/axe-runner.test.ts`, `tests/content/wcag-scanner.test.ts`, `tests/content/custom-rules.test.ts`, `tests/content/new-custom-rules.test.ts`, `tests/content/component-detector.test.ts`, `tests/content/fieldset-missing-legend.test.ts`, `tests/content/focus-obscured-sticky.test.ts`, `tests/content/link-opens-new-window.test.ts`, `tests/content/radio-buttons-ungrouped.test.ts`, `tests/content/select-options-grouped.test.ts`, `tests/content/table-headers-exists.test.ts`, `tests/content/text-spacing-whitespace.test.ts`, `tests/content/viewport-text-resize.test.ts`, `tests/shared/violation-utils.test.ts`, `tests/sidepanel/blocked-state.test.tsx`.
- E2E: `e2e/tests/scan.spec.ts`, `e2e/tests/sidepanel.spec.ts`, `e2e/tests/regressions.spec.ts`, `e2e/tests/lifecycle.spec.ts`.

## Source files

- `src/background/service-worker.ts`, `src/background/axe-runner.ts`
- `src/content/index.ts`, `src/content/axe-runner.ts`, `src/content/component-detector.ts`, `src/content/highlighter.ts`
- `src/sidepanel/SidePanel.tsx`, `src/sidepanel/ViolationsTab.tsx`, `src/sidepanel/components/FilterBar.tsx`, `src/sidepanel/components/ViolationCard.tsx`, `src/sidepanel/components/ComponentGroupCard.tsx`
- `src/shared/wcag-criteria.ts`, `src/shared/violation-utils.ts`, `src/shared/constants.ts`, `src/shared/utils.ts`
