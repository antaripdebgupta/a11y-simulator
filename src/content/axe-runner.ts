import type { Result } from 'axe-core';
import { MessageType, type Message, type RequestAxeScanPayload } from '../shared/messages';
import { detectComponent, type ComponentInfo } from './component-detector';
import { getCssPath as generateSelector } from './aria-tree';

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

function detectLabelIdMismatches(): Array<{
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

    // Detect label for/id mismatches
    const labelMismatches = detectLabelIdMismatches();

    if (labelMismatches.length > 0) {
      const syntheticViolation = {
        id: 'label-for-id-mismatch',
        impact: 'serious' as const,
        tags: ['wcag2a', 'wcag131', 'cat.forms'],
        description: 'label for= attribute must reference an existing element id',
        help: 'label for= must match an existing input id',
        helpUrl: 'https://dequeuniversity.com/rules/axe/4.11/label',
        nodes: labelMismatches.map((m) => ({
          html: m.html,
          target: [m.selector],
          failureSummary: `Fix: Add an element with id="${m.labelFor}" or correct the for attribute`,
          impact: 'serious' as const,
          any: [],
          all: [],
          none: [],
          componentName: null,
          componentFramework: null,
          componentFile: null,
        })),
      };

      const alreadyCaughtByAxe = enriched.some(
        (v) =>
          v.id === 'label' &&
          v.nodes.some(
            (n) =>
              Array.isArray(n.target) && labelMismatches.some((m) => n.target.includes(m.selector))
          )
      );

      if (!alreadyCaughtByAxe) {
        enriched.push(syntheticViolation as unknown as Result);
      }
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
