import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { checkFocusObscuredSticky } from '../../src/content/keyboard-mode';

describe('checkFocusObscuredSticky', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
  });

  it('should detect when focused element is >50% overlapped by a sticky/fixed element', () => {
    const fixedHeader = document.createElement('div');
    fixedHeader.style.position = 'fixed';
    fixedHeader.style.top = '0px';
    fixedHeader.style.left = '0px';
    fixedHeader.style.width = '200px';
    fixedHeader.style.height = '100px';
    container.appendChild(fixedHeader);

    const button = document.createElement('button');
    button.id = 'covered-btn';
    button.style.position = 'absolute';
    button.style.top = '10px';
    button.style.left = '10px';
    button.style.width = '100px';
    button.style.height = '50px';
    container.appendChild(button);

    // Mock getBoundingClientRect
    fixedHeader.getBoundingClientRect = () =>
      ({ top: 0, left: 0, right: 200, bottom: 100, width: 200, height: 100 }) as DOMRect;
    button.getBoundingClientRect = () =>
      ({ top: 10, left: 10, right: 110, bottom: 60, width: 100, height: 50 }) as DOMRect;

    const isObscured = checkFocusObscuredSticky(button);
    expect(isObscured).toBe(true);
  });

  it('should return false when focused element is not overlapped by sticky/fixed element', () => {
    const fixedHeader = document.createElement('div');
    fixedHeader.style.position = 'fixed';
    fixedHeader.style.top = '0px';
    fixedHeader.style.left = '0px';
    fixedHeader.style.width = '200px';
    fixedHeader.style.height = '50px';
    container.appendChild(fixedHeader);

    const button = document.createElement('button');
    button.style.position = 'absolute';
    button.style.top = '100px';
    button.style.left = '10px';
    button.style.width = '100px';
    button.style.height = '50px';
    container.appendChild(button);

    fixedHeader.getBoundingClientRect = () =>
      ({ top: 0, left: 0, right: 200, bottom: 50, width: 200, height: 50 }) as DOMRect;
    button.getBoundingClientRect = () =>
      ({ top: 100, left: 10, right: 110, bottom: 150, width: 100, height: 50 }) as DOMRect;

    const isObscured = checkFocusObscuredSticky(button);
    expect(isObscured).toBe(false);
  });
});
