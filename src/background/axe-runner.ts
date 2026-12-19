import type { Result } from 'axe-core';
import axeCoreFileUrl from 'axe-core/axe.min.js?url';
import { EXTENSION_EXCLUDE_SELECTORS } from '../shared/constants';
import type { ComponentFramework } from '../shared/messages';

const WCAG_TAGS = [
  'wcag2a',
  'wcag2aa',
  'wcag21a',
  'wcag21aa',
  'wcag22a',
  'wcag22aa',
  'best-practice',
] as const;

const toExtensionFilePath = (value: string): string => {
  if (!value) {
    return '';
  }

  try {
    if (/^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(value)) {
      return new URL(value).pathname.replace(/^\//, '');
    }
  } catch (error) {
    console.warn('[Axe Runner] Failed to parse axe-core asset URL, using raw path:', error);
  }

  return value.replace(/^\//, '');
};

const axeCoreFilePath = toExtensionFilePath(axeCoreFileUrl);

const isValidTabId = (tabId: number): boolean => Number.isInteger(tabId) && tabId > 0;

const toResultArray = (value: unknown): Result[] =>
  Array.isArray(value) ? (value as Result[]) : [];

const logViolationRules = (violations: Result[]): void => {
  if (!import.meta.env?.DEV) return;
  if (violations.length === 0) {
    console.debug('[Axe Runner] No WCAG violations detected');
    return;
  }

  console.groupCollapsed(`[Axe Runner] Violated rules (${violations.length})`);
  violations.forEach((violation, index) => {
    const ruleId = violation.id || 'unknown-rule';
    const impact = violation.impact || 'unknown-impact';
    const nodeCount = Array.isArray(violation.nodes) ? violation.nodes.length : 0;
    const help = violation.help || 'No help text';
    const helpUrl = violation.helpUrl || 'No help URL';

    console.log(
      `${index + 1}. [${ruleId}] impact=${impact}, affectedNodes=${nodeCount} | ${help} | ${helpUrl}`
    );
  });
  console.groupEnd();
};

// Injects axe-core into the ISOLATED world of the given tab then runs a WCAG scan.

const activeTabScans = new Map<number, Promise<Result[]>>();

export const runAxeScanForTab = async (tabId: number, isAutoScan = false): Promise<Result[]> => {
  if (activeTabScans.has(tabId)) {
    console.debug(`[Axe Runner] Scan already in progress for tab ${tabId}, reusing active scan`);
    return activeTabScans.get(tabId)!;
  }

  const scanPromise = _doRunAxeScanForTab(tabId, isAutoScan);
  activeTabScans.set(tabId, scanPromise);
  try {
    return await scanPromise;
  } finally {
    activeTabScans.delete(tabId);
  }
};

const _doRunAxeScanForTab = async (tabId: number, isAutoScan = false): Promise<Result[]> => {
  if (!isValidTabId(tabId) || !chrome.scripting?.executeScript) {
    console.error('[Axe Runner] Invalid tab ID or missing scripting API');
    return [];
  }

  if (!axeCoreFilePath) {
    console.error('[Axe Runner] axe-core asset path not resolved');
    return [];
  }

  try {
    // Verify tab exists and is accessible
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab || !tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('edge://')) {
      console.warn(`[Axe Runner] Tab ${tabId} is not accessible or is a protected page`);
      return [];
    }

    // Step 1 — inject the axe library once per page load (skip if already present).
    const [probe] = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'ISOLATED',
      func: () => typeof (globalThis as { axe?: { run?: unknown } }).axe?.run === 'function',
    });
    if (!probe?.result) {
      console.debug(
        `[Axe Runner] Injecting ${axeCoreFilePath} into ISOLATED world of tab ${tabId}`
      );
      await chrome.scripting.executeScript({
        target: { tabId },
        world: 'ISOLATED',
        files: [axeCoreFilePath],
      });
    }

    const rulesObj = {
      'image-alt': { enabled: true },
      'input-image-alt': { enabled: true },
      'object-alt': { enabled: true },
      'svg-img-alt': { enabled: true },
      'role-img-alt': { enabled: true },
      'video-caption': { enabled: true },
      'audio-caption': { enabled: true },
      'no-autoplay-audio': { enabled: true },
      label: { enabled: true },
      'label-content-name-mismatch': { enabled: true },
      'form-field-multiple-labels': { enabled: true },
      'select-name': { enabled: true },
      'scope-attr-valid': { enabled: true },
      'td-headers-attr': { enabled: true },
      'th-has-data-cells': { enabled: true },
      'table-duplicate-name': { enabled: true },
      'autocomplete-valid': { enabled: true },
      'color-contrast': { enabled: true },
      'color-contrast-enhanced': { enabled: true },
      'link-in-text-block': { enabled: true },
      'meta-viewport': { enabled: true },
      'scrollable-region-focusable': { enabled: true },
      bypass: { enabled: true },
      tabindex: { enabled: true },
      'nested-interactive': { enabled: true },
      blink: { enabled: true },
      'meta-refresh': { enabled: true },
      'skip-link': { enabled: true },
      'landmark-one-main': { enabled: true },
      region: { enabled: true },
      'page-has-heading-one': { enabled: true },
      'heading-order': { enabled: true },
      'frame-title': { enabled: true },
      'document-title': { enabled: true },
      'target-size': { enabled: true },
      'html-has-lang': { enabled: true },
      'html-lang-valid': { enabled: true },
      'html-xml-lang-mismatch': { enabled: true },
      'valid-lang': { enabled: true },
      'aria-roles': { enabled: true },
      'aria-valid-attr': { enabled: true },
      'aria-valid-attr-value': { enabled: true },
      'aria-required-attr': { enabled: true },
      'aria-required-children': { enabled: true },
      'aria-required-parent': { enabled: true },
      'aria-hidden-body': { enabled: true },
      'aria-hidden-focus': { enabled: true },
      'aria-input-field-name': { enabled: true },
      'aria-toggle-field-name': { enabled: true },
      'aria-allowed-attr': { enabled: true },
      'aria-prohibited-attr': { enabled: true },
      'presentation-role-conflict': { enabled: true },
      'button-name': { enabled: true },
      'link-name': { enabled: true },
      'duplicate-id': { enabled: true },
      'duplicate-id-active': { enabled: true },
      'duplicate-id-aria': { enabled: true },
      'landmark-no-duplicate-banner': { enabled: true },
      'landmark-no-duplicate-contentinfo': { enabled: true },
      'landmark-contentinfo-is-top-level': { enabled: true },
    };

    console.debug('[Axe Runner] rules enabled:', rulesObj);
    console.debug('[Axe Runner] Running scan with tags:', WCAG_TAGS);
    // Step 2 — run the scan inside page context and return the raw violation objects.
    const scanResult = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'ISOLATED',
      args: [WCAG_TAGS, rulesObj, isAutoScan, [...EXTENSION_EXCLUDE_SELECTORS]],
      func: async (tagsArg, rulesArg, isAutoScanArg, excludeArg) => {
        const tags = tagsArg as readonly string[];
        const rules = rulesArg as Record<string, { enabled: boolean }>;
        const excludeSelectors = excludeArg as string[];
        const excludeJoined = excludeSelectors.join(', ');
        try {
          const maybeAxe = (
            globalThis as unknown as { axe?: { run?: Function; configure?: Function } }
          ).axe;
          if (typeof maybeAxe?.run !== 'function') {
            console.error('[Axe] axe.run not available after injection');
            return [];
          }

          if (typeof maybeAxe?.configure === 'function') {
            maybeAxe.configure({
              rules: [
                { id: 'aria-allowed-attr', enabled: true },
                { id: 'aria-valid-attr-value', enabled: true },
                {
                  id: 'tabindex',
                  tags: ['wcag2a', 'wcag243', 'cat.keyboard'],
                },
                {
                  id: 'region',
                  tags: ['wcag2a', 'wcag131', 'cat.semantics'],
                },
                {
                  id: 'landmark-one-main',
                  tags: ['wcag2a', 'wcag131', 'cat.semantics'],
                },
                {
                  id: 'landmark-unique',
                  tags: ['wcag2a', 'wcag131', 'cat.semantics'],
                },
                {
                  id: 'landmark-banner-is-top-level',
                  tags: ['wcag2a', 'wcag131', 'cat.semantics'],
                },
                {
                  id: 'landmark-no-duplicate-banner',
                  tags: ['wcag2a', 'wcag131', 'cat.semantics'],
                },
              ],
              checks: [
                {
                  id: 'color-contrast',
                  options: {
                    ignorePseudo: false,
                    contrastRatio: {
                      normal: { expected: 4.5 },
                      large: { expected: 3 },
                    },
                  },
                },
              ],
            });
          }

          async function waitForPageReady(): Promise<void> {
            if (document.readyState !== 'complete') {
              await new Promise<void>((resolve) => {
                window.addEventListener('load', () => resolve(), { once: true });
              });
            }
            // Extra wait for deferred scripts and CSS-dependent background colours
            await new Promise<void>((resolve) => setTimeout(resolve, 1500));
            // One rAF to ensure paint cycle completed
            await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
          }

          if (isAutoScanArg) {
            await waitForPageReady();
          }

          let violations: unknown[] = [];
          let needsReviewItems: unknown[] = [];
          const results = await (
            maybeAxe as {
              run: (
                context?: unknown,
                options?: {
                  runOnly?: { type: 'tag'; values: string[] };
                  rules?: Record<string, { enabled: boolean }>;
                  preload?: boolean;
                }
              ) => Promise<{ violations?: unknown[]; incomplete?: unknown[] }>;
            }
          ).run(
            {
              include: ['html'],
              exclude: excludeSelectors,
            },
            {
              runOnly: { type: 'tag', values: [...tags] },
              rules,
              preload: false,
            }
          );
          violations = Array.isArray(results.violations) ? results.violations : [];
          const rawIncomplete = Array.isArray(results.incomplete) ? results.incomplete : [];

          const NEEDS_REVIEW_RULES = new Set([
            'color-contrast',
            'color-contrast-enhanced',
            'frame-tested',
            'video-caption',
            'audio-caption',
            'meta-viewport',
          ]);

          const candidateIncomplete = (
            rawIncomplete as Array<{ id: string; nodes?: Array<any> }>
          ).filter((v) => NEEDS_REVIEW_RULES.has(v.id));

          for (const violation of candidateIncomplete) {
            const validNodes: any[] = [];
            for (const node of violation.nodes ?? []) {
              const anyChecks = node.any ?? [];
              const allChecks = node.all ?? [];
              const allCheckResults = [...anyChecks, ...allChecks];

              const isContrastUncertain = allCheckResults.some((check: { message?: string }) => {
                const msg = String(check.message ?? '').toLowerCase();
                const summary = String(node.failureSummary ?? '').toLowerCase();
                return (
                  msg.includes('background') ||
                  msg.includes('unable to determine') ||
                  msg.includes('image') ||
                  msg.includes('gradient') ||
                  msg.includes('opacity') ||
                  summary.includes('background') ||
                  summary.includes('unable to determine') ||
                  summary.includes('image') ||
                  summary.includes('gradient') ||
                  summary.includes('opacity')
                );
              });

              if (isContrastUncertain) {
                validNodes.push(node);
              }
            }

            if (validNodes.length > 0) {
              needsReviewItems.push({
                ...violation,
                nodes: validNodes,
              });
            }
          }

          const SCRIPT_RANGES: Array<{
            name: string;
            lang: string;
            test: (s: string) => boolean;
          }> = [
            { name: 'Arabic', lang: 'ar', test: (s) => /[\u0600-\u06FF]/.test(s) },
            { name: 'Hebrew', lang: 'he', test: (s) => /[\u0590-\u05FF]/.test(s) },
            { name: 'Chinese', lang: 'zh', test: (s) => /[\u4E00-\u9FFF]/.test(s) },
            { name: 'Japanese', lang: 'ja', test: (s) => /[\u3040-\u30FF]/.test(s) },
            { name: 'Korean', lang: 'ko', test: (s) => /[\uAC00-\uD7AF]/.test(s) },
            { name: 'Cyrillic', lang: 'ru', test: (s) => /[\u0400-\u04FF]/.test(s) },
            { name: 'Greek', lang: 'el', test: (s) => /[\u0370-\u03FF]/.test(s) },
            { name: 'Thai', lang: 'th', test: (s) => /[\u0E00-\u0E7F]/.test(s) },
          ];

          const isSimEl = (el: Element): boolean => el.closest(excludeJoined) !== null;

          const videoNodes = Array.from(document.querySelectorAll('video')).filter(
            (v) => !isSimEl(v)
          );
          const syntheticVideoViolations: unknown[] = [];
          videoNodes.forEach((video) => {
            const hasCaptionTrack = Array.from(video.querySelectorAll('track')).some(
              (t) =>
                (t as HTMLTrackElement).kind === 'captions' ||
                (t as HTMLTrackElement).kind === 'subtitles'
            );
            const autoplayWithAudio = video.autoplay && !video.muted;
            if (!hasCaptionTrack) {
              const id = video.id ? `#${video.id}` : null;
              const cls = video.className ? `.${video.className.trim().split(' ')[0]}` : null;
              const sel = id ?? cls ?? 'video';
              const alreadyFlagged = violations.some(
                (v: unknown) =>
                  (v as { id: string; nodes?: Array<{ target?: string[] }> }).id ===
                    'video-caption' &&
                  (v as { id: string; nodes?: Array<{ target?: string[] }> }).nodes?.some((n) =>
                    n.target?.includes(sel)
                  )
              );
              if (!alreadyFlagged) {
                syntheticVideoViolations.push({
                  id: 'video-caption',
                  impact: 'critical',
                  tags: ['wcag2a', 'wcag122', 'cat.time-and-media'],
                  description: 'Ensures <video> elements have captions',
                  help: 'Videos must have captions',
                  helpUrl: 'https://dequeuniversity.com/rules/axe/4.11/video-caption',
                  nodes: [
                    {
                      target: [sel],
                      html: video.outerHTML.slice(0, 150),
                      failureSummary:
                        'Fix any of the following:\n  Element does not have a <track kind="captions"> child',
                      any: [],
                      all: [],
                      none: [],
                    },
                  ],
                });
              }
            }
            if (autoplayWithAudio) {
              syntheticVideoViolations.push({
                id: 'video-autoplay-audio',
                impact: 'serious',
                tags: ['wcag2a', 'wcag142', 'cat.time-and-media'],
                description:
                  'Ensures <video> does not autoplay audio without a mechanism to stop it',
                help: 'Video must not autoplay audio',
                helpUrl: 'https://dequeuniversity.com/rules/axe/4.11/no-autoplay-audio',
                nodes: [
                  {
                    target: [video.id ? `#${video.id}` : 'video'],
                    html: video.outerHTML.slice(0, 150),
                    failureSummary:
                      'Fix any of the following:\n  Video autoplays with audio (no muted attribute)',
                    any: [],
                    all: [],
                    none: [],
                  },
                ],
              });
            }
          });
          violations = [...violations, ...syntheticVideoViolations];

          const pageLang = (document.documentElement.lang || '').toLowerCase().slice(0, 2);
          const langViolationNodes: unknown[] = await new Promise((resolve) => {
            const fn = () => {
              const results: unknown[] = [];
              const allTextEls = Array.from(
                document.querySelectorAll('p, li, blockquote, figcaption')
              )
                .filter((el) => !isSimEl(el))
                .slice(0, 200);

              allTextEls.forEach((el) => {
                const text = ((el as HTMLElement).textContent ?? '').trim();
                if (text.length < 10) return;
                const closestLang = (el as HTMLElement).closest('[lang]');
                if (closestLang) return;
                for (const range of SCRIPT_RANGES) {
                  if (pageLang !== range.lang && range.test(text)) {
                    const elId = (el as HTMLElement).id ? `#${(el as HTMLElement).id}` : null;
                    const tag = el.tagName.toLowerCase();
                    const cls =
                      (el as HTMLElement).className &&
                      typeof (el as HTMLElement).className === 'string'
                        ? `.${(el as HTMLElement).className.trim().split(' ')[0]}`
                        : '';
                    const sel = elId ?? `${tag}${cls}`;
                    results.push({
                      target: [sel],
                      html: (el as HTMLElement).outerHTML.slice(0, 150),
                      failureSummary: `Fix any of the following:\n  ${range.name} text found but no lang="${range.lang}" attribute on this element or its ancestors`,
                      any: [],
                      all: [],
                      none: [],
                    });
                    break;
                  }
                }
              });
              resolve(results);
            };

            if (typeof window.requestIdleCallback !== 'undefined') {
              window.requestIdleCallback(fn, { timeout: 2000 });
            } else {
              setTimeout(fn, 0);
            }
          });

          if (langViolationNodes.length > 0) {
            violations.push({
              id: 'valid-lang-missing',
              impact: 'serious',
              tags: ['wcag2aa', 'wcag312', 'cat.language'],
              description:
                'Ensures elements containing text in a non-page language declare the correct lang attribute',
              help: 'Language of text passages must be declared with a lang attribute',
              helpUrl: 'https://dequeuniversity.com/rules/axe/4.11/valid-lang',
              nodes: langViolationNodes,
            });
          }

          const blinkViolationNodes: unknown[] = [];
          const animCandidates = Array.from(
            document.querySelectorAll('[style*="animation"], [class*="anim"], [class*="blink"]')
          )
            .filter((el) => !isSimEl(el))
            .slice(0, 500);
          animCandidates.forEach((el) => {
            const style = window.getComputedStyle(el as HTMLElement);
            const animName = style.animationName || '';
            const animDuration = parseFloat(style.animationDuration || '0');
            const animIterCount = style.animationIterationCount || '';
            if (
              animName !== 'none' &&
              animName !== '' &&
              animIterCount === 'infinite' &&
              animDuration > 0 &&
              animDuration < 5
            ) {
              const htmlEl = el as HTMLElement;
              const elId = htmlEl.id ? `#${htmlEl.id}` : null;
              const cls =
                htmlEl.className && typeof htmlEl.className === 'string'
                  ? `.${htmlEl.className.trim().split(' ')[0]}`
                  : '';
              const tag = el.tagName.toLowerCase();
              const sel = elId ?? `${tag}${cls}`;
              blinkViolationNodes.push({
                target: [sel],
                html: htmlEl.outerHTML.slice(0, 150),
                failureSummary: `Fix any of the following:\n  Element has infinite CSS animation "${animName}" (${animDuration}s) with no pause/stop mechanism`,
                any: [],
                all: [],
                none: [],
              });
            }
          });
          if (blinkViolationNodes.length > 0) {
            violations.push({
              id: 'css-animation-no-stop',
              impact: 'serious',
              tags: ['wcag2a', 'wcag222', 'cat.time-and-media'],
              description:
                'Ensures infinite CSS animations provide a mechanism to pause, stop, or hide them',
              help: 'Moving, blinking or auto-updating content must have a pause/stop control',
              helpUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/pause-stop-hide',
              nodes: blinkViolationNodes,
            });
          }

          const colorOnlyNodes: unknown[] = [];
          document.querySelectorAll('td[style*="color"], span[style*="color"]').forEach((el) => {
            if (isSimEl(el)) return;
            const htmlEl = el as HTMLElement;
            const text = htmlEl.innerText?.trim() || '';
            const parent = htmlEl.parentElement;
            if (!parent) return;
            const siblings = Array.from(parent.children).filter(
              (c) => c !== el && (c as HTMLElement).style?.color
            );
            if (siblings.length > 0 && text.length > 0) {
              const tag = el.tagName.toLowerCase();
              const idx = Array.from(parent.children).indexOf(el) + 1;
              const parentTag = parent.tagName.toLowerCase();
              const sel = `${parentTag} > ${tag}:nth-child(${idx})`;
              colorOnlyNodes.push({
                target: [sel],
                html: htmlEl.outerHTML.slice(0, 150),
                failureSummary:
                  'Fix any of the following:\n  Status or value is communicated by inline colour alone; add a text label, icon, or aria-label to supplement colour meaning',
                any: [],
                all: [],
                none: [],
              });
            }
          });
          if (colorOnlyNodes.length > 0) {
            violations.push({
              id: 'color-only-meaning',
              impact: 'serious',
              tags: ['wcag2a', 'wcag141', 'cat.color'],
              description: 'Ensures information is not conveyed by colour alone',
              help: 'Do not use colour as the only visual means of conveying information',
              helpUrl: 'https://dequeuniversity.com/rules/axe/4.11/color-not-only-meaning',
              nodes: colorOnlyNodes,
            });
          }

          const count = violations.length;
          console.debug(
            `[Axe] Scan complete — ${count} violations, ${needsReviewItems.length} needs-review`
          );
          return { violations, needsReview: needsReviewItems };
        } catch (err) {
          console.error('[Axe] Scan execution error:', err);
          return { violations: [], needsReview: [] };
        }
      },
    });

    const rawResult = scanResult[0]?.result as
      { violations?: unknown[]; needsReview?: unknown[] } | unknown[] | undefined;
    const violations = toResultArray(Array.isArray(rawResult) ? rawResult : rawResult?.violations);
    const needsReview = toResultArray(Array.isArray(rawResult) ? [] : rawResult?.needsReview);

    (violations as unknown as { needsReview?: Result[] }).needsReview = needsReview;

    console.debug(
      `[Axe Runner] Returning ${violations.length} violations, ${needsReview.length} needs-review`
    );
    logViolationRules(violations);
    return violations;
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);

    // Don't spam console with common transient errors
    if (errorMsg.includes('Frame with ID') || errorMsg.includes('was removed')) {
      console.debug('[Axe Runner] Frame removed during scan (tab navigated or closed)');
    } else if (errorMsg.includes('No tab with id')) {
      console.debug('[Axe Runner] Tab no longer exists');
    } else {
      console.error('[Axe Runner] Injection or scan failed:', error);
    }

    return [];
  }
};

export interface ResolvedMainWorldComponent {
  name: string;
  framework: ComponentFramework;
  depth: number;
  file?: string;
}

/**
 * Executes inside the target tab's MAIN JavaScript world to inspect React Fiber,
 * Vue 2/3, and Angular DOM expando properties (invisible from ISOLATED content scripts),
 * returning plain JSON metadata keyed by CSS selector.
 */
export const resolveComponentsForTab = async (
  tabId: number,
  selectors: string[]
): Promise<Record<string, ResolvedMainWorldComponent | null>> => {
  if (!tabId || tabId <= 0 || selectors.length === 0) return {};
  const boundedSelectors = selectors.slice(0, 200);
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      args: [boundedSelectors],
      func: (sels: string[]) => {
        const REACT_KEYS = ['__reactFiber$', '__reactInternalInstance$'];
        const MAX_DEPTH = 25;

        const getReactName = (fiber: unknown): string | null => {
          let node = fiber as Record<string, unknown> | null;
          let guard = 0;
          while (node && guard++ < 50) {
            try {
              const t = node['type'] as
                Record<string, unknown> | ((...args: unknown[]) => unknown) | null;
              if (typeof t === 'function') {
                const fn = t as { name?: string; displayName?: string };
                if (fn.displayName && /^[A-Z]/.test(fn.displayName)) return fn.displayName;
                if (fn.name && fn.name.length > 1 && /^[A-Z]/.test(fn.name)) return fn.name;
              } else if (t && typeof t === 'object') {
                const obj = t as Record<string, unknown>;
                if (typeof obj['displayName'] === 'string' && /^[A-Z]/.test(obj['displayName'])) {
                  return obj['displayName'];
                }
                const inner = obj['type'] as Record<string, unknown> | null;
                if (inner && typeof inner['displayName'] === 'string') return inner['displayName'];
                const render = obj['render'] as Record<string, unknown> | null;
                if (render && typeof render['displayName'] === 'string') {
                  return render['displayName'];
                }
              }
            } catch {
              // ignore
            }
            node = (node['return'] as Record<string, unknown> | null) ?? null;
          }
          return null;
        };

        const detectOnElement = (
          startEl: Element
        ): {
          name: string;
          framework: 'react' | 'vue' | 'angular';
          depth: number;
          file?: string;
        } | null => {
          // 1. React
          let cur: Element | null = startEl;
          let depth = 0;
          while (cur && depth < MAX_DEPTH) {
            try {
              const keys = Object.keys(cur);
              for (const prefix of REACT_KEYS) {
                const k = keys.find((key) => key.startsWith(prefix));
                if (k) {
                  const fiber = (cur as unknown as Record<string, unknown>)[k];
                  const name = getReactName(fiber);
                  if (name) {
                    let file: string | undefined;
                    let fNode = fiber as Record<string, unknown> | null;
                    let g = 0;
                    while (fNode && g++ < 30) {
                      const dbg = fNode['_debugSource'] as Record<string, unknown> | null;
                      if (dbg && typeof dbg['fileName'] === 'string') {
                        file = dbg['fileName'].split('/').slice(-2).join('/').slice(0, 120);
                        break;
                      }
                      fNode = (fNode['return'] as Record<string, unknown> | null) ?? null;
                    }
                    return {
                      name: String(name).slice(0, 120),
                      framework: 'react',
                      depth,
                      ...(file ? { file } : {}),
                    };
                  }
                }
              }
            } catch {
              // ignore
            }
            cur = cur.parentElement;
            depth++;
          }

          // 2. Vue 3 & Vue 2
          cur = startEl;
          depth = 0;
          while (cur && depth < MAX_DEPTH) {
            try {
              const rec = cur as unknown as Record<string, unknown>;
              const vue3 = rec['__vueParentComponent'] as Record<string, unknown> | undefined;
              if (vue3) {
                const vt = vue3['type'] as Record<string, unknown> | undefined;
                const appCtx = vue3['appContext'] as Record<string, unknown> | undefined;
                const name =
                  (vt?.['name'] as string | undefined) ??
                  (vt?.['__name'] as string | undefined) ??
                  (vt?.['displayName'] as string | undefined) ??
                  ((
                    (appCtx?.['app'] as Record<string, unknown> | undefined)?.['_component'] as
                      Record<string, unknown> | undefined
                  )?.['name'] as string | undefined);
                if (name && /^[A-Z]/.test(name)) {
                  return { name: String(name).slice(0, 120), framework: 'vue', depth };
                }
              }
              const vue2 = rec['__vue__'] as Record<string, unknown> | undefined;
              if (vue2) {
                const opts = vue2['$options'] as Record<string, unknown> | undefined;
                const vnode = vue2['$vnode'] as Record<string, unknown> | undefined;
                const name =
                  (opts?.['name'] as string | undefined) ??
                  (opts?.['_componentTag'] as string | undefined) ??
                  (typeof vnode?.['tag'] === 'string'
                    ? vnode['tag'].replace(/^vue-component-\d+-/, '')
                    : undefined);
                if (name && /^[A-Z]/.test(name)) {
                  return { name: String(name).slice(0, 120), framework: 'vue', depth };
                }
              }
            } catch {
              // ignore
            }
            cur = cur.parentElement;
            depth++;
          }

          // 3. Angular
          cur = startEl;
          depth = 0;
          while (cur && depth < MAX_DEPTH) {
            try {
              if ((cur as unknown as Record<string, unknown>)['__ngContext__']) {
                const tag = cur.tagName.toLowerCase();
                if (tag.includes('-') || tag.startsWith('app-')) {
                  const name = tag
                    .split('-')
                    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
                    .join('')
                    .slice(0, 120);
                  return { name, framework: 'angular', depth };
                }
              }
            } catch {
              // ignore
            }
            cur = cur.parentElement;
            depth++;
          }

          return null;
        };

        const out: Record<
          string,
          {
            name: string;
            framework: 'react' | 'vue' | 'angular';
            depth: number;
            file?: string;
          } | null
        > = {};
        for (const sel of sels) {
          if (typeof sel !== 'string' || !sel) continue;
          try {
            const cleanSel = sel.split('::')[0]?.trim() || sel;
            const el = document.querySelector(cleanSel);
            out[sel] = el ? detectOnElement(el) : null;
          } catch {
            out[sel] = null;
          }
        }
        return out;
      },
    });
    return (res?.result as Record<string, ResolvedMainWorldComponent | null> | undefined) ?? {};
  } catch {
    return {};
  }
};
