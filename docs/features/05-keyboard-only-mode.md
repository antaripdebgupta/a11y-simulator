# Keyboard-Only Mode

## Overview

Keyboard-Only Mode blocks pointer interaction on the active page (`click`, `mousedown`, `mouseup`, `mouseover`, `mouseenter`, `contextmenu`), enforces visible focus outlines, injects a skip link when none exists, and displays a floating **Keyboard Guide** panel showing the focused element's role, accessible name, expected keyboard shortcuts, and manual verification checklist. Keyboard-triggered activations (`Enter`, `Space`, arrow keys in composite widgets) and native text typing remain functional.

## How to use it

1. Open the extension popup on any regular web page.
2. Toggle the **Keyboard Only** switch (`Toggle Keyboard Only`) on.
3. Navigate the page using `Tab`, `Shift+Tab`, `Enter`, `Space`, arrow keys, `Home`, `End`, and `Escape`. Mouse clicks on page content are blocked while the guide panel itself remains clickable (collapsible via its toggle button).
4. Toggle **Keyboard Only** off to restore mouse input and remove the injected stylesheet, skip link, and guide panel.

## How it works

1. `src/popup/Popup.tsx` writes `keyboardOnlyEnabled` to `chrome.storage.sync` and sends `MessageType.TOGGLE_KEYBOARD_ONLY` to the active tab. `src/content/index.ts` calls `pauseRescan(600)` and `enableKeyboardOnly()` / `disableKeyboardOnly()` (`src/content/keyboard-mode.ts`).
2. `enableKeyboardOnly()` injects `#a11y-inspector-keyboard-style` (forces a `3px solid #1D4ED8` `:focus` outline on focusable elements, and a red `#DC2626` outline on elements with inline `outline: none`), sets `document.body.style.cursor = 'none'` (saving `originalCursor`), and calls `injectSkipLink()` if none of `EXISTING_SKIP_LINK_SELECTORS` (`a[href="#main"]`, `a[href="#content"]`, `[id="skip-to-content"]`) exist.
3. Capture-phase mouse blockers (`createMouseBlocker`) intercept `BLOCKED_MOUSE_EVENTS` (`click`, `mousedown`, `mouseup`, `mouseover`, `mouseenter`, `contextmenu`) with `preventDefault()` and `stopPropagation()`, with two exemptions:
   - Keyboard-synthesised clicks where `eventType === 'click' && event.detail === 0`.
   - Targets inside `#a11y-inspector-tab-overlay` or `#a11y-guide-panel`.
4. Keyboard handlers (`activeKeydownHandler` / `activeKeyupHandler`) support:
   - `usesNativeKeys(el)`: leaves `textarea`, `select`, `contentEditable`, and text-like `<input>` elements untouched for `Enter` and `Space` so typing and form submission work normally.
   - `handleEnter` and `handleSpace`: activate buttons, checkboxes (toggling `aria-checked` for `role="checkbox"`), and non-link controls via `active.click()` (`detail === 0`). Native `<a href>` links pass through on `Enter`.
   - `handleArrow` and `handleHomeEnd`: move focus across composite widget items (`[role="menu"]`, `[role="listbox"]`, `[role="radiogroup"]`).
   - `handleEscape`: collapses `[aria-expanded="true"]` ancestors/elements and runs `checkFocusTrap()` (warns in console if a `[role="dialog"]` has no keyboard-accessible close button).
   - `Tab`: temporarily sets `data-a11y-tab-pressed` for `TAB_PRESSED_DURATION_MS = 200`.
5. The floating `#a11y-guide-panel` (styled by `#a11y-guide-style`) updates on `focusin` using `getRole`, `getAccessibleName` (`src/content/aria-utils.ts`), and `ROLE_GUIDES` (23 specific roles plus `default`), keeping per-role checklist state in an in-memory `Map` (`checklistState`).
6. `src/content/index.ts` also exposes a `window.postMessage` bridge (`feature: 'keyboardMode'`, actions `'enable' | 'disable' | 'status'`).

## High-level design

```mermaid
flowchart TD
    Popup["Popup (Popup.tsx)"] -->|"TOGGLE_KEYBOARD_ONLY"| CS["Content Script (index.ts)"]
    CS -->|"enableKeyboardOnly()"| KM["keyboard-mode.ts"]
    KM -->|"injects"| Style["#a11y-inspector-keyboard-style & #a11y-guide-style"]
    KM -->|"injects if missing"| Skip["#a11y-inspector-skip-link"]
    KM -->|"renders"| Guide["#a11y-guide-panel"]
    KM -->|"capture blockers"| Mouse["Blocks click/mousedown/mouseup/mouseover/mouseenter/contextmenu"]
    KM -->|"keydown/focusin"| Keys["Allows native inputs; handles Enter/Space/Arrow/Escape & updates guide"]
```

## Messages and storage

| Item                   | Kind    | Area / Direction        | Purpose                                                          |
| ---------------------- | ------- | ----------------------- | ---------------------------------------------------------------- |
| `TOGGLE_KEYBOARD_ONLY` | Message | Popup -> Content script | Enables or disables keyboard-only mode (`{ enabled: boolean }`). |
| `RESET_ALL_FEATURES`   | Message | Popup -> Content script | Calls `disableKeyboardOnly()` via `teardownAllFeatures()`.       |
| `keyboardOnlyEnabled`  | Storage | `sync`                  | Persists toggle state across popup reopens and page loads.       |

## Limits and edge cases

- **Native text controls preserved**: `usesNativeKeys` explicitly exempts `textarea`, `select`, `contentEditable`, and text inputs (anything outside `NON_TEXT_INPUT_TYPES`: `button`, `submit`, `reset`, `checkbox`, `radio`, `image`, `file`, `color`, `range`) from `Enter`/`Space` interception.
- **Guide checklist persistence**: Per-role verification checkboxes inside `#a11y-guide-panel` are stored only in an in-memory `Map` (`checklistState`) and reset on page reload or disable.
- **Focus trap detection**: `checkFocusTrap()` only checks `[role="dialog"]` for descendants matching `[data-dismiss], button, [aria-label*="close" i], [aria-label*="dismiss" i]` on `Escape` and logs a `console.warn`; it does not forcibly break traps.

## Tests

- Unit: `tests/content/keyboard-mode.test.ts`
- E2E: `e2e/tests/regressions.spec.ts` (H6)

## Source files

- `src/content/keyboard-mode.ts`
- `src/content/styles/keyboard-mode.css`
- `src/content/aria-utils.ts`
- `src/content/index.ts`
- `src/popup/Popup.tsx`
