import type { Result } from 'axe-core';
import { MessageType, type Message, type RequestAxeScanPayload } from '../shared/messages';
import { detectComponent, type ComponentInfo } from './component-detector';
import { getCssPath as generateSelector } from './aria-tree';
import { buildSyntheticViolation } from '../shared/violation-utils';
import { isSuspiciousLightOnWhite } from '../shared/utils';
//import { IS_FIREFOX } from '../shared/platform';

export let isAxeRunning = false;

export async function waitForAxeIdle(timeoutMs = 10_000, intervalMs = 100): Promise<boolean> {
  if (!isAxeRunning) return true;
  const deadline = Date.now() + timeoutMs;
  return new Promise<boolean>((resolve) => {
    const check = () => {
      if (!isAxeRunning) return resolve(true);
      if (Date.now() >= deadline) return resolve(false);
      setTimeout(check, intervalMs);
    };
    check();
  });
}

interface AxeScanResponse {
  violations?: Result[];
  needsReview?: Result[];
  tabId?: number;
}

const toResultArray = (value: unknown): Result[] =>
  Array.isArray(value) ? (value as Result[]) : [];

const enrichViolationsWithComponents = (violations: Result[]): Result[] =>
  violations.map((violation) => ({
    ...violation,
    nodes: (violation.nodes || []).map((node) => {
      let componentInfo: ComponentInfo | null = null;
      try {
        const selector = Array.isArray(node.target)
          ? node.target[node.target.length - 1]
          : node.target;
        const el = typeof selector === 'string' ? document.querySelector(selector) : null;
        if (el) {
          componentInfo = detectComponent(el);
        }
      } catch {
        // Selector may be complex or inside an iframe — skip gracefully
      }

      return {
        ...node,
        componentName: componentInfo?.name ?? null,
        componentFramework: componentInfo?.framework ?? null,
        componentFile: componentInfo?.file ?? null,
      };
    }),
  }));

export function detectUnlabelledSVGs(
  existingViolationIds: Set<string>
): ReturnType<typeof buildSyntheticViolation> | null {
  existingViolationIds;
  const svgs = document.querySelectorAll('svg');
  const missed: Array<{ selector: string; html: string; fix: string }> = [];

  svgs.forEach((svg, i) => {
    try {
      const style = window.getComputedStyle(svg);
      if (style.display === 'none' || style.visibility === 'hidden') return;
      if (svg.getAttribute('aria-hidden') === 'true') return;
      const role = svg.getAttribute('role');
      if (role === 'presentation' || role === 'none') return;

      const parent = svg.closest('button, a, [role="button"], [role="link"]');
      if (parent) {
        const parentClone = parent.cloneNode(true) as Element;
        parentClone.querySelectorAll('svg').forEach((s) => s.remove());
        const parentText = parentClone.textContent?.trim() ?? '';
        const parentAriaLabel = parent.getAttribute('aria-label') ?? '';
        const parentAriaLabelledby = parent.getAttribute('aria-labelledby') ?? '';
        if (parentText || parentAriaLabel || parentAriaLabelledby) return;
      }

      const ariaLabel = svg.getAttribute('aria-label');
      const ariaLabelledby = svg.getAttribute('aria-labelledby');
      const titleEl = svg.querySelector('title');
      if (ariaLabel || ariaLabelledby || titleEl?.textContent?.trim()) return;

      const selector = svg.id ? `svg#${svg.id}` : `svg:nth-of-type(${i + 1})`;

      missed.push({
        selector,
        html: svg.outerHTML.slice(0, 120),
        fix: 'Add aria-label="description" or a <title> element as the first child of the SVG',
      });
    } catch {
      /* skip */
    }
  });

  if (missed.length === 0) return null;

  return buildSyntheticViolation({
    id: 'svg-img-alt',
    impact: 'serious',
    wcagCriterion: 'wcag111',
    wcagLevel: 'wcag2a',
    description: 'SVG elements used as images must have an accessible name',
    help: 'SVG must have aria-label, aria-labelledby, or a <title> child',
    helpUrl: 'https://www.ibm.com/able/requirements/requirements/#1_1_1',
    nodes: missed,
  });
}

export function detectPlaceholderOnlyLabels(): ReturnType<typeof buildSyntheticViolation> | null {
  const INPUTS =
    'input:not([type="hidden"]):not([type="submit"])' +
    ':not([type="button"]):not([type="reset"]):not([type="image"]),' +
    'textarea';

  const candidates = document.querySelectorAll(INPUTS);
  const missed: Array<{ selector: string; html: string; fix: string }> = [];

  candidates.forEach((el) => {
    try {
      const input = el as HTMLInputElement | HTMLTextAreaElement;
      const id = input.id;
      if (id && document.querySelector(`label[for="${id}"]`)) return;
      if (input.getAttribute('aria-label')) return;
      if (input.getAttribute('aria-labelledby')) return;
      if (input.closest('label')) return;

      const placeholder = input.getAttribute('placeholder');
      if (!placeholder) return;

      const selector = id
        ? `${el.tagName.toLowerCase()}#${id}`
        : el.tagName.toLowerCase() +
          (el.className ? `[class="${el.className.trim().split(' ')[0]}"]` : '');

      missed.push({
        selector,
        html: el.outerHTML.slice(0, 120),
        fix: `Add a <label for="${id || 'INPUT_ID'}"> element. Placeholder text disappears on focus and is not announced as a label by all screen readers.`,
      });
    } catch {
      /* skip */
    }
  });

  if (missed.length === 0) return null;

  return buildSyntheticViolation({
    id: 'placeholder-label-only',
    impact: 'serious',
    wcagCriterion: 'wcag332',
    wcagLevel: 'wcag2a',
    description: 'Form inputs must not use placeholder as the only visible label',
    help: 'Placeholder text is not a substitute for a <label> element',
    helpUrl: 'https://www.w3.org/WAI/tutorials/forms/labels/',
    nodes: missed,
  });
}

export function detectNonTabbableRoleButton(): ReturnType<typeof buildSyntheticViolation> | null {
  const ROLE_BUTTON_SELECTOR = [
    '[role="button"]:not(button):not(input):not(select):not(a)',
    '[role="link"]:not(a):not(button)',
    '[role="checkbox"]:not(input)',
    '[role="radio"]:not(input)',
    '[role="tab"]:not(button)',
    '[role="menuitem"]:not(button):not(a)',
  ].join(', ');

  const candidates = document.querySelectorAll(ROLE_BUTTON_SELECTOR);
  const missed: Array<{ selector: string; html: string; fix: string }> = [];

  candidates.forEach((el) => {
    try {
      if (el.getAttribute('aria-hidden') === 'true') return;

      const tabindex = el.getAttribute('tabindex');
      if (tabindex !== null && parseInt(tabindex) >= 0) return;

      const role = el.getAttribute('role') ?? 'button';
      const tag = el.tagName.toLowerCase();
      const id = el.id;
      const cls = el.classList[0] ?? '';
      const selector = id
        ? `${tag}#${id}`
        : cls
          ? `${tag}.${cls}[role="${role}"]`
          : `${tag}[role="${role}"]`;

      missed.push({
        selector,
        html: el.outerHTML.slice(0, 120),
        fix: `Add tabindex="0" to make this ${role} reachable by keyboard, and add keydown listener for Enter and Space keys`,
      });
    } catch {
      /* skip */
    }
  });

  if (missed.length === 0) return null;

  return buildSyntheticViolation({
    id: 'role-button-keyboard',
    impact: 'critical',
    wcagCriterion: 'wcag211',
    wcagLevel: 'wcag2a',
    description: 'Elements with widget roles must be keyboard accessible',
    help: 'Elements with role="button" must have tabindex="0" and keyboard event handlers',
    helpUrl: 'https://www.w3.org/WAI/ARIA/apg/patterns/button/',
    nodes: missed,
  });
}

export function detectMissingFocusStyles(): ReturnType<typeof buildSyntheticViolation> | null {
  const FOCUSABLE = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(', ');

  const elements = document.querySelectorAll(FOCUSABLE);
  const missed: Array<{ selector: string; html: string; fix: string }> = [];
  const seen = new Set<string>();

  elements.forEach((el) => {
    try {
      const inlineStyle = (el as HTMLElement).style.outline;
      if (inlineStyle === 'none' || inlineStyle === '0px') {
        const tag = el.tagName.toLowerCase();
        const id = el.id;
        const cls = el.classList[0] ?? '';
        const selector = id ? `${tag}#${id}` : cls ? `${tag}.${cls}` : tag;
        if (seen.has(selector)) return;
        seen.add(selector);
        missed.push({
          selector,
          html: el.outerHTML.slice(0, 120),
          fix: 'Remove outline:none or provide a custom :focus style with sufficient contrast (3:1 against adjacent colours)',
        });
      }
    } catch {
      /* skip */
    }
  });

  let hasGlobalOutlineNone = false;
  try {
    for (const sheet of document.styleSheets) {
      if (hasGlobalOutlineNone) break;
      try {
        for (const rule of sheet.cssRules) {
          // eslint-disable-next-line no-undef
          if (rule instanceof CSSStyleRule) {
            const sel = rule.selectorText ?? '';
            const decl = rule.style.outline ?? '';
            if (
              (sel === '*' || sel === '*:focus' || sel === ':focus') &&
              (decl === 'none' || decl === '0' || decl === '0px')
            ) {
              hasGlobalOutlineNone = true;
              break;
            }
          }
        }
      } catch {
        /* skip */
      }
    }
  } catch {
    /* skip */
  }

  if (hasGlobalOutlineNone) {
    missed.unshift({
      selector: 'html',
      html: '<html> (global CSS rule)',
      fix: 'Remove the global * { outline: none } or *:focus { outline: none } CSS rule. This removes focus indicators for ALL keyboard users.',
    });
  }

  if (missed.length === 0) return null;

  return buildSyntheticViolation({
    id: 'focus-style-removed',
    impact: 'serious',
    wcagCriterion: 'wcag247',
    wcagLevel: 'wcag2aa',
    description: 'Focusable elements must have a visible focus indicator',
    help: 'Do not remove outline on focusable elements without providing a custom focus style',
    helpUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/focus-visible.html',
    nodes: missed,
  });
}

export function detectLabelIdMismatches(): Array<{
  selector: string;
  html: string;
  labelFor: string;
}> {
  const mismatches: Array<{ selector: string; html: string; labelFor: string }> = [];
  try {
    const labels = document.querySelectorAll('label[for]');
    labels.forEach((label) => {
      const forAttr = label.getAttribute('for');
      if (!forAttr) return;
      if (!document.getElementById(forAttr)) {
        // Generate reliable selector using the for attribute value
        const selector = `label[for="${forAttr}"]`;
        mismatches.push({
          selector,
          html: label.outerHTML.slice(0, 120),
          labelFor: forAttr,
        });
      }
    });
  } catch (err) {
    console.warn('[A11y] detectLabelIdMismatches failed:', err);
  }
  return mismatches;
}

// TODO: consolidate getEffectiveBackground into src/shared/utils.ts
function getEffectiveBackground(el: Element): string | null {
  try {
    let current: Element | null = el;
    while (current) {
      const bg = window.getComputedStyle(current).backgroundColor;
      if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') {
        const alphaMatch = bg.match(
          /rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*([\d.]+)\s*\)/
        );
        if (!alphaMatch || parseFloat(alphaMatch[1]!) >= 0.95) {
          return bg;
        }
      }
      current = current.parentElement;
    }
    if (document.documentElement) {
      const htmlBg = window.getComputedStyle(document.documentElement).backgroundColor;
      if (htmlBg && htmlBg !== 'rgba(0, 0, 0, 0)' && htmlBg !== 'transparent') {
        return htmlBg;
      }
    }

    // Check 1: computed color-scheme on root and body
    const rootScheme = document.documentElement
      ? (window.getComputedStyle(document.documentElement).colorScheme ?? '')
      : '';
    const bodyScheme = document.body
      ? (window.getComputedStyle(document.body).colorScheme ?? '')
      : '';
    if (rootScheme.includes('dark') || bodyScheme.includes('dark')) {
      return '#121212';
    }

    // Check 2: common data attribute conventions used by component libraries
    const dataTheme =
      document.documentElement?.getAttribute('data-theme') ??
      document.documentElement?.getAttribute('data-color-scheme') ??
      document.documentElement?.getAttribute('data-mode') ??
      '';
    if (dataTheme.toLowerCase().includes('dark')) {
      return '#121212';
    }

    // Check 3: class-based dark mode on html or body
    const rootCls = (document.documentElement?.className ?? '').toLowerCase();
    const bodyCls = (document.body?.className ?? '').toLowerCase();
    if (
      rootCls.includes('dark') ||
      bodyCls.includes('dark') ||
      rootCls.includes('theme-dark') ||
      bodyCls.includes('theme-dark')
    ) {
      return '#121212';
    }

    // Final fallback
    return '#ffffff';
  } catch {
    // ignore
  }
  return null;
}

function computeContrastRatio(fg: string, bg: string): number {
  // Parse rgb/rgba string or hex to [r,g,b] 0-255
  const parse = (c: string): [number, number, number] => {
    if (c.startsWith('#')) {
      const hex = c.slice(1);
      if (hex.length === 3) {
        return [
          parseInt(hex[0]! + hex[0]!, 16),
          parseInt(hex[1]! + hex[1]!, 16),
          parseInt(hex[2]! + hex[2]!, 16),
        ];
      }
      if (hex.length >= 6) {
        return [
          parseInt(hex.slice(0, 2), 16),
          parseInt(hex.slice(2, 4), 16),
          parseInt(hex.slice(4, 6), 16),
        ];
      }
    }
    const m = c.match(/\d+/g)?.map(Number) ?? [0, 0, 0];
    return [m[0] ?? 0, m[1] ?? 0, m[2] ?? 0];
  };
  const toLinear = (v: number): number => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const lum = ([r, g, b]: [number, number, number]): number =>
    0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);

  const L1 = lum(parse(fg));
  const L2 = lum(parse(bg));
  const [lighter, darker] = L1 > L2 ? [L1, L2] : [L2, L1];
  return (lighter + 0.05) / (darker + 0.05);
}

function findMissedContrastElements(existingSelectors: Set<string>): Array<{
  selector: string;
  html: string;
  fgColor: string;
  bgColor: string;
  ratio: number;
}> {
  const missed: Array<{
    selector: string;
    html: string;
    fgColor: string;
    bgColor: string;
    ratio: number;
  }> = [];
  const uncertainItems: Array<{
    element: Element;
    reason: string;
  }> = [];
  const seenSelectors = new Set<string>();

  const pushIfMissed = (el: Element, fg: string, bg: string, selectorOverride?: string) => {
    const ratio = computeContrastRatio(fg, bg);
    if (ratio >= 4.5) return; // passes AA

    // Skip suspected traversal failures — these will surface in Needs Review
    const bgForCheck = getEffectiveBackground(el) ?? bg;
    if (isSuspiciousLightOnWhite(fg, bgForCheck, ratio)) {
      // Add to uncertainItems (already fed to detectUncertainContrast output)
      uncertainItems.push({
        element: el,
        reason: 'Background resolved to white but foreground is near-white — likely dark theme.',
      });
      return;
    }

    const selector = selectorOverride || generateSelector(el);
    if (existingSelectors.has(selector) || seenSelectors.has(selector)) return;
    seenSelectors.add(selector);

    const rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return; // skip invisible

    missed.push({
      selector,
      html: (el as HTMLElement).outerHTML?.slice(0, 100) ?? '',
      fgColor: fg,
      bgColor: bg,
      ratio: Math.round(ratio * 100) / 100,
    });
  };

  try {
    const candidates = document.querySelectorAll(
      'a > h1, a > h2, a > h3, a > h4, a > h5, a > h6, ' +
        'a > p, a > span, a > strong, a > em, ' +
        'nav a, header a, footer a, ' +
        '[class*="deal"] a, [class*="card"] a, [class*="promo"] a, [class*="offer"] a, ' +
        'p, span, li, td, th, label, figcaption, blockquote, cite, abbr, ' +
        'h1, h2, h3, h4, h5, h6, dt, dd, small, b, i, u, s, mark, del, ins'
    );
    const cappedCandidates = Array.from(candidates).slice(0, 500);

    cappedCandidates.forEach((el) => {
      try {
        if (el.closest('[data-a11y-simulator], [data-a11y-overlay], #a11y-sr-root')) return;

        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') return;

        const fg = style.color;
        const bg = getEffectiveBackground(el);
        if (!fg || !bg) return;

        pushIfMissed(el, fg, bg);
      } catch {
        // Skip individual element failure
      }
    });

    try {
      const svgTexts = document.querySelectorAll('svg text, svg tspan');
      Array.from(svgTexts)
        .slice(0, 100)
        .forEach((el) => {
          try {
            if (el.closest('[data-a11y-simulator], [data-a11y-overlay]')) return;
            const style = window.getComputedStyle(el);
            // SVG text uses fill for colour, not the CSS color property
            const fg = style.fill || style.color;
            if (!fg || fg === 'none') return;
            const bg = getEffectiveBackground(el);
            if (!bg) return;
            pushIfMissed(el, fg, bg);
          } catch {
            /* skip */
          }
        });
    } catch {
      /* skip */
    }

    try {
      const inputs = document.querySelectorAll('input[placeholder], textarea[placeholder]');
      Array.from(inputs)
        .slice(0, 100)
        .forEach((el) => {
          try {
            if (el.closest('[data-a11y-simulator], [data-a11y-overlay]')) return;
            const input = el as HTMLInputElement | HTMLTextAreaElement;
            if (!input.placeholder) return;
            const style = window.getComputedStyle(el);
            const fg = style.color;
            const bg = getEffectiveBackground(el);
            if (!fg || !bg) return;
            const m = fg.match(/\d+/g)?.map(Number);
            if (!m || m.length < 3) return;
            const bm = bg.match(/\d+/g)?.map(Number);
            if (!bm || bm.length < 3) return;
            const alpha = 0.54;
            const blendedFg = `rgb(${Math.round(m[0]! * alpha + bm[0]! * (1 - alpha))}, ${Math.round(m[1]! * alpha + bm[1]! * (1 - alpha))}, ${Math.round(m[2]! * alpha + bm[2]! * (1 - alpha))})`;
            pushIfMissed(el, blendedFg, bg, generateSelector(el) + '::placeholder');
          } catch {
            /* skip */
          }
        });
    } catch {
      /* skip */
    }

    try {
      const pseudoCandidates = document.querySelectorAll(
        'a, button, span, p, div, li, label, h1, h2, h3, h4, h5, h6'
      );
      Array.from(pseudoCandidates)
        .slice(0, 200)
        .forEach((el) => {
          try {
            if (el.closest('[data-a11y-simulator], [data-a11y-overlay]')) return;
            for (const pseudo of ['::before', '::after'] as const) {
              const pseudoStyle = window.getComputedStyle(el, pseudo);
              const content = pseudoStyle.content;
              if (
                !content ||
                content === 'none' ||
                content === 'normal' ||
                content === '""' ||
                content === "''"
              )
                continue;
              const fg = pseudoStyle.color;
              const bg = getEffectiveBackground(el);
              if (!fg || !bg) continue;
              pushIfMissed(el, fg, bg, generateSelector(el) + pseudo);
            }
          } catch {
            /* skip */
          }
        });
    } catch {
      /* skip */
    }

    try {
      const iframes = document.querySelectorAll('iframe');
      Array.from(iframes)
        .slice(0, 10)
        .forEach((iframe) => {
          try {
            const iframeDoc = (iframe as HTMLIFrameElement).contentDocument;
            if (!iframeDoc) return; // cross-origin — skip

            const iframeEls = iframeDoc.querySelectorAll(
              'p, span, a, h1, h2, h3, h4, h5, h6, li, td, th, label, button'
            );
            Array.from(iframeEls)
              .slice(0, 100)
              .forEach((el) => {
                try {
                  const style = iframeDoc.defaultView?.getComputedStyle(el);
                  if (!style) return;
                  if (style.display === 'none' || style.visibility === 'hidden') return;

                  const fg = style.color;
                  let bg: string | null = null;
                  let current: Element | null = el;
                  while (current) {
                    const elBg = iframeDoc.defaultView?.getComputedStyle(current)?.backgroundColor;
                    if (elBg && elBg !== 'rgba(0, 0, 0, 0)' && elBg !== 'transparent') {
                      bg = elBg;
                      break;
                    }
                    current = current.parentElement;
                  }
                  if (!bg) bg = 'rgb(255, 255, 255)';
                  if (!fg) return;

                  const ratio = computeContrastRatio(fg, bg);
                  if (ratio >= 4.5) return;

                  // Skip suspected traversal failures — these will surface in Needs Review
                  if (isSuspiciousLightOnWhite(fg, bg, ratio)) {
                    uncertainItems.push({
                      element: el,
                      reason:
                        'Background resolved to white but foreground is near-white — likely dark theme.',
                    });
                    return;
                  }

                  const tag = el.tagName.toLowerCase();
                  const id = (el as HTMLElement).id;
                  const iframeSelector = iframe.id ? `iframe#${iframe.id}` : 'iframe';
                  const innerSelector = id ? `${tag}#${id}` : tag;
                  const fullSelector = `${iframeSelector} >>> ${innerSelector}`;

                  if (existingSelectors.has(fullSelector) || seenSelectors.has(fullSelector))
                    return;
                  seenSelectors.add(fullSelector);

                  missed.push({
                    selector: fullSelector,
                    html: (el as HTMLElement).outerHTML?.slice(0, 100) ?? '',
                    fgColor: fg,
                    bgColor: bg,
                    ratio: Math.round(ratio * 100) / 100,
                  });
                } catch {
                  /* skip */
                }
              });
          } catch {
            /* skip — cross-origin iframes throw on contentDocument access */
          }
        });
    } catch {
      /* skip */
    }
  } catch {
    // DOM access can fail on cross-origin iframes
  }

  return missed;
}

export function detectUngroupedRadioButtons(): ReturnType<typeof buildSyntheticViolation> | null {
  const radios = document.querySelectorAll('input[type="radio"][name]');
  if (radios.length === 0) return null;

  // Group radios by name
  const groups = new Map<string, HTMLInputElement[]>();
  radios.forEach((el) => {
    const input = el as HTMLInputElement;
    const name = input.name;
    if (!name) return;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push(input);
  });

  const missed: Array<{ selector: string; html: string; fix: string }> = [];

  groups.forEach((inputs, name) => {
    if (inputs.length < 2) return;

    // Check: are all radios in this group inside a <fieldset> that has a <legend> with text?
    const allInFieldsetWithLegend = inputs.every((input) => {
      const fieldset = input.closest('fieldset');
      if (!fieldset) return false;
      const legend = fieldset.querySelector(':scope > legend');
      return legend !== null && (legend.textContent?.trim() ?? '') !== '';
    });
    if (allInFieldsetWithLegend) return;

    // Check: do all radios share a common aria-labelledby pointing to a non-empty element?
    const labelledByValues = inputs.map(
      (input) => input.getAttribute('aria-labelledby')?.trim() ?? ''
    );
    const allHaveLabelledBy = labelledByValues.every((v) => v !== '');
    if (allHaveLabelledBy) {
      const commonValue = labelledByValues[0]!;
      const allSameValue = labelledByValues.every((v) => v === commonValue);
      if (allSameValue) {
        const referencedEl = document.getElementById(commonValue);
        if (referencedEl && (referencedEl.textContent?.trim() ?? '') !== '') {
          return; // valid aria-labelledby grouping
        }
      }
    }

    // Flag only the first radio in the group
    const first = inputs[0]!;
    const id = first.id;
    const selector = id ? `input#${id}` : `input[type="radio"][name="${name}"]`;

    missed.push({
      selector,
      html: first.outerHTML.slice(0, 120),
      fix: `Group the "${name}" radio buttons inside a <fieldset> with a <legend>, or give all radios a shared aria-labelledby pointing to a visible group label`,
    });
  });

  if (missed.length === 0) return null;

  return buildSyntheticViolation({
    id: 'radio-buttons-ungrouped',
    impact: 'serious',
    wcagCriterion: 'wcag131',
    wcagLevel: 'wcag2a',
    description:
      'Radio button groups must be semantically grouped with fieldset/legend or aria-labelledby',
    help: 'Radio buttons sharing the same name must be wrapped in a <fieldset> with a <legend>',
    helpUrl: 'https://www.w3.org/WAI/tutorials/forms/grouping/',
    nodes: missed,
  });
}

export function detectFieldsetMissingLegend(): ReturnType<typeof buildSyntheticViolation> | null {
  const fieldsets = document.querySelectorAll('fieldset');
  if (fieldsets.length === 0) return null;

  const missed: Array<{ selector: string; html: string; fix: string }> = [];

  fieldsets.forEach((fieldset, i) => {
    try {
      // Check for a direct <legend> child with non-empty text
      const legend = fieldset.querySelector(':scope > legend');
      if (legend && (legend.textContent?.trim() ?? '') !== '') return;

      // Exclude if fieldset has non-empty aria-label
      const ariaLabel = fieldset.getAttribute('aria-label')?.trim() ?? '';
      if (ariaLabel !== '') return;

      // Exclude if fieldset has aria-labelledby pointing to existing non-empty element
      const ariaLabelledBy = fieldset.getAttribute('aria-labelledby')?.trim() ?? '';
      if (ariaLabelledBy !== '') {
        const referencedEl = document.getElementById(ariaLabelledBy);
        if (referencedEl && (referencedEl.textContent?.trim() ?? '') !== '') return;
      }

      const id = fieldset.id;
      const selector = id ? `fieldset#${id}` : `fieldset:nth-of-type(${i + 1})`;

      missed.push({
        selector,
        html: fieldset.outerHTML.slice(0, 120),
        fix: 'Add a <legend> element as the first child of this <fieldset> with descriptive text, or add an aria-label attribute',
      });
    } catch {
      /* skip */
    }
  });

  if (missed.length === 0) return null;

  return buildSyntheticViolation({
    id: 'fieldset-missing-legend',
    impact: 'serious',
    wcagCriterion: 'wcag131',
    wcagLevel: 'wcag2a',
    description: 'Fieldset elements must have a legend or accessible label',
    help: '<fieldset> must contain a <legend> as its first child',
    helpUrl: 'https://www.w3.org/WAI/tutorials/forms/grouping/',
    nodes: missed,
  });
}

export function detectLinkOpensNewWindow(): ReturnType<typeof buildSyntheticViolation> | null {
  const links = document.querySelectorAll('a[target="_blank"], a[target="_new"]');
  if (links.length === 0) return null;

  const WARNING_SIGNALS = ['new window', 'new tab', 'opens in', 'external', 'newtab'];

  const containsWarning = (text: string): boolean => {
    const lower = text.toLowerCase();
    return WARNING_SIGNALS.some((signal) => lower.includes(signal));
  };

  const missed: Array<{ selector: string; html: string; fix: string }> = [];

  links.forEach((link, i) => {
    try {
      const anchor = link as HTMLAnchorElement;

      // Build full accessible name from multiple sources
      const innerText = anchor.textContent?.trim() ?? '';
      const ariaLabel = anchor.getAttribute('aria-label')?.trim() ?? '';
      const title = anchor.getAttribute('title')?.trim() ?? '';

      let ariaLabelledByText = '';
      const ariaLabelledBy = anchor.getAttribute('aria-labelledby')?.trim() ?? '';
      if (ariaLabelledBy) {
        const referencedEl = document.getElementById(ariaLabelledBy);
        if (referencedEl) {
          ariaLabelledByText = referencedEl.textContent?.trim() ?? '';
        }
      }

      const combinedText = `${innerText} ${ariaLabel} ${ariaLabelledByText} ${title}`;
      if (containsWarning(combinedText)) return;

      // Also check child <svg> or <img> elements for warning signals
      const childMedia = anchor.querySelectorAll('svg, img');
      let mediaHasWarning = false;
      childMedia.forEach((el) => {
        const alt = el.getAttribute('alt')?.trim() ?? '';
        const mediaAriaLabel = el.getAttribute('aria-label')?.trim() ?? '';
        if (containsWarning(alt) || containsWarning(mediaAriaLabel)) {
          mediaHasWarning = true;
        }
      });
      if (mediaHasWarning) return;

      const id = anchor.id;
      const selector = id ? `a#${id}` : `a:nth-of-type(${i + 1})`;

      missed.push({
        selector,
        html: anchor.outerHTML.slice(0, 120),
        fix: 'Warn users that this link opens in a new window/tab by adding "(opens in new tab)" to the link text, title, or aria-label',
      });
    } catch {
      /* skip */
    }
  });

  if (missed.length === 0) return null;

  return buildSyntheticViolation({
    id: 'link-opens-new-window',
    impact: 'moderate',
    wcagCriterion: 'wcag322',
    wcagLevel: 'wcag2a',
    description: 'Links that open in a new window or tab must warn users',
    help: 'Links with target="_blank" must indicate they open in a new window',
    helpUrl: 'https://www.w3.org/WAI/WCAG21/Techniques/general/G201',
    nodes: missed,
  });
}

const TEXT_SPACING_SELECTOR =
  'p, li, td, th, caption, label, span, a, h1, h2, h3, h4, h5, h6, dt, dd, figcaption, blockquote, cite, abbr, em, strong, small, b, i, u, s';

function evaluateTextSpacingWhitespaceNode(node: Element): boolean {
  // Only inspect direct text node children — not the full subtree.
  // This prevents body/div containers from being flagged because a
  // deeply nested element happens to have consecutive spaces.
  const directTextContent = Array.from(node.childNodes)
    .filter((child) => child.nodeType === Node.TEXT_NODE)
    .map((child) => child.textContent ?? '')
    .join('');

  // Must have actual visible text — skip whitespace-only nodes
  if (!directTextContent.trim()) return true; // pass — no direct text

  // Check for 2+ consecutive space characters in the direct text
  // that are NOT at the start/end (those are normal HTML whitespace)
  const interior = directTextContent.replace(/^\s+|\s+$/g, '');
  if (!/ {2,}/.test(interior)) return true; // pass

  // Additional guard: skip elements that are inside <pre> or <code>
  // where consecutive spaces are intentional and correct
  let ancestor = node.parentElement;
  while (ancestor) {
    const tag = ancestor.tagName.toLowerCase();
    if (tag === 'pre' || tag === 'code' || tag === 'textarea') return true; // pass
    ancestor = ancestor.parentElement;
  }

  // Skip script and style elements
  const tag = node.tagName?.toLowerCase();
  if (tag === 'script' || tag === 'style' || tag === 'noscript') return true;

  // Skip elements with display:none or visibility:hidden
  try {
    const style = window.getComputedStyle(node as HTMLElement);
    if (style.display === 'none' || style.visibility === 'hidden') return true;
  } catch {
    return true;
  }

  return false; // fail — genuine consecutive-space text formatting
}

export function detectTextSpacingWhitespace(): ReturnType<typeof buildSyntheticViolation> | null {
  const candidates = document.querySelectorAll(TEXT_SPACING_SELECTOR);
  const missed: Array<{ selector: string; html: string; fix: string }> = [];

  candidates.forEach((el) => {
    try {
      if (el.closest('[data-a11y-simulator], [data-a11y-overlay], #a11y-sr-root')) return;

      const passes = evaluateTextSpacingWhitespaceNode(el);
      if (!passes) {
        const id = el.id;
        const tagName = el.tagName.toLowerCase();
        const selector = id
          ? `${tagName}#${id}`
          : el.className && typeof el.className === 'string' && el.className.trim()
            ? `${tagName}.${el.className.trim().split(' ')[0]}`
            : tagName;

        missed.push({
          selector,
          html: el.outerHTML.slice(0, 120),
          fix: 'Text contains consecutive space characters used for visual spacing — this breaks screen reader pronunciation. Use CSS letter-spacing instead.',
        });
      }
    } catch {
      /* skip */
    }
  });

  if (missed.length === 0) return null;

  return buildSyntheticViolation({
    id: 'text-spacing-whitespace',
    impact: 'serious',
    wcagCriterion: 'wcag132',
    wcagLevel: 'wcag2a',
    description: 'Consecutive space characters must not be used for visual spacing',
    help: 'Text contains consecutive space characters used for visual spacing',
    helpUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/meaningful-sequence.html',
    nodes: missed,
  });
}

export function detectViewportTextResize(): ReturnType<typeof buildSyntheticViolation> | null {
  // Performance optimization: Target only elements with inline style attribute containing font-size / viewport units
  // Avoid querySelectorAll('*') and iterating full CSS rules per element.
  const elements = document.querySelectorAll(
    '[style*="font-size"], [style*="vw"], [style*="vh"], [style*="vmin"]'
  );
  const missed: Array<{ selector: string; html: string; fix: string }> = [];
  const seenSelectors = new Set<string>();

  elements.forEach((el) => {
    try {
      if (el.closest('[data-a11y-simulator], [data-a11y-overlay], #a11y-sr-root')) return;

      const htmlEl = el as HTMLElement;
      const inlineFontSize = htmlEl.style?.fontSize ?? '';

      let pureViewportUnit = false;
      const isPureVwVh = (val: string) => /\d+(vw|vh|vmin)/i.test(val) && !/calc\(/i.test(val);

      if (inlineFontSize && isPureVwVh(inlineFontSize)) {
        pureViewportUnit = true;
      } else {
        const styleAttr = htmlEl.getAttribute('style') ?? '';
        if (/font-size\s*:\s*[^;]*\d+(vw|vh|vmin)/i.test(styleAttr) && !/calc\(/i.test(styleAttr)) {
          pureViewportUnit = true;
        }
      }

      if (pureViewportUnit) {
        const tag = el.tagName.toLowerCase();
        const id = el.id;
        const cls =
          el.className && typeof el.className === 'string' && el.className.trim()
            ? el.className.trim().split(' ')[0]
            : '';
        const selector = id ? `${tag}#${id}` : cls ? `${tag}.${cls}` : tag;
        if (seenSelectors.has(selector)) return;
        seenSelectors.add(selector);

        missed.push({
          selector,
          html: el.outerHTML.slice(0, 120),
          fix: 'Font size set in viewport units cannot be resized by browser text zoom — use rem or em instead, or combine with calc().',
        });
      }
    } catch {
      /* skip */
    }
  });

  if (missed.length === 0) return null;

  return buildSyntheticViolation({
    id: 'viewport-text-resize',
    impact: 'serious',
    wcagCriterion: 'wcag144',
    wcagLevel: 'wcag2aa',
    description: 'Font size must not be specified solely in viewport units without calc()',
    help: 'Font size set in viewport units cannot be resized by browser text zoom',
    helpUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/resize-text.html',
    nodes: missed,
  });
}

export function detectSelectOptionsGrouped(): ReturnType<typeof buildSyntheticViolation> | null {
  const selects = document.querySelectorAll('select');
  if (selects.length === 0) return null;

  const missed: Array<{ selector: string; html: string; fix: string }> = [];

  selects.forEach((select, i) => {
    try {
      if (select.closest('[data-a11y-simulator], [data-a11y-overlay]')) return;

      const directOptions = select.querySelectorAll(':scope > option');
      const optgroups = select.querySelectorAll('optgroup');

      if (directOptions.length > 5 && optgroups.length === 0) {
        const id = select.id;
        const selector = id ? `select#${id}` : `select:nth-of-type(${i + 1})`;

        missed.push({
          selector,
          html: select.outerHTML.slice(0, 120),
          fix: 'Select element has more than 5 options with no grouping — add optgroup elements to group related options for easier navigation.',
        });
      }
    } catch {
      /* skip */
    }
  });

  if (missed.length === 0) return null;

  return buildSyntheticViolation({
    id: 'select-options-grouped',
    impact: 'moderate',
    wcagCriterion: 'wcag131',
    wcagLevel: 'wcag2a',
    description: 'Large select dropdowns must group related options with optgroup',
    help: 'Select element has more than 5 options with no grouping',
    helpUrl: 'https://www.w3.org/WAI/tutorials/forms/grouping/#grouping-select-options',
    nodes: missed,
  });
}

export function detectTableHeadersExists(): ReturnType<typeof buildSyntheticViolation> | null {
  const tables = document.querySelectorAll('table');
  if (tables.length === 0) return null;

  const missed: Array<{ selector: string; html: string; fix: string }> = [];

  tables.forEach((table, i) => {
    try {
      if (table.closest('[data-a11y-simulator], [data-a11y-overlay]')) return;

      const role = table.getAttribute('role');
      if (role === 'presentation' || role === 'none') return;

      const rows = table.rows;
      if (!rows || rows.length <= 1) return;
      const colCount = rows[0]?.cells?.length ?? 0;
      if (colCount <= 1) return;

      const hasTh = table.querySelector('th') !== null;
      const hasTdHeaders = table.querySelector('td[headers]') !== null;
      const hasColScope = table.querySelector('col[scope], colgroup[scope]') !== null;

      if (!hasTh && !hasTdHeaders && !hasColScope) {
        const id = table.id;
        const selector = id ? `table#${id}` : `table:nth-of-type(${i + 1})`;

        missed.push({
          selector,
          html: table.outerHTML.slice(0, 120),
          fix: 'Data table has no header cells — add th elements with appropriate scope attributes.',
        });
      }
    } catch {
      /* skip */
    }
  });

  if (missed.length === 0) return null;

  return buildSyntheticViolation({
    id: 'table-headers-exists',
    impact: 'serious',
    wcagCriterion: 'wcag131',
    wcagLevel: 'wcag2a',
    description: 'Data tables must contain header cells to declare column or row headings',
    help: 'Data table has no header cells',
    helpUrl: 'https://www.w3.org/WAI/tutorials/tables/',
    nodes: missed,
  });
}

export function detectUncertainContrast(): ReturnType<typeof buildSyntheticViolation> | null {
  const textCandidates = document.querySelectorAll(
    'p, span, h1, h2, h3, h4, h5, h6, a, button, label, li, td, th'
  );
  const missed: Array<{ selector: string; html: string; fix: string }> = [];
  const seenSelectors = new Set<string>();

  const MAX_CANDIDATES = 200;
  const candidatesToCheck = Array.from(textCandidates).slice(0, MAX_CANDIDATES);

  candidatesToCheck.forEach((el) => {
    try {
      if (el.closest('[data-a11y-simulator], [data-a11y-overlay]')) return;
      const htmlEl = el as HTMLElement;
      const text = htmlEl.innerText?.trim() || '';
      if (text.length === 0) return;

      const style = window.getComputedStyle(htmlEl);
      const bg = style.backgroundColor;

      if (bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent') {
        let current: Element | null = htmlEl.parentElement;
        let depth = 0;
        let foundSolid = false;

        while (current && depth < 5 && current !== document.body) {
          const parentBg = window.getComputedStyle(current).backgroundColor;
          if (parentBg && parentBg !== 'rgba(0, 0, 0, 0)' && parentBg !== 'transparent') {
            foundSolid = true;
            break;
          }
          current = current.parentElement;
          depth++;
        }

        if (!foundSolid) {
          const tag = el.tagName.toLowerCase();
          const id = el.id;
          const cls =
            el.className && typeof el.className === 'string' && el.className.trim()
              ? el.className.trim().split(' ')[0]
              : '';
          const selector = id ? `${tag}#${id}` : cls ? `${tag}.${cls}` : tag;
          if (seenSelectors.has(selector)) return;
          seenSelectors.add(selector);

          missed.push({
            selector,
            html: el.outerHTML.slice(0, 120),
            fix: 'Background is transparent, gradient, or image — contrast ratio cannot be calculated automatically. Verify manually.',
          });
        }
      }
    } catch {
      /* skip */
    }
  });

  if (missed.length === 0) return null;

  return buildSyntheticViolation({
    id: 'color-contrast-unknown',
    impact: 'serious',
    wcagCriterion: 'wcag143',
    wcagLevel: 'wcag2aa',
    description:
      'Background is transparent, gradient, or image — contrast ratio cannot be calculated automatically',
    help: 'Background is transparent, gradient, or image — contrast ratio cannot be calculated automatically. Verify manually.',
    helpUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum.html',
    nodes: missed,
  });
}

export function detectMissingAutocomplete(): ReturnType<typeof buildSyntheticViolation> | null {
  // Map of input signals → required autocomplete token
  // Key: regex tested against type|placeholder|aria-label|name|id (lowercased, combined)
  // Value: the correct autocomplete token to suggest in the fix message
  const AUTOCOMPLETE_SIGNALS: Array<{ pattern: RegExp; token: string; label: string }> = [
    { pattern: /\bemail\b/, token: 'email', label: 'email address' },
    { pattern: /\b(phone|tel|telephone)\b/, token: 'tel', label: 'phone number' },
    { pattern: /\b(first.?name|given.?name|forename)\b/, token: 'given-name', label: 'first name' },
    { pattern: /\b(last.?name|surname|family.?name)\b/, token: 'family-name', label: 'last name' },
    { pattern: /\bfull.?name\b/, token: 'name', label: 'full name' },
    {
      pattern: /\b(street|address.?(line)?1?|addr)\b/,
      token: 'street-address',
      label: 'street address',
    },
    { pattern: /\b(city|town|locality)\b/, token: 'address-level2', label: 'city' },
    { pattern: /\b(postcode|postal.?code|zip)\b/, token: 'postal-code', label: 'postal code' },
    { pattern: /\bcountry\b/, token: 'country', label: 'country' },
    {
      pattern: /\b(credit.?card|card.?number|cc.?num)\b/,
      token: 'cc-number',
      label: 'credit card number',
    },
    { pattern: /\b(card.?(exp|expiry|expiration))\b/, token: 'cc-exp', label: 'card expiry' },
    { pattern: /\b(cvv|cvc|security.?code)\b/, token: 'cc-csc', label: 'card security code' },
    { pattern: /\b(birthday|date.?of.?birth|dob)\b/, token: 'bday', label: 'date of birth' },
    { pattern: /\busername\b/, token: 'username', label: 'username' },
    {
      pattern: /\b(new.?password|create.?password)\b/,
      token: 'new-password',
      label: 'new password',
    },
    {
      pattern: /\b(current.?password|existing.?password|sign.?in.?password)\b/,
      token: 'current-password',
      label: 'current password',
    },
  ];

  // Inputs that should never be flagged
  const SKIP_TYPES = new Set([
    'hidden',
    'submit',
    'button',
    'reset',
    'image',
    'checkbox',
    'radio',
    'range',
    'color',
    'file',
  ]);
  // Known OTP/MFA patterns — never flag these
  const OTP_PATTERN = /\b(otp|one.?time|mfa|2fa|verification.?code|auth.?code|passcode)\b/;

  const inputs = document.querySelectorAll('input, textarea');
  const missed: Array<{ selector: string; html: string; fix: string }> = [];

  inputs.forEach((el) => {
    try {
      const input = el as HTMLInputElement;

      // Skip disallowed types
      const type = (input.type || 'text').toLowerCase();
      if (SKIP_TYPES.has(type)) return;

      // Skip if autocomplete is already set to a non-off value
      const existing = (input.getAttribute('autocomplete') || '').toLowerCase().trim();
      if (existing && existing !== 'off' && existing !== 'on') return;

      // Skip if inside a data-a11y overlay
      if (input.closest('[data-a11y-simulator], [data-a11y-overlay]')) return;

      // Skip search inputs
      const role = (input.getAttribute('role') || '').toLowerCase();
      if (role === 'searchbox' || type === 'search') return;

      // Build signal string from multiple attributes
      const signal = [
        type,
        input.placeholder || '',
        input.getAttribute('aria-label') || '',
        input.name || '',
        input.id || '',
        // Look for associated label text
        (() => {
          if (input.id) {
            return document.querySelector(`label[for="${input.id}"]`)?.textContent?.trim() || '';
          }
          return input.closest('label')?.textContent?.trim() || '';
        })(),
      ]
        .join(' ')
        .toLowerCase();

      // Skip OTP/verification inputs
      if (OTP_PATTERN.test(signal)) return;

      // Find matching signal
      const match = AUTOCOMPLETE_SIGNALS.find(({ pattern }) => pattern.test(signal));
      if (!match) return;

      // Skip inputs inside payment iframes (different origin) — can't access
      try {
        document.querySelector('body');
      } catch {
        return;
      }

      const id = input.id;
      const selector = id
        ? `input#${id}`
        : `input[name="${input.name || input.placeholder || 'field'}"]`;

      missed.push({
        selector,
        html: input.outerHTML.slice(0, 120),
        fix: `Add autocomplete="${match.token}" to this ${match.label} input. This helps users with cognitive disabilities and enables browser autofill for ${match.label}.`,
      });
    } catch {
      /* skip */
    }
  });

  if (missed.length === 0) return null;

  return buildSyntheticViolation({
    id: 'autocomplete-missing',
    impact: 'serious',
    wcagCriterion: 'wcag135',
    wcagLevel: 'wcag21aa',
    description: 'Inputs that collect personal data must have a correct autocomplete attribute',
    help: 'Input is missing autocomplete attribute for personal data field',
    helpUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/identify-input-purpose.html',
    nodes: missed,
  });
}

export function detectSkipLinkFunctional(): ReturnType<typeof buildSyntheticViolation> | null {
  const missed: Array<{ selector: string; html: string; fix: string }> = [];

  try {
    // Find the first focusable element on the page
    const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const firstFocusable = document.querySelector(FOCUSABLE) as HTMLAnchorElement | null;

    // Case 1: No skip link exists at all (first focusable is not a skip link)
    if (!firstFocusable) return null;

    const href = firstFocusable.getAttribute('href') || '';
    const isSkipLink = href.startsWith('#') && href.length > 1;

    if (!isSkipLink) {
      // Case 1: No skip link — point to the first nav or header so the user
      // can see where to add the skip link, not the entire body
      const landmarkTarget = document.querySelector(
        'nav, header, [role="navigation"], [role="banner"]'
      );

      const targetSelector = landmarkTarget
        ? (() => {
            const el = landmarkTarget as HTMLElement;
            const tag = el.tagName.toLowerCase();
            const id = el.id;
            const cls = el.classList[0] ?? '';
            return id ? `${tag}#${id}` : cls ? `${tag}.${cls}` : tag;
          })()
        : 'html';

      missed.push({
        selector: targetSelector,
        html: landmarkTarget ? (landmarkTarget as HTMLElement).outerHTML.slice(0, 80) : '<html>',
        fix: 'Add a skip navigation link as the first focusable element on the page, before this navigation. Example: <a href="#main-content" class="skip-link">Skip to main content</a>. The target element must have id="main-content" and tabindex="-1".',
      });
      // Return early — no need to check target validity
      return buildSyntheticViolation({
        id: 'skip-link-functional',
        impact: 'moderate',
        wcagCriterion: 'wcag241',
        wcagLevel: 'wcag2a',
        description: 'Page must have a skip navigation link as the first focusable element',
        help: 'Skip navigation link is missing',
        helpUrl: 'https://www.w3.org/WAI/WCAG21/Techniques/general/G1',
        nodes: missed,
      });
    }

    // Case 2: Skip link exists — check whether the target is valid and focusable
    const targetId = href.slice(1); // remove leading #
    const targetEl = document.getElementById(targetId);

    if (!targetEl) {
      missed.push({
        selector: `a[href="${href}"]`,
        html: firstFocusable.outerHTML.slice(0, 120),
        fix: `The skip link points to "#${targetId}" but no element with that id exists. Add id="${targetId}" to your main content container.`,
      });
    } else {
      // Check the target can receive programmatic focus
      const tabindex = targetEl.getAttribute('tabindex');
      const nativelyFocusable = ['a', 'button', 'input', 'select', 'textarea'].includes(
        targetEl.tagName.toLowerCase()
      );
      const canReceiveFocus = nativelyFocusable || (tabindex !== null && parseInt(tabindex) >= -1);

      if (!canReceiveFocus) {
        missed.push({
          selector: `#${targetId}`,
          html: targetEl.outerHTML.slice(0, 120),
          fix: `The skip link target "#${targetId}" cannot receive programmatic focus. Add tabindex="-1" to the element so focus moves to it when the skip link is activated.`,
        });
      }
    }
  } catch {
    return null;
  }

  if (missed.length === 0) return null;

  return buildSyntheticViolation({
    id: 'skip-link-functional',
    impact: 'moderate',
    wcagCriterion: 'wcag241',
    wcagLevel: 'wcag2a',
    description: 'Skip navigation link must exist and point to a focusable target',
    help: 'Skip link target is missing or cannot receive focus',
    helpUrl: 'https://www.w3.org/WAI/WCAG21/Techniques/general/G1',
    nodes: missed,
  });
}

export function detectHeadingHierarchySkip(): ReturnType<typeof buildSyntheticViolation> | null {
  const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6'))
    .filter((el) => {
      // Skip hidden headings
      try {
        const style = window.getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden';
      } catch {
        return true;
      }
    })
    .filter((el) => !el.closest('[data-a11y-simulator], [data-a11y-overlay], #a11y-sr-root'));

  if (headings.length < 2) return null;

  const missed: Array<{ selector: string; html: string; fix: string }> = [];
  const seen = new Set<string>();

  let previousLevel = 0;

  headings.forEach((heading) => {
    try {
      const level = parseInt(heading.tagName[1]!, 10);

      if (previousLevel > 0) {
        const jump = level - previousLevel;

        // Only flag forward skips (h1→h3, h2→h4) — axe already catches backward
        // jump > 1 means skipped at least one level
        if (jump > 1) {
          const id = (heading as HTMLElement).id;
          const tagName = heading.tagName.toLowerCase();
          const cls =
            heading.className && typeof heading.className === 'string' && heading.className.trim()
              ? `.${heading.className.trim().split(' ')[0]}`
              : '';
          const selector = id ? `${tagName}#${id}` : cls ? `${tagName}${cls}` : tagName;

          // De-duplicate same selector
          if (!seen.has(selector)) {
            seen.add(selector);
            missed.push({
              selector,
              html: heading.outerHTML.slice(0, 120),
              fix: `Heading jumps from h${previousLevel} to h${level} — skips h${previousLevel + 1}. Use h${previousLevel + 1} here, or restructure the document outline so heading levels increase by one at a time.`,
            });
          }
        }
      }

      previousLevel = level;
    } catch {
      /* skip */
    }
  });

  if (missed.length === 0) return null;

  return buildSyntheticViolation({
    id: 'heading-hierarchy-skip',
    impact: 'moderate',
    wcagCriterion: 'wcag131',
    wcagLevel: 'wcag2a',
    description: 'Heading levels must not skip — each level must increase by one',
    help: 'Heading level skips break document structure for screen reader users',
    helpUrl: 'https://www.w3.org/WAI/tutorials/page-structure/headings/',
    nodes: missed,
  });
}

export function detectAriaLabelMismatch(): ReturnType<typeof buildSyntheticViolation> | null {
  // Only interactive elements where voice control matters
  const candidates = document.querySelectorAll(
    'button[aria-label], a[aria-label], [role="button"][aria-label], [role="link"][aria-label], input[aria-label]'
  );

  const missed: Array<{ selector: string; html: string; fix: string }> = [];
  const seen = new Set<string>();

  candidates.forEach((el) => {
    try {
      if (el.closest('[data-a11y-simulator], [data-a11y-overlay]')) return;
      if (el.getAttribute('aria-hidden') === 'true') return;

      const ariaLabel = (el.getAttribute('aria-label') || '').trim();
      if (!ariaLabel) return;

      // Get visible text — clone and strip child aria-hidden elements
      const clone = el.cloneNode(true) as Element;
      clone.querySelectorAll('[aria-hidden="true"]').forEach((h) => h.remove());
      const visibleText = (clone.textContent || '').replace(/\s+/g, ' ').trim();

      // No visible text — this is fine (icon-only button with aria-label)
      if (!visibleText) return;

      // Pass if aria-label contains the visible text as a substring (case-insensitive)
      // This covers patterns like visible "Search" + aria-label "Search products"
      const ariaLower = ariaLabel.toLowerCase();
      const visLower = visibleText.toLowerCase();
      if (ariaLower.includes(visLower) || visLower.includes(ariaLower)) return;

      // Guard: ignore very short visible text (single chars, icons that leaked through)
      if (visibleText.length < 3) return;

      const tag = el.tagName.toLowerCase();
      const id = (el as HTMLElement).id;
      const cls = el.classList[0] ?? '';
      const selector = id ? `${tag}#${id}` : cls ? `${tag}.${cls}` : tag;
      if (seen.has(selector)) return;
      seen.add(selector);

      missed.push({
        selector,
        html: el.outerHTML.slice(0, 120),
        fix: `Visible text is "${visibleText}" but aria-label is "${ariaLabel}". The aria-label must contain the visible text so voice control users can activate this element by speaking what they see. Change aria-label to include "${visibleText}".`,
      });
    } catch {
      /* skip */
    }
  });

  if (missed.length === 0) return null;

  return buildSyntheticViolation({
    id: 'aria-label-matches-visible-text',
    impact: 'serious',
    wcagCriterion: 'wcag253',
    wcagLevel: 'wcag21aa',
    description: 'aria-label must contain the visible text of the element',
    help: 'aria-label overrides visible text and breaks voice control activation',
    helpUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/label-in-name.html',
    nodes: missed,
  });
}

export function detectGenericLinkText(): ReturnType<typeof buildSyntheticViolation> | null {
  // Exact-match blocklist only — no partial matching to avoid false positives
  const GENERIC_PHRASES = new Set([
    'click here',
    'click',
    'here',
    'read more',
    'more',
    'learn more',
    'more info',
    'more information',
    'details',
    'link',
    'this link',
    'continue',
    'go',
    'view',
    'see more',
    'find out more',
    'press here',
    'tap here',
    'this page',
  ]);

  const links = document.querySelectorAll('a[href]');
  const missed: Array<{ selector: string; html: string; fix: string }> = [];
  const seen = new Set<string>();

  links.forEach((link, i) => {
    try {
      if (link.closest('[data-a11y-simulator], [data-a11y-overlay]')) return;
      if (link.getAttribute('aria-hidden') === 'true') return;

      // Build accessible name — prefer aria-label/aria-labelledby over text
      const ariaLabel = (link.getAttribute('aria-label') || '').trim();
      if (ariaLabel) {
        // If aria-label is set and is non-generic, this link is fine
        if (!GENERIC_PHRASES.has(ariaLabel.toLowerCase())) return;
      }

      const ariaLabelledBy = link.getAttribute('aria-labelledby') || '';
      if (ariaLabelledBy) {
        const labelText = document.getElementById(ariaLabelledBy)?.textContent?.trim() || '';
        if (labelText && !GENERIC_PHRASES.has(labelText.toLowerCase())) return;
      }

      // Title attribute can also provide context
      const title = (link.getAttribute('title') || '').trim();
      if (title && !GENERIC_PHRASES.has(title.toLowerCase())) return;

      // Get visible text
      const clone = link.cloneNode(true) as Element;
      clone.querySelectorAll('[aria-hidden="true"], svg, img').forEach((el) => el.remove());
      const visibleText = (clone.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();

      // Only flag exact matches against our blocklist
      if (!GENERIC_PHRASES.has(visibleText)) return;

      // Guard: skip if the link has a meaningful image alt
      const imgs = link.querySelectorAll('img[alt]');
      for (const img of imgs) {
        const alt = img.getAttribute('alt')?.trim() || '';
        if (alt && !GENERIC_PHRASES.has(alt.toLowerCase())) return;
      }

      const id = (link as HTMLElement).id;
      const selector = id ? `a#${id}` : `a:nth-of-type(${i + 1})`;
      if (seen.has(selector)) return;
      seen.add(selector);

      missed.push({
        selector,
        html: link.outerHTML.slice(0, 120),
        fix: `Link text "${visibleText}" is generic and does not describe the destination. Replace with descriptive text (e.g. "Read more about Mars travel packages") or add aria-label with a descriptive accessible name.`,
      });
    } catch {
      /* skip */
    }
  });

  if (missed.length === 0) return null;

  return buildSyntheticViolation({
    id: 'link-text-generic',
    impact: 'serious',
    wcagCriterion: 'wcag244',
    wcagLevel: 'wcag2a',
    description: 'Link text must describe the destination or purpose of the link',
    help: 'Link has generic text that provides no context out of page order',
    helpUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/link-purpose-in-context.html',
    nodes: missed,
  });
}

export function detectFocusOrderMismatch(): ReturnType<typeof buildSyntheticViolation> | null {
  const FOCUSABLE =
    'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), ' +
    'select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  const elements = Array.from(document.querySelectorAll(FOCUSABLE)).filter((el) => {
    try {
      if (el.closest('[data-a11y-simulator], [data-a11y-overlay]')) return false;
      const style = window.getComputedStyle(el);
      return style.display !== 'none' && style.visibility !== 'hidden';
    } catch {
      return false;
    }
  });

  if (elements.length < 3) return null;

  // Cap at 100 elements to avoid main-thread blocking on huge pages
  const capped = elements.slice(0, 100);

  // Build [ { el, domIndex, visualTop } ] pairs
  interface FocusEl {
    el: Element;
    domIndex: number;
    visualTop: number;
  }
  const focusEls: FocusEl[] = [];

  capped.forEach((el, domIndex) => {
    try {
      const rect = el.getBoundingClientRect();
      // Skip off-screen elements
      if (rect.width === 0 && rect.height === 0) return;
      focusEls.push({ el, domIndex, visualTop: rect.top + window.scrollY });
    } catch {
      /* skip */
    }
  });

  const missed: Array<{ selector: string; html: string; fix: string }> = [];
  const seen = new Set<string>();

  // Compare each adjacent pair in DOM order vs visual order
  // Only flag when visual top differs by > 50px AND the DOM neighbour
  // appears visually AFTER the next DOM neighbour (clear reversal)
  for (let i = 0; i < focusEls.length - 1; i++) {
    const current = focusEls[i]!;
    const next = focusEls[i + 1]!;

    const domOrderCorrect = current.domIndex < next.domIndex;
    const visualOrderCorrect = current.visualTop <= next.visualTop + 50; // 50px tolerance

    // Flag only clear reversals: DOM says A then B, but visual says B is above A by >50px
    if (domOrderCorrect && !visualOrderCorrect) {
      try {
        const el = current.el as HTMLElement;
        const tag = el.tagName.toLowerCase();
        const id = el.id;
        const cls = el.classList[0] ?? '';
        const selector = id ? `${tag}#${id}` : cls ? `${tag}.${cls}` : tag;
        if (seen.has(selector)) continue;
        seen.add(selector);

        missed.push({
          selector,
          html: el.outerHTML.slice(0, 120),
          fix: `This element appears after "${(next.el as HTMLElement).outerHTML.slice(0, 60)}" in DOM order but before it visually (by ${Math.round(next.visualTop - current.visualTop)}px). Keyboard focus will jump upward unexpectedly. Reorder the DOM to match visual layout, or use CSS order property on a flex container rather than DOM reordering.`,
        });

        // Limit to 5 mismatches per page to avoid flooding the report
        if (missed.length >= 5) break;
      } catch {
        /* skip */
      }
    }
  }

  if (missed.length === 0) return null;

  return buildSyntheticViolation({
    id: 'focus-order-dom-visual-mismatch',
    impact: 'serious',
    wcagCriterion: 'wcag132',
    wcagLevel: 'wcag2a',
    description: 'DOM order must match visual order so keyboard focus sequence is predictable',
    help: 'Focus order does not match visual reading order',
    helpUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/meaningful-sequence.html',
    nodes: missed,
  });
}

function overrideLandmarkSeverities(violations: Result[]): void {
  const LANDMARK_IDS = new Set([
    'landmark-unique',
    'landmark-banner-is-top-level',
    'landmark-no-duplicate-banner',
  ]);

  violations.forEach((v) => {
    if (!LANDMARK_IDS.has(v.id)) return;
    (v as { impact?: string }).impact = 'serious';
    if (!v.tags) v.tags = [];
    // Remove best-practice so exports are clean
    v.tags = v.tags.filter((t) => t !== 'best-practice');
    if (!v.tags.includes('wcag2a')) v.tags.push('wcag2a');
    if (!v.tags.includes('wcag131')) v.tags.push('wcag131');
  });
}

let _activeScanPromise: Promise<Result[]> | null = null;

export const requestAxeScanForCurrentTab = async (tabId?: number): Promise<Result[]> => {
  if (_activeScanPromise) {
    console.debug('[Content/Axe] Scan already in progress, waiting for active scan');
    return _activeScanPromise;
  }

  _activeScanPromise = _doScan(tabId);
  try {
    return await _activeScanPromise;
  } finally {
    _activeScanPromise = null;
  }
};

const _doScan = async (passedTabId?: number): Promise<Result[]> => {
  isAxeRunning = true;
  try {
    console.debug('[Content/Axe] Requesting scan from background');
    chrome.runtime.sendMessage({ type: MessageType.SCAN_STARTED }).catch(() => {});

    const message: Message<RequestAxeScanPayload> = {
      type: MessageType.REQUEST_AXE_SCAN,
      ...(passedTabId ? { payload: { tabId: passedTabId } } : {}),
    };

    const SCAN_TIMEOUT_MS = 30_000;

    let timeoutTimer: ReturnType<typeof setTimeout> | null = null;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutTimer = setTimeout(() => {
        reject(new Error(`Scan timed out after ${SCAN_TIMEOUT_MS / 1000} seconds`));
      }, SCAN_TIMEOUT_MS);
    });

    const scanPromise = chrome.runtime.sendMessage(message) as Promise<AxeScanResponse | undefined>;

    let response: AxeScanResponse | undefined;
    try {
      response = await Promise.race([scanPromise, timeoutPromise]);
    } finally {
      if (timeoutTimer) clearTimeout(timeoutTimer);
    }

    const violations = toResultArray(response?.violations);
    const targetTabId = response?.tabId ?? passedTabId;
    console.debug(`[Content/Axe] Received ${violations.length} violations`);

    const enriched = enrichViolationsWithComponents(violations);
    console.debug('[Content/Axe] Component enrichment complete');

    const labelMismatches = detectLabelIdMismatches();
    if (!enriched.some((v) => v.id === 'label-for-id-mismatch') && labelMismatches.length > 0) {
      enriched.push(
        buildSyntheticViolation({
          id: 'label-for-id-mismatch',
          impact: 'serious',
          wcagCriterion: 'wcag131',
          wcagLevel: 'wcag2a',
          description: 'label for= attribute must reference an existing element id',
          help: 'label for= must match an existing input id',
          helpUrl: 'https://dequeuniversity.com/rules/axe/4.11/label',
          nodes: labelMismatches.map((m) => ({
            selector: m.selector,
            html: m.html,
            fix: `Add an element with id="${m.labelFor}" or correct the for attribute`,
          })),
        })
      );
    }

    // New checks:
    const svgViolation = detectUnlabelledSVGs(new Set(enriched.map((v) => v.id)));
    if (svgViolation) enriched.push(svgViolation);

    const placeholderViolation = detectPlaceholderOnlyLabels();
    if (placeholderViolation) enriched.push(placeholderViolation);

    const roleButtonViolation = detectNonTabbableRoleButton();
    if (roleButtonViolation) enriched.push(roleButtonViolation);

    const focusViolation = detectMissingFocusStyles();
    if (focusViolation) enriched.push(focusViolation);

    const radioViolation = detectUngroupedRadioButtons();
    if (radioViolation) enriched.push(radioViolation);

    const fieldsetViolation = detectFieldsetMissingLegend();
    if (fieldsetViolation) enriched.push(fieldsetViolation);

    const newWindowViolation = detectLinkOpensNewWindow();
    if (newWindowViolation) enriched.push(newWindowViolation);

    const textSpacingViolation = detectTextSpacingWhitespace();
    if (textSpacingViolation) enriched.push(textSpacingViolation);

    const viewportResizeViolation = detectViewportTextResize();
    if (viewportResizeViolation) enriched.push(viewportResizeViolation);

    const selectGroupedViolation = detectSelectOptionsGrouped();
    if (selectGroupedViolation) enriched.push(selectGroupedViolation);

    const tableHeadersViolation = detectTableHeadersExists();
    if (tableHeadersViolation) enriched.push(tableHeadersViolation);

    const autocompleteViolation = detectMissingAutocomplete();
    if (autocompleteViolation) enriched.push(autocompleteViolation);

    const skipLinkViolation = detectSkipLinkFunctional();
    if (skipLinkViolation) enriched.push(skipLinkViolation);

    const headingHierarchyViolation = detectHeadingHierarchySkip();
    if (headingHierarchyViolation) enriched.push(headingHierarchyViolation);

    const ariaLabelMismatchViolation = detectAriaLabelMismatch();
    if (ariaLabelMismatchViolation) enriched.push(ariaLabelMismatchViolation);

    const genericLinkViolation = detectGenericLinkText();
    if (genericLinkViolation) enriched.push(genericLinkViolation);

    const focusOrderViolation = detectFocusOrderMismatch();
    if (focusOrderViolation) enriched.push(focusOrderViolation);

    overrideLandmarkSeverities(enriched);

    const needsReviewList: Result[] = response?.needsReview ? [...response.needsReview] : [];
    const uncertainContrastViolation = detectUncertainContrast();
    if (uncertainContrastViolation) {
      needsReviewList.push(uncertainContrastViolation);
    }

    if (needsReviewList.length > 0) {
      (enriched as unknown as { needsReview?: Result[] }).needsReview = needsReviewList;
    }

    // FIX 4: Fix color-contrast undercount: expand background detection
    const existingContrastSelectors = new Set(
      enriched
        .filter((v) => v.id === 'color-contrast')
        .flatMap((v) =>
          v.nodes.map((n) => (Array.isArray(n.target) ? String(n.target[0]) : String(n.target)))
        )
    );

    const missedContrast = findMissedContrastElements(existingContrastSelectors);
    if (missedContrast.length > 0) {
      // Find or create the color-contrast violation entry
      let existing = enriched.find((v) => v.id === 'color-contrast');
      if (!existing) {
        existing = {
          id: 'color-contrast',
          impact: 'serious' as const,
          tags: ['cat.color', 'wcag2a', 'wcag143'],
          description: 'Elements must meet minimum color contrast requirements',
          help: 'Elements must have sufficient color contrast',
          helpUrl: 'https://dequeuniversity.com/rules/axe/4.11/color-contrast',
          nodes: [],
        } as unknown as Result;
        enriched.push(existing);
      }

      // Append missed nodes to existing violation
      missedContrast.forEach((m) => {
        existing!.nodes.push({
          html: m.html,
          target: [m.selector],
          failureSummary: `Fix: Insufficient contrast ${m.ratio}:1 (computed from parent background). Expected 4.5:1`,
          impact: 'serious' as const,
          any: [
            {
              id: 'color-contrast',
              data: {
                contrastRatio: m.ratio,
                fgColor: m.fgColor,
                bgColor: m.bgColor,
                expectedContrastRatio: '4.5:1',
              },
              message: '',
              relatedNodes: [],
            },
          ],
          all: [],
          none: [],
          componentName: null,
          componentFramework: null,
          componentFile: null,
        } as unknown as (typeof existing.nodes)[0]);
      });
    }

    if (typeof targetTabId === 'number' && targetTabId > 0) {
      try {
        await chrome.storage.local.set({
          [`violations_${targetTabId}`]: enriched,
          [`needs_review_${targetTabId}`]: needsReviewList,
          [`needsReview_${targetTabId}`]: needsReviewList,
        });
        console.debug(
          `[Content/Axe] Stored ${enriched.length} enriched violations and ${needsReviewList.length} needs-review for tab ${targetTabId}`
        );
      } catch (err) {
        console.error('[Content/Axe] Failed to store enriched violations:', err);
      }
    }

    return enriched;
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    console.error('[Content/Axe] Failed to request scan from background:', error);

    chrome.runtime
      .sendMessage({
        type: MessageType.SCAN_ERROR,
        payload: { error: errorMsg },
      })
      .catch(() => {});

    return [];
  } finally {
    isAxeRunning = false;
  }
};
