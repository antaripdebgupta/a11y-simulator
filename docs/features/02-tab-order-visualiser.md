# Tab Order Visualiser

## Overview

The Tab Order Visualiser overlays numbered badges on every visible keyboard-focusable element on the current page in the order `Tab` navigation will visit them. Elements with positive `tabindex` values are sorted ahead of `tabindex="0"` elements and marked with an exclamation suffix (`!`) and distinct badge styling. Elements whose DOM tab order jumps upward visually by more than 40 pixels are flagged with a `data-a11y-order-mismatch="true"` attribute.

## How to use it

1. Open the extension popup on any regular web page.
2. Toggle the **Tab Order** switch (`Toggle Tab Order`) on.
3. Inspect the numbered badges and highlighted outlines rendered over focusable elements on the page.
4. Toggle **Tab Order** off (or click **Reset All Settings** in Popup Settings) to remove the overlay, highlight classes, and mismatch attributes.

## How it works

1. In `src/popup/Popup.tsx` (`handleToggle`), toggling **Tab Order** persists `tabOrderEnabled` to `chrome.storage.sync` and sends `MessageType.TOGGLE_TAB_ORDER` with `{ enabled }` to the active tab (`tryTabMessage`). `src/background/service-worker.ts` also exposes `handleTabOrderToggle` to forward `TOGGLE_TAB_ORDER` to the active tab if sent via the runtime channel.
2. In `src/content/index.ts` (`handleMessage`), receiving `TOGGLE_TAB_ORDER` calls `pauseRescan(600)` so injecting badges does not trigger a WCAG rescan, then calls `renderTabOrder()` or `clearTabOrder()` from `src/content/tab-order.ts` and persists `tabOrderEnabled` to `chrome.storage.sync`.
3. `renderTabOrder()` clears any previous overlay, queries `FOCUSABLE_SELECTORS` (`a[href]`, `button:not([disabled])`, `input:not([disabled]):not([type="hidden"])`, `select:not([disabled])`, `textarea:not([disabled])`, `[tabindex]:not([tabindex="-1"])`, `details > summary`, `audio[controls]`, `video[controls]`), and filters via `isElementVisible` (excludes elements inside `#a11y-inspector-tab-overlay`, `display: none`, `visibility: hidden`, ancestors with `aria-hidden="true"`, and elements with `offsetParent === null` unless `position === 'fixed'`).
4. `sortByTabOrder` places elements with `tabindex > 0` first in ascending numeric order (ties broken by `compareDocumentPosition`), followed by elements with `tabindex === 0` in DOM order.
5. `detectOrderMismatches` compares consecutive `DOMRect.top` values and sets `data-a11y-order-mismatch="true"` on both elements whenever `prev.rect.top - current.rect.top > 40` (`VISUAL_ORDER_THRESHOLD_PX`).
6. A fixed-z-index (`2147483647`), `pointer-events: none`, `aria-hidden="true"` container `#a11y-inspector-tab-overlay` is appended to `document.body` containing `.a11y-inspector-tab-badge` elements (with `.a11y-inspector-tab-badge--positive-tabindex` and `!` suffix when `tabindex > 0`), and `.a11y-inspector-tab-highlight` is added to each target element.
7. On page load (`src/content/index.ts` `init`), if `tabOrderEnabled` is `true` in `chrome.storage.sync`, `renderTabOrder()` runs automatically. `setupTabOrderPostMessageBridge` also exposes a `window.postMessage` bridge (`feature: 'tabOrder'`, actions `'enable' | 'disable' | 'status' | 'verify'`) for DevTools console testing.

## High-level design

```mermaid
sequenceDiagram
    participant Popup as "Popup (Popup.tsx)"
    participant Sync as "chrome.storage.sync"
    participant CS as "Content Script (index.ts)"
    participant TabOrder as "tab-order.ts"
    participant DOM as "Page DOM"

    Popup->>Sync: "set { tabOrderEnabled: true }"
    Popup->>CS: "TOGGLE_TAB_ORDER { enabled: true }"
    CS->>CS: "pauseRescan(600)"
    CS->>TabOrder: "renderTabOrder()"
    TabOrder->>DOM: "query FOCUSABLE_SELECTORS + filter visible"
    TabOrder->>DOM: "append #a11y-inspector-tab-overlay & badges"
```

## Messages and storage

| Item                 | Kind    | Area / Direction                      | Purpose                                                             |
| -------------------- | ------- | ------------------------------------- | ------------------------------------------------------------------- |
| `TOGGLE_TAB_ORDER`   | Message | Popup -> Content script (or SW relay) | Enables or disables the tab order overlay (`{ enabled: boolean }`). |
| `RESET_ALL_FEATURES` | Message | Popup -> Content script               | Calls `clearTabOrder()` via `teardownAllFeatures()`.                |
| `tabOrderEnabled`    | Storage | `sync`                                | Persists toggle state across popup reopens and page loads.          |

## Limits and edge cases

- **Empty pages / zero focusable elements**: When `getFocusableElements()` returns an empty array, `renderTabOrder()` logs a warning and returns without injecting `#a11y-inspector-tab-overlay`.
- **Static positions**: Badge coordinates are computed once from `getBoundingClientRect()` plus `window.scrollX`/`window.scrollY` at render time; `tab-order.ts` does not register a scroll or resize listener to reposition badges after layout shifts.
- **Hidden / `aria-hidden` elements**: Elements with `display: none`, `visibility: hidden`, `aria-hidden="true"` on themselves or any ancestor, or `offsetParent === null` (except `position: fixed`) are excluded.
- **Scanner exclusion**: `#a11y-inspector-tab-overlay` and `.a11y-tab-order-badge` / `a11y-inspector-` prefixed nodes are ignored by the `MutationObserver` (`isExtensionNode`) and excluded from `axe.run()`.

## Tests

- Unit: `tests/content/tab-order.test.ts`
- E2E: `e2e/tests/features.spec.ts`, `e2e/tests/lifecycle.spec.ts`

## Source files

- `src/content/tab-order.ts`
- `src/content/styles/tab-order.css`
- `src/content/index.ts`
- `src/background/service-worker.ts`
- `src/popup/Popup.tsx`
