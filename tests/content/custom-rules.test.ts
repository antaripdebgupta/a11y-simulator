import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  detectUnlabelledSVGs,
  detectPlaceholderOnlyLabels,
  detectNonTabbableRoleButton,
  detectMissingFocusStyles,
} from '../../src/content/axe-runner';

describe('Custom Accessibility Rules', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
    document.head.innerHTML = '';
  });

  describe('detectUnlabelledSVGs', () => {
    it('should ignore hidden, aria-hidden, role=presentation, or role=none SVGs', () => {
      const svg1 = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg1.setAttribute('aria-hidden', 'true');
      container.appendChild(svg1);

      const svg2 = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg2.setAttribute('role', 'presentation');
      container.appendChild(svg2);

      const result = detectUnlabelledSVGs(new Set());
      expect(result).toBeNull();
    });

    it('should ignore SVGs inside a button that has its own text label', () => {
      const btn = document.createElement('button');
      btn.textContent = 'Save'; // button has visible text → SVG is decorative
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      btn.appendChild(svg);
      container.appendChild(btn);

      const result = detectUnlabelledSVGs(new Set());
      expect(result).toBeNull();
    });

    it('should ignore SVGs inside a button that has an aria-label', () => {
      const btn = document.createElement('button');
      btn.setAttribute('aria-label', 'Close dialog');
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      btn.appendChild(svg);
      container.appendChild(btn);

      const result = detectUnlabelledSVGs(new Set());
      expect(result).toBeNull();
    });

    it('should flag SVGs that are the only content of an unlabelled button', () => {
      // Icon-only button with no text, no aria-label, no aria-labelledby
      const btn = document.createElement('button');
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.id = 'icon-only-svg';
      btn.appendChild(svg);
      container.appendChild(btn);

      const result = detectUnlabelledSVGs(new Set());
      expect(result).not.toBeNull();
      expect(result?.id).toBe('svg-img-alt');
      expect(result?.nodes?.[0]?.target?.[0]).toBe('svg#icon-only-svg');
    });

    it('should ignore SVGs with accessible name (aria-label, aria-labelledby, <title>)', () => {
      const svg1 = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg1.setAttribute('aria-label', 'Icon representing home');
      container.appendChild(svg1);

      const svg2 = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
      title.textContent = 'Help';
      svg2.appendChild(title);
      container.appendChild(svg2);

      const result = detectUnlabelledSVGs(new Set());
      expect(result).toBeNull();
    });

    it('should flag visible SVGs with no accessible name and not in a control', () => {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.id = 'unlabelled-logo';
      container.appendChild(svg);

      const result = detectUnlabelledSVGs(new Set());
      expect(result).not.toBeNull();
      expect(result?.id).toBe('svg-img-alt');
      expect(result?.nodes).toHaveLength(1);
      expect(result?.nodes?.[0]?.target?.[0]).toBe('svg#unlabelled-logo');
    });
  });

  describe('detectPlaceholderOnlyLabels', () => {
    it('should flag inputs with placeholder but no proper label or labelling attributes', () => {
      const input = document.createElement('input');
      input.id = 'test-input';
      input.setAttribute('placeholder', 'Enter name');
      container.appendChild(input);

      const result = detectPlaceholderOnlyLabels();
      expect(result).not.toBeNull();
      expect(result?.id).toBe('placeholder-label-only');
      expect(result?.nodes).toHaveLength(1);
      expect(result?.nodes?.[0]?.target?.[0]).toBe('input#test-input');
    });

    it('should ignore inputs with placeholder if they have associated labels', () => {
      const label = document.createElement('label');
      label.setAttribute('for', 'test-input');
      label.textContent = 'Name';
      const input = document.createElement('input');
      input.id = 'test-input';
      input.setAttribute('placeholder', 'Enter name');
      container.appendChild(label);
      container.appendChild(input);

      const result = detectPlaceholderOnlyLabels();
      expect(result).toBeNull();
    });

    it('should ignore inputs with aria-label or aria-labelledby', () => {
      const input1 = document.createElement('input');
      input1.setAttribute('placeholder', 'Enter name');
      input1.setAttribute('aria-label', 'Name field');
      container.appendChild(input1);

      const result = detectPlaceholderOnlyLabels();
      expect(result).toBeNull();
    });

    it('should ignore inputs wrapped inside a label', () => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.setAttribute('placeholder', 'Enter name');
      label.appendChild(input);
      container.appendChild(label);

      const result = detectPlaceholderOnlyLabels();
      expect(result).toBeNull();
    });
  });

  describe('detectNonTabbableRoleButton', () => {
    it('should flag custom widgets with role=button lacking tabindex', () => {
      const div = document.createElement('div');
      div.id = 'custom-btn';
      div.setAttribute('role', 'button');
      container.appendChild(div);

      const result = detectNonTabbableRoleButton();
      expect(result).not.toBeNull();
      expect(result?.id).toBe('role-button-keyboard');
      expect(result?.nodes).toHaveLength(1);
      expect(result?.nodes?.[0]?.target?.[0]).toBe('div#custom-btn');
    });

    it('should ignore custom widgets with role=button if they have tabindex=0', () => {
      const div = document.createElement('div');
      div.setAttribute('role', 'button');
      div.setAttribute('tabindex', '0');
      container.appendChild(div);

      const result = detectNonTabbableRoleButton();
      expect(result).toBeNull();
    });

    it('should ignore native button elements without tabindex', () => {
      const btn = document.createElement('button');
      container.appendChild(btn);

      const result = detectNonTabbableRoleButton();
      expect(result).toBeNull();
    });
  });

  describe('detectMissingFocusStyles', () => {
    it('should flag elements with inline outline:none or outline:0px', () => {
      const btn = document.createElement('button');
      btn.id = 'no-outline-btn';
      btn.style.outline = 'none';
      container.appendChild(btn);

      const result = detectMissingFocusStyles();
      expect(result).not.toBeNull();
      expect(result?.id).toBe('focus-style-removed');
      expect(result?.nodes).toHaveLength(1);
      expect(result?.nodes?.[0]?.target?.[0]).toBe('button#no-outline-btn');
    });

    it('should flag html element if global CSS rule removes outline', () => {
      const styleEl = document.createElement('style');
      styleEl.textContent = '* { outline: none; }';
      document.head.appendChild(styleEl);

      const result = detectMissingFocusStyles();
      expect(result).not.toBeNull();
      expect(result?.id).toBe('focus-style-removed');
      // Should find global html rule
      const selectors = result?.nodes?.map((n) => n.target[0]);
      expect(selectors).toContain('html');

      styleEl.remove();
    });

    it('should catch security errors on cross-origin stylesheet access gracefully', () => {
      const mockSheet = {
        get cssRules() {
          throw new DOMException('SecurityError', 'SecurityError');
        },
      } as unknown as StyleSheet;

      const originalSheets = document.styleSheets;
      Object.defineProperty(document, 'styleSheets', {
        value: [mockSheet],
        configurable: true,
      });

      // Should not throw, should return null if no inline focus styles are removed
      expect(() => detectMissingFocusStyles()).not.toThrow();

      // Restore
      Object.defineProperty(document, 'styleSheets', {
        value: originalSheets,
        configurable: true,
      });
    });
  });
});
