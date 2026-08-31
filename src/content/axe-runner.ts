import type { Result } from 'axe-core';
import { MessageType, type Message, type RequestAxeScanPayload } from '../shared/messages';
import { detectComponent, type ComponentInfo } from './component-detector';
import { getCssPath as generateSelector } from './aria-tree';
import { buildSyntheticViolation } from '../shared/violation-utils';
import { IS_FIREFOX } from '../shared/platform';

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
      // eslint-disable-next-line no-undef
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

function getEffectiveBackground(el: Element): string | null {
  try {
    let current: Element | null = el;
    while (current && current !== document.body) {
      const bg = window.getComputedStyle(current).backgroundColor;
      if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') {
        return bg;
      }
      current = current.parentElement;
    }
    if (document.body) {
      return window.getComputedStyle(document.body).backgroundColor;
    }
  } catch {
    // ignore
  }
  return null;
}

function computeContrastRatio(fg: string, bg: string): number {
  // Parse rgb/rgba string to [r,g,b] 0-255
  const parse = (c: string): [number, number, number] => {
    const m = c.match(/\d+/g)?.map(Number) ?? [0, 0, 0];
    return [m[0] ?? 0, m[1] ?? 0, m[2] ?? 0];
  };
  const toLinear = (v: number): number => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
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

  try {
    // Check inline text nodes in elements with explicit background parents
    const candidates = document.querySelectorAll(
      'nav a, nav button, header a, header button, ' +
        '[style*="background"] a, [style*="background"] button'
    );

    candidates.forEach((el) => {
      try {
        const selector = generateSelector(el); // use existing selector logic
        if (existingSelectors.has(selector)) return; // already caught by axe

        const style = window.getComputedStyle(el);
        const fg = style.color;
        const bg = getEffectiveBackground(el);
        if (!fg || !bg) return;

        const ratio = computeContrastRatio(fg, bg);
        if (ratio < 4.5) {
          // below AA threshold
          missed.push({
            selector,
            html: el.outerHTML.slice(0, 100),
            fgColor: fg,
            bgColor: bg,
            ratio: Math.round(ratio * 100) / 100,
          });
        }
      } catch {
        // Skip individual element failure
      }
    });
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

export function detectTextSpacingWhitespace(): ReturnType<typeof buildSyntheticViolation> | null {
  const walker = document.createTreeWalker(
    document.body || document.documentElement,
    window.NodeFilter.SHOW_TEXT,
    null
  );

  const missed: Array<{ selector: string; html: string; fix: string }> = [];
  const seenParents = new Set<Element>();

  let node: Node | null = walker.nextNode();
  while (node) {
    const parent = node.parentElement;
    if (parent && !seenParents.has(parent)) {
      const tagName = parent.tagName.toLowerCase();
      const isExcludedTag =
        ['pre', 'code', 'script', 'style'].includes(tagName) ||
        Boolean(parent.closest('pre, code, script, style'));
      const isSimulator = Boolean(
        parent.closest('[data-a11y-simulator], [data-a11y-overlay], #a11y-sr-root')
      );

      if (!isExcludedTag && !isSimulator) {
        const text = node.nodeValue ?? '';
        if (/ {2,}/.test(text)) {
          seenParents.add(parent);
          const id = parent.id;
          const selector = id
            ? `${tagName}#${id}`
            : parent.className && typeof parent.className === 'string' && parent.className.trim()
              ? `${tagName}.${parent.className.trim().split(' ')[0]}`
              : tagName;

          missed.push({
            selector,
            html: parent.outerHTML.slice(0, 120),
            fix: 'Text contains consecutive space characters used for visual spacing — this breaks screen reader pronunciation. Use CSS letter-spacing instead.',
          });
        }
      }
    }
    node = walker.nextNode();
  }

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
  const elements = document.querySelectorAll('*');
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

      if (!pureViewportUnit && document.styleSheets) {
        for (const sheet of document.styleSheets) {
          try {
            for (const rule of sheet.cssRules) {
              if (rule instanceof window.CSSStyleRule && rule.style.fontSize) {
                const fs = rule.style.fontSize;
                if (isPureVwVh(fs) && htmlEl.matches(rule.selectorText)) {
                  pureViewportUnit = true;
                  break;
                }
              }
            }
          } catch {
            /* skip cross-origin sheets */
          }
          if (pureViewportUnit) break;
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

  textCandidates.forEach((el) => {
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

function overrideLandmarkSeverities(violations: Result[]): void {
  const LANDMARK_IDS = new Set([
    'landmark-unique',
    'landmark-banner-is-top-level',
    'landmark-no-duplicate-banner',
  ]);

  violations.forEach((v) => {
    if (LANDMARK_IDS.has(v.id)) {
      (v as { impact?: string }).impact = 'serious';
      if (!v.tags) v.tags = [];
      if (!v.tags.includes('wcag2a')) v.tags.push('wcag2a');
      if (!v.tags.includes('wcag131')) v.tags.push('wcag131');
    }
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
  try {
    console.debug('[Content/Axe] Requesting scan from background');
    chrome.runtime.sendMessage({ type: MessageType.SCAN_STARTED }).catch(() => {});

    const message: Message<RequestAxeScanPayload> = {
      type: MessageType.REQUEST_AXE_SCAN,
      ...(passedTabId ? { payload: { tabId: passedTabId } } : {}),
    };

    const SCAN_TIMEOUT_MS = IS_FIREFOX ? 30_000 : 15_000;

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
  }
};
