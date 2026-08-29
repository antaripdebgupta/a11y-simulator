export interface CodeFix {
  language: 'html' | 'css' | 'js';
  code: string;
  explanation: string;
  docsUrl: string;
}

export interface FixContext {
  outerHTML: string;
  selector: string;
  impact: string;
  contrastRatio?: number | null | undefined;
  fgColor?: string | null | undefined;
  bgColor?: string | null | undefined;
  expectedContrastRatio?: string | null | undefined;
  fontSize?: string | null | undefined;
  labelFor?: string | undefined;
  // Generic
  tagName?: string | undefined;
  inputType?: string | undefined;
  role?: string | undefined;
}

// Helpers

function tag(html: string): string {
  // Extract opening tag from outerHTML
  const m = html.match(/^<[^>]+>/);
  return m ? m[0] : html.slice(0, 80);
}

function attr(html: string, name: string): string | null {
  const m = html.match(new RegExp(`${name}=["']([^"']*)["']`));
  return m?.[1] ?? null;
}

function inferTagName(html: string): string {
  const m = html.match(/^<([a-z][a-z0-9-]*)/i);
  return m?.[1]?.toLowerCase() ?? 'element';
}

function inferInputType(html: string): string {
  return attr(html, 'type') ?? 'text';
}

function existingClasses(html: string): string {
  const c = attr(html, 'class');
  return c ? ` class="${c}"` : '';
}

type FixFn = (ctx: FixContext) => CodeFix | null;

const FIXES: Record<string, FixFn> = {
  // 1.1.1 Non-text Content
  'image-alt': (ctx) => {
    const existing = tag(ctx.outerHTML);
    const fixed = existing
      .replace(/alt=["'][^"']*["']/, '')
      .replace('>', ` alt="[Describe what this image shows]">`);
    return {
      language: 'html',
      code: fixed,
      explanation:
        'Add a descriptive alt attribute that conveys the ' +
        'meaning of the image for screen reader users.',
      docsUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/non-text-content.html',
    };
  },

  'svg-img-alt': () => ({
    language: 'html',
    code: `<!-- Option A — add aria-label directly: -->
<svg aria-label="[Describe what this graphic shows]" role="img" ...>

<!-- Option B — add a <title> as first child: -->
<svg role="img" ...>
  <title>[Describe what this graphic shows]</title>
  ...
</svg>

<!-- Option C — if purely decorative: -->
<svg aria-hidden="true" focusable="false" ...>`,
    explanation:
      'SVGs used as images must have an accessible name via ' +
      'aria-label, a <title> child, or be hidden if decorative.',
    docsUrl: 'https://www.w3.org/WAI/WCAG21/Techniques/aria/ARIA6',
  }),

  // 1.2.2 Captions
  'video-caption': () => ({
    language: 'html',
    code: `<video controls>
  <source src="video.mp4" type="video/mp4" />
  <track
    kind="captions"
    src="captions-en.vtt"
    srclang="en"
    label="English captions"
    default
  />
  Your browser does not support the video element.
</video>`,
    explanation:
      'Add a <track kind="captions"> element pointing to a ' +
      'WebVTT (.vtt) file containing synchronised captions.',
    docsUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/captions-prerecorded.html',
  }),

  // 1.4.2 Audio Control
  'video-autoplay-audio': (ctx) => {
    return {
      language: 'html',
      code: `<!-- Option A — remove autoplay entirely (recommended): -->
${tag(ctx.outerHTML).replace(/\bautoplay\b/, '')}

<!-- Option B — if autoplay is required, mute by default: -->
${tag(ctx.outerHTML).replace(/\bautoplay\b/, 'autoplay muted')}
<!-- Then provide an unmute button near the video -->`,
      explanation:
        'Remove autoplay or add muted to prevent audio playing ' +
        'without user interaction. Provide a visible play/mute control.',
      docsUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/audio-control.html',
    };
  },

  // 1.3.1 Info and Relationships
  label: (ctx) => {
    const id = attr(ctx.outerHTML, 'id') ?? 'input-id';
    const type = inferInputType(ctx.outerHTML);
    const cls = existingClasses(ctx.outerHTML);
    return {
      language: 'html',
      code: `<!-- Add a visible label associated by for/id: -->
<label for="${id}">[Visible label text]</label>
<input type="${type}" id="${id}"${cls} />

<!-- Or wrap the input in the label: -->
<label>
  [Visible label text]
  <input type="${type}"${cls} />
</label>

<!-- Or use aria-label if a visible label is not possible: -->
<input type="${type}" id="${id}"${cls}
       aria-label="[Describe the field purpose]" />`,
      explanation:
        'Every form input must have a programmatically ' +
        'associated label. Placeholder text is not a label.',
      docsUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/info-and-relationships.html',
    };
  },

  'label-for-id-mismatch': (ctx) => {
    const forVal = ctx.labelFor ?? attr(ctx.outerHTML, 'for') ?? 'input-id';
    return {
      language: 'html',
      code: `<!-- The label points to id="${forVal}" but no element with that id exists. -->

<!-- Option A — fix the input id to match: -->
<label for="${forVal}">[Label text]</label>
<input type="text" id="${forVal}" />

<!-- Option B — fix the label for= to match the real input id: -->
<label for="[actual-input-id]">[Label text]</label>
<input type="text" id="[actual-input-id]" />`,
      explanation:
        `The for="${forVal}" attribute must exactly match ` +
        'the id of the associated input element.',
      docsUrl: 'https://developer.mozilla.org/en-US/docs/Web/HTML/Element/label',
    };
  },

  'placeholder-label-only': (ctx) => {
    const ph = attr(ctx.outerHTML, 'placeholder') ?? 'Enter value';
    const id = attr(ctx.outerHTML, 'id') ?? 'field-id';
    const type = inferInputType(ctx.outerHTML);
    return {
      language: 'html',
      code: `<!-- Before (fails — placeholder disappears on focus): -->
<input type="${type}" id="${id}" placeholder="${ph}" />

<!-- After (passes — visible label persists): -->
<label for="${id}">${ph}</label>
<input type="${type}" id="${id}" placeholder="e.g. ${ph}" />`,
      explanation:
        'Add a persistent <label> element. Placeholder text ' +
        'disappears on focus and is not reliably announced as a label.',
      docsUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/labels-or-instructions.html',
    };
  },

  'select-name': (ctx) => {
    const id = attr(ctx.outerHTML, 'id') ?? 'select-id';
    return {
      language: 'html',
      code: `<!-- Option A — add a visible label: -->
<label for="${id}">[Describe what to select]</label>
<select id="${id}">
  ...
</select>

<!-- Option B — aria-label if no visible label is possible: -->
<select id="${id}" aria-label="[Describe what to select]">
  ...
</select>`,
      explanation:
        'Select elements must have an accessible name via a ' +
        '<label> element or aria-label attribute.',
      docsUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/name-role-value.html',
    };
  },

  // 1.4.1 Use of Color
  'link-in-text-block': () => ({
    language: 'css',
    code: `/* Option A — add underline (recommended, no contrast calculation needed): */
a {
  text-decoration: underline;
  /* Keep the colour difference as an additional cue */
}

/* Option B — ensure 3:1 contrast ratio between link and surrounding text: */
/* Link colour vs body text must be at least 3:1.
   Use https://webaim.org/resources/linkcontrastchecker/ to verify. */
a {
  color: #005fcc;  /* verify 3:1 against surrounding text colour */
  text-decoration: none;
}
a:hover,
a:focus {
  text-decoration: underline;  /* underline on interaction */
}`,
    explanation:
      'Links within text must be distinguishable from ' +
      'surrounding text without relying on colour alone — use underline ' +
      'or ensure 3:1 contrast between link and body text.',
    docsUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/use-of-color.html',
  }),

  'color-only-meaning': () => ({
    language: 'html',
    code: `<!-- Before (fails — colour is the only indicator): -->
<td style="color: green">Available</td>
<td style="color: red">Sold Out</td>

<!-- After (passes — add text or icon to supplement colour): -->
<td style="color: green">
  <span aria-hidden="true">✓</span> Available
</td>
<td style="color: red">
  <span aria-hidden="true">✕</span> Sold Out
</td>

<!-- Or use a visually-hidden text supplement: -->
<td style="color: red">
  Sold Out
  <span class="sr-only">(unavailable)</span>
</td>`,
    explanation:
      'Information conveyed by colour must also be conveyed ' +
      'by text, pattern, or another non-colour indicator.',
    docsUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/use-of-color.html',
  }),

  // 1.4.3 / 1.4.6 Contrast
  'color-contrast': (ctx) => {
    const fg = ctx.fgColor ?? '#767676';
    const bg = ctx.bgColor ?? '#ffffff';
    const ratio = ctx.contrastRatio?.toFixed(2) ?? '?';
    const required = ctx.expectedContrastRatio ?? '4.5:1';
    return {
      language: 'css',
      code: `/* Current: ${fg} on ${bg} = ${ratio}:1 (needs ${required}) */

/* Option A — darken the text colour: */
color: #595959;   /* #595959 on white = 7.0:1 ✓ */

/* Option B — lighten the background: */
background-color: #ffffff;

/* Option C — use a contrast checker to find a passing pair:
   https://webaim.org/resources/contrastchecker/
   ?fcolor=${fg.replace('#', '')}&bcolor=${bg.replace('#', '')} */

/* For large text (18pt+ or 14pt+ bold) the threshold is 3:1. */`,
      explanation:
        `Current contrast ratio is ${ratio}:1 — must be at least ` +
        `${required} for normal text. Adjust foreground or background colour.`,
      docsUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum.html',
    };
  },

  'color-contrast-enhanced': (ctx) => {
    const ratio = ctx.contrastRatio?.toFixed(2) ?? '?';
    return {
      language: 'css',
      code: `/* Current ratio: ${ratio}:1 (AAA requires 7:1 for normal text, 4.5:1 for large) */

/* This is a WCAG AAA criterion — your target may be AA only (4.5:1).
   If targeting AAA, increase contrast significantly: */
color: #000000;        /* black on white = 21:1 ✓ */
background: #ffffff;

/* Verify with: https://webaim.org/resources/contrastchecker/ */`,
      explanation:
        `Ratio is ${ratio}:1. WCAG AAA requires 7:1 for normal text. ` +
        'This criterion is informational if your target conformance level is AA.',
      docsUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/contrast-enhanced.html',
    };
  },

  // 2.1.1 Keyboard
  'role-button-keyboard': (ctx) => {
    const t = inferTagName(ctx.outerHTML);
    const cls = existingClasses(ctx.outerHTML);
    return {
      language: 'html',
      code: `<!-- Option A — use a native <button> instead (recommended): -->
<button type="button"${cls} onclick="handleClick()">
  [Visible label]
</button>

<!-- Option B — if you must use a div/span, add tabindex + keyboard handler: -->
<${t} role="button" tabindex="0"${cls}
  onclick="handleClick()"
  onkeydown="if(event.key==='Enter'||event.key===' ')handleClick()">
  [Visible label]
</${t}>

/* Also add CSS so it looks interactive: */
[role="button"] { cursor: pointer; }`,
      explanation:
        'Elements with role="button" must be keyboard focusable ' +
        '(tabindex="0") and respond to Enter and Space key events.',
      docsUrl: 'https://www.w3.org/WAI/ARIA/apg/patterns/button/',
    };
  },

  // 2.2.2 Pause Stop Hide
  'css-animation-no-stop': () => ({
    language: 'css',
    code: `/* Option A — respect prefers-reduced-motion (recommended): */
.animated-element {
  animation: blink 1s infinite;
}

@media (prefers-reduced-motion: reduce) {
  .animated-element {
    animation: none;  /* Stop animation for users who prefer reduced motion */
  }
}

/* Option B — add a pause button via JavaScript: */
/* <button onclick="el.style.animationPlayState='paused'">Pause</button> */
/* <button onclick="el.style.animationPlayState='running'">Play</button> */`,
    explanation:
      'Infinite CSS animations must respect prefers-reduced-motion ' +
      'or provide a visible mechanism to pause them.',
    docsUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/pause-stop-hide.html',
  }),

  // 2.4.2 Page Titled
  'document-title': () => ({
    language: 'html',
    code: `<!-- In <head>: -->
<title>[Page-specific name] — [Site name]</title>

<!-- Examples: -->
<title>Book a Trip — MarsCommuter</title>
<title>Login — My App</title>
<title>Search Results for "hotels" — My App</title>

<!-- Avoid: -->
<title>My App</title>  <!-- too generic — same on every page -->
<title></title>         <!-- empty — fails WCAG 2.4.2 -->`,
    explanation:
      'Every HTML document must have a non-empty <title> that ' +
      'describes the specific page content, not just the site name.',
    docsUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/page-titled.html',
  }),

  // 2.4.4 Link Purpose
  'link-name': (ctx) => {
    const href = attr(ctx.outerHTML, 'href') ?? '#';
    return {
      language: 'html',
      code: `<!-- Before (fails — no accessible name): -->
<a href="${href}">
  <svg ...></svg>
</a>

<!-- After — Option A: add aria-label: -->
<a href="${href}" aria-label="[Describe link destination]">
  <svg aria-hidden="true" focusable="false" ...></svg>
</a>

<!-- After — Option B: add visually-hidden text: -->
<a href="${href}">
  <svg aria-hidden="true" focusable="false" ...></svg>
  <span class="sr-only">[Describe link destination]</span>
</a>

/* .sr-only CSS: */
.sr-only {
  position: absolute; width: 1px; height: 1px;
  padding: 0; margin: -1px; overflow: hidden;
  clip: rect(0,0,0,0); white-space: nowrap; border: 0;
}`,
      explanation:
        'Links must have discernible text so screen reader ' + 'users know where each link goes.',
      docsUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/link-purpose-in-context.html',
    };
  },

  // 2.4.7 Focus Visible
  'focus-style-removed': () => ({
    language: 'css',
    code: `/* Remove the global outline reset: */
/* DELETE: */
* { outline: none; }
*:focus { outline: none; }

/* Add visible focus styles: */
:focus-visible {
  outline: 2px solid #1a73e8;
  outline-offset: 2px;
  border-radius: 2px;
}`,
    explanation:
      'Global outline:none removes focus indicators for all ' +
      'keyboard users. Use :focus-visible with a custom style instead.',
    docsUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/focus-visible.html',
  }),

  // 3.1.1 Language of Page
  'html-has-lang': () => ({
    language: 'html',
    code: `<!-- Add lang attribute to the <html> element: -->
<html lang="en">        <!-- English -->
<html lang="fr">        <!-- French -->
<html lang="de">        <!-- German -->
<html lang="es">        <!-- Spanish -->
<html lang="zh-CN">     <!-- Chinese (Simplified) -->
<html lang="ar">        <!-- Arabic -->
<html lang="ja">        <!-- Japanese -->

<!-- For multi-language pages, set the primary language on <html>
     and use lang on individual elements for other languages: -->
<html lang="en">
  ...
  <blockquote lang="fr">Nous explorons l'univers.</blockquote>`,
    explanation:
      'The <html> element must have a valid lang attribute ' +
      'so screen readers use the correct pronunciation rules.',
    docsUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/language-of-page.html',
  }),

  // 4.1.1 Parsing
  'duplicate-id': (ctx) => {
    const id = attr(ctx.outerHTML, 'id') ?? 'duplicate-id';
    return {
      language: 'html',
      code: `<!-- Problem: multiple elements share id="${id}" -->

<!-- Fix: ensure every id is unique on the page -->
<!-- Change duplicates to unique values: -->
<div id="${id}-1">...</div>
<div id="${id}-2">...</div>

<!-- Or use a class instead if id is not needed for labelling: -->
<div class="${id}">...</div>
<div class="${id}">...</div>

/* If the id is used in label[for=] or aria-labelledby,
   each must reference a unique element. */`,
      explanation:
        'Every id attribute must be unique within a page. ' +
        'Duplicate ids break label associations and ARIA references.',
      docsUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/parsing.html',
    };
  },

  'duplicate-id-active': (ctx) => {
    const id = attr(ctx.outerHTML, 'id') ?? 'duplicate-id';
    return {
      language: 'html',
      code: `<!-- Focusable elements with duplicate id="${id}" — critical fix: -->

<!-- Each interactive element MUST have a unique id: -->
<input type="text" id="${id}-1" name="field1" />
<input type="text" id="${id}-2" name="field2" />

/* Update any label[for="${id}"] and aria-labelledby="${id}"
   to reference the correct unique id. */`,
      explanation:
        'Active/focusable elements with duplicate ids ' +
        'break label associations and keyboard navigation.',
      docsUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/parsing.html',
    };
  },

  // 4.1.2 Name Role Value
  'button-name': (ctx) => {
    const t = inferTagName(ctx.outerHTML);
    const cls = existingClasses(ctx.outerHTML);
    return {
      language: 'html',
      code: `<!-- Option A — add visible text inside the button: -->
<${t} type="button"${cls}>
  [Visible label text]
</${t}>

<!-- Option B — add aria-label for icon-only buttons: -->
<${t} type="button"${cls} aria-label="[Describe button action]">
  <svg aria-hidden="true" focusable="false">...</svg>
</${t}>

<!-- Option C — add visually hidden text: -->
<${t} type="button"${cls}>
  <svg aria-hidden="true" focusable="false">...</svg>
  <span class="sr-only">[Describe button action]</span>
</${t}>`,
      explanation:
        'Buttons must have an accessible name via visible text, ' +
        'aria-label, or aria-labelledby so screen reader users know the action.',
      docsUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/name-role-value.html',
    };
  },

  'frame-title': (ctx) => {
    const src = attr(ctx.outerHTML, 'src') ?? '';
    return {
      language: 'html',
      code: `<!-- Add a descriptive title attribute to the iframe: -->
<iframe
  src="${src}"
  title="[Describe the iframe content — e.g. 'Live mission feed', 'Payment form']"
  ...
></iframe>

<!-- Examples: -->
<iframe src="/map" title="Interactive location map"></iframe>
<iframe src="/chat" title="Customer support chat"></iframe>`,
      explanation:
        'iframes must have a title attribute that describes ' +
        'their content so screen reader users can identify them.',
      docsUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/name-role-value.html',
    };
  },

  'aria-roles': () => ({
    language: 'html',
    code: `<!-- Remove the invalid role or replace with a valid ARIA role: -->

<!-- Valid ARIA landmark roles: -->
role="main"           <!-- <main> -->
role="navigation"     <!-- <nav> -->
role="banner"         <!-- <header> -->
role="contentinfo"    <!-- <footer> -->
role="complementary"  <!-- <aside> -->
role="search"         <!-- search form -->
role="form"           <!-- form -->
role="region"         <!-- generic section with aria-label -->

<!-- Valid ARIA widget roles: -->
role="button" role="link" role="checkbox" role="radio"
role="tab" role="tabpanel" role="tablist"
role="dialog" role="alertdialog" role="alert"
role="listbox" role="option" role="combobox"
role="slider" role="spinbutton" role="progressbar"
role="tooltip" role="menu" role="menuitem"

/* Current element has an invalid role — remove it or replace
   with one of the valid values listed above. */`,
    explanation:
      'The role attribute must use a valid ARIA role value. ' +
      'Invalid roles are ignored by assistive technologies.',
    docsUrl: 'https://www.w3.org/TR/wai-aria-1.2/#role_definitions',
  }),

  'aria-hidden-focus': () => ({
    language: 'html',
    code: `<!-- Problem: a focusable element is inside aria-hidden="true" -->

<!-- Option A — remove aria-hidden from the ancestor: -->
<div>  <!-- was: <div aria-hidden="true"> -->
  <a href="/section">View details</a>
</div>

<!-- Option B — add tabindex="-1" to remove the element from tab order: -->
<div aria-hidden="true">
  <a href="/section" tabindex="-1">View details</a>
</div>

<!-- Option C — add aria-hidden directly to the focusable element
     only if it is truly decorative and another control provides
     the same functionality: -->
<a href="/section" aria-hidden="true" tabindex="-1">View details</a>`,
    explanation:
      'Focusable elements inside aria-hidden="true" containers ' +
      'are reachable by keyboard but invisible to screen readers, causing confusion.',
    docsUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/name-role-value.html',
  }),

  'label-content-name-mismatch': (ctx) => {
    const ariaLabel = attr(ctx.outerHTML, 'aria-label') ?? '';
    const t = inferTagName(ctx.outerHTML);
    const cls = existingClasses(ctx.outerHTML);
    return {
      language: 'html',
      code: `<!-- Problem: aria-label "${ariaLabel}" does not match visible text -->

<!-- The accessible name must START WITH the visible text: -->

<!-- Before (fails): -->
<${t}${cls} aria-label="${ariaLabel}">Save</button>

<!-- After — Option A: remove aria-label, use visible text: -->
<${t}${cls}>Save</button>

<!-- After — Option B: make aria-label start with visible text: -->
<${t}${cls} aria-label="Save changes to your profile">[contains "Save"]</${t}>

/* The aria-label must contain the visible button text
   so voice control users can activate it by speaking the label. */`,
      explanation:
        'The accessible name must contain the visible label text ' +
        'so voice control users can activate the element by speaking what they see.',
      docsUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/label-in-name.html',
    };
  },

  // 2.5.8 Target Size
  'target-size': () => ({
    language: 'css',
    code: `/* Current element is below 24×24px minimum (WCAG 2.5.8) */

/* Option A — increase the element size: */
.your-button {
  min-width: 24px;
  min-height: 24px;
  /* Or better — 44×44px for comfortable touch targets (Apple HIG / Android) */
  min-width: 44px;
  min-height: 44px;
}

/* Option B — increase the clickable area without changing visual size
   (use padding or transparent border): */
.your-button {
  padding: 12px;       /* increases hit area without changing appearance */
}

/* Option C — ensure 24px spacing between adjacent targets: */
.button-group {
  display: flex;
  gap: 8px;            /* spacing ≥ 24px - element_size */
}`,
    explanation:
      'Touch targets must be at least 24×24 CSS pixels, or have ' +
      'sufficient spacing so the total area (element + spacing) reaches 24px.',
    docsUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/target-size-minimum.html',
  }),
};

// Public API

export function getCodeFix(ruleId: string, context: FixContext): CodeFix | null {
  const fn = FIXES[ruleId];
  if (!fn) return null;
  try {
    return fn(context);
  } catch {
    return null; // never throw — fix generation is best-effort
  }
}

export function hasCodeFix(ruleId: string): boolean {
  return ruleId in FIXES;
}

// Rules that have fixes defined
export const RULES_WITH_FIXES = Object.keys(FIXES);
