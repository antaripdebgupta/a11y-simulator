const OVERLAY_ID = 'a11y-reading-order-overlay';
const BADGE_CLASS = 'a11y-ro-badge';
const MISMATCH_CLASS = 'a11y-ro-mismatch';
const MISMATCH_ATTR = 'data-a11y-reading-mismatch';
const TRACKED_ATTR = 'data-a11y-reading-tracked';
const STYLE_ID = 'a11y-reading-order-style';

const READING_ORDER_SELECTOR = [
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'li',
  'td',
  'th',
  'caption',
  'blockquote',
  'figcaption',
  'label',
  'a[href]',
  'button',
  'input:not([type="hidden"])',
  'select',
  'textarea',
  'img[alt]:not([alt=""])',
  '[role="heading"]',
  '[role="link"]',
  '[role="button"]',
  '[role="listitem"]',
  '[role="cell"]',
  '[role="gridcell"]',
  '[aria-label]:not([aria-hidden="true"])',
  '[aria-labelledby]:not([aria-hidden="true"])',
].join(', ');

const isElementVisible = (el: Element): boolean => {
  if (!(el instanceof HTMLElement)) {
    return false;
  }

  const style = window.getComputedStyle(el);
  if (style.position === 'fixed') {
    return false;
  }
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  if (el.hasAttribute('hidden')) {
    return false;
  }

  let current: Element | null = el;
  while (current && current !== document.documentElement) {
    if (current.getAttribute('aria-hidden') === 'true') {
      return false;
    }
    if (current === document.body) {
      break;
    }
    const parentStyle = window.getComputedStyle(current);
    if (
      parentStyle.display === 'none' ||
      parentStyle.visibility === 'hidden' ||
      parentStyle.opacity === '0'
    ) {
      return false;
    }
    current = current.parentElement;
  }

  if (el.tagName === 'A') {
    const text = el.textContent || '';
    if (text.trim().length < 3) {
      return false;
    }
  }

  if (el.tagName === 'LI') {
    const firstChild = el.children[0];
    if (el.children.length === 1 && firstChild && firstChild.tagName === 'A') {
      return false;
    }
  }

  return true;
};

const getVisualOrder = (elements: Element[]): Map<Element, number> => {
  interface VisualItem {
    el: Element;
    top: number;
    left: number;
  }

  const items: VisualItem[] = elements.map((el) => {
    const rect = el.getBoundingClientRect();
    return {
      el,
      top: rect.top + window.scrollY,
      left: rect.left + window.scrollX,
    };
  });

  items.sort((a, b) => {
    const verticalDiff = a.top - b.top;
    if (Math.abs(verticalDiff) <= 20) {
      return a.left - b.left;
    }
    return verticalDiff;
  });

  const visualOrderMap = new Map<Element, number>();
  items.forEach((item, index) => {
    visualOrderMap.set(item.el, index + 1);
  });

  return visualOrderMap;
};

const detectMismatch = (domIndex: number, visualRank: number): boolean => {
  return Math.abs(domIndex - visualRank) > 1;
};

export class ReadingOrderOverlay {
  private scrollRef: (() => void) | null = null;
  private resizeRef: (() => void) | null = null;
  private elementBadgeMap = new WeakMap<Element, HTMLElement>();
  private active = false;
  private debounceTimeout: ReturnType<typeof setTimeout> | null = null;

  enable(): void {
    if (this.active) {
      this.render();
      return;
    }

    this.active = true;

    const handleScrollOrResize = () => {
      this.handleScroll();
    };

    this.scrollRef = handleScrollOrResize;
    this.resizeRef = handleScrollOrResize;

    window.addEventListener('scroll', this.scrollRef, { passive: true });
    window.addEventListener('resize', this.resizeRef, { passive: true });

    this.render();
  }

  disable(): void {
    this.active = false;
    if (this.debounceTimeout) {
      clearTimeout(this.debounceTimeout);
      this.debounceTimeout = null;
    }

    const container = document.getElementById(OVERLAY_ID);
    if (container) {
      container.remove();
    }

    document.getElementById(STYLE_ID)?.remove();

    const trackedElements = document.querySelectorAll(`[${TRACKED_ATTR}]`);
    trackedElements.forEach((el) => {
      el.removeAttribute(TRACKED_ATTR);
      el.removeAttribute(MISMATCH_ATTR);
    });

    if (this.scrollRef) {
      window.removeEventListener('scroll', this.scrollRef);
      this.scrollRef = null;
    }
    if (this.resizeRef) {
      window.removeEventListener('resize', this.resizeRef);
      this.resizeRef = null;
    }

    this.elementBadgeMap = new WeakMap<Element, HTMLElement>();
  }

  handleScroll(): void {
    if (!this.active) return;
    if (this.debounceTimeout) {
      clearTimeout(this.debounceTimeout);
    }
    this.debounceTimeout = setTimeout(() => {
      this.render();
    }, 100);
  }

  render(): void {
    const existing = document.getElementById(OVERLAY_ID);
    if (existing) {
      existing.remove();
    }

    const trackedElements = document.querySelectorAll(`[${TRACKED_ATTR}]`);
    trackedElements.forEach((el) => {
      el.removeAttribute(TRACKED_ATTR);
      el.removeAttribute(MISMATCH_ATTR);
    });

    const rawElements = Array.from(document.querySelectorAll(READING_ORDER_SELECTOR));
    const visibleElements = rawElements.filter(isElementVisible);

    const displayElements = visibleElements.slice(0, 300);
    if (displayElements.length === 0) {
      return;
    }
    const visualOrderMap = getVisualOrder(displayElements);

    const overlay = document.createElement('div');
    overlay.id = OVERLAY_ID;
    overlay.setAttribute('aria-hidden', 'true');
    overlay.style.cssText =
      'position:fixed;top:0;left:0;width:0;height:0;overflow:visible;pointer-events:none;z-index:2147483640;';

    displayElements.forEach((element, idx) => {
      const domIndex = idx + 1;
      element.setAttribute(TRACKED_ATTR, 'true');
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        return;
      }
      const visualRank = visualOrderMap.get(element) ?? domIndex;
      const hasMismatch = detectMismatch(domIndex, visualRank);

      const badge = document.createElement('div');
      badge.className =
        `${BADGE_CLASS} a11y-reading-order-badge` +
        (hasMismatch ? ` ${MISMATCH_CLASS} a11y-reading-order-mismatch` : '');
      badge.textContent = String(domIndex);
      badge.title = hasMismatch
        ? `DOM order: ${domIndex} · Visual order: ${visualRank} · Possible WCAG 1.3.2 violation`
        : `Reading order: ${domIndex}`;

      badge.style.position = 'fixed';
      badge.style.top = `${rect.top + 2}px`;
      badge.style.left = `${rect.left + 2}px`;
      badge.style.zIndex = '2147483641';

      if (hasMismatch) {
        element.setAttribute(MISMATCH_ATTR, 'true');
      }

      overlay.appendChild(badge);
      this.elementBadgeMap.set(element, badge);
    });

    if (visibleElements.length > 300) {
      const warningBadge = document.createElement('div');
      warningBadge.className =
        'a11y-reading-order-badge a11y-ro-badge a11y-reading-order-mismatch a11y-ro-mismatch';
      warningBadge.textContent = '!';
      warningBadge.title = '300+ elements — showing first 300';
      warningBadge.style.cssText = `
        position: fixed;
        bottom: 20px;
        right: 20px;
        z-index: 2147483642;
        width: auto;
        height: auto;
        padding: 5px 10px;
        border-radius: 4px;
        font-size: 12px;
      `;
      overlay.appendChild(warningBadge);
    }

    document.body.appendChild(overlay);
  }
}

const instance = new ReadingOrderOverlay();

export const renderReadingOrder = (): void => {
  instance.enable();
};

export const clearReadingOrder = (): void => {
  instance.disable();
};

export const isReadingOrderActive = (): boolean => {
  return Boolean(document.getElementById(OVERLAY_ID));
};
