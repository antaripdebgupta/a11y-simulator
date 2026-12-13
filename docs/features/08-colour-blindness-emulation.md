# Colour Blindness Emulation

## Overview

Colour Blindness Emulation applies a visual colour-deficiency filter to the entire page so developers can check whether information, status, and contrast remain distinguishable without relying on full colour perception. Four modes are supported — `deuteranopia`, `protanopia`, `tritanopia`, and `achromatopsia` — plus `none` to clear the filter. An on-page badge indicates which mode is active.

## How to use it

1. Open the extension popup on any regular web page.
2. In the **Colour Blindness Mode** section, open the dropdown (`Select colour blindness simulation mode`) and select one of:
   - `None`
   - `Deuteranopia (red-green)`
   - `Protanopia (red-blind)`
   - `Tritanopia (blue-blind)`
   - `Achromatopsia (no colour)`
3. A status pill appears in the popup and an indicator badge appears on the page. Select `None` (or click **Reset All Settings**) to remove the filter.

## How it works

1. Selecting an option in `src/popup/components/ColourBlindPicker.tsx` invokes `handleColourBlindChange(mode)` in `src/popup/Popup.tsx`, which saves `colourBlindMode` to `chrome.storage.sync` and sends `MessageType.SET_COLOUR_BLIND_MODE` with `{ mode }` to the active tab.
2. `src/content/index.ts` calls `pauseRescan(600)`, invokes `applyColourBlindFilter(mode)` (`src/content/colour-blind.ts`), and persists `colourBlindMode` to `chrome.storage.sync`.
3. `applyColourBlindFilter(mode)` first calls `removeColourBlindFilter()` to remove any existing `#a11y-inspector-svg-filters`, `#a11y-inspector-colour-blind-style`, `#a11y-inspector-colour-blind-indicator`, `#a11y-colour-blind-css-firefox`, and inline `document.documentElement.style.filter`. If `mode === 'none'`, it returns immediately.
4. **Chrome (`IS_FIREFOX === false`)**:
   - Appends a zero-size hidden `<svg id="a11y-inspector-svg-filters">` containing `<defs>` with four `<filter id="a11y-{mode}" color-interpolation-filters="linearRGB">` elements (`feColorMatrix` type `"matrix"` using `COLOUR_BLIND_MATRICES` for deuteranopia/protanopia/tritanopia, and type `"saturate"` `values="0"` for achromatopsia).
   - Appends `<style id="a11y-inspector-colour-blind-style">` to `document.head` with `html { filter: url(#a11y-${mode}) !important; }`.
   - Appends `<div id="a11y-inspector-colour-blind-indicator" class="a11y-colour-blind-indicator" aria-hidden="true">` with the label from `MODE_LABELS`.
5. **Firefox (`IS_FIREFOX === true`)**:
   - Appends `<style id="a11y-colour-blind-css-firefox">` using CSS filter approximations from `FIREFOX_CSS_FILTERS` (`grayscale`/`sepia`/`hue-rotate`/`saturate`) plus the indicator badge. `Popup.tsx` displays a note explaining that Firefox uses a CSS approximation.
6. On page load (`src/content/index.ts` `init`), if `colourBlindMode` is stored and not `'none'`, `applyColourBlindFilter` restores it automatically. `setupColourBlindPostMessageBridge` exposes a `window.postMessage` bridge (`feature: 'colourBlind'`, actions `'set' | 'get' | 'clear'`).

## High-level design

```mermaid
flowchart TD
    Picker["ColourBlindPicker (Popup.tsx)"] -->|"SET_COLOUR_BLIND_MODE { mode }"| CS["Content Script (index.ts)"]
    CS -->|"applyColourBlindFilter(mode)"| CB["colour-blind.ts"]
    CB -->|"IS_FIREFOX === false"| ChromePath["Inject #a11y-inspector-svg-filters + #a11y-inspector-colour-blind-style + indicator"]
    CB -->|"IS_FIREFOX === true"| FirefoxPath["Inject #a11y-colour-blind-css-firefox (CSS filter) + indicator"]
```

## Messages and storage

| Item                    | Kind    | Area / Direction        | Purpose                                                                 |
| ----------------------- | ------- | ----------------------- | ----------------------------------------------------------------------- |
| `SET_COLOUR_BLIND_MODE` | Message | Popup -> Content script | Applies or clears the active colour-blind simulation mode (`{ mode }`). |
| `RESET_ALL_FEATURES`    | Message | Popup -> Content script | Calls `applyColourBlindFilter('none')` via `teardownAllFeatures()`.     |
| `colourBlindMode`       | Storage | `sync`                  | Persists active mode (`'none'                                           | 'deuteranopia' | 'protanopia' | 'tritanopia' | 'achromatopsia'`). |

## Limits and edge cases

- **Visual approximation**: Emulation is a visual approximation rather than a precise clinical perceptual model; Firefox additionally uses CSS filter approximations (`FIREFOX_CSS_FILTERS`) rather than SVG `feColorMatrix` filters.
- **Missing DOM root**: If `document.body` or `document.head` is unavailable on Chrome, `applyColourBlindFilter` logs an error and returns without throwing.
- **Scanner exclusion**: Injected elements use the `a11y-inspector-` ID prefix and `aria-hidden="true"` so `isExtensionNode` in `src/content/index.ts` ignores them during mutation observation.

## Tests

- Unit: `tests/content/colour-blind.test.ts`
- E2E: `e2e/tests/features.spec.ts` (data-driven across all 4 modes + `none`)

## Source files

- `src/content/colour-blind.ts`
- `src/content/styles/colour-blind.css`
- `src/content/index.ts`
- `src/popup/Popup.tsx`
- `src/popup/components/ColourBlindPicker.tsx`
- `src/shared/platform.ts`
