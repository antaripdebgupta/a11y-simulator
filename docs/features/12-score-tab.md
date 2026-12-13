# Score Tab

## Overview

The Score tab in the Side Panel presents the active page's automated accessibility score (0–100) and letter grade (A–F) as a circular progress ring, explains the exact severity penalty breakdown in a formula and table, and displays the scan history for the current page URL along with the score delta compared to the previous scan.

## How to use it

1. Open the Side Panel (Chrome) or Sidebar (Firefox) on any scanned page.
2. Select the **Score** tab (`tab-score`).
3. Review the circular `ScoreBadge` (score, grade, and rating label), the penalty formula (`100 - (critical×10 + serious×5 + moderate×2 + minor×1)`), and the four-row severity penalty table.
4. Scroll to **Scan History — this page** to compare previous scans for the current URL and view the score delta message when at least two distinct scans exist.

## How it works

1. `src/sidepanel/SidePanel.tsx` derives WCAG-only violations with `splitViolations(violations).wcag` and computes `sidePanelCounts = computeSeverityCounts(wcag)` (`src/shared/violation-utils.ts`).
2. `loadHistory` in `SidePanel.tsx` queries the active tab URL, normalises it with `normaliseHistoryUrl` (`src/shared/utils.ts`), reads `scanHistory` from `chrome.storage.local`, filters entries matching the current normalised URL, and slices to `MAX_HISTORY_PER_URL = 10`. It reloads automatically when `scanHistory` changes in storage (`chrome.storage.onChanged`) or when the active tab URL changes.
3. `scoreDelta` is computed in `SidePanel.tsx` as `scanHistory[0].score - scanHistory[1].score` when `scanHistory.length >= 2` (or `null` when unchanged).
4. `src/sidepanel/ScoreTab.tsx` renders:
   - `<ScoreBadge counts={counts} size="md" />` (`src/popup/components/ScoreBadge.tsx`), which calls `computeScore(counts)` (`src/shared/score.ts`) to render a 72×72 SVG ring (`size="md"`), score number, grade (`A`/`B`/`C`/`D`/`F`), and label (`Excellent`/`Good`/`Needs Work`/`Poor`/`Critical`).
   - The penalty formula and breakdown table showing Critical (`×10`), Serious (`×5`), Moderate (`×2`), and Minor (`×1`).
   - The per-page history table formatted with `en-GB` 24-hour timestamps, colour-coded score/grade, violation counts (`C / S / M / m`), and truncated pathname, plus the score improvement/drop notice when `scoreDelta !== null`.

## High-level design

```mermaid
flowchart LR
    SW["Service Worker (updateScanHistory)"] -->|"writes scanHistory"| Local[("chrome.storage.local")]
    Local -->|"loadHistory + onChanged"| SP["SidePanel.tsx"]
    SP -->|"counts, scanHistory, scoreDelta"| ScoreTab["ScoreTab.tsx"]
    ScoreTab --> Badge["ScoreBadge.tsx -> computeScore (score.ts)"]
```

## Messages and storage

| Item          | Kind    | Area / Direction | Purpose                                                                                                   |
| ------------- | ------- | ---------------- | --------------------------------------------------------------------------------------------------------- |
| None          | Message | —                | Reads directly from `SidePanel.tsx` state and `chrome.storage.local`.                                     |
| `scanHistory` | Storage | `local`          | Array of `ScanHistoryEntry` records written by `updateScanHistory` in `src/background/service-worker.ts`. |

## Limits and edge cases

- **Automated checks only**: Both `ScoreBadge` and `ScoreTab` state that the score reflects automated checks only (~30% of WCAG issues) and that a score of 100 does not mean the page is fully accessible.
- **Per-URL history cap**: Shows at most `MAX_HISTORY_PER_URL = 10` entries for the active URL (out of `MAX_HISTORY_TOTAL = 200` stored globally).
- **Duplicate merging**: Consecutive identical scans on the same URL are merged by `isDuplicateScan`, so the history table only grows when violation counts or severities change.
- **Score floor**: `computeScore` clamps scores to a minimum of `0` (`Math.max(0, 100 - penalty)`).

## Tests

- Unit: `tests/shared/utils.test.ts` (`MAX_HISTORY_PER_URL`, `normaliseHistoryUrl` — `computeScore` itself has no dedicated unit test file)
- E2E: `e2e/tests/scan.spec.ts` (score wiring), `e2e/tests/regressions.spec.ts` (M3 history cap), `e2e/tests/sidepanel.spec.ts` (tablist navigation)

## Source files

- `src/sidepanel/ScoreTab.tsx`
- `src/sidepanel/SidePanel.tsx`
- `src/popup/components/ScoreBadge.tsx`
- `src/shared/score.ts`, `src/shared/storage.ts`, `src/shared/utils.ts`, `src/shared/violation-utils.ts`
- `src/background/service-worker.ts`
