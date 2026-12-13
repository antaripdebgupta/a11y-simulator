# Reading Order (Disabled)

## Overview

Reading Order is currently **disabled** in the extension UI and marked **"Coming soon"**. The underlying overlay class (`ReadingOrderOverlay`), stylesheet, message wiring, and ARIA Tree banner integration exist in the codebase, but both the Popup toggle and `ReadingOrderOverlay.enable()` are intentionally disabled so the feature cannot be activated by users.

## How to use it

Reading Order cannot currently be enabled by users:

1. In the extension popup (`src/popup/Popup.tsx`), the **Reading Order** row displays a red **"Coming soon"** badge and its `ToggleSwitch` is rendered with `disabled={true}`.
2. Even if `MessageType.TOGGLE_READING_ORDER` with `{ enabled: true }` is sent programmatically, `ReadingOrderOverlay.enable()` (`src/content/reading-order.ts`) is an empty no-op (`// Coming soon — feature disabled`).

## How it works

Although disabled at entry, the repository already contains the following implementation:

1. **Popup definition (`src/popup/Popup.tsx`)**: Listed in `FEATURES` with `key: 'readingOrderEnabled'`, `storageKey: SK.READING_ORDER`, `messageType: MessageType.TOGGLE_READING_ORDER`, `description: 'Highlight DOM vs visual order mismatches'`, and `disabled: true`.
2. **Overlay class (`src/content/reading-order.ts`)**:
   - `ReadingOrderOverlay.enable()` is an empty no-op.
   - `ReadingOrderOverlay.disable()` cleans up `#a11y-reading-order-overlay`, `#a11y-reading-order-style`, `data-a11y-reading-tracked`, `data-a11y-reading-mismatch`, scroll/resize listeners, and the debounce timer.
   - `ReadingOrderOverlay.render()` (not currently called by `enable()`) queries `READING_ORDER_SELECTOR` (headings, paragraphs, list items, table cells, form controls, links, images with non-empty `alt`, and ARIA roles/labels), filters via `isElementVisible` (excluding `position: fixed`, hidden/zero-opacity/aria-hidden elements, short `<a href>` links `< 3` chars, and `<li>` wrappers with a single `<a>` child), caps to the first `300` elements (adding a `!` warning badge if `> 300`), computes visual order (`getVisualOrder`, sorting by `top` within a `20px` row band then `left`), flags mismatches where `Math.abs(domIndex - visualRank) > 1` (`detectMismatch`), and appends `#a11y-reading-order-overlay` with `.a11y-ro-badge` / `.a11y-ro-mismatch` badges.
   - `handleScroll()` debounces re-renders at `100 ms`.
3. **Content script & ARIA Tree integration**: `src/content/index.ts` handles `TOGGLE_READING_ORDER` and `REQUEST_READING_ORDER_STATS` (returning `{ total, mismatches, active }` based on `[data-a11y-reading-tracked]`, `[data-a11y-reading-mismatch]`, and `isReadingOrderActive()`). `src/sidepanel/AriaTreeTab.tsx` polls `REQUEST_READING_ORDER_STATS` every `1500 ms` while visible and would render `.reading-order-banner` when `readingOrderStats.active` is `true`.

## High-level design

```mermaid
flowchart LR
    Popup["Popup (Popup.tsx) - Switch disabled, Coming soon"] -.->|"disabled in UI"| CS["Content Script (index.ts)"]
    CS -->|"TOGGLE_READING_ORDER"| RO["ReadingOrderOverlay.enable() (no-op)"]
    AriaTab["AriaTreeTab.tsx"] -->|"REQUEST_READING_ORDER_STATS (1500ms poll)"| CS
    CS -->|"{ total: 0, mismatches: 0, active: false }"| AriaTab
```

## Messages and storage

| Item                                                         | Kind    | Area / Direction                    | Purpose                                                                                 |
| ------------------------------------------------------------ | ------- | ----------------------------------- | --------------------------------------------------------------------------------------- |
| `TOGGLE_READING_ORDER`                                       | Message | Popup (disabled) -> Content script  | Calls `readingOrderOverlay.enable()` (no-op) or `.disable()`.                           |
| `REQUEST_READING_ORDER_STATS`                                | Message | `AriaTreeTab.tsx` -> Content script | Queries `{ total, mismatches, active }` every `1500 ms` while visible.                  |
| `RESET_ALL_FEATURES`                                         | Message | Popup -> Content script             | Calls `readingOrderOverlay.disable()` via `teardownAllFeatures()`.                      |
| `readingOrderEnabled` (`STORAGE_KEYS.READING_ORDER_ENABLED`) | Storage | `sync`                              | Checked on `init` and reset by `handleResetSettings`; remains `false` in normal UI use. |

## Limits and edge cases

- **Disabled status**: `ReadingOrderOverlay.enable()` is a no-op and the popup switch is disabled (`disabled: true`), so the overlay never renders during normal use.
- **Built-in cap in dormant `render()`**: Caps processed elements to `300` (`visibleElements.slice(0, 300)`) and ignores `position: fixed` elements.
- **Dormant unit tests**: 13 of 14 tests in `tests/content/reading-order.test.ts` are skipped while the feature is disabled.

## Tests

- Unit: `tests/content/reading-order.test.ts` (1 active, 13 skipped)
- E2E: `e2e/tests/features.spec.ts` (verifies the Reading Order switch is disabled and displays "Coming soon")

## Source files

- `src/content/reading-order.ts`
- `src/content/styles/reading-order.css`
- `src/content/index.ts`
- `src/popup/Popup.tsx`
- `src/sidepanel/AriaTreeTab.tsx`
- `src/shared/constants.ts`
