# Focus Indicators

## Overview

Focus Indicators marks all focusable elements on the active page and highlights each element as it receives keyboard focus. Elements that already have a visible focus style receive a blue indicator ring, while elements whose native or custom focus style is missing receive a red indicator ring (`data-a11y-focus-violation="true"`).

## How to use it

1. Open the extension popup on any regular web page.
2. Toggle the **Focus Indicators** switch (`Toggle Focus Indicators`) on.
3. Press `Tab` through interactive controls on the page. Blue outlines indicate elements with an existing focus style; red outlines indicate elements missing a visible focus style.
4. Toggle **Focus Indicators** off to remove the injected stylesheet, event listeners, and `data-a11y-focus-*` attributes.

## How it works

1. `src/popup/Popup.tsx` saves `focusIndicatorsEnabled` to `chrome.storage.sync` and sends `MessageType.TOGGLE_FOCUS_INDICATORS` to the active tab.
2. `src/content/index.ts` calls `pauseRescan(600)` and invokes `enableFocusIndicators()` or `disableFocusIndicators()` in `src/content/focus-indicators.ts`.
3. `enableFocusIndicators()` queries `FOCUSABLE_SELECTOR` (`a[href]`, `button:not([disabled])`, `input:not([disabled]):not([type="hidden"])`, `select:not([disabled])`, `textarea:not([disabled])`, `[tabindex]:not([tabindex="-1"])`, `[contenteditable]`), marks every matched element with `data-a11y-focus-tracked="true"` (`TRACKED_ATTR`), injects `<style id="a11y-focus-indicators-style">` (`STYLE_ID`) into `document.head`, and attaches `focusin` and `focusout` listeners on `document`.
4. When a tracked element receives focus (`onFocusIn`), the handler temporarily removes `data-a11y-focus-tracked` so the extension's own injected CSS rule does not mask the element's real style, then calls `hasFocusStyle(el)`:
   - Checks computed `outlineStyle !== 'none' && outlineWidth !== '0px'`.
   - If no outline is found, clones the element off-screen (`position: absolute; top: -9999px; visibility: hidden; data-a11y-simulator="clone"`) inside `el.parentElement || document.body`, compares computed `boxShadow`, `borderColor`, `backgroundColor`, and `color` between the focused element and the unfocused clone, and immediately removes the clone.
5. `data-a11y-focus-tracked="true"` is restored; if `hasFocusStyle(el)` returned `false`, `data-a11y-focus-violation="true"` (`VIOLATION_ATTR`) is set (activating the `#dc2626` red ring rule), otherwise it is removed (leaving the `#1a73e8` blue ring rule). On `focusout`, `data-a11y-focus-violation` is removed.
6. Because the off-screen clone carries `data-a11y-simulator="clone"` and the tracked attributes start with `data-a11y-`, `shouldTriggerRescan` in `src/content/index.ts` ignores these DOM mutations so tabbing does not trigger extra WCAG scans.

## High-level design

```mermaid
sequenceDiagram
    participant Popup as "Popup (Popup.tsx)"
    participant CS as "Content Script (index.ts)"
    participant FI as "focus-indicators.ts"
    participant DOM as "Page DOM"

    Popup->>CS: "TOGGLE_FOCUS_INDICATORS { enabled: true }"
    CS->>CS: "pauseRescan(600)"
    CS->>FI: "enableFocusIndicators()"
    FI->>DOM: "set data-a11y-focus-tracked + inject #a11y-focus-indicators-style"
    Note over FI,DOM: "User tabs to an element (focusin)"
    FI->>DOM: "Temporarily remove tracked attr & compare computed styles vs off-screen clone"
    FI->>DOM: "Restore tracked attr; set data-a11y-focus-violation if no focus style"
```

## Messages and storage

| Item                                                               | Kind    | Area / Direction        | Purpose                                                                |
| ------------------------------------------------------------------ | ------- | ----------------------- | ---------------------------------------------------------------------- |
| `TOGGLE_FOCUS_INDICATORS`                                          | Message | Popup -> Content script | Enables or disables focus indicator tracking (`{ enabled: boolean }`). |
| `RESET_ALL_FEATURES`                                               | Message | Popup -> Content script | Calls `disableFocusIndicators()` via `teardownAllFeatures()`.          |
| `focusIndicatorsEnabled` (`STORAGE_KEYS.FOCUS_INDICATORS_ENABLED`) | Storage | `sync`                  | Persists toggle state across popup reopens and page loads.             |

## Limits and edge cases

- **No extra WCAG rescans**: `src/content/index.ts` ignores `data-a11y-*` attribute mutations and nodes with `data-a11y-simulator` (the temporary clone in `hasFocusStyle`), preventing mutation-observer rescan loops on focus.
- **Dynamically inserted elements**: `enableFocusIndicators()` marks elements matching `FOCUSABLE_SELECTOR` at enable time only; newly added elements without `data-a11y-focus-tracked` are skipped by `onFocusIn`.
- **Custom focus indicators**: `hasFocusStyle` checks `outline`, `boxShadow`, `borderColor`, `backgroundColor`, and `color` changes; other focus-only visual cues (such as pseudo-element rings or parent `:focus-within` changes) are not checked.

## Tests

- Unit: `tests/content/focus-indicators.test.ts`
- E2E: `e2e/tests/regressions.spec.ts` (M1)

## Source files

- `src/content/focus-indicators.ts`
- `src/content/styles/focus-indicators.css`
- `src/content/index.ts`
- `src/popup/Popup.tsx`
- `src/shared/constants.ts`
