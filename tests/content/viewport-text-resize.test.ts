import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { detectViewportTextResize } from '../../src/content/axe-runner';

describe('detectViewportTextResize', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
  });

  it('should flag elements with font-size set purely in viewport units inline', () => {
    const p = document.createElement('p');
    p.id = 'vw-text';
    p.style.fontSize = '4vw';
    p.textContent = 'Viewport text';
    container.appendChild(p);

    const result = detectViewportTextResize();
    expect(result).not.toBeNull();
    expect(result?.id).toBe('viewport-text-resize');
    expect(result?.nodes).toHaveLength(1);
    expect(result?.nodes?.[0]?.target?.[0]).toBe('p#vw-text');
  });

  it('should pass elements using rem or em units', () => {
    const p = document.createElement('p');
    p.style.fontSize = '1.2rem';
    p.textContent = 'Rem text';
    container.appendChild(p);

    const result = detectViewportTextResize();
    expect(result).toBeNull();
  });

  it('should pass elements using calc() with viewport units fallback', () => {
    const p = document.createElement('p');
    p.style.fontSize = 'calc(1rem + 1vw)';
    p.textContent = 'Calc text';
    container.appendChild(p);

    const result = detectViewportTextResize();
    expect(result).toBeNull();
  });
});
