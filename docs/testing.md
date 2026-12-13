# End-to-End Testing Guide

This project uses **Playwright Test** (`@playwright/test`) to run end-to-end tests against the real built Chrome MV3 extension (`dist-chrome/`).

## Run Commands

```bash
# Run the full E2E suite (builds dist-chrome once in globalSetup)
xvfb-run -a npm run e2e

# Run only the fast @smoke suite (<2 min)
xvfb-run -a npm run e2e:smoke

# Skip rebuilding dist-chrome if already built
E2E_SKIP_BUILD=1 xvfb-run -a npm run e2e

# Interactive UI / headed debugging (requires a display)
npm run e2e:ui
npm run e2e:headed

# Unit tests, lint, and strict TypeScript checks (includes e2e/)
npm run test
npm run lint
npm run type-check
```

## Architecture

```text
e2e/
  playwright.config.ts   # Projects (smoke, regression, core, slow), retries, trace-on-failure
  tsconfig.json          # Strict TypeScript config for e2e/
  constants.ts           # Derived paths, ports, timeouts, and product limits
  global-setup.ts        # Builds dist-chrome once and verifies manifest/entry artifacts
  fixtures/
    server.fixture.ts    # Per-worker local HTTP servers (primary + second-origin)
    context.fixture.ts   # Persistent Chromium context with dist-chrome + localhost request guard
    extension.fixture.ts # Per-test storage isolation, diagnostics, page factories, cleanup
  helpers/               # Single-responsibility boundaries (storage, service-worker, scan-wait, etc.)
  pages/                 # Page Objects: PopupPage, SidePanelPage, CrawlPanel (no assertions)
  data/                  # Confirmed expected rules, data-driven tables, typed builders
  site/                  # Static local HTML fixtures (zero external network)
  tests/                 # Independent spec files (*.spec.ts)
```

## How Fixtures Work

- **Per-worker isolation**: Each Playwright worker gets its own throwaway profile directory under `e2e/.tmp/` and its own HTTP fixture server ports (`E2E_BASE_PORT + workerIndex * 2` and `+1`).
- **Localhost-only request guard**: Every browser context blocks and fails the test if any HTTP(S) request leaves `127.0.0.1` / `localhost`.
- **Per-test cleanup**: Before and after each test, `chrome.storage.local` and `chrome.storage.sync` are cleared, extra tabs are closed, server hit counters are reset, and unexpected console/page errors fail the test. On failure, traces, storage dumps, console errors, and `/__hits` logs are attached automatically.

## Adding a Fixture Page, Table Row, or Test

Adding a new data-driven case takes **at most 1 new fixture file + 1 table row** (no helper edits needed).

Example — adding a new severity filter case in `e2e/data/tables.ts`:

```ts
export const SEVERITY_FILTER_CASES: readonly SeverityFilterCase[] = [
  { filter: 'Critical', expectedRuleId: 'image-alt', excludedRuleId: 'color-contrast' },
  { filter: 'Serious', expectedRuleId: 'color-contrast', excludedRuleId: 'image-alt' },
  { filter: 'Moderate', expectedRuleId: 'skip-link-functional', excludedRuleId: 'image-alt' },
  // Add one row here — sidepanel.spec.ts picks it up automatically:
  { filter: 'Minor', expectedRuleId: 'some-minor-rule', excludedRuleId: 'image-alt' },
];
```

## Test Tags

- `@smoke`: Fast sanity checks (extension loads, onboarding flows). Runs via `npm run e2e:smoke`.
- `@regression`: Locks in specific code-review fixes (H1–H7, M1–M6).
- `@slow`: Multi-page crawl, timeout handling, and MV3 service-worker lifecycle tests.

## Known Limits

- **Side Panel active-tab behaviour**: Playwright opens `sidepanel/index.html` as a regular tab rather than Chrome's native side-panel surface, which makes the side-panel tab itself the active tab. Tests in `sidepanel.spec.ts` run real scans via the service worker first and shim `chrome.tabs.query({ active: true })` on the side-panel page to point at the real scanned fixture tab.
- **Chrome only**: Full E2E runs against `dist-chrome/` in Chromium (`headless: false` under `xvfb-run`).
