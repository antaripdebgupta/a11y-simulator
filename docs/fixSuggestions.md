## Inline Code Fix Suggestions

Every violation card in the Violations Report tab shows a **"How to fix ▸"**
toggle button. Clicking it reveals a corrected code snippet, a one-sentence
explanation, and a link to the relevant WCAG documentation.

### How it works

#### 1. Data extraction at scan time

When axe-core completes a scan, each violation node already contains the raw
material needed to generate a fix:

- `node.outerHTML` — the element's current HTML (up to 300 chars)
- `node.target[0]` — the CSS selector that identifies the element
- `node.any[].data` — rule-specific structured data (contrast ratio, fg/bg
  colours, font size, expected threshold)
- `node.failureSummary` — axe's plain-English description of what failed

These fields are preserved through the enrichment pipeline
(`enrichViolationsWithComponents`) and stored in `chrome.storage.local` as
part of `lastScanResult`, so they are available when the side panel renders
without requiring another DOM query.

#### 2. Context building in ViolationCard

When a `ViolationCard` renders, it builds a `FixContext` object from the
first affected node of the violation:

```typescript
const fixContext: FixContext = {
  outerHTML:             firstNode.outerHTML.slice(0, 300),
  selector:              String(firstNode.target[0]),
  impact:                violation.impact,
  // Contrast data — extracted from axe's any[].data:
  contrastRatio:         firstNode.any
    .find(c => ['color-contrast', 'color-contrast-enhanced'].includes(c.id))
    ?.data?.contrastRatio,
  fgColor:               /* same path */.data?.fgColor,
  bgColor:               /* same path */.data?.bgColor,
  expectedContrastRatio: /* same path */.data?.expectedContrastRatio,
  // Label data — parsed from outerHTML:
  labelFor:   html.match(/for=["']([^"']*)["']/)?.[1],
  tagName:    html.match(/^<([a-z][a-z0-9-]*)/i)?.[1]?.toLowerCase(),
  inputType:  html.match(/type=["']([^"']*)["']/i)?.[1],
};
```

Only the first node is used for context. If a violation has 10 affected
elements, the fix snippet reflects the first one — the developer applies the
same pattern to the rest.

#### 3. Fix generation in code-fixes.ts

`getCodeFix(ruleId, context)` looks up a fix function in the `FIXES` map and
calls it with the context:

```typescript
const FIXES: Record<string, FixFn> = {
  'image-alt': (ctx) => {
    // Use the actual element from outerHTML, not a placeholder
    const fixed = tag(ctx.outerHTML)
      .replace(/alt=["'][^"']*["']/, '')
      .replace('>', ` alt="[Describe what this image shows]">`);
    return {
      language: 'html',
      code: fixed,
      explanation: 'Add a descriptive alt attribute...',
      docsUrl: 'https://...',
    };
  },
  // 24 more rules...
};
```

Each fix function uses helper utilities to parse the outerHTML without
a DOM parser — purely via regex on the opening tag string:

| Helper                  | Purpose                                                     |
| ----------------------- | ----------------------------------------------------------- |
| `tag(html)`             | Extracts the opening tag e.g. `<img src="..." width="200">` |
| `attr(html, name)`      | Reads a specific attribute value from the tag string        |
| `inferTagName(html)`    | Gets the element tag e.g. `img`, `button`, `div`            |
| `inferInputType(html)`  | Reads `type=` for input elements                            |
| `existingClasses(html)` | Preserves the element's existing `class=`                   |

This means the generated snippet is always rooted in the real element on the
page. For `image-alt` on `<img src="hero.jpg" class="banner-img" width="600">`,
the fix is:

```html
<img src="hero.jpg" class="banner-img" width="600" alt="[Describe what this image shows]" />
```

— not a generic `<img alt="...">` placeholder.

For contrast violations, the fix function has access to the exact measured
values axe computed:

```css
/* Current: #767676 on #ffffff = 4.46:1 (needs 4.5:1) */
/* Adjust by darkening text: */
color: #595959; /* #595959 on white = 7.0:1 ✓ */
```

For `label-for-id-mismatch`, the `labelFor` field carries the broken `for=`
value from the actual `<label>` element so the fix shows the exact id string
that needs to be corrected:

```html
<!-- label points to id="email-wrong" but no element has that id -->
<label for="email-wrong">Email Address</label>
<input type="email" id="email-wrong" />
<!-- add matching id -->
```

#### 4. Rendering and interaction

The fix is rendered inside a collapsed `<details>`-style toggle in the
violation card. The toggle is **closed by default** to avoid increasing card
height for developers who only need the selector and severity:

```
[SERIOUS] color-contrast                          ← always visible
Element: a[href="...countdown"] > h3
▸ How to fix                                      ← collapsed by default
Learn more ↗
```

When expanded:

```
[SERIOUS] color-contrast
Element: a[href="...countdown"] > h3
▾ How to fix
  Adjust foreground or background colour to reach 4.5:1.
  ┌─────────────────────────────────────────── css  [Copy] ─┐
  │ /* Current: #e7c643 on #344b6e = 1.87:1 (needs 4.5:1) */│
  │ color: #000000;  /* 21:1 on this background ✓ */         │
  └──────────────────────────────────────────────────────────┘
  WCAG docs ↗
```

The **Copy** button writes `fix.code` to the clipboard via
`navigator.clipboard.writeText()` — no permissions beyond the side panel's
existing context are required. After a successful copy the button label
changes to **✓ Copied** for 2 seconds then resets to **Copy**.

#### 5. Graceful fallback

`getCodeFix()` is wrapped in a `try/catch` at the call site in
`ViolationCard`. If the fix function throws for any reason (malformed
outerHTML, unexpected node shape) the card silently falls back to the
existing **Learn more ↗** link. For rules that have no fix template at all
(niche axe rules, third-party rule sets) the same fallback applies
automatically — `hasCodeFix(ruleId)` returns `false` and the learn-more
link is shown instead.

#### 6. Adding a fix for a new rule

The library is designed for one-line extension. To add a fix for a new rule,
add a single entry to the `FIXES` map in `src/shared/code-fixes.ts`:

```typescript
'my-new-rule': (ctx) => ({
  language: 'html',
  code: `<!-- fix using ctx.outerHTML, ctx.selector, etc. -->`,
  explanation: 'One sentence explaining why this fixes the issue.',
  docsUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/...',
}),
```

No changes to `ViolationCard.tsx` are required. The toggle and copy button
appear automatically for any rule that returns a non-null `CodeFix`.

### Copying the fix

Each code block has a **Copy** button in its top-right corner. Clicking it
writes the snippet to the clipboard via `navigator.clipboard.writeText()` and
shows a **✓ Copied** confirmation for 2 seconds before resetting.

### Rules with fix suggestions (25 rules)

| Category  | Rules covered                                                             |
| --------- | ------------------------------------------------------------------------- |
| Images    | `image-alt`, `svg-img-alt`                                                |
| Forms     | `label`, `label-for-id-mismatch`, `placeholder-label-only`, `select-name` |
| Contrast  | `color-contrast`, `color-contrast-enhanced`                               |
| Colour    | `link-in-text-block`, `color-only-meaning`                                |
| Keyboard  | `role-button-keyboard`, `focus-style-removed`, `aria-hidden-focus`        |
| Structure | `html-has-lang`, `document-title`, `heading-order`                        |
| Links     | `link-name`                                                               |
| Buttons   | `button-name`, `label-content-name-mismatch`                              |
| Media     | `video-caption`, `video-autoplay-audio`, `css-animation-no-stop`          |
| Frames    | `frame-title`                                                             |
| ARIA      | `aria-roles`                                                              |
| IDs       | `duplicate-id`, `duplicate-id-active`                                     |
| Touch     | `target-size`                                                             |

For rules not in this list the card shows the existing **Learn more ↗** link
to the Deque rule documentation instead.

### Architecture

```
src/shared/code-fixes.ts      ← pure fix library, no React/Chrome imports
src/sidepanel/components/
  ViolationCard.tsx            ← calls getCodeFix(), renders toggle + copy button
```

`code-fixes.ts` is intentionally dependency-free so it can be reused in the
future CLI package without modification. Adding a fix for a new rule requires
only one entry in the `FIXES` map — no changes to `ViolationCard` are needed.
