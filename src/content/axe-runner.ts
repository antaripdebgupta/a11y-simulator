import type { Result } from 'axe-core';
import { MessageType, type Message, type RequestAxeScanPayload } from '../shared/messages';
import { detectComponent, type ComponentInfo } from './component-detector';
import { getCssPath as generateSelector } from './aria-tree';
import { buildSyntheticViolation } from '../shared/violation-utils';

interface AxeScanResponse {
  violations?: Result[];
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

export const requestAxeScanForCurrentTab = async (): Promise<Result[]> => {
  try {
    console.debug('[Content/Axe] Requesting scan from background');
    chrome.runtime.sendMessage({ type: MessageType.SCAN_STARTED }).catch(() => {});

    const message: Message<RequestAxeScanPayload> = {
      type: MessageType.REQUEST_AXE_SCAN,
    };

    let timeoutTimer: ReturnType<typeof setTimeout> | null = null;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutTimer = setTimeout(() => {
        reject(new Error('Scan timed out after 15 seconds'));
      }, 15000);
    });

    const scanPromise = chrome.runtime.sendMessage(message) as Promise<AxeScanResponse | undefined>;

    let response: AxeScanResponse | undefined;
    try {
      response = await Promise.race([scanPromise, timeoutPromise]);
    } finally {
      if (timeoutTimer) clearTimeout(timeoutTimer);
    }

    const violations = toResultArray(response?.violations);
    const tabId = response?.tabId;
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

    if (typeof tabId === 'number' && tabId > 0) {
      try {
        await chrome.storage.local.set({
          [`violations_${tabId}`]: enriched,
        });
        console.debug(
          `[Content/Axe] Stored ${enriched.length} enriched violations for tab ${tabId}`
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
