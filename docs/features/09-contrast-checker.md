# Contrast Checker

## Overview

The Contrast Checker is an interactive foreground/background colour contrast calculator built into the extension popup. It displays a live text preview, calculates the WCAG contrast ratio to two decimal places, evaluates five WCAG thresholds (`AA Normal`, `AA Large`, `AAA Normal`, `AAA Large`, and `UI`), lets users swap colours, and supports the browser `EyeDropper` API when available.

## How to use it

1. Open the extension popup.
2. Click the palette icon button (**Colour contrast checker**) in the popup footer to switch to the **Contrast Checker** view.
3. Enter 3-digit or 6-digit hex values (`#RGB` or `#RRGGBB`), click a colour swatch (or native colour input), or click the eyedropper button (`Pick Foreground/Background colour from screen`) when supported by the browser.
4. Click **Swap** to exchange foreground and background colours, and review the live contrast ratio and PASS/FAIL badges. Click the back arrow (`Back to main view`) to return to the popup main screen.

## How it works

1. `src/popup/Popup.tsx` renders `<ContrastChecker />` inside a `<RecoveryBoundary>` when `view === 'contrast'`.
2. `src/popup/components/ContrastChecker.tsx` initializes foreground (`#000000`) and background (`#ffffff`) and loads previously saved colours from `chrome.storage.local` under key `contrast-colours`. Changes are debounced by `300 ms` before saving back to `chrome.storage.local`.
3. `ColourInput` validates hex input against `HEX_RE = /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/`, auto-prepends `#` while typing, expands 3-digit hex on blur, and reverts invalid text on blur. If a user sets foreground equal to background (or vice versa), `handleFgChange` / `handleBgChange` swaps the two colours instead of collapsing to 1:1.
4. Eyedropper support (`src/popup/utils/eyedropper.ts`) checks `isEyeDropperSupported()` (`'EyeDropper' in window`). `pickColour(signal)` creates `new window.EyeDropper()`, passes an `AbortController` signal (aborted on unmount or re-pick), and returns `result.sRGBHex.toLowerCase()` (or `null` on `AbortError`).
5. Contrast calculation uses `src/popup/utils/colourMath.ts` (re-exporting `src/shared/colourMath.ts`):
   - `hexToRgb` -> `relativeLuminance` (`0.2126*R + 0.7152*G + 0.0722*B` with sRGB linearisation at `0.04045` / `2.4`) -> `contrastRatio` (`(lighter + 0.05) / (darker + 0.05)`).
   - `wcagResults(ratio)` evaluates `WCAG_THRESHOLDS`: `AA Normal` (`>= 4.5`), `AA Large` (`>= 3.0`), `AAA Normal` (`>= 7.0`), `AAA Large` (`>= 4.5`), and `UI` (`>= 3.0`, WCAG 1.4.11).

## High-level design

```mermaid
flowchart LR
    User["User Input / EyeDropper"] --> CC["ContrastChecker.tsx (Popup)"]
    CC -->|"hexToRgb / relativeLuminance / contrastRatio / wcagResults"| Math["src/shared/colourMath.ts"]
    CC -->|"pickColour(signal)"| ED["src/popup/utils/eyedropper.ts"]
    CC <-->|"contrast-colours (300ms debounce)"| Local[("chrome.storage.local")]
```

## Messages and storage

| Item               | Kind    | Area / Direction | Purpose                                                      |
| ------------------ | ------- | ---------------- | ------------------------------------------------------------ |
| None               | Message | —                | Runs entirely inside the popup extension page.               |
| `contrast-colours` | Storage | `local`          | Persists `{ fg: string, bg: string }` across popup sessions. |

## Limits and edge cases

- **EyeDropper availability**: The eyedropper button is only rendered when `'EyeDropper' in window` (`isEyeDropperSupported()`). When unsupported, clicking the colour swatch falls back to opening the native `<input type="color">`.
- **Same-colour guard**: Setting foreground equal to background (case-insensitive) automatically swaps the pair instead of allowing identical colours.
- **Invalid hex input**: Typing invalid characters marks `aria-invalid="true"` and reverts to the last valid hex colour on blur.
- **Alpha channels**: `HEX_RE` accepts 3- or 6-digit hex only; alpha compositing is not performed in `ContrastChecker`.

## Tests

No dedicated tests found.

## Source files

- `src/popup/components/ContrastChecker.tsx`
- `src/popup/utils/colourMath.ts`
- `src/popup/utils/eyedropper.ts`
- `src/shared/colourMath.ts`
- `src/popup/Popup.tsx`
