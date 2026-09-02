## Multi-page / Site Crawl

Scan an entire website in one click and get a site-wide accessibility
score, WCAG conformance table, and per-page violation breakdown —
without leaving the browser.

---

### How it works

The crawler opens a dedicated background tab (never stealing focus from
your current tab), visits pages one at a time starting from a seed URL,
runs the full axe-core scan plus all custom rules on each page, and
aggregates the results into a site-level report. When finished, the tab
is automatically closed.

---

### Starting a crawl

1. Open the A11y Simulator side panel on any page
2. Click the **Crawl** tab
3. The start URL is pre-filled from your active tab — change it if needed
4. Set your options and click **Start crawl**

---

### Configuration options

| Option               | Default        | Description                                                                                                                                 |
| -------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Start URL            | Active tab URL | The seed page. The crawler follows links from here.                                                                                         |
| Max pages            | 10             | How many pages to scan. Maximum is 50.                                                                                                      |
| Same domain only     | ✓ On           | Only follow links that stay on the same hostname.                                                                                           |
| Include subdomains   | Off            | Also follow links to subdomains of the seed domain (e.g. `docs.example.com` when seeding `example.com`).                                    |
| Respect robots.txt   | ✓ On           | Checks `/robots.txt` on the seed domain and skips disallowed paths.                                                                         |
| Exclude URL patterns | (empty)        | One pattern per line. Supports plain string matching (`/logout`) and regular expressions (`\.pdf$`). Any URL matching a pattern is skipped. |

---

### What gets scanned

Every page is scanned with the same ruleset as the single-page scanner:

- All axe-core WCAG 2.0 / 2.1 / 2.2 rules (Level A, AA, and AAA)
- All custom rules: `svg-img-alt`, `placeholder-label-only`,
  `role-button-keyboard`, `focus-style-removed`,
  `css-animation-no-stop`, `color-only-meaning`,
  `label-for-id-mismatch`, `video-autoplay-audio`
- Best-practice rules (shown separately, excluded from score)

---

### Site score

The site score is the average of all per-page scores, using the same
formula as the single-page Score tab:

```
page score = 100 − (critical×10 + serious×5 + moderate×2 + minor×1)
             clamped to 0
site score = average of all page scores (WCAG violations only)
```

| Grade | Score range | Meaning                                    |
| ----- | ----------- | ------------------------------------------ |
| A     | 90–100      | Excellent — few or no automated violations |
| B     | 75–89       | Good — minor issues only                   |
| C     | 55–74       | Needs work — serious issues present        |
| D     | 35–54       | Poor — significant violations across pages |
| F     | 0–34        | Critical — major barriers present          |

---

### Reading the results

**Summary bar** shows:

- Site score and grade
- Pages scanned
- Pages that errored (load failure, timeout, CSP block)
- Total violation count across all pages
- Duration

**Most common issue** — the rule that appeared on the most pages.
Fixing this one rule will improve the score across the entire site.

**Worst page** — direct link to the page with the lowest score.

**Per-page cards** show the score, page title, URL, violation count,
and the top 3 failing rules as colour-coded chips. Click **+N more**
to expand and see all rules for that page inline.

**Sort and filter:**

- Sort by: worst score first (default), most violations, or URL
- Filter by grade: show only F pages, only A pages, etc.

**Errors** — pages that could not be scanned are listed in a
collapsible section with the error type and reason:

| Error code    | Cause                                                        |
| ------------- | ------------------------------------------------------------ |
| `LOAD_FAILED` | Page did not reach `complete` status within 15 seconds       |
| `TIMEOUT`     | axe scan did not respond within 20 seconds                   |
| `SCAN_FAILED` | Content script could not be reached (CSP or extension error) |
| `BLOCKED`     | URL was disallowed by robots.txt or an exclude pattern       |

---

### Exporting results

#### VPAT HTML Report

Click **Export VPAT Report** after a crawl completes to download a
professional accessibility conformance report as a standalone HTML file.

The VPAT report includes:

- **Cover page** — site URL, scan date, tool version, pages scanned,
  and site score
- **WCAG 2.1 conformance table** — all 50 Level A and AA success
  criteria, each with:
  - Conformance status: _Supports_ / _Partially Supports (N/M pages)_ /
    _Does Not Support_
  - Remarks and evidence: links to every failing page with the specific
    rule IDs, descriptions, and affected element counts
- **Pages overview table** — all scanned pages with score, grade,
  critical count, serious count, and violation total
- **Per-page detail sections** — full violation table per page with
  rule ID, severity, WCAG criterion, description, and element count
- **Disclaimer** — automated tools cover ~30–40% of WCAG issues;
  manual testing is required before making formal conformance claims

File is named: `vpat-{hostname}-{YYYY-MM-DD}.html`

The report is self-contained — no external dependencies, works offline,
and is formatted for printing.

---

### Limits and behaviour

| Limit               | Value  | Reason                                    |
| ------------------- | ------ | ----------------------------------------- |
| Max pages per crawl | 50     | Prevents unbounded memory and network use |
| Max URL queue size  | 50     | Caps discovered-but-unvisited URLs        |
| Page load timeout   | 15 s   | Skips pages that hang on load             |
| Scan timeout        | 20 s   | Skips pages where axe does not respond    |
| Delay between pages | 800 ms | Rate-limits requests — polite to servers  |
| Concurrent crawls   | 1      | Only one crawl runs at a time             |

The crawler respects server load by waiting 800 ms between each page
request. If you need to stop early, click **Stop** — the background
tab is closed immediately and results collected so far are preserved.

Only one crawl can run at a time. Starting a new crawl while one is
running is blocked until the current crawl finishes or is stopped.

---

### What the crawler does not do

- **Does not log in** — pages behind authentication are scanned as
  anonymous users. Use the single-page scanner on authenticated pages.
- **Does not execute JavaScript interactions** — dynamic content
  revealed by clicking or scrolling may not be scanned.
- **Does not follow cross-domain links** by default — enable
  _Include subdomains_ for subdomain coverage.
- **Does not replace a full site audit** — automated tools detect
  ~30–40% of WCAG issues. The VPAT report includes a disclaimer to
  this effect.
- **Does not persist crawl history** — only the most recent crawl
  result is stored. Starting a new crawl replaces the previous result.

---

### Tips for best results

- **Start from your sitemap** — if your site has `/sitemap.xml`,
  paste a high-level section URL as the seed so the crawler discovers
  the most representative pages.
- **Use exclude patterns** to skip login, logout, admin, and PDF URLs:
  ```
  /logout
  /admin
  /api
  \.pdf$
  \.zip$
  ```
- **Set max pages to 5** for a quick smoke test, or **50** for a
  thorough audit before a release.
- **Run on staging** — scan your staging environment before deploying
  so regressions are caught before they reach production.
- **Fix the most common issue first** — the summary shows which rule
  appears on the most pages. One fix can improve scores site-wide.

## How the Multi-page Crawler Works

### Overview

The crawler is a background process that visits pages one at a time
in a hidden browser tab, scans each page for accessibility violations,
and builds a site-wide report from the results. You configure it once
and it runs automatically until it reaches the page limit or runs out
of links to follow.

---

### Architecture diagram

```
┌─────────────────────────────────────────────────────────────────┐
│                        SIDE PANEL (UI)                          │
│                                                                 │
│  [Config form] → Start Crawl → [Progress view] → [Results]     │
│       ↑                                               ↑         │
│       │           chrome.runtime.sendMessage          │         │
│       └───────────────────┬───────────────────────────┘         │
└───────────────────────────│─────────────────────────────────────┘
                            │
                  ┌─────────▼──────────┐
                  │  SERVICE WORKER    │
                  │  (background)      │
                  │                   │
                  │  receives:        │
                  │  START_CRAWL      │
                  │  STOP_CRAWL       │
                  │                   │
                  │  sends:           │
                  │  CRAWL_PROGRESS   │
                  │  CRAWL_COMPLETE   │
                  │  CRAWL_ERROR_PAGE │
                  └─────────┬──────────┘
                            │
                  ┌─────────▼──────────┐
                  │   crawler.ts       │
                  │   (engine)         │
                  │                   │
                  │  Queue: [url1,    │
                  │          url2,    │
                  │          url3...] │
                  │                   │
                  │  Visited: Set{}   │
                  │  Pages: []        │
                  │  Errors: []       │
                  └─────────┬──────────┘
                            │
                            │ chrome.tabs.create({ active: false })
                            │
                  ┌─────────▼──────────────────────────────┐
                  │  BACKGROUND TAB (hidden, never focused) │
                  │                                         │
                  │  Page 1 loaded → axe.run() → results   │
                  │  Page 2 loaded → axe.run() → results   │
                  │  Page 3 loaded → axe.run() → results   │
                  │  ...                                    │
                  │  chrome.tabs.remove() on finish/stop    │
                  └─────────────────────────────────────────┘
```

---

### Step-by-step: what happens when you click Start

#### Step 1 — Validation

The side panel validates your config before sending anything:

- Is the start URL a valid `http://` or `https://` URL?
- Is max pages between 1 and 50?
- If yes — sends `START_CRAWL` message to the service worker.

#### Step 2 — robots.txt check

Before opening any tab, the crawler fetches `/robots.txt` from the
seed domain and parses `Disallow:` rules for `User-agent: *`. If the
seed URL itself is disallowed, the crawl stops immediately with an
error. Individual page URLs are checked as they are discovered.

```
https://example.com/robots.txt

User-agent: *
Disallow: /admin/          ← pages under /admin are skipped
Disallow: /api/            ← pages under /api are skipped
Allow: /                   ← everything else is allowed
```

#### Step 3 — Background tab created

One browser tab is created with `active: false`. This tab is invisible
to you — it opens in the background and never steals your keyboard focus.
All 15+ pages are loaded and scanned in this single reused tab.

#### Step 4 — Page loop (BFS order)

For each URL in the queue:

```
┌──────────────────────────────────────────────────────────┐
│  while queue.length > 0 AND pages.length < maxPages:     │
│                                                          │
│  1. Pop next URL from queue                              │
│  2. Skip if already visited                              │
│  3. Skip if matches exclude pattern                      │
│  4. Skip if different domain (unless subdomains enabled) │
│  5. Broadcast CRAWL_PROGRESS → side panel shows URL      │
│  6. chrome.tabs.update(tabId, { url }) → load page       │
│  7. Wait for tab status === "complete" (max 15s)         │
│  8. Wait 500ms for content script to inject              │
│  9. Send REQUEST_AXE_SCAN to content script              │
│ 10. Receive violations (max 20s timeout)                 │
│ 11. Enrich: compute score, grade, severity counts        │
│ 12. Extract all <a href> links from the page             │
│ 13. Add new same-domain links to queue                   │
│ 14. Wait 800ms (rate limit)                              │
│ 15. Repeat                                               │
└──────────────────────────────────────────────────────────┘
```

#### Step 5 — Per-page result built

After each page scan, a `CrawlPageResult` object is created:

```
{
  url:            "https://example.com/about",
  title:          "About Us — Example",
  score:          72,
  grade:          "C",
  violationCount: 4,
  severityCounts: { critical:0, serious:3, moderate:1, minor:0 },
  violations: [
    { ruleId:"color-contrast", impact:"serious", nodeCount:2, wcag:"1.4.3" },
    { ruleId:"link-name",      impact:"serious", nodeCount:1, wcag:"2.4.4" },
    { ruleId:"heading-order",  impact:"moderate",nodeCount:1, wcag:"2.4.6" },
    { ruleId:"target-size",    impact:"serious", nodeCount:3, wcag:"2.5.8" },
  ],
  loadTimeMs: 1240,
  error: null
}
```

The side panel receives a `CRAWL_PROGRESS` message and adds this
page to the live results list immediately — you don't wait for all
pages to finish.

#### Step 6 — Error handling per page

If anything goes wrong on a specific page, the crawler records the
error and moves on. It never stops the whole crawl for one bad page.

```
Page fails to load within 15s  → error: LOAD_FAILED, continue
axe scan times out after 20s   → error: TIMEOUT, continue
Content script unreachable      → error: SCAN_FAILED, continue
URL disallowed by robots.txt    → error: BLOCKED, skipped silently
```

The page is added to the results with `error: "Page load timed out"`
and `score: 0, grade: F` so it appears in the report clearly marked
as failed.

#### Step 7 — Link discovery

After each successful page scan, the crawler reads all `<a href>`
elements from the page using `chrome.scripting.executeScript`. Each
discovered link is:

```
Raw link found: "https://example.com/blog/post-1#comments"
                         ↓
Normalise:      strip hash → "https://example.com/blog/post-1"
                         ↓
Checks:
  ✓ http or https protocol?
  ✓ same hostname as seed? (or subdomain if enabled)
  ✓ not already visited?
  ✓ not already in queue?
  ✓ queue size < 50?
  ✓ does not match any exclude pattern?
  ✓ allowed by robots.txt?
                         ↓
Add to queue: ["https://example.com/blog/post-1"]
```

URLs with different hashes but same path (`/page#section-1` and
`/page#section-2`) are treated as one URL — hash is stripped before
deduplication.

#### Step 8 — Crawl complete

When the queue is empty or the page limit is reached:

```
1. Close the background tab
2. Build CrawlSummary:
   - avgScore (mean of all page scores)
   - minScore + minScoreUrl (worst page)
   - mostCommonRule (rule appearing on most pages)
   - aggregated severity counts across all pages
   - total violations and total affected nodes
   - site grade (from avgScore)
3. Save to chrome.storage.local as lastCrawlResult
4. Broadcast CRAWL_COMPLETE → side panel shows full results
```

---

### How the results are calculated

#### Site score formula

```
For each page:
  page_score = max(0, 100 − (critical×10 + serious×5 + moderate×2 + minor×1))

Site score = round(sum(page_scores) / pages_scanned)
```

Example with 3 pages:

```
Page 1: /          → 3 serious, 0 critical → score = 100 − 15 = 85 (B)
Page 2: /about     → 1 critical, 2 serious → score = 100 − 20 = 80 (B)
Page 3: /contact   → 0 critical, 5 serious → score = 100 − 25 = 75 (B)

Site score = (85 + 80 + 75) / 3 = 80  →  Grade B
```

#### Most common rule

```
Count how many pages each rule appears on:

color-contrast-enhanced: 15 pages  ← most common → shown in summary
heading-order:           12 pages
link-name:                8 pages
target-size:              6 pages
```

This is different from total node count — a rule that fires once on
every page ranks higher than a rule that fires 50 times on one page.
Fixing the most common rule improves the score across the whole site.

#### VPAT conformance status

For each of the 50 WCAG 2.1 A/AA criteria:

```
0 pages failing    → "Supports"
1–(N-1) pages fail → "Partially Supports (K/N pages)"
All pages fail     → "Does Not Support"
```

Example for criterion 1.4.3 (Contrast Minimum) with 15 pages scanned:

```
Pages with color-contrast violations: 15
Pages scanned successfully:           15
Status: "Does Not Support"
Evidence: links to all 15 pages with specific selectors and node counts
```

---

### Data flow diagram

```
User clicks Start
      │
      ▼
[Side panel] ──START_CRAWL──────────────────▶ [Service worker]
                                                      │
                                                      ▼
                                               [crawler.ts]
                                                      │
                          ┌───────────────────────────┘
                          │   for each URL in queue:
                          │
                          ▼
                   [Background tab]
                   load URL (15s timeout)
                          │
                          ▼
                   [Content script]
                   axe.run() + custom rules
                   (20s timeout)
                          │
                          ▼
                   [crawler.ts]
                   build CrawlPageResult
                   extract links → add to queue
                   wait 800ms
                          │
                          ▼
[Side panel] ◀──CRAWL_PROGRESS── [Service worker]
(live update)                           │
                                        │  (repeat per page)
                                        │
                              queue empty OR maxPages reached
                                        │
                                        ▼
                               build CrawlSummary
                               close background tab
                               save to storage
                                        │
                                        ▼
[Side panel] ◀──CRAWL_COMPLETE── [Service worker]
(show full results + Export VPAT button)
```

---

### What export contains

The exported HTML file is a standalone document built from the crawl
results. It contains three main sections:

```
vpat-example_com-2026-08-28.html
│
├── Cover page
│   ├── Site URL, scan date, tool version
│   ├── Pages scanned, site score and grade
│   └── Disclaimer: automated tools cover ~30–40% of WCAG issues
│
├── WCAG 2.1 conformance table (50 criteria)
│   ├── 1.1.1 Non-text Content ........... Does Not Support
│   │         Evidence: /about (image-alt, 2 nodes)
│   │                   /contact (image-alt, 1 node)
│   ├── 1.4.3 Contrast Minimum ........... Partially Supports (8/15)
│   │         Evidence: /blog/post-1 (color-contrast, 3 nodes)
│   │                   /blog/post-2 (color-contrast, 1 node)
│   │                   ... 6 more pages
│   ├── 2.4.7 Focus Visible .............. Does Not Support
│   │         Evidence: / (focus-style-removed, html element)
│   └── 2.5.8 Target Size ................ Does Not Support
│             Evidence: / (target-size, 7 nodes)
│             ... all other criteria
│
└── Per-page detail (one section per page)
    ├── Page 1: Home — https://example.com/
    │   Score: 68 C
    │   ┌──────────────────┬──────────┬────────────────────┬────────┬─────────┐
    │   │ Rule             │ Severity │ Description        │ WCAG   │Elements │
    │   ├──────────────────┼──────────┼────────────────────┼────────┼─────────┤
    │   │ color-contrast   │ serious  │ Contrast ≥ 4.5:1  │ 1.4.3  │ 3       │
    │   │ target-size      │ serious  │ Touch target 24px │ 2.5.8  │ 7       │
    │   │ heading-order    │ moderate │ Heading sequence  │ 2.4.6  │ 2       │
    │   └──────────────────┴──────────┴────────────────────┴────────┴─────────┘
    │
    ├── Page 2: About — https://example.com/about/
    └── ... all other pages
```
