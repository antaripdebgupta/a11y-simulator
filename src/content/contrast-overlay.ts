import axe from 'axe-core';
import type { Result } from 'axe-core';
import { MessageType } from '../shared/messages';
import { waitForAxeIdle } from './axe-runner';
import {
  hexToRgb,
  relativeLuminance,
  contrastRatio,
  type RgbColour,
} from '../popup/utils/colourMath';
import { isSuspiciousLightOnWhite } from '../shared/utils';
export { isSuspiciousLightOnWhite };

export const ROOT_ID = 'a11y-contrast-overlay';

export interface ContrastViolationItem {
  id: string;
  rule: string;
  isAAA: boolean;
  impact: string;
  description: string;
  help: string;
  helpUrl: string;
  element: HTMLElement;
  selector: string;
  actualRatio: string;
  requiredRatio: string;
  foreground: string;
  background: string;
  font: {
    size?: string;
    weight?: string;
    family?: string;
    lineHeight?: string;
  };
  message: string;
  suggestedFix: SuggestedFix | null;
  _retried?: boolean;
  _transitionStartHandler?: () => void;
  _transitionEndHandler?: () => void;
  _animationEndHandler?: () => void;
  _motionCleanup?: () => void;
}

export interface SuggestedFix {
  action: 'lighten' | 'darken';
  suggestedHex: string;
  ratio: number;
  originalFg: string;
  text: string;
}

export interface NeedsReviewItem extends ContrastViolationItem {
  reviewReason?: string;
}

interface OverlayState {
  violations: ContrastViolationItem[];
  needsReviewItems?: NeedsReviewItem[];
  boxes: HTMLElement[];
  activeIndex: number;
  pinnedIndex: number;
  hoverIndex: number;
  showAA: boolean;
  showAAA: boolean;
  enabled: boolean;
  destroyed: boolean;
  raf: number | null;
}

let activeOverlayInstance: ContrastOverlayInstance | null = null;

// COLOR HELPERS & SUGGESTED FIX

export function parseColorToRgb(colorStr: string): RgbColour | null {
  if (!colorStr || typeof colorStr !== 'string') return null;
  const str = colorStr.trim().toLowerCase();

  // Hex color (#fff, #ffffff, #ffffff80)
  if (str.startsWith('#')) {
    return hexToRgb(str);
  }

  // rgb(...) / rgba(...)
  const rgbMatch = str.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/);
  if (
    rgbMatch &&
    rgbMatch[1] !== undefined &&
    rgbMatch[2] !== undefined &&
    rgbMatch[3] !== undefined
  ) {
    return {
      r: Math.max(0, Math.min(255, Math.round(parseFloat(rgbMatch[1])))),
      g: Math.max(0, Math.min(255, Math.round(parseFloat(rgbMatch[2])))),
      b: Math.max(0, Math.min(255, Math.round(parseFloat(rgbMatch[3])))),
    };
  }

  // Named color fallback via offscreen canvas or dummy element
  if (typeof document !== 'undefined') {
    try {
      const dummy = document.createElement('div');
      dummy.style.color = str;
      if (dummy.style.color) {
        document.body?.appendChild(dummy);
        const computed = window.getComputedStyle(dummy).color;
        dummy.remove();
        if (computed && computed !== str) {
          return parseColorToRgb(computed);
        }
      }
    } catch {
      // ignore
    }
  }

  return null;
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  const toHex = (n: number) => clamp(n).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function calculateSuggestedFix(
  fgColorStr: string,
  bgColorStr: string,
  requiredRatio: number
): SuggestedFix | null {
  const fgRgb = parseColorToRgb(fgColorStr);
  const bgRgb = parseColorToRgb(bgColorStr);
  if (!fgRgb || !bgRgb || !requiredRatio || requiredRatio <= 1) return null;

  const bgLum = relativeLuminance(bgRgb);
  const currentRatio = contrastRatio(relativeLuminance(fgRgb), bgLum);

  if (currentRatio >= requiredRatio) {
    return {
      action: 'lighten',
      suggestedHex: rgbToHex(fgRgb.r, fgRgb.g, fgRgb.b),
      ratio: Math.round(currentRatio * 100) / 100,
      originalFg: fgColorStr,
      text: `Contrast already meets requirement (${currentRatio.toFixed(2)}:1)`,
    };
  }

  // Check max achievable ratio by lightening (towards 255,255,255) vs darkening (towards 0,0,0)
  const maxLightenRatio = contrastRatio(1.0, bgLum);
  const maxDarkenRatio = contrastRatio(0.0, bgLum);

  const canLighten = maxLightenRatio >= requiredRatio;
  const canDarken = maxDarkenRatio >= requiredRatio;

  if (!canLighten && !canDarken) {
    return null;
  }

  // Binary search helper
  const findT = (
    getTargetColor: (t: number) => RgbColour
  ): { t: number; color: RgbColour; ratio: number } | null => {
    let low = 0;
    let high = 1;
    let bestT = 1;
    let bestColor = getTargetColor(1);
    let bestRatio = contrastRatio(relativeLuminance(bestColor), bgLum);

    if (bestRatio < requiredRatio) return null;

    for (let i = 0; i < 24; i++) {
      const mid = (low + high) / 2;
      const candidate = getTargetColor(mid);
      const ratio = contrastRatio(relativeLuminance(candidate), bgLum);

      if (ratio >= requiredRatio) {
        bestT = mid;
        bestColor = candidate;
        bestRatio = ratio;
        high = mid; // Try smaller adjustment
      } else {
        low = mid;
      }
    }

    return { t: bestT, color: bestColor, ratio: Math.round(bestRatio * 100) / 100 };
  };

  const lightenCandidate = canLighten
    ? findT((t) => ({
        r: fgRgb.r + (255 - fgRgb.r) * t,
        g: fgRgb.g + (255 - fgRgb.g) * t,
        b: fgRgb.b + (255 - fgRgb.b) * t,
      }))
    : null;

  const darkenCandidate = canDarken
    ? findT((t) => ({
        r: fgRgb.r * (1 - t),
        g: fgRgb.g * (1 - t),
        b: fgRgb.b * (1 - t),
      }))
    : null;

  let chosenAction: 'lighten' | 'darken';
  let chosenResult: { t: number; color: RgbColour; ratio: number };

  if (lightenCandidate && darkenCandidate) {
    if (lightenCandidate.t <= darkenCandidate.t) {
      chosenAction = 'lighten';
      chosenResult = lightenCandidate;
    } else {
      chosenAction = 'darken';
      chosenResult = darkenCandidate;
    }
  } else if (lightenCandidate) {
    chosenAction = 'lighten';
    chosenResult = lightenCandidate;
  } else if (darkenCandidate) {
    chosenAction = 'darken';
    chosenResult = darkenCandidate;
  } else {
    return null;
  }

  const suggestedHex = rgbToHex(chosenResult.color.r, chosenResult.color.g, chosenResult.color.b);

  const suggestedRgb = chosenResult.color;
  const fgLum = relativeLuminance(fgRgb);
  const sugLum = relativeLuminance(suggestedRgb);
  const fgSugContrast = contrastRatio(fgLum, sugLum);

  let finalHex = suggestedHex;
  let finalRatio = chosenResult.ratio;

  if (fgSugContrast < 1.5) {
    const nudgeT = Math.min(1, chosenResult.t + 0.15);
    let nudged: RgbColour;
    if (chosenAction === 'lighten') {
      nudged = {
        r: fgRgb.r + (255 - fgRgb.r) * nudgeT,
        g: fgRgb.g + (255 - fgRgb.g) * nudgeT,
        b: fgRgb.b + (255 - fgRgb.b) * nudgeT,
      };
    } else {
      nudged = {
        r: fgRgb.r * (1 - nudgeT),
        g: fgRgb.g * (1 - nudgeT),
        b: fgRgb.b * (1 - nudgeT),
      };
    }
    const nudgedRatio = contrastRatio(relativeLuminance(nudged), bgLum);
    if (nudgedRatio >= requiredRatio) {
      finalHex = rgbToHex(nudged.r, nudged.g, nudged.b);
      finalRatio = Math.round(nudgedRatio * 100) / 100;
    }
  }

  return {
    action: chosenAction,
    suggestedHex: finalHex,
    ratio: finalRatio,
    originalFg: fgColorStr,
    text: `Suggested: ${chosenAction} foreground to ${finalHex}  (ratio would be ${finalRatio.toFixed(2)}:1)`,
  };
}

// TODO: consolidate getEffectiveBackground into src/shared/utils.ts
export function getEffectiveBackground(el: Element): string {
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
  } catch {
    // ignore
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
}

// DOM Helpers
function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function getSelector(element: HTMLElement | null): string {
  if (!element || element.nodeType !== 1) return '';
  if (element.id) return `#${CSS.escape(element.id)}`;

  const parts: string[] = [];
  let current: HTMLElement | null = element;

  while (current && current.nodeType === 1 && current !== document.body && parts.length < 6) {
    let selector = current.tagName.toLowerCase();
    if (current.id) {
      selector += `#${CSS.escape(current.id)}`;
      parts.unshift(selector);
      break;
    }
    if (current.classList && current.classList.length) {
      const classes = Array.from(current.classList)
        .slice(0, 2)
        .map((c) => CSS.escape(c))
        .join('.');
      if (classes) selector += `.${classes}`;
    }
    const parent = current.parentElement;
    if (parent) {
      const siblings = Array.from(parent.children).filter(
        (child) => child.tagName === current?.tagName
      );
      if (siblings.length > 1) {
        const pos = siblings.indexOf(current) + 1;
        if (pos > 0) selector += `:nth-of-type(${pos})`;
      }
    }
    parts.unshift(selector);
    current = current.parentElement;
  }

  return parts.join(' > ');
}

function getContrastData(node: any): any {
  const checks = [...(node.any || []), ...(node.all || []), ...(node.none || [])];
  const contrastCheck = checks.find((c) => {
    const id = String(c.id || '').toLowerCase();
    return id === 'contrast' || id === 'color-contrast' || id.includes('contrast');
  });

  if (!contrastCheck) return {};
  const data = contrastCheck.data;
  if (!data) return { message: contrastCheck.message || '' };
  if (typeof data === 'string') return { message: data };
  return { ...data, message: contrastCheck.message || '' };
}

function isElementHiddenByAncestor(el: Element): boolean {
  let current: Element | null = el;
  while (current && current !== document.body) {
    try {
      const style = window.getComputedStyle(current);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        parseFloat(style.opacity) === 0
      ) {
        return true;
      }
    } catch {
      return true;
    }
    current = current.parentElement;
  }
  return false;
}

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export function getVisibleRect(el: Element): Rect | null {
  let rect: Rect = (() => {
    const r = el.getBoundingClientRect();
    return {
      left: r.left,
      top: r.top,
      right: r.right,
      bottom: r.bottom,
      width: r.width,
      height: r.height,
    };
  })();

  let current = el.parentElement;
  while (current && current !== document.body) {
    const style = window.getComputedStyle(current);
    const clips =
      ['auto', 'scroll', 'hidden', 'clip'].includes(style.overflow) ||
      ['auto', 'scroll', 'hidden', 'clip'].includes(style.overflowX) ||
      ['auto', 'scroll', 'hidden', 'clip'].includes(style.overflowY);

    if (clips) {
      const cr = current.getBoundingClientRect();

      // Intersect
      const left = Math.max(rect.left, cr.left);
      const top = Math.max(rect.top, cr.top);
      const right = Math.min(rect.right, cr.right);
      const bottom = Math.min(rect.bottom, cr.bottom);

      if (right <= left || bottom <= top) {
        return null; // fully outside — hidden
      }

      rect = { left, top, right, bottom, width: right - left, height: bottom - top };
    }
    current = current.parentElement;
  }

  return rect;
}

// CLASS: CONTRAST OVERLAY INSTANCE
export class ContrastOverlayInstance {
  private root: HTMLElement | null = null;
  private card: HTMLElement | null = null;
  private toolbar: HTMLElement | null = null;
  private mutationObserver: MutationObserver | null = null;
  private resizeObserver: any = null;
  private syncLoopId: number | null = null;
  private lateTimeouts: ReturnType<typeof setTimeout>[] = [];
  private scrollableAncestors = new Map<Element, () => void>();
  private intersectionObserver: any = null;
  private scannedElements = new WeakSet<Element>();
  private partialRescanTimer: ReturnType<typeof setTimeout> | null = null;
  private isRescanning = false;
  private containerHighlights = new Map<Element, HTMLElement>();
  private containerViolationIndices = new Map<Element, number[]>();
  private lastBoxState = new Map<
    HTMLElement,
    { left: number; top: number; width: number; height: number; off: boolean; active: boolean }
  >();

  public state: OverlayState = {
    violations: [],
    needsReviewItems: [],
    boxes: [],
    activeIndex: -1,
    pinnedIndex: -1,
    hoverIndex: -1,
    showAA: true,
    showAAA: true,
    enabled: true,
    destroyed: false,
    raf: null,
  };

  private boundOnPointerMove = (e: MouseEvent) => this.onPointerMove(e);
  private boundOnClick = (e: MouseEvent) => this.onClick(e);
  private boundOnKeyDown = (e: KeyboardEvent) => this.onKeyDown(e);
  private boundScheduleUpdate = () => this.scheduleUpdate();

  public scheduleUpdate(): void {
    if (this.state.destroyed) return;
    this.isDirty = true;
    if (this.state.raf !== null) return;
    this.state.raf = window.requestAnimationFrame(() => {
      this.state.raf = null;
      if (!this.state.destroyed) this.updateBoxes();
    });
  }

  private lastCheckTime = 0;
  private isDirty = true;

  public markDirty(): void {
    this.isDirty = true;
  }

  private startSyncLoop(): void {
    if (this.syncLoopId !== null) return;
    const tick = () => {
      if (this.state.destroyed) return;
      const now = window.performance.now();
      if (
        this.state.enabled &&
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible'
      ) {
        if (this.isDirty || now - this.lastCheckTime >= 250) {
          this.lastCheckTime = now;
          this.isDirty = false;
          this.updateBoxes();
        }
      }
      if (!this.state.destroyed) {
        this.syncLoopId = window.requestAnimationFrame(tick);
      }
    };
    this.syncLoopId = window.requestAnimationFrame(tick);
  }

  // Replace the attachMotionTracking method with this improved version:

  private attachMotionTracking(el: Element, getIndices?: () => number[]): () => void {
    let pollInterval: number | null = null;
    let isPolling = false;
    let animationFrameId: number | null = null;

    const startPolling = () => {
      if (isPolling || this.state.destroyed) return;
      isPolling = true;

      if (pollInterval) {
        window.cancelAnimationFrame(pollInterval);
        pollInterval = null;
      }

      const poll = () => {
        if (!isPolling || this.state.destroyed) {
          return;
        }

        this.updateBoxes();
        pollInterval = window.requestAnimationFrame(poll);
      };

      pollInterval = window.requestAnimationFrame(poll);
    };

    const stopPolling = () => {
      isPolling = false;
      if (pollInterval) {
        window.cancelAnimationFrame(pollInterval);
        pollInterval = null;
      }
      if (animationFrameId) {
        window.cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
      }
      animationFrameId = window.requestAnimationFrame(() => {
        this.updateBoxes();
        animationFrameId = null;
      });
    };

    const onMotionStart = (e: Event) => {
      const target = e.target as Element;
      if (!el.contains(target)) return;

      if (e.type.startsWith('transition')) {
        const property = (e as Event & { propertyName?: string }).propertyName;
        if (
          property &&
          ![
            'transform',
            'translate',
            'translate3d',
            'translateX',
            'translateY',
            'left',
            'top',
            'margin',
            'padding',
            'all',
          ].some((p) => property.includes(p))
        ) {
          return;
        }
      }

      if (getIndices) {
        const indices = getIndices();
        indices.forEach((i) => {
          const box = this.state.boxes[i];
          if (box) {
            box.classList.add('a11y-transitioning');
          }
        });
      }

      startPolling();
    };

    const onMotionEnd = (e: Event) => {
      const target = e.target as Element;
      if (!el.contains(target)) return;

      if (getIndices) {
        const indices = getIndices();
        indices.forEach((i) => {
          const box = this.state.boxes[i];
          if (box) {
            box.classList.remove('a11y-transitioning');
          }
        });
      }

      stopPolling();
    };

    const onScroll = () => {
      if (!isPolling) {
        this.scheduleUpdate();
      }
    };

    el.addEventListener('scroll', onScroll, { passive: true, capture: true });
    el.addEventListener('transitionstart', onMotionStart, { passive: true, capture: true });
    el.addEventListener('transitionrun', onMotionStart, { passive: true, capture: true });
    el.addEventListener('animationstart', onMotionStart, { passive: true, capture: true });
    el.addEventListener('animationiteration', onMotionStart, { passive: true, capture: true });
    el.addEventListener('transitionend', onMotionEnd, { passive: true, capture: true });
    el.addEventListener('animationend', onMotionEnd, { passive: true, capture: true });
    el.addEventListener('transitioncancel', onMotionEnd, { passive: true, capture: true });
    el.addEventListener('animationcancel', onMotionEnd, { passive: true, capture: true });

    const cleanup = () => {
      isPolling = false;
      if (pollInterval) {
        window.cancelAnimationFrame(pollInterval);
        pollInterval = null;
      }
      if (animationFrameId) {
        window.cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
      }
      el.removeEventListener('scroll', onScroll, { capture: true });
      el.removeEventListener('transitionstart', onMotionStart, { capture: true });
      el.removeEventListener('transitionrun', onMotionStart, { capture: true });
      el.removeEventListener('animationstart', onMotionStart, { capture: true });
      el.removeEventListener('animationiteration', onMotionStart, { capture: true });
      el.removeEventListener('transitionend', onMotionEnd, { capture: true });
      el.removeEventListener('animationend', onMotionEnd, { capture: true });
      el.removeEventListener('transitioncancel', onMotionEnd, { capture: true });
      el.removeEventListener('animationcancel', onMotionEnd, { capture: true });
    };

    return cleanup;
  }

  private attachAncestorScrollListeners(): void {
    this.state.violations.forEach((item) => {
      if (!item.element) return;

      let current = item.element.parentElement;
      while (current && current !== document.body) {
        if (!this.scrollableAncestors.has(current)) {
          const style = window.getComputedStyle(current);
          const overflowValues = [style.overflow, style.overflowX, style.overflowY];
          const isScrollable = overflowValues.some((v) => ['auto', 'scroll', 'hidden'].includes(v));

          // Extra guard: skip tiny elements that happen to clip — only track
          // containers large enough to be a real carousel/panel wrapper
          const rect = current.getBoundingClientRect();
          const isSizedContainer = rect.width > 100 && rect.height > 60;

          if (isScrollable && isSizedContainer) {
            const elToClean = current;
            const cleanup = this.attachMotionTracking(
              elToClean,
              () => this.containerViolationIndices.get(elToClean) ?? []
            );
            this.scrollableAncestors.set(elToClean, cleanup);
          }
        }
        current = current.parentElement;
      }
    });

    // After the existing ancestor-walking loop, build the container→indices map
    this.state.violations.forEach((item, index) => {
      if (!item.element) return;
      let current = item.element.parentElement;
      while (current && current !== document.body) {
        if (this.scrollableAncestors.has(current)) {
          const existing = this.containerViolationIndices.get(current) ?? [];
          existing.push(index);
          this.containerViolationIndices.set(current, existing);
          break;
        }
        current = current.parentElement;
      }
    });
  }

  private setupIntersectionObserver(): void {
    if (typeof window.IntersectionObserver === 'undefined') return;

    this.intersectionObserver = new window.IntersectionObserver(
      (entries) => {
        const hasNewlyVisible = entries.some(
          (e) => e.isIntersecting && !this.scannedElements.has(e.target)
        );
        if (hasNewlyVisible) {
          if (this.partialRescanTimer) clearTimeout(this.partialRescanTimer);
          this.partialRescanTimer = setTimeout(() => {
            this.runPartialRescan();
          }, 600);
        }
      },
      {
        threshold: 0.1,
        rootMargin: '0px',
      }
    );

    this.scrollableAncestors.forEach((_, container) => {
      this.intersectionObserver!.observe(container);
    });
  }

  private updateContainerHighlights(): void {
    const containersWithViolations = new Map<
      Element,
      {
        aa: number;
        aaa: number;
      }
    >();

    this.state.violations.forEach((item) => {
      if (!item.element) return;
      let current = item.element.parentElement;
      while (current && current !== document.body) {
        if (this.scrollableAncestors.has(current)) {
          const existing = containersWithViolations.get(current) ?? { aa: 0, aaa: 0 };
          if (item.rule === 'color-contrast-enhanced' || item.isAAA) {
            existing.aaa++;
          } else {
            existing.aa++;
          }
          containersWithViolations.set(current, existing);
          break;
        }
        current = current.parentElement;
      }
    });

    containersWithViolations.forEach((counts, container) => {
      let highlight = this.containerHighlights.get(container);

      if (!highlight) {
        highlight = document.createElement('div');
        highlight.className = 'a11y-container-highlight';

        const badge = document.createElement('div');
        badge.className = 'a11y-container-badge';
        highlight.appendChild(badge);

        this.root?.appendChild(highlight);
        this.containerHighlights.set(container, highlight);
      }

      const badge = highlight.querySelector('.a11y-container-badge')!;
      const parts = [];
      if (counts.aa > 0) parts.push(`AA: ${counts.aa}`);
      if (counts.aaa > 0) parts.push(`AAA: ${counts.aaa}`);
      badge.textContent = `⚡ ${parts.join(' · ')} inside`;

      const rawRect = container.getBoundingClientRect();
      let rectToUse = {
        left: rawRect.left,
        top: rawRect.top,
        right: rawRect.right,
        bottom: rawRect.bottom,
        width: rawRect.width,
        height: rawRect.height,
      };

      let current = container.parentElement;
      while (current && current !== document.body) {
        const style = window.getComputedStyle(current);
        const clips =
          ['auto', 'scroll', 'hidden', 'clip'].includes(style.overflow) ||
          ['auto', 'scroll', 'hidden', 'clip'].includes(style.overflowX) ||
          ['auto', 'scroll', 'hidden', 'clip'].includes(style.overflowY);

        if (clips) {
          const cr = current.getBoundingClientRect();
          const left = Math.max(rectToUse.left, cr.left);
          const top = Math.max(rectToUse.top, cr.top);
          const right = Math.min(rectToUse.right, cr.right);
          const bottom = Math.min(rectToUse.bottom, cr.bottom);

          if (right <= left || bottom <= top) {
            highlight.classList.add('a11y-off');
            return;
          }

          rectToUse = { left, top, right, bottom, width: right - left, height: bottom - top };
        }
        current = current.parentElement;
      }

      const visible =
        rectToUse.width > 0 &&
        rectToUse.height > 0 &&
        rectToUse.bottom >= 0 &&
        rectToUse.top <= window.innerHeight &&
        rectToUse.right >= 0 &&
        rectToUse.left <= window.innerWidth;

      if (!visible || !this.state.enabled) {
        highlight.classList.add('a11y-off');
        return;
      }

      highlight.classList.remove('a11y-off');
      highlight.style.left = `${Math.round(rectToUse.left)}px`;
      highlight.style.top = `${Math.round(rectToUse.top)}px`;
      highlight.style.width = `${Math.round(rectToUse.width)}px`;
      highlight.style.height = `${Math.round(rectToUse.height)}px`;
    });

    this.containerHighlights.forEach((highlight, container) => {
      if (!containersWithViolations.has(container)) {
        highlight.remove();
        this.containerHighlights.delete(container);
      }
    });
  }

  private updateToolbarCounts(): void {
    if (!this.toolbar) return;
    const aaCount = this.state.violations.filter(
      (v) => v.rule === 'color-contrast' || !v.isAAA
    ).length;
    const aaaCount = this.state.violations.filter(
      (v) => v.rule === 'color-contrast-enhanced' || v.isAAA
    ).length;

    const aaEl = this.toolbar.querySelector('[data-count="aa"]');
    const aaaEl = this.toolbar.querySelector('[data-count="aaa"]');
    const totEl = this.toolbar.querySelector('[data-count="total"]');

    if (aaEl) aaEl.textContent = String(aaCount);
    if (aaaEl) aaaEl.textContent = String(aaaCount);
    if (totEl) totEl.textContent = String(this.state.violations.length);
  }

  private async runPartialRescan(): Promise<void> {
    if (this.isRescanning || this.state.destroyed) return;
    this.isRescanning = true;

    try {
      const containersToScan: Element[] = [];
      this.scrollableAncestors.forEach((_, container) => {
        const style = window.getComputedStyle(container);
        const isVisible =
          style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          parseFloat(style.opacity) > 0;
        if (isVisible) containersToScan.push(container);
      });

      if (containersToScan.length === 0) return;

      const axeInstance = (typeof window !== 'undefined' && (window as any).axe) || axe;
      if (!axeInstance?.run) return;

      const idle = await waitForAxeIdle(10_000);
      if (!idle) {
        console.warn('[Contrast Overlay] Partial rescan skipped — axe is still running');
        return;
      }

      for (const container of containersToScan) {
        let results: { violations: any[] } = { violations: [] };
        try {
          results = await axeInstance.run(container as HTMLElement, {
            runOnly: {
              type: 'rule',
              values: ['color-contrast', 'color-contrast-enhanced'],
            },
          });
        } catch {
          continue;
        }

        for (const violation of results.violations || []) {
          for (const node of violation.nodes || []) {
            const selector = Array.isArray(node.target) ? node.target[0] : null;
            if (!selector || typeof selector !== 'string') continue;

            let element: HTMLElement | null = null;
            try {
              element = document.querySelector(selector) as HTMLElement;
            } catch {
              continue;
            }
            if (!element) continue;
            if (this.scannedElements.has(element)) continue;

            this.scannedElements.add(element);

            const data = getContrastData(node);
            const isAAA = violation.id === 'color-contrast-enhanced';
            const actualRatio = String(
              data.contrastRatio ?? data.ratio ?? data.actualContrastRatio ?? 'N/A'
            );
            const requiredRatio = String(
              data.expectedContrastRatio ??
                data.requiredContrastRatio ??
                data.expected ??
                (isAAA ? '7:1' : '4.5:1')
            );

            const computedStyle = window.getComputedStyle(element);
            const foreground = data.fgColor || data.foreground || computedStyle.color || '#000000';
            const background = data.bgColor || data.background || getEffectiveBackground(element);

            const reqRatioNum = parseFloat(requiredRatio) || (isAAA ? 7.0 : 4.5);
            const suggestedFix = calculateSuggestedFix(foreground, background, reqRatioNum);

            const contrastRatio =
              typeof data.contrastRatio === 'number' ? data.contrastRatio : parseFloat(actualRatio);

            const newItem: ContrastViolationItem = {
              id: `${violation.id}_${this.state.violations.length}`,
              rule: violation.id,
              isAAA,
              impact: violation.impact || 'serious',
              description: violation.description || '',
              help: violation.help || 'Color contrast issue',
              helpUrl: violation.helpUrl || '',
              element,
              selector: selector || getSelector(element),
              actualRatio,
              requiredRatio,
              foreground,
              background,
              font: {
                size: computedStyle.fontSize,
                weight: computedStyle.fontWeight,
                family: computedStyle.fontFamily,
                lineHeight: computedStyle.lineHeight,
              },
              message:
                data.message ||
                node.any?.[0]?.message ||
                violation.description ||
                'Color contrast does not meet required threshold.',
              suggestedFix,
            };

            // Guard: move traversal-failure false positives to needs-review
            if (
              typeof contrastRatio === 'number' &&
              !isNaN(contrastRatio) &&
              isSuspiciousLightOnWhite(foreground, background, contrastRatio)
            ) {
              // Do not add an overlay box — route to needs-review instead
              this.state.needsReviewItems = this.state.needsReviewItems ?? [];
              this.state.needsReviewItems.push({
                ...newItem,
                reviewReason:
                  'Background could not be determined — element may be on a dark theme. ' +
                  'Verify contrast manually.',
              });
              continue; // skip this.state.violations.push
            }

            this.state.violations.push(newItem);

            // Build overlay box immediately — don't wait for next updateBoxes()
            const index = this.state.violations.length - 1;
            const box = document.createElement('div');
            box.className = `a11y-contrast-box a11y-box ${
              newItem.isAAA ? 'a11y-contrast-box--aaa' : 'a11y-contrast-box--aa'
            }`;
            box.dataset.index = String(index);
            if (isAAA) box.style.borderColor = '#d97706';

            const badge = document.createElement('div');
            badge.className = `a11y-contrast-badge a11y-badge ${
              newItem.isAAA ? 'a11y-contrast-badge--aaa' : 'a11y-contrast-badge--aa'
            }`;
            if (isAAA) badge.style.background = '#d97706';
            badge.textContent = `#${index + 1} ${newItem.isAAA ? 'AAA' : 'AA'} · ${newItem.actualRatio}`;
            box.appendChild(badge);

            // Position it immediately so it appears without waiting
            const rect = element.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
              box.style.left = `${Math.round(rect.left)}px`;
              box.style.top = `${Math.round(rect.top)}px`;
              box.style.width = `${Math.round(rect.width)}px`;
              box.style.height = `${Math.round(rect.height)}px`;
            } else {
              box.classList.add('a11y-contrast-off');
              box.classList.add('a11y-off');
            }

            this.root?.appendChild(box);
            box.classList.add('no-transition');
            this.state.boxes.push(box);

            // Attach motion listeners
            newItem._motionCleanup = this.attachMotionTracking(element, () => [index]);

            // Also watch the new element for resize
            if (this.resizeObserver) {
              try {
                this.resizeObserver.observe(element);
              } catch {
                /* ignore */
              }
            }
          }
        }
      }

      this.state.violations.forEach((item, index) => {
        if (!item.element) return;
        // Only process newly added violations (ones not already in the map)
        let alreadyMapped = false;
        this.containerViolationIndices.forEach((indices) => {
          if (indices.includes(index)) alreadyMapped = true;
        });
        if (alreadyMapped) return;

        let current = item.element.parentElement;
        while (current && current !== document.body) {
          if (this.scrollableAncestors.has(current)) {
            const existing = this.containerViolationIndices.get(current) ?? [];
            if (!existing.includes(index)) existing.push(index);
            this.containerViolationIndices.set(current, existing);
            break;
          }
          current = current.parentElement;
        }
      });

      this.updateToolbarCounts();
      this.updateContainerHighlights();

      // Final reposition pass for all boxes
      this.scheduleUpdate();
    } finally {
      this.isRescanning = false;
    }
  }

  public async init(): Promise<void> {
    // 1. Pull violations from storage or axe
    const violations = await this.loadViolations();
    this.state.violations = violations;

    // Mark all initially scanned elements so we don't re-scan them
    this.state.violations.forEach((item) => {
      if (item.element) this.scannedElements.add(item.element);
    });

    // 2. Create overlay root
    this.createRoot();

    // 3. Create toolbar
    this.createToolbar();

    // 4. Create overlay boxes
    this.createBoxes();

    // 5. Create detail card
    this.createCard();

    // 6. Setup event listeners
    this.setupListeners();

    // 7. Initial positioning (Fix 2a: double-rAF ensures root is in DOM & layout paint completed)
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (!this.state.destroyed) {
          this.updateBoxes();
        }
      });
    });

    // 8. Start persistent rAF sync loop for frame-by-frame alignment
    this.startSyncLoop();
  }

  private async loadViolations(): Promise<ContrastViolationItem[]> {
    let contrastResults: Result[] = [];

    try {
      const axeInstance = (typeof window !== 'undefined' && (window as any).axe) || axe;
      if (axeInstance?.run) {
        // Wait for any in-progress axe scan to finish before starting ours
        const idle = await waitForAxeIdle(15_000);
        if (!idle) {
          console.warn(
            '[Contrast Overlay] Timed out waiting for axe to become idle, skipping scan'
          );
        } else {
          const axeResults = await axeInstance.run(document, {
            runOnly: {
              type: 'rule',
              values: ['color-contrast', 'color-contrast-enhanced'],
            },
            resultTypes: ['violations'],
          });
          contrastResults = axeResults.violations || [];
        }
      }
    } catch (err) {
      console.warn('[Contrast Overlay] axe run failed:', err);
    }

    // If axe run returned nothing, try storage as fallback
    if (contrastResults.length === 0) {
      try {
        if (typeof chrome !== 'undefined' && chrome.storage?.local) {
          const stored = await chrome.storage.local.get(null);
          for (const [key, value] of Object.entries(stored)) {
            if (
              (key.startsWith('violations_') || key === 'a11y_violations') &&
              Array.isArray(value) &&
              value.length > 0
            ) {
              const filtered = (value as Result[]).filter(
                (v) => v.id === 'color-contrast' || v.id === 'color-contrast-enhanced'
              );
              if (filtered.length > 0) {
                contrastResults = filtered;
                break;
              }
            }
          }
        }
      } catch {
        // ignore
      }
    }

    if (contrastResults.length === 0) {
      console.warn('[Contrast Overlay] No contrast violations found by axe or storage.');
      return [];
    }

    // Parse into unified items
    const items: ContrastViolationItem[] = [];

    for (const violation of contrastResults) {
      const isAAA = violation.id === 'color-contrast-enhanced';

      for (const node of violation.nodes || []) {
        let element: HTMLElement | null = null;
        let selector = '';

        if (Array.isArray(node.target) && node.target.length > 0) {
          selector = String(node.target[0]);
        } else if (typeof node.target === 'string') {
          selector = node.target;
        }

        if (selector) {
          try {
            element = document.querySelector(selector) as HTMLElement;
          } catch {
            // invalid selector
          }
        }

        if (!element) continue;

        const data = getContrastData(node);
        const actualRatio = String(
          data.contrastRatio ?? data.ratio ?? data.actualContrastRatio ?? 'N/A'
        );
        const requiredRatio = String(
          data.expectedContrastRatio ??
            data.requiredContrastRatio ??
            data.expected ??
            (isAAA ? '7:1' : '4.5:1')
        );

        const computedStyle = window.getComputedStyle(element);
        const foreground = data.fgColor || data.foreground || computedStyle.color || '#000000';
        const background = data.bgColor || data.background || getEffectiveBackground(element);

        const reqRatioNum = parseFloat(requiredRatio) || (isAAA ? 7.0 : 4.5);
        const suggestedFix = calculateSuggestedFix(foreground, background, reqRatioNum);

        const contrastRatio =
          typeof data.contrastRatio === 'number' ? data.contrastRatio : parseFloat(actualRatio);

        const item: ContrastViolationItem = {
          id: `${violation.id}_${items.length}`,
          rule: violation.id,
          isAAA,
          impact: violation.impact || 'serious',
          description: violation.description || '',
          help: violation.help || 'Color contrast issue',
          helpUrl: violation.helpUrl || '',
          element,
          selector: selector || getSelector(element),
          actualRatio,
          requiredRatio,
          foreground,
          background,
          font: {
            size: computedStyle.fontSize,
            weight: computedStyle.fontWeight,
            family: computedStyle.fontFamily,
            lineHeight: computedStyle.lineHeight,
          },
          message:
            data.message ||
            node.any?.[0]?.message ||
            violation.description ||
            'Color contrast does not meet required threshold.',
          suggestedFix,
        };

        // Guard: move traversal-failure false positives to needs-review
        if (
          typeof contrastRatio === 'number' &&
          !isNaN(contrastRatio) &&
          isSuspiciousLightOnWhite(foreground, background, contrastRatio)
        ) {
          // Do not add an overlay box — route to needs-review instead
          this.state.needsReviewItems = this.state.needsReviewItems ?? [];
          this.state.needsReviewItems.push({
            ...item,
            reviewReason:
              'Background could not be determined — element may be on a dark theme. ' +
              'Verify contrast manually.',
          });
          continue; // skip items.push
        }

        items.push(item);
      }
    }

    // Deduplicate violations that share the same suggested fix hex
    const seenSuggestions = new Set<string>();
    const deduped = items.filter((item) => {
      if (!item.suggestedFix?.suggestedHex) return true;
      const key = `${item.selector}::${item.suggestedFix.suggestedHex}`;
      if (seenSuggestions.has(key)) return false;
      seenSuggestions.add(key);
      return true;
    });

    if (deduped.length === 0) {
      console.warn(
        '[Contrast Overlay] axe found violations but none resolved to DOM elements.',
        'Raw results:',
        contrastResults
      );
    }
    return deduped;
  }

  private createRoot(): void {
    const existing = document.getElementById(ROOT_ID);
    if (existing) existing.remove();

    this.root = document.createElement('div');
    this.root.id = ROOT_ID;
    document.documentElement.appendChild(this.root);
  }

  private createToolbar(): void {
    if (!this.root) return;

    const aaCount = this.state.violations.filter((v) => !v.isAAA).length;
    const aaaCount = this.state.violations.filter((v) => v.isAAA).length;

    this.toolbar = document.createElement('div');
    this.toolbar.className = 'a11y-contrast-toolbar';

    this.toolbar.innerHTML = `
      <div class="a11y-contrast-toolbar-stats">
        <span>Contrast</span>
        <button class="a11y-contrast-filter-btn a11y-contrast-filter-btn--aa active" data-action="toggle-aa" title="Toggle AA violations">
          AA: <span class="a11y-contrast-toolbar-stat-aa" data-count="aa">${aaCount}</span>
        </button>
        <button class="a11y-contrast-filter-btn a11y-contrast-filter-btn--aaa active" data-action="toggle-aaa" title="Toggle AAA violations">
          AAA: <span class="a11y-contrast-toolbar-stat-aaa" data-count="aaa">${aaaCount}</span>
        </button>
      </div>

      <div class="a11y-contrast-toolbar-divider"></div>

      <button class="a11y-contrast-nav-btn" data-action="prev" title="Previous issue (Alt + ↑)">↑</button>
      <button class="a11y-contrast-nav-btn" data-action="next" title="Next issue (Alt + ↓)">↓</button>
      <span class="a11y-contrast-counter" data-role="counter" data-count="total">0 / ${this.state.violations.length}</span>

      <div class="a11y-contrast-toolbar-divider"></div>

      <button class="a11y-contrast-close-btn" data-action="close" title="Close overlay (Escape)">×</button>
    `;

    this.toolbar.addEventListener('click', (e) => {
      const button = (e.target as HTMLElement).closest('button');
      if (!button) return;

      const action = button.dataset.action;
      if (action === 'toggle-aa') {
        this.toggleAA();
      } else if (action === 'toggle-aaa') {
        this.toggleAAA();
      } else if (action === 'prev') {
        this.navigate(-1);
      } else if (action === 'next') {
        this.navigate(1);
      } else if (action === 'close') {
        this.destroy();
      }
    });

    this.root.appendChild(this.toolbar);
  }

  private createBoxes(): void {
    if (!this.root) return;
    this.state.boxes = [];

    this.state.violations.forEach((item, index) => {
      const box = document.createElement('div');
      box.className = `a11y-contrast-box no-transition ${
        item.isAAA ? 'a11y-contrast-box--aaa' : 'a11y-contrast-box--aa'
      }`;
      box.dataset.index = String(index);

      const badge = document.createElement('div');
      badge.className = `a11y-contrast-badge ${
        item.isAAA ? 'a11y-contrast-badge--aaa' : 'a11y-contrast-badge--aa'
      }`;
      badge.textContent = `#${index + 1} ${item.isAAA ? 'AAA' : 'AA'} · ${item.actualRatio}`;

      box.appendChild(badge);
      this.root!.appendChild(box);
      this.state.boxes.push(box);
    });
  }

  private createCard(): void {
    if (!this.root) return;

    this.card = document.createElement('div');
    this.card.className = 'a11y-contrast-card';
    this.root.appendChild(this.card);
  }

  private isVisibleViolation(index: number): boolean {
    const item = this.state.violations[index];
    if (!item) return false;
    if (item.isAAA && !this.state.showAAA) return false;
    if (!item.isAAA && !this.state.showAA) return false;
    return true;
  }

  private getVisibleIndices(): number[] {
    return this.state.violations.map((_, i) => i).filter((i) => this.isVisibleViolation(i));
  }

  public renderCard(index: number): void {
    if (!this.card) return;
    const item = this.state.violations[index];

    if (!item || !this.isVisibleViolation(index)) {
      this.card.classList.remove('visible');
      return;
    }

    const headerClass = item.isAAA
      ? 'a11y-contrast-card-header--aaa'
      : 'a11y-contrast-card-header--aa';

    const ratioBoxClass = item.isAAA
      ? 'a11y-contrast-ratio a11y-contrast-ratio--aaa'
      : 'a11y-contrast-ratio';

    const ratioValClass = item.isAAA
      ? 'a11y-contrast-ratio-value a11y-contrast-ratio-value--aaa'
      : 'a11y-contrast-ratio-value';

    const visibleIndices = this.getVisibleIndices();
    const visiblePos = visibleIndices.indexOf(index) + 1;

    // Improvement 4: CSS Fix Snippet
    const suggestedHex = item.suggestedFix?.suggestedHex || item.foreground;
    const cssSnippet = `/* ${item.selector} */\ncolor: ${suggestedHex}; /* was: ${item.foreground} — ratio was ${item.actualRatio}:1, needed ${item.requiredRatio} */`;

    this.card.innerHTML = `
      <div class="a11y-contrast-card-header ${headerClass}">
        <div class="a11y-contrast-title">
          <span class="a11y-contrast-title-icon">↯</span>
          <span>#${index + 1} ${escapeHtml(item.rule)}</span>
        </div>
        <div class="a11y-contrast-card-header-actions">
          <span class="a11y-contrast-severity">${escapeHtml(item.impact)}</span>
          <button class="a11y-contrast-card-close-btn" data-action="close-card" title="Close card" aria-label="Close card">✕</button>
        </div>
      </div>

      <div class="a11y-contrast-card-body">
        <div class="a11y-contrast-help">${escapeHtml(item.help)}</div>
        <div class="a11y-contrast-description">${escapeHtml(item.description)}</div>

        <!-- CONTRAST RATIO -->
        <div class="${ratioBoxClass}">
          <div>
            <div class="a11y-contrast-section-title">Contrast ratio</div>
            <div class="${ratioValClass}">${escapeHtml(item.actualRatio)}</div>
          </div>
          <div class="a11y-contrast-ratio-required">
            Required<br>
            <strong>${escapeHtml(item.requiredRatio)}</strong>
          </div>
        </div>

        <!-- COLORS -->
        <div class="a11y-contrast-section">
          <div class="a11y-contrast-section-title">Colors</div>
          <div class="a11y-contrast-colors">
            <div class="a11y-contrast-color">
              <div class="a11y-contrast-swatch" style="background:${escapeHtml(item.foreground)}"></div>
              <div>
                <div class="a11y-contrast-color-label">Foreground</div>
                <div class="a11y-contrast-color-value">${escapeHtml(item.foreground)}</div>
              </div>
            </div>
            <div class="a11y-contrast-color">
              <div class="a11y-contrast-swatch" style="background:${escapeHtml(item.background)}"></div>
              <div>
                <div class="a11y-contrast-color-label">Background</div>
                <div class="a11y-contrast-color-value">${escapeHtml(item.background)}</div>
              </div>
            </div>
          </div>
        </div>

        <!-- SUGGESTED FIX -->
        ${
          item.suggestedFix
            ? `
          <div class="a11y-contrast-section">
            <div class="a11y-contrast-section-title">Suggested fix</div>
            <div class="a11y-contrast-suggested">
              <div class="a11y-contrast-suggested-info">
                <div class="a11y-contrast-swatch" style="background:${escapeHtml(item.suggestedFix.suggestedHex)}"></div>
                <div class="a11y-contrast-suggested-text">
                  ${escapeHtml(item.suggestedFix.text)}
                </div>
              </div>
              <button class="a11y-contrast-copy-color-btn" data-color="${escapeHtml(item.suggestedFix.suggestedHex)}" title="Copy suggested color hex">
                <span>Copy Color</span>
              </button>
            </div>
          </div>
        `
            : ''
        }

        <!-- HOW TO FIX (CSS SNIPPET) -->
        <div class="a11y-contrast-section">
          <div class="a11y-contrast-section-title">How to fix</div>
          <div class="a11y-contrast-snippet-container">
            <pre class="a11y-contrast-snippet"><code>${escapeHtml(cssSnippet)}</code></pre>
            <button class="a11y-contrast-copy-btn" data-snippet="${escapeHtml(cssSnippet)}">
              <span>Copy CSS</span>
            </button>
          </div>
        </div>

        <!-- TYPOGRAPHY -->
        <div class="a11y-contrast-section">
          <div class="a11y-contrast-section-title">Typography</div>
          <div class="a11y-contrast-meta">
            <div class="a11y-contrast-meta-item">
              <div class="a11y-contrast-meta-label">Font size</div>
              <div class="a11y-contrast-meta-value">${escapeHtml(item.font.size || 'N/A')}</div>
            </div>
            <div class="a11y-contrast-meta-item">
              <div class="a11y-contrast-meta-label">Font weight</div>
              <div class="a11y-contrast-meta-value">${escapeHtml(item.font.weight || 'N/A')}</div>
            </div>
          </div>
        </div>

        <!-- WHY FAILS -->
        <div class="a11y-contrast-section">
          <div class="a11y-contrast-section-title">Why this fails</div>
          <div class="a11y-contrast-message">${escapeHtml(item.message)}</div>
        </div>

        <!-- SELECTOR -->
        <div class="a11y-contrast-section">
          <div class="a11y-contrast-section-title">Selector</div>
          <div class="a11y-contrast-code a11y-contrast-selector">${escapeHtml(item.selector)}</div>
        </div>
      </div>

      <div class="a11y-contrast-footer">
        <span>WCAG · Color Contrast (${item.isAAA ? 'AAA' : 'AA'})</span>
        <span class="a11y-contrast-count">${visiblePos} / ${visibleIndices.length}</span>
      </div>
    `;

    const stopEvent = (e: Event) => {
      e.stopPropagation();
      e.preventDefault();
    };

    // Attach card close button listener
    const cardCloseBtn = this.card.querySelector(
      '.a11y-contrast-card-close-btn'
    ) as HTMLButtonElement | null;
    if (cardCloseBtn) {
      cardCloseBtn.addEventListener('mousedown', stopEvent);
      cardCloseBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        this.state.pinnedIndex = -1;
        this.state.activeIndex = -1;
        this.card?.classList.remove('visible');
        this.updateBoxes();
      });
    }

    // Attach suggested color copy button listener
    const copyColorBtn = this.card.querySelector(
      '.a11y-contrast-copy-color-btn'
    ) as HTMLButtonElement | null;
    if (copyColorBtn) {
      copyColorBtn.addEventListener('mousedown', stopEvent);
      copyColorBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        const color = copyColorBtn.dataset.color || item.suggestedFix?.suggestedHex || '';
        if (color && navigator.clipboard?.writeText) {
          navigator.clipboard
            .writeText(color)
            .then(() => {
              copyColorBtn.classList.add('copied');
              copyColorBtn.innerHTML = '<span>Copied!</span>';
              setTimeout(() => {
                copyColorBtn.classList.remove('copied');
                copyColorBtn.innerHTML = '<span>Copy Color</span>';
              }, 1800);
            })
            .catch(() => {});
        }
      });
    }

    // Attach copy button listener
    const copyBtn = this.card.querySelector('.a11y-contrast-copy-btn') as HTMLButtonElement | null;
    if (copyBtn) {
      copyBtn.addEventListener('mousedown', stopEvent);
      copyBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        const snippet = copyBtn.dataset.snippet || cssSnippet;
        if (navigator.clipboard?.writeText) {
          navigator.clipboard
            .writeText(snippet)
            .then(() => {
              copyBtn.classList.add('copied');
              copyBtn.innerHTML = '<span>Copied!</span>';
              setTimeout(() => {
                copyBtn.classList.remove('copied');
                copyBtn.innerHTML = '<span>Copy CSS</span>';
              }, 1800);
            })
            .catch(() => {});
        }
      });
    }

    this.positionCard(index);
    window.requestAnimationFrame(() => {
      this.card?.classList.add('visible');
    });
  }

  public positionCard(index: number): void {
    if (!this.card) return;
    const item = this.state.violations[index];
    if (!item?.element) return;

    const rect = item.element.getBoundingClientRect();
    const gap = 12;
    const cardWidth = Math.min(400, window.innerWidth - 24);
    const cardHeight = Math.min(this.card.offsetHeight || 460, window.innerHeight - 24);

    let left = 0;
    let top = 0;

    // Try Right
    if (rect.right + gap + cardWidth <= window.innerWidth) {
      left = rect.right + gap;
    }
    // Try Left
    else if (rect.left - gap - cardWidth >= 10) {
      left = rect.left - cardWidth - gap;
    }
    // Center
    else {
      left = (window.innerWidth - cardWidth) / 2;
    }

    // Vertical placement
    if (rect.top + cardHeight <= window.innerHeight) {
      top = Math.max(10, rect.top);
    } else {
      top = Math.min(Math.max(10, rect.bottom - cardHeight), window.innerHeight - cardHeight - 10);
    }

    left = clamp(left, 10, Math.max(10, window.innerWidth - cardWidth - 10));
    top = clamp(top, 10, Math.max(10, window.innerHeight - cardHeight - 10));

    this.card.style.left = `${Math.round(left)}px`;
    this.card.style.top = `${Math.round(top)}px`;
    this.card.style.width = `${cardWidth}px`;
  }

  public updateBoxes(): void {
    if (this.state.destroyed) return;

    const visibleIndices = this.getVisibleIndices();

    this.state.violations.forEach((item, index) => {
      const box = this.state.boxes[index];
      if (!box) return;

      const markOff = () => {
        const last = this.lastBoxState.get(box);
        if (!last || !last.off) {
          box.classList.add('a11y-contrast-off');
          box.classList.remove('active');
          this.lastBoxState.set(box, {
            left: 0,
            top: 0,
            width: 0,
            height: 0,
            off: true,
            active: false,
          });
        }
      };

      if (!item.element || !item.element.isConnected) {
        markOff();
        return;
      }
      if (!this.isVisibleViolation(index) || !this.state.enabled) {
        markOff();
        return;
      }
      if (isElementHiddenByAncestor(item.element)) {
        markOff();
        return;
      }

      // Get the element's actual position (getBoundingClientRect accounts for all CSS transforms)
      const rawRect = item.element.getBoundingClientRect();

      let rectToUse = {
        left: rawRect.left,
        top: rawRect.top,
        right: rawRect.right,
        bottom: rawRect.bottom,
        width: rawRect.width,
        height: rawRect.height,
      };

      // Clip rect against overflow containers
      let current = item.element.parentElement;
      while (current && current !== document.body) {
        const style = window.getComputedStyle(current);
        const clips =
          ['auto', 'scroll', 'hidden', 'clip'].includes(style.overflow) ||
          ['auto', 'scroll', 'hidden', 'clip'].includes(style.overflowX) ||
          ['auto', 'scroll', 'hidden', 'clip'].includes(style.overflowY);

        if (clips) {
          const cr = current.getBoundingClientRect();

          // Intersect
          const left = Math.max(rectToUse.left, cr.left);
          const top = Math.max(rectToUse.top, cr.top);
          const right = Math.min(rectToUse.right, cr.right);
          const bottom = Math.min(rectToUse.bottom, cr.bottom);

          if (right <= left || bottom <= top) {
            markOff();
            return;
          }

          rectToUse = { left, top, right, bottom, width: right - left, height: bottom - top };
        }
        current = current.parentElement;
      }

      if (rectToUse.width < 4 || rectToUse.height < 4) {
        markOff();
        return;
      }

      const inViewport =
        rectToUse.bottom >= -50 &&
        rectToUse.top <= window.innerHeight + 50 &&
        rectToUse.right >= -50 &&
        rectToUse.left <= window.innerWidth + 50;

      if (!inViewport) {
        markOff();
        return;
      }

      const left = Math.round(rectToUse.left);
      const top = Math.round(rectToUse.top);
      const width = Math.round(rectToUse.width);
      const height = Math.round(rectToUse.height);
      const active = index === this.state.activeIndex;

      const badge = box.querySelector('.a11y-contrast-badge') as HTMLElement | null;
      if (badge) {
        const rawTop = Math.round(rawRect.top);
        const clippedFromTop = Math.max(0, top - rawTop);
        if (clippedFromTop > 0) {
          badge.style.top = `${Math.min(clippedFromTop, height - 28)}px`;
          badge.style.left = '0px';
          badge.style.borderRadius = '0 4px 4px 4px';
        } else {
          badge.style.top = '-28px';
          badge.style.left = '-3px';
          badge.style.borderRadius = '4px 4px 4px 0';
        }
      }

      const last = this.lastBoxState.get(box);
      if (
        last &&
        !last.off &&
        last.left === left &&
        last.top === top &&
        last.width === width &&
        last.height === height &&
        last.active === active
      ) {
        return;
      }

      box.classList.remove('a11y-contrast-off');
      box.style.left = `${left}px`;
      box.style.top = `${top}px`;
      box.style.width = `${width}px`;
      box.style.height = `${height}px`;
      box.classList.toggle('active', active);
      box.style.willChange = 'left, top, width, height';

      this.lastBoxState.set(box, { left, top, width, height, off: false, active });
    });

    if (this.toolbar) {
      const counterEl = this.toolbar.querySelector('[data-role="counter"]');
      if (counterEl) {
        const currentPos =
          this.state.activeIndex >= 0 ? visibleIndices.indexOf(this.state.activeIndex) + 1 : 0;
        counterEl.textContent = `${currentPos} / ${visibleIndices.length}`;
      }
    }

    if (
      this.state.activeIndex >= 0 &&
      this.state.enabled &&
      this.isVisibleViolation(this.state.activeIndex)
    ) {
      this.positionCard(this.state.activeIndex);
    }

    this.updateContainerHighlights();
  }

  public toggleAA(): void {
    this.state.showAA = !this.state.showAA;
    const btn = this.toolbar?.querySelector('.a11y-contrast-filter-btn--aa');
    if (btn) btn.classList.toggle('active', this.state.showAA);

    if (!this.state.showAA && this.state.activeIndex >= 0) {
      const item = this.state.violations[this.state.activeIndex];
      if (item && !item.isAAA) {
        this.state.activeIndex = -1;
        this.state.pinnedIndex = -1;
        this.card?.classList.remove('visible');
      }
    }
    this.updateBoxes();
  }

  public toggleAAA(): void {
    this.state.showAAA = !this.state.showAAA;
    const btn = this.toolbar?.querySelector('.a11y-contrast-filter-btn--aaa');
    if (btn) btn.classList.toggle('active', this.state.showAAA);

    if (!this.state.showAAA && this.state.activeIndex >= 0) {
      const item = this.state.violations[this.state.activeIndex];
      if (item && item.isAAA) {
        this.state.activeIndex = -1;
        this.state.pinnedIndex = -1;
        this.card?.classList.remove('visible');
      }
    }
    this.updateBoxes();
  }

  public navigate(direction: number): void {
    const visible = this.getVisibleIndices();
    if (visible.length === 0) return;

    let nextPos = 0;
    if (this.state.activeIndex >= 0) {
      const currentPos = visible.indexOf(this.state.activeIndex);
      if (currentPos !== -1) {
        nextPos = (currentPos + direction + visible.length) % visible.length;
      }
    } else if (direction < 0) {
      nextPos = visible.length - 1;
    }

    const nextIndex = visible[nextPos];
    if (typeof nextIndex === 'number') {
      this.activateIndex(nextIndex, true);
    }
  }

  public activateIndex(index: number, scroll = true): void {
    if (index < 0 || index >= this.state.violations.length) return;
    if (!this.isVisibleViolation(index)) return;

    this.state.activeIndex = index;
    this.state.pinnedIndex = index;

    const item = this.state.violations[index];
    if (scroll && item?.element) {
      item.element.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
        inline: 'center',
      });
    }

    this.renderCard(index);
    this.updateBoxes();
  }

  private findViolationFromPoint(x: number, y: number): number {
    let bestIndex = -1;
    let smallestArea = Infinity;

    this.state.violations.forEach((item, index) => {
      if (!this.isVisibleViolation(index) || !item.element || !item.element.isConnected) return;
      const rect = item.element.getBoundingClientRect();
      const inside = x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
      if (!inside) return;

      const area = Math.max(1, rect.width) * Math.max(1, rect.height);
      if (area < smallestArea) {
        smallestArea = area;
        bestIndex = index;
      }
    });

    return bestIndex;
  }

  private onPointerMove(event: MouseEvent): void {
    if (this.state.destroyed || !this.state.enabled) return;
    if (this.state.pinnedIndex !== -1) return;

    const index = this.findViolationFromPoint(event.clientX, event.clientY);
    if (index !== -1) {
      event.stopPropagation();
    }

    if (index === -1) {
      this.state.hoverIndex = -1;
      this.state.activeIndex = -1;
      this.card?.classList.remove('visible');
      this.updateBoxes();
      return;
    }

    this.state.hoverIndex = index;
    this.state.activeIndex = index;
    this.renderCard(index);
    this.updateBoxes();
  }

  private onClick(event: MouseEvent): void {
    if (this.state.destroyed || !this.state.enabled) return;

    if (this.toolbar?.contains(event.target as Node) || this.card?.contains(event.target as Node)) {
      return;
    }

    const index = this.findViolationFromPoint(event.clientX, event.clientY);
    if (index === -1) {
      if (this.state.activeIndex >= 0) {
        this.state.pinnedIndex = -1;
        this.state.activeIndex = -1;
        this.card?.classList.remove('visible');
        this.updateBoxes();
      }
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    if (this.state.pinnedIndex === index) {
      this.state.pinnedIndex = -1;
      this.state.activeIndex = -1;
      this.card?.classList.remove('visible');
      this.updateBoxes();
      return;
    }

    this.state.pinnedIndex = index;
    this.state.activeIndex = index;
    this.renderCard(index);
    this.updateBoxes();
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (this.state.destroyed) return;

    // Next
    if (event.altKey && event.key === 'ArrowDown') {
      event.preventDefault();
      this.navigate(1);
      return;
    }

    // Previous
    if (event.altKey && event.key === 'ArrowUp') {
      event.preventDefault();
      this.navigate(-1);
      return;
    }

    // Toggle overlay visibility: Ctrl/Cmd + Shift + X
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'x') {
      event.preventDefault();
      this.state.enabled = !this.state.enabled;
      this.root?.classList.toggle('a11y-contrast-off', !this.state.enabled);
      if (!this.state.enabled) {
        this.card?.classList.remove('visible');
      } else {
        this.updateBoxes();
      }
      return;
    }

    // Escape -> destroy
    if (event.key === 'Escape') {
      this.destroy();
    }
  }

  private setupListeners(): void {
    window.addEventListener('scroll', this.boundScheduleUpdate, true);
    window.addEventListener('resize', this.boundScheduleUpdate, true);
    document.addEventListener('pointermove', this.boundOnPointerMove, true);
    document.addEventListener('click', this.boundOnClick, true);
    document.addEventListener('keydown', this.boundOnKeyDown, true);

    // Fix 2c: Listen for late layout events and fire after timeouts for SPAs
    window.addEventListener('load', this.boundScheduleUpdate, { once: true, capture: true });
    document.addEventListener('readystatechange', this.boundScheduleUpdate, {
      once: true,
      capture: true,
    });
    this.lateTimeouts.push(
      setTimeout(this.boundScheduleUpdate, 800),
      setTimeout(this.boundScheduleUpdate, 2500)
    );

    // Fix 1 & 3: Attach listeners to scrollable ancestor containers
    this.attachAncestorScrollListeners();
    this.setupIntersectionObserver();

    // Fix 3a & 3c: Detect animation and transition events on violation elements
    this.state.violations.forEach((item, index) => {
      if (!item.element) return;
      item._motionCleanup = this.attachMotionTracking(item.element, () => [index]);
    });

    // Fix 2: Extended MutationObserver to detect newly added or shown elements
    this.mutationObserver = new MutationObserver((mutations) => {
      let needsRescan = false;

      for (const mutation of mutations) {
        if (mutation.type === 'childList' && mutation.addedNodes.length > 0) {
          mutation.addedNodes.forEach((node) => {
            if (node.nodeType === Node.ELEMENT_NODE) {
              needsRescan = true;

              // Immediately observe the new container for intersection
              // so its children get scanned when they scroll into view
              const el = node as Element;
              const style = window.getComputedStyle(el);
              const isScrollable =
                ['auto', 'scroll'].includes(style.overflowY) ||
                ['auto', 'scroll'].includes(style.overflowX) ||
                ['auto', 'scroll'].includes(style.overflow);

              if (isScrollable && !this.scrollableAncestors.has(el)) {
                const cleanup = this.attachMotionTracking(
                  el,
                  () => this.containerViolationIndices.get(el) ?? []
                );
                this.scrollableAncestors.set(el, cleanup);
                this.intersectionObserver?.observe(el);
                this.resizeObserver?.observe(el);
              }
            }
          });
        }

        if (mutation.type === 'attributes') {
          const target = mutation.target as Element;
          const style = window.getComputedStyle(target);
          if (
            style.display !== 'none' &&
            style.visibility !== 'hidden' &&
            parseFloat(style.opacity) > 0 &&
            !this.scannedElements.has(target)
          ) {
            needsRescan = true;
          }
        }
      }

      this.scheduleUpdate();

      if (needsRescan) {
        if (this.partialRescanTimer) clearTimeout(this.partialRescanTimer);
        this.partialRescanTimer = setTimeout(() => this.runPartialRescan(), 600);
      }
    });

    this.scrollableAncestors.forEach((_, container) => {
      this.mutationObserver!.observe(container, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['style', 'class', 'hidden', 'aria-hidden'],
      });
    });

    this.mutationObserver.observe(document.documentElement, {
      subtree: true,
      childList: true,
    });

    if (typeof window.ResizeObserver !== 'undefined') {
      this.resizeObserver = new window.ResizeObserver(() => {
        this.scheduleUpdate();
      });
      this.state.violations.forEach((item) => {
        if (item.element) {
          try {
            this.resizeObserver?.observe(item.element);
          } catch {
            // ignore
          }
        }
      });
      // Fix 4: Observe scrollable ancestor containers with ResizeObserver
      this.scrollableAncestors.forEach((_, el) => {
        try {
          this.resizeObserver?.observe(el);
        } catch {
          // ignore
        }
      });
    }
  }

  public destroy(): void {
    if (this.state.destroyed) return;
    this.state.destroyed = true;

    if (this.syncLoopId !== null) {
      window.cancelAnimationFrame(this.syncLoopId);
      this.syncLoopId = null;
    }
    this.lastBoxState.clear();

    if (this.state.raf !== null) {
      window.cancelAnimationFrame(this.state.raf);
      this.state.raf = null;
    }
    this.lateTimeouts.forEach((t) => clearTimeout(t));
    this.lateTimeouts = [];

    window.removeEventListener('scroll', this.boundScheduleUpdate, true);
    window.removeEventListener('resize', this.boundScheduleUpdate, true);
    document.removeEventListener('pointermove', this.boundOnPointerMove, true);
    document.removeEventListener('click', this.boundOnClick, true);
    document.removeEventListener('keydown', this.boundOnKeyDown, true);

    this.state.violations.forEach((item) => {
      if (item._motionCleanup) {
        item._motionCleanup();
        delete item._motionCleanup;
      }
      if (item.element) {
        if (item._transitionStartHandler) {
          item.element.removeEventListener('transitionstart', item._transitionStartHandler);
        }
        if (item._transitionEndHandler) {
          item.element.removeEventListener('transitionend', item._transitionEndHandler);
        }
        if (item._animationEndHandler) {
          item.element.removeEventListener('animationend', item._animationEndHandler);
        }
      }
    });

    if (this.intersectionObserver) {
      this.intersectionObserver.disconnect();
      this.intersectionObserver = null;
    }
    if (this.partialRescanTimer) {
      clearTimeout(this.partialRescanTimer);
      this.partialRescanTimer = null;
    }

    this.containerHighlights.forEach((highlight) => highlight.remove());
    this.containerHighlights.clear();
    this.containerViolationIndices.clear();

    this.mutationObserver?.disconnect();
    this.resizeObserver?.disconnect();

    this.scrollableAncestors.forEach((cleanup) => cleanup());
    this.scrollableAncestors.clear();

    this.root?.remove();
    this.root = null;
    this.card = null;
    this.toolbar = null;

    if (activeOverlayInstance === this) {
      activeOverlayInstance = null;
    }

    // Improvement 6: Sync state with extension storage and notify runtime
    try {
      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        chrome.runtime
          .sendMessage({
            type: MessageType.TOGGLE_CONTRAST_OVERLAY,
            payload: { enabled: false },
          })
          .catch(() => {});
      }
      if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
        chrome.storage.sync.set({ contrastOverlayEnabled: false }).catch(() => {});
      }
    } catch {
      // ignore
    }
  }
}

// EXPORTED CONTROLLER FUNCTIONS
export async function toggleContrastOverlay(enabled: boolean): Promise<void> {
  if (enabled) {
    if (activeOverlayInstance) {
      activeOverlayInstance.destroy();
    }
    activeOverlayInstance = new ContrastOverlayInstance();
    await activeOverlayInstance.init();
  } else {
    if (activeOverlayInstance) {
      activeOverlayInstance.destroy();
      activeOverlayInstance = null;
    }
  }
}

export function isContrastOverlayActive(): boolean {
  return activeOverlayInstance !== null && !activeOverlayInstance.state.destroyed;
}

export function destroyContrastOverlay(): void {
  if (activeOverlayInstance) {
    activeOverlayInstance.destroy();
    activeOverlayInstance = null;
  }
}

export function getActiveContrastOverlay(): ContrastOverlayInstance | null {
  return activeOverlayInstance;
}
