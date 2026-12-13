# Contrast Overlay

## Overview

The Contrast Overlay highlights text elements on the active page that fail WCAG AA or AAA colour contrast requirements by drawing colour-coded bounding boxes and ratio badges over them. It renders a floating toolbar with AA/AAA filter buttons, previous/next navigation, and a close button, plus an inspector card showing foreground/background colours, actual vs required ratio, and a suggested compliant hex colour. Pressing `Escape` or clicking the close button removes the overlay and syncs the popup toggle back to off.

## How to use it

1. Open the extension popup on a regular web page.
2. Toggle the **Contrast Overlay** switch (`Toggle Contrast Overlay`) on.
3. Inspect the bounding boxes drawn over failing text elements; click or hover a box to view its inspector card, or use the toolbar's AA/AAA filters and Up/Down (`Alt + ArrowUp` / `Alt + ArrowDown`) navigation buttons.
4. Press `Escape`, click the toolbar close button (`×`), or toggle **Contrast Overlay** off in the popup to dismiss the overlay.

## How it works

1. Toggling **Contrast Overlay** in `src/popup/Popup.tsx` writes `contrastOverlayEnabled` to `chrome.storage.sync` and sends `MessageType.TOGGLE_CONTRAST_OVERLAY` to the active tab.
2. `src/content/index.ts` calls `pauseRescan(600)` and `toggleContrastOverlay(enabled)` (`src/content/contrast-overlay.ts`), which creates a `ContrastOverlayInstance` (destroying any previous instance with `destroy(false)` so the saved toggle is not cleared).
3. During `init()`, the overlay waits for any in-flight scan via `waitForAxeIdle` (`src/content/axe-runner.ts`), coordinates `setAxeRunning`, scans contrast failures (using axe-core contrast data and DOM computed styles via `getEffectiveBackground` and `parseColorToRgb`), and computes suggested colour fixes via `calculateSuggestedFix` (binary search over lightening/darkening toward the required ratio, nudging if the foreground-to-suggested contrast is `< 1.5`).
4. The overlay creates `#a11y-contrast-overlay` (`ROOT_ID`), renders `.a11y-contrast-box` (`--aa` / `--aaa`), `.a11y-contrast-badge`, `.a11y-contrast-toolbar`, and `.a11y-contrast-card`, and intercepts clicks in capture phase (`boundOnClick`) so clicking over a highlighted link pins/inspects the issue instead of navigating away.
5. Position synchronization uses `getVisibleRect` (clipping against overflowing ancestors), a `requestAnimationFrame` sync loop (`startSyncLoop`, checking dirty state or every `250 ms` while visible), `MutationObserver`, `ResizeObserver`, `IntersectionObserver` (partial rescan debounced at `600 ms`), and motion tracking on scrollable ancestors (`attachMotionTracking`, `attachAncestorScrollListeners`).
6. Closing via `Escape` or the close button calls `destroy(true)`, which removes all listeners, observers, timers, and `#a11y-contrast-overlay`, sends `TOGGLE_CONTRAST_OVERLAY { enabled: false }` to `src/background/service-worker.ts`, and sets `contrastOverlayEnabled: false` in `chrome.storage.sync`. `Popup.tsx` listens to `chrome.storage.onChanged` and updates its switch automatically.

## High-level design

```mermaid
sequenceDiagram
    participant Popup as "Popup (Popup.tsx)"
    participant CS as "Content Script (index.ts)"
    participant Overlay as "ContrastOverlayInstance (contrast-overlay.ts)"
    participant SW as "Service Worker (service-worker.ts)"
    participant Sync as "chrome.storage.sync"

    Popup->>Sync: "set { contrastOverlayEnabled: true }"
    Popup->>CS: "TOGGLE_CONTRAST_OVERLAY { enabled: true }"
    CS->>Overlay: "toggleContrastOverlay(true)"
    Overlay->>Overlay: "waitForAxeIdle() -> render #a11y-contrast-overlay"
    Note over Overlay: "User presses Escape"
    Overlay->>Overlay: "destroy(true) removes DOM & listeners"
    Overlay->>SW: "TOGGLE_CONTRAST_OVERLAY { enabled: false }"
    SW->>Sync: "set { contrastOverlayEnabled: false }"
    Sync-->>Popup: "chrome.storage.onChanged -> switch off"
```

## Messages and storage

| Item                                                               | Kind    | Area / Direction      | Purpose                                                                    |
| ------------------------------------------------------------------ | ------- | --------------------- | -------------------------------------------------------------------------- |
| `TOGGLE_CONTRAST_OVERLAY`                                          | Message | Popup -> CS; CS -> SW | Enables/disables overlay on page; notifies SW on Escape/close.             |
| `RESET_ALL_FEATURES`                                               | Message | Popup -> CS           | Tears down the overlay via `teardownAllFeatures()`.                        |
| `contrastOverlayEnabled` (`STORAGE_KEYS.CONTRAST_OVERLAY_ENABLED`) | Storage | `sync`                | Persists active state and synchronises Escape dismissal back to the popup. |

## Limits and edge cases

- **Concurrent scan safety**: `ContrastOverlayInstance` coordinates with `waitForAxeIdle` (`timeoutMs = 10_000`) and `setAxeRunning` in `src/content/axe-runner.ts` so opening the overlay during an active scan does not overwrite `violations_<tabId>` with empty results.
- **False-positive protection**: `isSuspiciousLightOnWhite` (`src/shared/utils.ts`) flags near-white text over near-white fallback backgrounds (ratio `<= 1.5`) as uncertain (`needsReviewItems`) rather than confirmed failures.
- **Hidden and clipped elements**: Elements hidden by `display: none`, `visibility: hidden`, `opacity: 0`, or clipped completely outside overflowing ancestors (`getVisibleRect` returning `null`) are hidden (`.a11y-off`).
- **Scrollable container tracking**: `attachAncestorScrollListeners` only attaches container highlights and motion tracking to scrollable ancestors larger than `100px × 60px`.
- **Internal teardown vs user close**: `destroyContrastOverlay()` calls `destroy(false)` so extension update teardown does not overwrite the user's saved `contrastOverlayEnabled` preference.

## Tests

- Unit: `tests/content/contrast-overlay.test.ts`
- E2E: `e2e/tests/features.spec.ts`, `e2e/tests/regressions.spec.ts` (M6)

## Source files

- `src/content/contrast-overlay.ts`
- `src/content/styles/contrast-overlay.css`
- `src/content/axe-runner.ts`
- `src/content/index.ts`
- `src/background/service-worker.ts`
- `src/popup/Popup.tsx`
- `src/shared/utils.ts`, `src/shared/colourMath.ts`, `src/shared/constants.ts`
