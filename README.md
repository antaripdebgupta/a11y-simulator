# A11y Simulator — WCAG Accessibility Tester

![WCAG 2.0 / 2.1 / 2.2 AA](https://img.shields.io/badge/WCAG_2.0_%2F_2.1_%2F_2.2-AA-1d4ed8?style=flat-square)
![Manifest V3](https://img.shields.io/badge/Manifest-V3-7c3aed?style=flat-square)

A Chrome DevTools companion that brings real-time WCAG 2.0 / 2.1 / 2.2 violation scanning, tab order visualisation, screen reader simulation, keyboard-only mode, and colour blindness emulation into a single zero-configuration browser extension. A11y Simulator targets developers and QA engineers who need to catch accessibility regressions during development, not after. Unlike axe DevTools, it requires no account and no browser devtools panel; unlike WAVE, it does not inject a visual toolbar that reflows the page — all overlays are non-destructive and can be toggled off at any time.

---

## Features

| Feature                        | Description                                                                                                                                                                                                  | WCAG Coverage                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| **WCAG Scanner**               | Runs axe-core on the active page and reports violations grouped by WCAG success criterion. Badge updates live via a MutationObserver loop.                                                                   | 1.1.1, 1.3.1, 1.4.3, 1.4.11, 2.4.2, 4.1.1, 4.1.2, and all other axe-core rules |
| **Tab Order Visualiser**       | Queries all focusable elements using `TreeWalker`, sorts them by DOM order, and overlays numbered badges that match the natural tab sequence.                                                                | 1.3.2 Meaningful Sequence, 2.4.3 Focus Order, 2.4.7 Focus Visible              |
| **Screen Reader Simulator**    | Announces the ARIA role, accessible name, heading level, and state of the focused element via the Web Speech API on each `focus` event. Speech rate is platform-adjusted (1.0 on Linux, 1.4 on Windows).     | 1.3.1 Info and Relationships, 4.1.2 Name, Role, Value, 4.1.3 Status Messages   |
| **Keyboard-Only Mode**         | Intercepts and cancels `mousedown`, `mouseup`, `click`, and `contextmenu` events, forcing all interaction through keyboard input.                                                                            | 2.1.1 Keyboard, 2.1.2 No Keyboard Trap                                         |
| **Colour Blindness Emulation** | Injects an SVG `<filter>` with a clinically-derived `feColorMatrix` onto `document.documentElement` for deuteranopia, protanopia, tritanopia, and achromatopsia. An on-page indicator shows the active mode. | 1.4.1 Use of Colour, 1.4.3 Contrast (Minimum)                                  |

---

## Architecture

```mermaid
flowchart TD
    User([User])

    subgraph Extension["Chrome Extension (MV3)"]
        Popup["Popup\n(React UI)"]
        SidePanel["Side Panel\n(ARIA Tree / Violations)"]
        SW["Background\nService Worker"]

        subgraph Content["Content Script — Isolated World (IIFE)"]
            Scanner["WCAG Scanner\n(axe-core)"]
            TabOrder["Tab Order\nVisualiser"]
            ScreenReader["Screen Reader\nSimulator"]
            KeyboardMode["Keyboard-Only\nMode"]
            ColourBlind["Colour Blindness\nEmulation"]
        end
    end

    PageDOM["Page DOM"]
    Storage[("chrome.storage")]

    User -->|click icon| Popup
    User -->|open panel| SidePanel
    Popup -- chrome.runtime.sendMessage --> SW
    SidePanel -- chrome.runtime.sendMessage --> SW
    SW -- chrome.tabs.sendMessage --> Content
    Content -- chrome.runtime.sendMessage --> SW
    SW <--> Storage
    Popup <--> Storage

    Scanner -->|reads / observes| PageDOM
    TabOrder -->|overlays badges| PageDOM
    ScreenReader -->|Web Speech API| PageDOM
    KeyboardMode -->|intercepts events| PageDOM
    ColourBlind -->|SVG filter| PageDOM
```

---

## Getting started

```bash
# 1 — Clone
git clone https://github.com/antaripdebgupta/a11y-simulator.git
cd a11y-simulator

# 2 — Install dependencies
npm install

# 3 — Build
npm run build

# 4 — Load the extension in Chrome
# Open chrome://extensions, enable Developer mode,
# click "Load unpacked", and select the dist/ folder.
```

After loading, pin the extension from the Chrome toolbar. Navigate to any page and click the A11y Simulator icon to open the popup.

---

## Development

### Watch mode

Two Vite processes run in parallel: one for the popup / sidepanel / background bundle, and one for the IIFE content script bundle. The `concurrently` package keeps both running with colour-coded output.

```bash
npm run dev
```

Reload the extension in `chrome://extensions` after each build cycle (Chrome does not hot-reload MV3 service workers automatically).

### Recommended test page

[`dequeuniversity.com/demo/mars/`](https://dequeuniversity.com/demo/mars/) is the most representative test page for manual validation. It contains known WCAG violations across multiple rule categories, a complex tab order, meaningful ARIA roles, and sufficient colour contrast failures to exercise all five features simultaneously.

### Running tests

```bash
# All tests, single run
npm run test

# Watch mode
npm run test:watch

# Coverage report
npm run test:coverage
```

---

## Known limitations

- Automated scanning catches ~30% of WCAG issues; manual evaluation is still required.
- Screen reader simulator does not replace NVDA or VoiceOver — no virtual cursor or full ARIA spec support.
- ARIA Tree is capped at 300 nodes / 6 levels deep; large DOMs show a partial view.
- Colour blindness emulation is a visual approximation, not a precise perceptual model.

---

## Contributing

```bash
# Fork the repo, then:
git checkout -b feat/your-feature-name
npm install
npm run dev
# Make changes, then:
npm run test
npm run type-check
npm run lint
git push origin feat/your-feature-name
# Open a pull request against main
```

---

## License

MIT © 2026
