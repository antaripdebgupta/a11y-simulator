# Screen Reader Simulator

## Overview

The Screen Reader Simulator listens for keyboard focus changes on the page and announces each focused element's accessible name, ARIA role, heading level, and interactive states using the browser's Web Speech API (`window.speechSynthesis`). It helps developers verify accessible names and roles while tabbing through a page without launching a full OS screen reader.

## How to use it

1. Open the extension popup on any regular web page.
2. Toggle the **Screen Reader** switch (`Toggle Screen Reader`) on.
3. Press `Tab` (or otherwise focus elements on the page) to hear announcements of accessible name, role, heading level, and states.
4. Toggle **Screen Reader** off to stop listening and cancel any active speech utterance.

## How it works

1. Toggling **Screen Reader** in `src/popup/Popup.tsx` persists `screenReaderEnabled` to `chrome.storage.sync` and sends `MessageType.TOGGLE_SCREEN_READER` to the active tab.
2. `src/content/index.ts` calls `pauseRescan(600)` and invokes `initScreenReader()` or `destroyScreenReader()` in `src/content/screen-reader.ts`, persisting `screenReaderEnabled` to `chrome.storage.sync`.
3. `initScreenReader()` attaches capture-phase `focusin` (`handleFocusIn`) and `focusout` (`handleFocusOut`) listeners on `document`.
4. On `focusin`, `handleFocusIn` ignores `document.body` and `document.documentElement`, then calls `computeAccessibility(target)`:
   - `name` via `getAccessibleName(element)` (`src/content/aria-utils.ts`).
   - `role` via `getRole(element)` (`src/content/aria-utils.ts`); omitted from speech if `'generic'`.
   - `level` via `getHeadingLevel(element)` (`aria-level` on `role="heading"` or `H1`–`H6`).
   - `states` via `computeStates(element)`: `required`, `invalid`, `disabled`, `checked` / `not checked`, `expanded` / `collapsed`, `pressed`, `selected` / `not selected`.
5. `formatAnnouncement` joins the non-empty parts with `", "`. `speak(text)` deduplicates consecutive identical announcements (`lastAnnouncement`, reset on `focusout`), cancels prior speech (`window.speechSynthesis.cancel()`), constructs a `SpeechSynthesisUtterance` with `volume = 1`, `pitch = 1`, and `rate = getSpeechRate()` (`1.0` on non-Android Linux, `1.4` on other platforms), and calls `window.speechSynthesis.speak(utterance)`.
6. `src/content/index.ts` also restores `initScreenReader()` on page load when `screenReaderEnabled` is `true` in `chrome.storage.sync`, and exposes a `window.postMessage` bridge (`feature: 'screenReader'`, actions `'enable' | 'disable' | 'status' | 'test'`).

## High-level design

```mermaid
sequenceDiagram
    participant Popup as "Popup (Popup.tsx)"
    participant CS as "Content Script (index.ts)"
    participant SR as "screen-reader.ts"
    participant Speech as "window.speechSynthesis"

    Popup->>CS: "TOGGLE_SCREEN_READER { enabled: true }"
    CS->>SR: "initScreenReader()"
    Note over SR: "User focuses an element (focusin)"
    SR->>SR: "getAccessibleName + getRole + computeStates"
    SR->>Speech: "cancel() then speak(SpeechSynthesisUtterance)"
```

## Messages and storage

| Item                   | Kind    | Area / Direction        | Purpose                                                                  |
| ---------------------- | ------- | ----------------------- | ------------------------------------------------------------------------ |
| `TOGGLE_SCREEN_READER` | Message | Popup -> Content script | Enables or disables focus speech announcements (`{ enabled: boolean }`). |
| `RESET_ALL_FEATURES`   | Message | Popup -> Content script | Calls `destroyScreenReader()` via `teardownAllFeatures()`.               |
| `screenReaderEnabled`  | Storage | `sync`                  | Persists toggle state across popup reopens and page loads.               |

## Limits and edge cases

- **No virtual cursor or browse mode**: Only responds to DOM `focusin` events; it does not simulate NVDA/VoiceOver virtual cursor navigation, live-region announcements, or full ARIA spec semantics.
- **Missing Web Speech API**: If `window.speechSynthesis` is unavailable, `speak()` logs a warning and returns without throwing.
- **Duplicate suppression**: Repeating focus on an element that produces the exact same string without an intervening `focusout` is skipped (`lastAnnouncement`).
- **Platform speech rate**: `getSpeechRate()` returns `1.0` when `navigator.userAgent` matches `Linux` (excluding `Android`) and `1.4` otherwise.

## Tests

- Unit: `tests/content/screen-reader.test.ts`, `tests/content/aria-utils.test.ts`
- E2E: `e2e/tests/features.spec.ts`

## Source files

- `src/content/screen-reader.ts`
- `src/content/aria-utils.ts`
- `src/content/index.ts`
- `src/popup/Popup.tsx`
