# ARIA Tree

## Overview

The ARIA Tree tab in the Side Panel displays an interactive, collapsible accessibility tree of the active page showing each element's tag name, computed ARIA role, accessible name, and whether it is linked to an active WCAG violation. Users can filter the tree (Smart, Issues only, or All elements), search by role/tag/name, and click any node to highlight the corresponding element on the page.

## How to use it

1. Open the Side Panel (Chrome) or Sidebar (Firefox) on a regular web page.
2. Select the **ARIA Tree** tab (`tab-aria-tree`).
3. Review the live stats bar (landmarks, interactive elements, violations, total nodes).
4. Switch between **Smart**, **Issues only**, and **All elements** filter modes, or type in **Search by role, tag, or name...** (`Search accessibility tree`).
5. Click a node's highlight action to scroll to and outline that element on the page.

## How it works

1. `src/sidepanel/AriaTreeTab.tsx` extracts violation CSS selectors via `extractViolationSelectors(violations)` and sends `MessageType.REQUEST_ARIA_TREE` with `{ violationSelectors }` to the active tab via `sendToActiveTab` (`src/shared/messaging.ts`).
2. `src/content/index.ts` handles `REQUEST_ARIA_TREE` by calling `buildAriaTree(violationSelectors)` (`src/content/aria-tree.ts`) and returning `{ tree }`.
3. `buildAriaTree` walks the DOM starting from `document.body` (`depth = 0`):
   - Skips non-content tags in `SKIP_TAGS` (`SCRIPT`, `STYLE`, `NOSCRIPT`, `SVG`, `HEAD`, `META`, `LINK`, `TITLE`).
   - Computes `role` via `getRole(element)` and `name` via `getAccessibleName(element)` (`src/content/aria-utils.ts`).
   - Generates a short CSS selector via `getCssPath(element)` (stopping at the nearest ancestor `id` escaped with `CSS.escape`, or using `:nth-of-type()`).
   - Marks `hasIssue = true` if `element.matches(sel)` matches any selector in `violationSelectors` (invalid selectors are skipped safely).
   - Stops at `MAX_DEPTH = 6` and `MAX_NODES = 300`; when `nodeCount >= 300`, appends a sentinel `note` node (`"Tree truncated — too many nodes (limit 300)"`).
4. In `AriaTreeTab.tsx`, `getFilteredTree` applies the active filter mode:
   - `smart` (default): hides `role === 'generic'` nodes unless they have an issue or visible descendants.
   - `issues`: shows only nodes with `hasIssue` or descendants with issues.
   - `all`: shows the full returned tree.
5. `AriaTreeTab.tsx` persists the selected filter mode under `ariaTreeFilterMode` in `chrome.storage.local`, computes landmark/interactive/violation/total stats using `LANDMARK_ROLES` and `INTERACTIVE_ROLES`, and renders nodes via `AriaTreeNodeItem` (`src/sidepanel/components/AriaTreeNode.tsx`). Clicking highlight sends `MessageType.HIGHLIGHT_ELEMENT`.
6. `AriaTreeTab.tsx` also polls `MessageType.REQUEST_READING_ORDER_STATS` every `1500 ms` while `document.visibilityState === 'visible'` (currently always `active: false` while Reading Order is disabled).

## High-level design

```mermaid
sequenceDiagram
    participant Tab as "AriaTreeTab.tsx"
    participant CS as "Content Script (index.ts)"
    participant Builder as "aria-tree.ts + aria-utils.ts"
    participant HL as "highlighter.ts"

    Tab->>CS: "REQUEST_ARIA_TREE { violationSelectors }"
    CS->>Builder: "buildAriaTree(violationSelectors)"
    Builder-->>CS: "AriaTreeNode[] (max 300 nodes, max depth 6)"
    CS-->>Tab: "{ tree }"
    Tab->>Tab: "getFilteredTree(smart|issues|all) + search"
    Tab->>HL: "HIGHLIGHT_ELEMENT { selector }"
```

## Messages and storage

| Item                          | Kind    | Area / Direction                    | Purpose                                                             |
| ----------------------------- | ------- | ----------------------------------- | ------------------------------------------------------------------- |
| `REQUEST_ARIA_TREE`           | Message | `AriaTreeTab.tsx` -> Content script | Requests the accessibility tree annotated with violation selectors. |
| `HIGHLIGHT_ELEMENT`           | Message | `AriaTreeTab.tsx` -> Content script | Highlights a selected tree node on the page.                        |
| `REQUEST_READING_ORDER_STATS` | Message | `AriaTreeTab.tsx` -> Content script | Polls Reading Order status every `1500 ms` while visible.           |
| `ariaTreeFilterMode`          | Storage | `local`                             | Persists the selected tree filter (`'smart'                         | 'issues' | 'all'`). |

## Limits and edge cases

- **Node and depth caps**: `buildAriaTree` stops at `MAX_NODES = 300` and `MAX_DEPTH = 6`; larger DOMs show a truncated tree with a sentinel note.
- **Skipped tags**: `SCRIPT`, `STYLE`, `NOSCRIPT`, `SVG`, `HEAD`, `META`, `LINK`, and `TITLE` are omitted.
- **Empty body**: Returns `[]` if `document.body` is null; the UI displays `"No accessible elements found on this page."`.
- **Malformed violation selectors**: `element.matches(sel)` is wrapped in `try/catch` so invalid or complex selectors from axe do not abort tree generation.

## Tests

- Unit: `tests/content/aria-utils.test.ts`
- E2E: `e2e/tests/sidepanel.spec.ts` (tablist navigation to ARIA Tree tab)

## Source files

- `src/content/aria-tree.ts`
- `src/content/aria-utils.ts`
- `src/content/highlighter.ts`
- `src/content/index.ts`
- `src/sidepanel/AriaTreeTab.tsx`
- `src/sidepanel/components/AriaTreeNode.tsx`
- `src/sidepanel/ViolationsTab.tsx`
