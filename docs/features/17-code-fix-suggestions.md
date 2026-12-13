# Code-Fix Suggestions

## Overview

Code-Fix Suggestions generate copyable HTML, CSS, or JavaScript remediation snippets inside each supported violation card in the Side Panel's **Violations Report** tab. Suggestions are tailored using the failing element's opening HTML, CSS selector, and contrast metadata, accompanied by a plain-language explanation and a WCAG documentation link. These are copyable guidance snippets only — the extension does **not** automatically modify or patch the target page's DOM or source files.

## How to use it

1. Open the Side Panel's **Violations Report** tab on a scanned page with violations.
2. On any violation card whose rule ID has a registered fix template, click **How to fix** to expand the suggestion panel.
3. Review the explanation, code snippet (tagged `html`, `css`, or `js`), and **WCAG docs** link.
4. Click **Copy** (`Copy fix to clipboard`) to copy the snippet to your clipboard; the button shows **Copied** for `2000 ms`.

## How it works

1. **Context extraction (`src/sidepanel/components/ViolationCard.tsx`)**:
   - Checks `hasCodeFix(violation.id)`. If true, builds a `FixContext` object from the violation's first node (`violation.nodes[0]`):
     - `outerHTML` (first 300 chars of `firstNode.html`)
     - `selector` (`String(firstNode.target[0] ?? '')`)
     - `impact` (`violation.impact ?? ''`)
     - Contrast metadata from `color-contrast` / `color-contrast-enhanced` check data (`contrastRatio`, `fgColor`, `bgColor`, `expectedContrastRatio`)
     - Parsed attributes: `labelFor` (`for="..."`), `tagName`, and `inputType` (`type="..."`)
   - Calls `getCodeFix(violation.id, fixContext)` (`src/shared/code-fixes.ts`).
2. **Template generation (`src/shared/code-fixes.ts`)**:
   - Looks up `FIXES[ruleId]`, executes the template function inside a `try/catch` (returning `null` on error so fix generation never throws), and returns `{ language: 'html' | 'css' | 'js', code, explanation, docsUrl }`.
   - Exposes `RULES_WITH_FIXES = Object.keys(FIXES)` covering **26 rule IDs**:
     - `image-alt`, `svg-img-alt`, `video-caption`, `video-autoplay-audio`
     - `label`, `label-for-id-mismatch`, `placeholder-label-only`, `select-name`
     - `link-in-text-block`, `color-only-meaning`, `color-contrast`, `color-contrast-enhanced`
     - `role-button-keyboard`, `css-animation-no-stop`, `document-title`, `link-name`
     - `focus-style-removed`, `html-has-lang`, `duplicate-id`, `duplicate-id-active`
     - `button-name`, `frame-title`, `aria-roles`, `aria-hidden-focus`
     - `label-content-name-mismatch`, `target-size`
3. **Fallback link**: When `hasCodeFix(violation.id)` is `false` (no template defined), `ViolationCard.tsx` omits the **How to fix** section and shows a **Learn more** link to `violation.helpUrl` in the card footer instead.

## High-level design

```mermaid
flowchart LR
    Card["ViolationCard.tsx"] -->|"hasCodeFix(violation.id)"| Check{"Template exists?"}
    Check -->|"No"| LearnMore["Render Learn more link (violation.helpUrl)"]
    Check -->|"Yes"| BuildCtx["Build FixContext from firstNode (outerHTML, selector, contrast, attrs)"]
    BuildCtx -->|"getCodeFix(ruleId, ctx)"| CodeFixes["src/shared/code-fixes.ts (FIXES[ruleId])"]
    CodeFixes -->|"{ language, code, explanation, docsUrl }"| Panel["Expandable How to fix panel + Copy button"]
    Panel -->|"navigator.clipboard.writeText(fix.code)"| Clip["System Clipboard"]
```

## Messages and storage

None. Code-fix generation runs synchronously in memory inside the Side Panel React tree and copies text via `navigator.clipboard.writeText`.

## Limits and edge cases

- **Not automatic fixes**: Suggestions are static/templated guidance snippets copied by the developer; the extension never writes changes to the page DOM or user source code.
- **First-node context only**: `ViolationCard.tsx` builds `fixContext` from `violation.nodes[0]` only, even when a rule affects multiple elements.
- **26 supported rule IDs**: Rules outside `RULES_WITH_FIXES` fall back to the `Learn more` link pointing to `violation.helpUrl`.
- **Best-effort safety**: `getCodeFix` catches all exceptions and returns `null`, and `handleCopy` swallows clipboard write errors silently.

## Tests

- Unit: `tests/shared/code-fixes.test.ts`
- E2E: No dedicated E2E test for expanding/copying code fixes.

## Source files

- `src/shared/code-fixes.ts`
- `src/sidepanel/components/ViolationCard.tsx`
