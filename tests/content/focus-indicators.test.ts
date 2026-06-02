import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  enableFocusIndicators,
  disableFocusIndicators,
  isFocusIndicatorsActive,
} from '../../src/content/focus-indicators';

const STYLE_ID = 'a11y-focus-indicators-style';
const TRACKED_ATTR = 'data-a11y-focus-tracked';
const VIOLATION_ATTR = 'data-a11y-focus-violation';

const makeElement = (tag: string, attrs: Record<string, string> = {}): HTMLElement => {
  const el = document.createElement(tag);
  Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
  document.body.appendChild(el);
  return el;
};

beforeEach(() => {
  document.body.innerHTML = '';
  document.head.innerHTML = '';
  disableFocusIndicators();
});

afterEach(() => {
  disableFocusIndicators();
  document.body.innerHTML = '';
  document.head.innerHTML = '';
});

describe('Focus Indicators Mode', () => {
  it('should toggle active status correctly', () => {
    expect(isFocusIndicatorsActive()).toBe(false);
    enableFocusIndicators();
    expect(isFocusIndicatorsActive()).toBe(true);
    disableFocusIndicators();
    expect(isFocusIndicatorsActive()).toBe(false);
  });

  it('injects <style> tag on enable and removes it on disable', () => {
    enableFocusIndicators();
    const style = document.getElementById(STYLE_ID);
    expect(style).not.toBeNull();
    expect(style?.tagName.toLowerCase()).toBe('style');

    disableFocusIndicators();
    expect(document.getElementById(STYLE_ID)).toBeNull();
  });

  it('marks all focusable elements with tracked attribute', () => {
    const btn = makeElement('button');
    const a = makeElement('a', { href: '#' });
    const div = makeElement('div'); // non-focusable

    enableFocusIndicators();

    expect(btn.getAttribute(TRACKED_ATTR)).toBe('true');
    expect(a.getAttribute(TRACKED_ATTR)).toBe('true');
    expect(div.getAttribute(TRACKED_ATTR)).toBeNull();
  });

  it('correctly flags element as violation if it lacks outline on focus', () => {
    const btn = makeElement('button');
    enableFocusIndicators();
    const getComputedStyleSpy = vi.spyOn(window, 'getComputedStyle').mockImplementation((_el) => {
      return {
        outlineStyle: 'none',
        outlineWidth: '0px',
      } as CSSStyleDeclaration;
    });
    btn.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(btn.getAttribute(VIOLATION_ATTR)).toBe('true');
    getComputedStyleSpy.mockRestore();
  });

  it('does NOT flag element as violation if it has outline on focus', () => {
    const btn = makeElement('button');
    enableFocusIndicators();
    const getComputedStyleSpy = vi.spyOn(window, 'getComputedStyle').mockImplementation((_el) => {
      return {
        outlineStyle: 'solid',
        outlineWidth: '3px',
      } as CSSStyleDeclaration;
    });
    btn.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(btn.getAttribute(VIOLATION_ATTR)).toBeNull();
    getComputedStyleSpy.mockRestore();
  });

  it('does NOT flag element as violation if it uses box-shadow ring on focus', () => {
    const btn = makeElement('button');
    enableFocusIndicators();

    const getComputedStyleSpy = vi.spyOn(window, 'getComputedStyle').mockImplementation((node) => {
      if (node !== btn) {
        return {
          outlineStyle: 'none',
          outlineWidth: '0px',
          boxShadow: 'none',
        } as CSSStyleDeclaration;
      }
      return {
        outlineStyle: 'none',
        outlineWidth: '0px',
        boxShadow: '0 0 0 2px blue',
      } as CSSStyleDeclaration;
    });

    btn.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

    expect(btn.getAttribute(VIOLATION_ATTR)).toBeNull();
    getComputedStyleSpy.mockRestore();
  });

  it('does NOT flag element as violation if it changes border color on focus', () => {
    const btn = makeElement('button');
    enableFocusIndicators();

    const getComputedStyleSpy = vi.spyOn(window, 'getComputedStyle').mockImplementation((node) => {
      if (node !== btn) {
        return {
          outlineStyle: 'none',
          outlineWidth: '0px',
          borderColor: 'rgb(200, 200, 200)',
        } as CSSStyleDeclaration;
      }
      return {
        outlineStyle: 'none',
        outlineWidth: '0px',
        borderColor: 'rgb(0, 0, 255)',
      } as CSSStyleDeclaration;
    });

    btn.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

    expect(btn.getAttribute(VIOLATION_ATTR)).toBeNull();
    getComputedStyleSpy.mockRestore();
  });

  it('removes violation attribute on focusout', () => {
    const btn = makeElement('button');
    enableFocusIndicators();

    btn.setAttribute(VIOLATION_ATTR, 'true');
    btn.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));

    expect(btn.getAttribute(VIOLATION_ATTR)).toBeNull();
  });

  it('removes all tracked and violation attributes on disable', () => {
    const btn = makeElement('button');
    enableFocusIndicators();

    btn.setAttribute(VIOLATION_ATTR, 'true');
    disableFocusIndicators();

    expect(btn.getAttribute(TRACKED_ATTR)).toBeNull();
    expect(btn.getAttribute(VIOLATION_ATTR)).toBeNull();
  });
});
