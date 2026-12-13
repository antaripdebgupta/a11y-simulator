# Chrome and Firefox Support

## Overview

A11y Simulator builds separate Manifest V3 packages for Chrome (`dist-chrome/`) and Firefox (`dist-firefox/`) from a single TypeScript and React codebase. Browser API differences are isolated behind `src/shared/platform.ts` (`IS_FIREFOX`, `BUILD_TARGET`, `openSidePanel`), two target manifests (`public/manifest.json` and `public/manifest.firefox.json`), and a target-aware Vite + `scripts/finalize-build.js` packaging pipeline.

## How to use it

- **Build for Chrome**: Run `npm run build:chrome` (or `npm run build`), then load `dist-chrome/` via `chrome://extensions` (**Developer mode** -> **Load unpacked**).
- **Build for Firefox**: Run `npm run build:firefox`, then load `dist-firefox/manifest.json` via `about:debugging#/runtime/this-firefox` (**Load Temporary Add-on**).
- **Build both**: Run `npm run build:all` to produce `dist-chrome/`, `dist-firefox/`, `a11y-simulator-chrome-v1.0.0.zip`, and `a11y-simulator-firefox-v1.0.0.zip`.

## How it works

1. **Platform detection (`src/shared/platform.ts`)**:
   - `IS_FIREFOX` checks `navigator.userAgent.includes('Firefox')` in pages/content scripts, falling back to `typeof globalThis.browser !== 'undefined'` in background contexts.
   - `BUILD_TARGET` reads Vite's compile-time `__BUILD_TARGET__` define (`'chrome' | 'firefox'`, defaulting to `'chrome'`).
   - `openSidePanel(tabId)` opens Chrome's Side Panel via `chrome.sidePanel.open({ tabId })` when `!IS_FIREFOX`, and opens Firefox's sidebar via `browser.sidebarAction.open()` (falling back to `.toggle()` or `chrome.sidePanel.open`) when `IS_FIREFOX`.
2. **Build and finalize pipeline (`vite.config.ts`, `vite.content.config.ts`, `scripts/finalize-build.js`)**:
   - `npm run build:chrome` / `npm run build:firefox` sets `BUILD_TARGET=chrome|firefox`, runs `vite build` (popup, sidepanel, background, `axe.min.js`) followed by `vite build --config vite.content.config.ts` (IIFE `content/index.js` + 6 CSS files), and runs `node scripts/finalize-build.js chrome|firefox`.
   - `scripts/finalize-build.js` copies `public/manifest.json` (Chrome) or `public/manifest.firefox.json` (Firefox) to `dist/manifest.json`, removes any accidentally copied `manifest.firefox.json`, renames `dist/` to `dist-chrome/` or `dist-firefox/`, and zips the output folder.
3. **Code-level differences between Chrome and Firefox**:

| Area                         | Chrome (`dist-chrome`)                                                                                                                                                                                         | Firefox (`dist-firefox`)                                                                                                                                                                                                                     | Source                                                                                        |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Manifest file                | `public/manifest.json`                                                                                                                                                                                         | `public/manifest.firefox.json`                                                                                                                                                                                                               | `scripts/finalize-build.js`                                                                   |
| Minimum browser version      | Not confirmed in code (not specified in `public/manifest.json`)                                                                                                                                                | Gecko `strict_min_version: "109.0"` (`id: "a11y-simulator@antaripdebgupta"`)                                                                                                                                                                 | `public/manifest.firefox.json`                                                                |
| Panel surface & manifest key | `side_panel.default_path: "sidepanel/index.html"` + `"sidePanel"` permission                                                                                                                                   | `sidebar_action.default_panel: "sidepanel/index.html"` (no `"sidePanel"` permission)                                                                                                                                                         | `public/manifest*.json`, `src/shared/platform.ts`                                             |
| Background registration      | `background.service_worker: "background/index.js"` (`type: "module"`)                                                                                                                                          | `background.scripts: ["background/index.js"]` (`type: "module"`)                                                                                                                                                                             | `public/manifest*.json`                                                                       |
| Host permissions             | `["http://*/*", "https://*/*", "file://*/*"]`                                                                                                                                                                  | `["<all_urls>", "file://*/*"]`                                                                                                                                                                                                               | `public/manifest*.json`                                                                       |
| Keyboard command             | `toggle-sidepanel` (`Ctrl+Shift+Y` / `Command+Shift+Y`), handled in `service-worker.ts` when `!IS_FIREFOX`                                                                                                     | `_execute_sidebar_action` (`Alt+Shift+A`)                                                                                                                                                                                                    | `public/manifest*.json`, `src/background/service-worker.ts`                                   |
| Colour blindness filter      | SVG `<filter>` with `feColorMatrix` (`#a11y-inspector-svg-filters`)                                                                                                                                            | CSS filter approximation (`#a11y-colour-blind-css-firefox`) + popup note                                                                                                                                                                     | `src/content/colour-blind.ts`, `src/popup/Popup.tsx`                                          |
| Retry & timing adjustments   | Popup scan/ping: 1 attempt; popup close immediate; crawler: `waitForContentScript` `6000 ms`, `sendScanMessageWithRetry` 2 attempts / `500 ms` delay, `CrawlPanel` `START_CRAWL` 2 attempts / `100 ms` SW wake | Popup scan/ping: 3 attempts + `600 ms` auto-scan delay + `150 ms` close delay; crawler: `waitForContentScript` `15000 ms`, `sendScanMessageWithRetry` 3 attempts / `800 ms` delay, `CrawlPanel` `START_CRAWL` 4 attempts / `1000 ms` SW wake | `src/popup/Popup.tsx`, `src/background/crawler.ts`, `src/sidepanel/components/CrawlPanel.tsx` |
| Report browser label         | `'Chrome'`                                                                                                                                                                                                     | `'Firefox'`                                                                                                                                                                                                                                  | `src/popup/utils/exportReport.ts`, `src/popup/utils/exportVpat.ts`                            |

## High-level design

```mermaid
flowchart TD
    Code["Shared TypeScript/React Source (src/)"]
    Platform["src/shared/platform.ts (IS_FIREFOX, BUILD_TARGET, openSidePanel)"]
    Build["vite build + vite.content.config.ts"]
    Finalize["scripts/finalize-build.js"]
    ChromePkg["dist-chrome/ (manifest.json: side_panel + service_worker)"]
    FirefoxPkg["dist-firefox/ (manifest.firefox.json: sidebar_action + scripts)"]

    Code --> Platform
    Code --> Build
    Build --> Finalize
    Finalize -->|"chrome"| ChromePkg
    Finalize -->|"firefox"| FirefoxPkg
```

## Messages and storage

None specific to platform detection; all messages and storage keys are shared between Chrome and Firefox.

## Limits and edge cases

- **Firefox colour-blindness approximation**: Because Firefox uses `FIREFOX_CSS_FILTERS` (`grayscale`/`sepia`/`hue-rotate`/`saturate`) instead of SVG `feColorMatrix`, `Popup.tsx` shows `"Firefox uses CSS approximation — colours are less precise than Chrome."`.
- **CI manifest checks**: `.github/workflows/ci.yml` verifies `dist-chrome/manifest.json` contains `sidePanel`, `dist-firefox/manifest.json` contains `sidebar_action`, and `dist-firefox/manifest.json` does not contain `"sidePanel"`.
- **E2E coverage**: Playwright E2E tests (`e2e/`) run against `dist-chrome/` in Chromium only; there is no Firefox E2E suite.

## Tests

- Unit: `tests/content/colour-blind.test.ts`
- CI: `.github/workflows/ci.yml` (`Verify manifests` step)
- E2E: `e2e/` targets `dist-chrome/` only.

## Source files

- `public/manifest.json`, `public/manifest.firefox.json`
- `src/shared/platform.ts`
- `vite.config.ts`, `vite.content.config.ts`, `scripts/finalize-build.js`
- `src/background/service-worker.ts`, `src/background/crawler.ts`
- `src/content/colour-blind.ts`
- `src/popup/Popup.tsx`, `src/popup/utils/exportReport.ts`, `src/popup/utils/exportVpat.ts`
- `src/sidepanel/components/CrawlPanel.tsx`
- `.github/workflows/ci.yml`
