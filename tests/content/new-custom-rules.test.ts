import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  detectMissingAutocomplete,
  detectSkipLinkFunctional,
  detectHeadingHierarchySkip,
  detectAriaLabelMismatch,
  detectGenericLinkText,
  detectFocusOrderMismatch,
} from '../../src/content/axe-runner';

describe('New Custom Accessibility Rules', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
    document.body.innerHTML = '';
  });

  describe('detectMissingAutocomplete', () => {
    it('should flag email input missing autocomplete attribute', () => {
      const input = document.createElement('input');
      input.type = 'text';
      input.name = 'user_email';
      input.id = 'email-field';
      container.appendChild(input);

      const result = detectMissingAutocomplete();
      expect(result).not.toBeNull();
      expect(result?.id).toBe('autocomplete-missing');
      expect(result?.nodes?.[0]?.target?.[0]).toBe('input#email-field');
    });

    it('should ignore input when autocomplete is set', () => {
      const input = document.createElement('input');
      input.type = 'text';
      input.name = 'user_email';
      input.setAttribute('autocomplete', 'email');
      container.appendChild(input);

      const result = detectMissingAutocomplete();
      expect(result).toBeNull();
    });

    it('should ignore OTP/verification code inputs', () => {
      const input = document.createElement('input');
      input.type = 'text';
      input.name = 'mfa_code';
      container.appendChild(input);

      const result = detectMissingAutocomplete();
      expect(result).toBeNull();
    });
  });

  describe('detectSkipLinkFunctional', () => {
    it('should flag body if first focusable element is not a skip link', () => {
      const btn = document.createElement('button');
      btn.textContent = 'Click me';
      container.appendChild(btn);

      const result = detectSkipLinkFunctional();
      expect(result).not.toBeNull();
      expect(result?.id).toBe('skip-link-functional');
      expect(result?.nodes?.[0]?.target?.[0]).toBe('body');
    });

    it('should flag skip link if target ID does not exist', () => {
      const skip = document.createElement('a');
      skip.href = '#non-existent-main';
      skip.textContent = 'Skip to main content';
      container.appendChild(skip);

      const result = detectSkipLinkFunctional();
      expect(result).not.toBeNull();
      expect(result?.id).toBe('skip-link-functional');
      expect(result?.nodes?.[0]?.target?.[0]).toBe('a[href="#non-existent-main"]');
    });

    it('should flag skip link target if target cannot receive focus', () => {
      const skip = document.createElement('a');
      skip.href = '#main-content';
      skip.textContent = 'Skip to main content';
      const main = document.createElement('div');
      main.id = 'main-content';
      container.appendChild(skip);
      container.appendChild(main);

      const result = detectSkipLinkFunctional();
      expect(result).not.toBeNull();
      expect(result?.id).toBe('skip-link-functional');
      expect(result?.nodes?.[0]?.target?.[0]).toBe('#main-content');
    });

    it('should pass if skip link exists and target has tabindex=-1', () => {
      const skip = document.createElement('a');
      skip.href = '#main-content';
      skip.textContent = 'Skip to main content';
      const main = document.createElement('div');
      main.id = 'main-content';
      main.setAttribute('tabindex', '-1');
      container.appendChild(skip);
      container.appendChild(main);

      const result = detectSkipLinkFunctional();
      expect(result).toBeNull();
    });
  });

  describe('detectHeadingHierarchySkip', () => {
    it('should flag heading levels skipping (e.g. h1 to h3)', () => {
      const h1 = document.createElement('h1');
      h1.textContent = 'Title';
      const h3 = document.createElement('h3');
      h3.id = 'sub-heading';
      h3.textContent = 'Sub Section';
      container.appendChild(h1);
      container.appendChild(h3);

      const result = detectHeadingHierarchySkip();
      expect(result).not.toBeNull();
      expect(result?.id).toBe('heading-hierarchy-skip');
      expect(result?.nodes?.[0]?.target?.[0]).toBe('h3#sub-heading');
    });

    it('should pass sequential heading levels (h1 to h2 to h3)', () => {
      const h1 = document.createElement('h1');
      h1.textContent = 'Title';
      const h2 = document.createElement('h2');
      h2.textContent = 'Section';
      const h3 = document.createElement('h3');
      h3.textContent = 'Sub Section';
      container.appendChild(h1);
      container.appendChild(h2);
      container.appendChild(h3);

      const result = detectHeadingHierarchySkip();
      expect(result).toBeNull();
    });
  });

  describe('detectAriaLabelMismatch', () => {
    it('should flag button where aria-label does not match visible text', () => {
      const btn = document.createElement('button');
      btn.id = 'mismatch-btn';
      btn.setAttribute('aria-label', 'Submit form');
      btn.textContent = 'Click here to save';
      container.appendChild(btn);

      const result = detectAriaLabelMismatch();
      expect(result).not.toBeNull();
      expect(result?.id).toBe('aria-label-matches-visible-text');
      expect(result?.nodes?.[0]?.target?.[0]).toBe('button#mismatch-btn');
    });

    it('should pass button where aria-label includes visible text', () => {
      const btn = document.createElement('button');
      btn.setAttribute('aria-label', 'Save changes');
      btn.textContent = 'Save';
      container.appendChild(btn);

      const result = detectAriaLabelMismatch();
      expect(result).toBeNull();
    });

    it('should pass icon-only buttons with aria-label', () => {
      const btn = document.createElement('button');
      btn.setAttribute('aria-label', 'Close dialog');
      container.appendChild(btn);

      const result = detectAriaLabelMismatch();
      expect(result).toBeNull();
    });
  });

  describe('detectGenericLinkText', () => {
    it('should flag link with generic text like "click here"', () => {
      const link = document.createElement('a');
      link.href = '/page';
      link.id = 'generic-link';
      link.textContent = 'Click here';
      container.appendChild(link);

      const result = detectGenericLinkText();
      expect(result).not.toBeNull();
      expect(result?.id).toBe('link-text-generic');
      expect(result?.nodes?.[0]?.target?.[0]).toBe('a#generic-link');
    });

    it('should pass generic text if aria-label provides descriptive name', () => {
      const link = document.createElement('a');
      link.href = '/page';
      link.setAttribute('aria-label', 'Read report on quarterly financial earnings');
      link.textContent = 'Read more';
      container.appendChild(link);

      const result = detectGenericLinkText();
      expect(result).toBeNull();
    });

    it('should pass links with descriptive visible text', () => {
      const link = document.createElement('a');
      link.href = '/page';
      link.textContent = 'View account settings';
      container.appendChild(link);

      const result = detectGenericLinkText();
      expect(result).toBeNull();
    });
  });

  describe('detectFocusOrderMismatch', () => {
    it('should return null when fewer than 3 focusable elements exist', () => {
      const btn1 = document.createElement('button');
      btn1.textContent = 'One';
      const btn2 = document.createElement('button');
      btn2.textContent = 'Two';
      container.appendChild(btn1);
      container.appendChild(btn2);

      const result = detectFocusOrderMismatch();
      expect(result).toBeNull();
    });
  });
});
