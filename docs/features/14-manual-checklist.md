# Manual Checklist

## Overview

The Manual Checklist tab in the Side Panel provides a structured list of 37 manual accessibility checks covering issues that automated scanners (`axe-core`) cannot reliably verify. Items are organised into seven categories, progress is tracked and persisted per normalised page URL, and users can search, filter by category, or reset the checklist for the current page.

## How to use it

1. Open the Side Panel (Chrome) or Sidebar (Firefox) on the page you are auditing.
2. Select the **Checklist** tab (`tab-checklist`), which displays a live `{done}/{total}` progress badge.
3. Filter checks using the category pills (**All**, **Focus Management**, **Forms & Errors**, **Motion & Timing**, **Cognitive Load**, **Media**, **Page Structure**, **Touch & Mobile**) or search via **Search checks…**.
4. Check off each item as you verify it manually. Progress updates immediately and is saved for that page URL.
5. Click **Reset** (`Reset checklist for this page`) to clear all checkmarks for the current page URL.

## How it works

1. **Checklist data (`src/shared/checklist-items.ts`)**: Exports `CHECKLIST_ITEMS` (37 `ChecklistItem` entries across 7 categories: `focus` [8 items], `forms` [8 items], `motion` [4 items], `cognitive` [5 items], `media` [4 items], `structure` [5 items], `touch` [3 items]) and `CATEGORIES` metadata. Each item carries `id`, `category`, optional `wcag` criterion and `level`, `label`, `description`, and `axeCanCatch: false`.
2. **State loading and persistence (`src/sidepanel/components/ChecklistPanel.tsx`)**:
   - On mount, queries the active tab via `chrome.tabs.query({ active: true, currentWindow: true })`, normalises the URL with `normaliseChecklistUrl(url)` (`src/shared/storage.ts`, returning `hostname + pathname` without trailing slash), and loads `checklistState[normUrl]` from `chrome.storage.local` via `getFromStorage`.
   - `handleToggle(itemId)` updates local React state and calls `persistChecked`, writing the updated map back to `chrome.storage.local` under `checklistState`.
   - `handleReset()` clears local check state and deletes `allState[pageUrl]` in `chrome.storage.local`.
3. **Side Panel tab badge (`src/sidepanel/SidePanel.tsx`)**: Subscribes to `chrome.storage.onChanged` for `checklistState` and recomputes `checklistDoneCount` for the active tab URL, rendering `{checklistDoneCount}/{CHECKLIST_ITEMS.length}` in the **Checklist** tab button.

## High-level design

```mermaid
flowchart LR
    Items["CHECKLIST_ITEMS (37 items in checklist-items.ts)"] --> Panel["ChecklistPanel.tsx"]
    Panel -->|"normaliseChecklistUrl(tab.url)"| Local[("chrome.storage.local (checklistState)")]
    Local -->|"chrome.storage.onChanged"| SP["SidePanel.tsx (tab badge count)"]
```

## Messages and storage

| Item             | Kind    | Area / Direction | Purpose                                                                                |
| ---------------- | ------- | ---------------- | -------------------------------------------------------------------------------------- |
| None             | Message | —                | Communicates solely via `chrome.tabs.query` and `chrome.storage.local`.                |
| `checklistState` | Storage | `local`          | Nested map `Record<normalisedUrl, Record<itemId, boolean>>` storing per-page progress. |

## Limits and edge cases

- **Per-URL scoping**: Progress is keyed by `hostname + pathname` (`normaliseChecklistUrl`); query strings and fragments share the same checklist state, while different paths maintain separate progress.
- **Note on copy text**: `OnboardingOverlay.tsx` refers to "the 33-item checklist", whereas `CHECKLIST_ITEMS` in `src/shared/checklist-items.ts` currently contains 37 items; the UI dynamically uses `CHECKLIST_ITEMS.length` (37).
- **Empty search**: If search and category filters match zero items, displays `"No items match your search."`.

## Tests

- Unit: No dedicated unit test file for `ChecklistPanel.tsx` or `normaliseChecklistUrl`.
- E2E: `e2e/tests/sidepanel.spec.ts` (verifies `CHECKLIST_ITEMS.length` total, progress updates, and reset).

## Source files

- `src/sidepanel/ChecklistTab.tsx`
- `src/sidepanel/components/ChecklistPanel.tsx`
- `src/sidepanel/SidePanel.tsx`
- `src/shared/checklist-items.ts`
- `src/shared/storage.ts`
