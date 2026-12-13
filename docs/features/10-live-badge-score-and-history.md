# Live Badge, Score, and Scan History

## Overview

A11y Simulator displays the active tab's live WCAG violation count on the browser toolbar action badge, shows a colour-coded count banner and four-cell severity breakdown inside the popup, computes an automated accessibility score (0–100) and letter grade (A–F), and records per-URL scan history so users can track improvements or regressions over time.

## How to use it

1. Pin the extension icon to the browser toolbar to see the live per-tab badge count (`""` when 0, `1`–`99`, `99+` above 99, or `...` while a page is loading with `autoScan` and `showBadgeCount` enabled).
2. Open the popup to view the violation count banner (`ViolationBadge`, including up/down delta chips since the previous scan) and the **CRITICAL / SERIOUS / MODERATE / MINOR** breakdown (`SeverityBreakdown`).
3. In Popup **Settings**, toggle **Show violation count on badge** (`showBadgeCount`) or **Persist last scan results** (`persistLastScan`).
4. Open the Side Panel's **Score** tab to inspect the full score ring, penalty table, and per-page scan history (see [12-score-tab.md](12-score-tab.md)).

## How it works

1. **Badge calculation (`src/background/service-worker.ts`)**:
   - `getBadgeState(count)` and `updateBadge(tabId, count)` read `showBadgeCount` from `chrome.storage.sync`. When `showBadgeCount !== false` and `count > 0`, badge text is `String(count)` (capped at `'99+'` when `> 99`); otherwise `''`.
   - Badge background colours (`BADGE_COLORS`): `safe: '#1f7a1f'` (0), `warning: '#b9770e'` (1–4), `danger: '#b42318'` (`>= 5`), `idle: '#6b7280'` (loading).
   - On `chrome.tabs.onUpdated` (`changeInfo.status === 'loading'`), `resetBadge(tabId)` sets text to `'...'` only when both `showBadgeCount !== false` and `autoScan !== false` (otherwise `''`), and clears per-tab cached keys if `persistLastScan === false`.
2. **Score formula (`src/shared/score.ts`)**:
   - `computeScore(counts)` computes `penalty = critical*10 + serious*5 + moderate*2 + minor*1` and `score = Math.max(0, 100 - penalty)`.
   - `GRADE_THRESHOLDS` maps `>= 90` to `A` (Excellent), `>= 75` to `B` (Good), `>= 55` to `C` (Needs Work), `>= 35` to `D` (Poor), and `>= 0` to `F` (Critical). Best-practice rules are excluded via `splitViolations`.
3. **Popup banner and delta (`src/popup/Popup.tsx`, `ViolationBadge.tsx`, `SeverityBreakdown.tsx`)**:
   - `handleAxeScanRequest` and `handleViolationMessage` write `a11y_violation_count`, `a11y_severity_counts`, `a11y_score`, `a11y_grade`, `a11y_score_label`, `a11y_best_practice_count`, `a11y_total_count`, `previousViolationCount`, and `lastDeltaDirection` (`'up' | 'down' | 'same' | null`) to `chrome.storage.local`.
   - `Popup.tsx` and `SeverityBreakdown.tsx` subscribe to `chrome.storage.onChanged` and `chrome.runtime.onMessage` (`VIOLATION_COUNT`) to update live.
4. **Scan history (`updateScanHistory` in `src/background/service-worker.ts`)**:
   - Normalises the tab URL with `normaliseHistoryUrl` (`src/shared/utils.ts`, strips query string, hash, and trailing slash).
   - Merges consecutive identical scans for the same URL (`isDuplicateScan`, updating only `timestamp`).
   - Prepends newest entries first, capping at `MAX_HISTORY_PER_URL = 10` (`src/shared/utils.ts`) per URL and `MAX_HISTORY_TOTAL = 200` (`src/background/service-worker.ts`) across all URLs.

## High-level design

```mermaid
flowchart TD
    Scan["Scan completes (handleAxeScanRequest / handleViolationMessage)"]
    Split["splitViolations + computeSeverityCounts"]
    Score["computeScore (src/shared/score.ts)"]
    Local[("chrome.storage.local (a11y_*, scanHistory)")]
    Badge["chrome.action.setBadgeText & setBadgeBackgroundColor"]
    UI["Popup (ViolationBadge + SeverityBreakdown) & SidePanel (ScoreTab)"]

    Scan --> Split
    Split --> Score
    Score --> Local
    Score --> Badge
    Local -->|"chrome.storage.onChanged"| UI
```

## Messages and storage

| Item                                                                                                                                                                                                          | Kind    | Area / Direction                                     | Purpose                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `VIOLATION_COUNT`                                                                                                                                                                                             | Message | Content script -> Service worker / Popup / SidePanel | Triggers count/score/badge refresh after content-script enrichment.                             |
| `RESET_ALL_FEATURES`                                                                                                                                                                                          | Message | Popup -> Service worker                              | Clears action badge text on the active tab.                                                     |
| `a11y_violation_count`, `a11y_severity_counts`, `a11y_score`, `a11y_grade`, `a11y_score_label`, `a11y_best_practice_count`, `a11y_total_count`, `previousViolationCount`, `lastDeltaDirection`, `scanHistory` | Storage | `local`                                              | Live summary metrics, delta tracking, and scan history.                                         |
| `showBadgeCount`, `autoScan`, `persistLastScan`                                                                                                                                                               | Storage | `sync`                                               | Controls badge visibility, loading `'...'` indicator, and cache persistence across navigations. |

## Limits and edge cases

- **Badge cap**: Counts greater than `99` display `'99+'`; counts of `0` display `''`.
- **History caps**: Strictly capped at `MAX_HISTORY_PER_URL = 10` entries per normalised URL and `MAX_HISTORY_TOTAL = 200` total entries.
- **Duplicate suppression**: Identical consecutive scans on the same URL overwrite only the latest entry's `timestamp` instead of adding a new row.
- **Closed tab teardown**: `chrome.tabs.onRemoved` deletes `violationCount_<tabId>`, `violations_<tabId>`, and `needs_review_<tabId>`.

## Tests

- Unit: `tests/background/service-worker.test.ts`, `tests/shared/utils.test.ts`
- E2E: `e2e/tests/scan.spec.ts`, `e2e/tests/regressions.spec.ts` (M2, M3)

## Source files

- `src/background/service-worker.ts`
- `src/shared/score.ts`, `src/shared/utils.ts`, `src/shared/violation-utils.ts`
- `src/popup/Popup.tsx`, `src/popup/components/ViolationBadge.tsx`, `src/popup/components/SeverityBreakdown.tsx`, `src/popup/components/ScoreBadge.tsx`
