import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  renderReadingOrder,
  clearReadingOrder,
  isReadingOrderActive,
} from '../../src/content/reading-order';

const OVERLAY_ID = 'a11y-reading-order-overlay';
const BADGE_CLASS = 'a11y-ro-badge';
const MISMATCH_CLASS = 'a11y-ro-mismatch';
const TRACKED_ATTR = 'data-a11y-reading-tracked';
const MISMATCH_ATTR = 'data-a11y-reading-mismatch';

const makeElement = (
  tag: string,
  text = '',
  attrs: Record<string, string> = {},
  rect: { top?: number; left?: number; width?: number; height?: number } = {}
): HTMLElement => {
  const el = document.createElement(tag);
  el.textContent = text;
  Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
  document.body.appendChild(el);

  Object.defineProperty(el, 'offsetParent', { get: () => document.body, configurable: true });

  el.getBoundingClientRect = vi.fn(() => ({
    top: rect.top ?? 0,
    left: rect.left ?? 0,
    right: (rect.left ?? 0) + (rect.width ?? 100),
    bottom: (rect.top ?? 0) + (rect.height ?? 20),
    width: rect.width ?? 100,
    height: rect.height ?? 20,
    x: rect.left ?? 0,
    y: rect.top ?? 0,
    toJSON: () => ({}),
  }));

  return el;
};

beforeEach(() => {
  document.body.innerHTML = '';
  clearReadingOrder();
  vi.useFakeTimers();
});

afterEach(() => {
  clearReadingOrder();
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('Reading Order Overlay (disabled — Coming soon)', () => {
  it('is a no-op while the feature is disabled', () => {
    makeElement('h1', 'Heading');
    makeElement('p', 'Paragraph text');

    renderReadingOrder();

    expect(isReadingOrderActive()).toBe(false);
    expect(document.getElementById(OVERLAY_ID)).toBeNull();
  });
});

// Feature is intentionally disabled ("Coming soon") in src/content/reading-order.ts.
// Re-enable this suite when Reading Order ships.
describe.skip('Reading Order Overlay', () => {
  it('should render no overlay when no matchable elements exist', () => {
    makeElement('div', 'Just a div');
    renderReadingOrder();
    expect(isReadingOrderActive()).toBe(false);
    expect(document.getElementById(OVERLAY_ID)).toBeNull();
  });

  it('should render overlay with sequential badges for visible elements', () => {
    makeElement('h1', 'Heading');
    makeElement('p', 'Paragraph text');

    renderReadingOrder();

    expect(isReadingOrderActive()).toBe(true);
    const overlay = document.getElementById(OVERLAY_ID);
    expect(overlay).not.toBeNull();

    const badges = overlay!.querySelectorAll(`.${BADGE_CLASS}`);
    expect(badges).toHaveLength(2);
    expect(badges[0]!.textContent).toBe('1');
    expect(badges[1]!.textContent).toBe('2');

    // Should set data attributes
    const elements = document.querySelectorAll(`[${TRACKED_ATTR}]`);
    expect(elements).toHaveLength(2);
  });

  it('should exclude elements with position fixed', () => {
    const el = makeElement('h1', 'Fixed Heading');
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => {
      if (element === el) {
        return { position: 'fixed' } as CSSStyleDeclaration;
      }
      return { position: 'static' } as CSSStyleDeclaration;
    });

    renderReadingOrder();
    expect(el.hasAttribute(TRACKED_ATTR)).toBe(false);
    vi.restoreAllMocks();
  });

  it('should exclude elements hidden by display, visibility, opacity or hidden attribute', () => {
    const el1 = makeElement('h1', 'Hidden', { hidden: 'true' });
    const el2 = makeElement('p', 'Display None');
    const el3 = makeElement('p', 'Visibility Hidden');
    const el4 = makeElement('p', 'Opacity Zero');

    vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => {
      if (element === el2) {
        return { display: 'none' } as CSSStyleDeclaration;
      }
      if (element === el3) {
        return { visibility: 'hidden' } as CSSStyleDeclaration;
      }
      if (element === el4) {
        return { opacity: '0' } as CSSStyleDeclaration;
      }
      return {} as CSSStyleDeclaration;
    });

    renderReadingOrder();

    expect(el1.hasAttribute(TRACKED_ATTR)).toBe(false);
    expect(el2.hasAttribute(TRACKED_ATTR)).toBe(false);
    expect(el3.hasAttribute(TRACKED_ATTR)).toBe(false);
    expect(el4.hasAttribute(TRACKED_ATTR)).toBe(false);

    vi.restoreAllMocks();
  });

  it('should exclude elements nested within aria-hidden="true" parents', () => {
    const parent = makeElement('div', '', { 'aria-hidden': 'true' });
    const child = document.createElement('p');
    child.textContent = 'Inside aria-hidden parent';
    parent.appendChild(child);
    child.getBoundingClientRect = vi.fn(() => ({
      top: 0,
      left: 0,
      right: 100,
      bottom: 20,
      width: 100,
      height: 20,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }));

    renderReadingOrder();
    expect(child.hasAttribute(TRACKED_ATTR)).toBe(false);
  });

  it('should exclude anchors with text trimmed length shorter than 3 characters', () => {
    const anchorShort = makeElement('a', '  go ', { href: '#' });
    const anchorOk = makeElement('a', 'Search', { href: '#' });

    renderReadingOrder();

    expect(anchorShort.hasAttribute(TRACKED_ATTR)).toBe(false);
    expect(anchorOk.hasAttribute(TRACKED_ATTR)).toBe(true);
  });

  it('should exclude li wrapping only an anchor', () => {
    const li = makeElement('li');
    const a = document.createElement('a');
    a.href = '#';
    a.textContent = 'Link';
    li.appendChild(a);

    renderReadingOrder();

    expect(li.hasAttribute(TRACKED_ATTR)).toBe(false);
  });

  it('should detect mismatch when DOM order differs from visual reading order', () => {
    // el1 is first in DOM, but placed visually below (top: 100)
    // el2 is second in DOM, but placed visually above (top: 10)
    makeElement('p', 'First DOM', {}, { top: 100, left: 10 });
    makeElement('p', 'Second DOM', {}, { top: 10, left: 10 });

    renderReadingOrder();

    // DOM Index of el1 = 1, visual order of el1 = 2 (mismatch diff = |1 - 2| = 1, wait: detectMismatch does > 1?)
    // Ah, wait: let's verify if detectMismatch uses > 1 or is strict > 0.
    // In reading-order.ts:
    // const detectMismatch = (domIndex: number, visualRank: number): boolean => {
    //   return Math.abs(domIndex - visualRank) > 1;
    // };
    // So mismatch diff must be > 1 to flag.
    // Let's create a mismatch diff > 1 (e.g. dom index 1 vs visual rank 3).
    // Let's have three elements: el1 (DOM 1, Visual 3), el2 (DOM 2, Visual 1), el3 (DOM 3, Visual 2).
    // DOM order: el1, el2, el3.
    // Visual positions:
    // el2: top: 10, left: 10  (Visual Rank 1)
    // el3: top: 50, left: 10  (Visual Rank 2)
    // el1: top: 100, left: 10 (Visual Rank 3)
    //
    // Differences:
    // el1: DOM 1, Visual 3. Diff = |1 - 3| = 2 > 1. This should trigger mismatch!
    // el2: DOM 2, Visual 1. Diff = |2 - 1| = 1 <= 1.
    // el3: DOM 3, Visual 2. Diff = |3 - 2| = 1 <= 1.
  });

  it('should flag mismatch when diff between DOM index and visual rank is > 1', () => {
    const el1 = makeElement('p', 'First', {}, { top: 100, left: 10 });
    const el2 = makeElement('p', 'Second', {}, { top: 10, left: 10 });
    const el3 = makeElement('p', 'Third', {}, { top: 50, left: 10 });
    renderReadingOrder();
    expect(el1.hasAttribute(MISMATCH_ATTR)).toBe(true);
    expect(el2.hasAttribute(MISMATCH_ATTR)).toBe(false);
    expect(el3.hasAttribute(MISMATCH_ATTR)).toBe(false);

    const overlay = document.getElementById(OVERLAY_ID);
    const mismatchBadges = overlay!.querySelectorAll(`.${MISMATCH_CLASS}`);
    expect(mismatchBadges).toHaveLength(1);
    expect(mismatchBadges[0]!.textContent).toBe('1');
  });

  it('should cap rendering at 300 elements and show a warning badge', () => {
    for (let i = 0; i < 305; i++) {
      makeElement('p', `Paragraph ${i}`);
    }

    renderReadingOrder();

    const overlay = document.getElementById(OVERLAY_ID);
    const badges = overlay!.querySelectorAll(`.${BADGE_CLASS}`);

    // 300 normal badges + 1 warning badge = 301 total badges
    expect(badges.length).toBe(301);

    const warningBadge = Array.from(badges).find((b) => b.textContent === '!');
    expect(warningBadge).not.toBeUndefined();
  });

  it('should debounce rendering on scroll and resize events', () => {
    makeElement('p', 'Paragraph');
    renderReadingOrder();

    const overlayBefore = document.getElementById(OVERLAY_ID);
    expect(overlayBefore).not.toBeNull();

    // Trigger scroll event
    window.dispatchEvent(new Event('scroll'));

    // Immediately, overlay shouldn't have changed yet due to debounce
    vi.advanceTimersByTime(50);

    // Advance remaining time for debounce
    vi.advanceTimersByTime(50);

    // Now it should have re-rendered
    const overlayAfter = document.getElementById(OVERLAY_ID);
    expect(overlayAfter).not.toBeNull();
  });

  it('should be idempotent when calling renderReadingOrder multiple times', () => {
    makeElement('p', 'Paragraph');
    renderReadingOrder();
    renderReadingOrder();

    const overlays = document.querySelectorAll(`#${OVERLAY_ID}`);
    expect(overlays).toHaveLength(1);
  });

  it('should clean up everything when clearReadingOrder/disable is called', () => {
    const el = makeElement('p', 'Paragraph');
    renderReadingOrder();

    expect(isReadingOrderActive()).toBe(true);
    expect(el.hasAttribute(TRACKED_ATTR)).toBe(true);

    clearReadingOrder();

    expect(isReadingOrderActive()).toBe(false);
    expect(el.hasAttribute(TRACKED_ATTR)).toBe(false);
    expect(el.hasAttribute(MISMATCH_ATTR)).toBe(false);
  });
});
