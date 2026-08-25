import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { detectLinkOpensNewWindow } from '../../src/content/axe-runner';

describe('detectLinkOpensNewWindow', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
  });

  it('should flag links with target="_blank" that have no new-window warning', () => {
    const link = document.createElement('a');
    link.href = 'https://example.com';
    link.target = '_blank';
    link.id = 'ext-link';
    link.textContent = 'Visit Example';
    container.appendChild(link);

    const result = detectLinkOpensNewWindow();
    expect(result).not.toBeNull();
    expect(result?.id).toBe('link-opens-new-window');
    expect(result?.nodes).toHaveLength(1);
    expect(result?.nodes?.[0]?.target?.[0]).toBe('a#ext-link');
  });

  it('should pass when link text contains "opens in new tab"', () => {
    const link = document.createElement('a');
    link.href = 'https://example.com';
    link.target = '_blank';
    link.textContent = 'Visit Example (opens in new tab)';
    container.appendChild(link);

    const result = detectLinkOpensNewWindow();
    expect(result).toBeNull();
  });

  it('should pass when link aria-label contains "new window"', () => {
    const link = document.createElement('a');
    link.href = 'https://example.com';
    link.target = '_blank';
    link.textContent = 'Example';
    link.setAttribute('aria-label', 'Example - opens in new window');
    container.appendChild(link);

    const result = detectLinkOpensNewWindow();
    expect(result).toBeNull();
  });

  it('should pass when link title contains "external"', () => {
    const link = document.createElement('a');
    link.href = 'https://example.com';
    link.target = '_blank';
    link.textContent = 'Example';
    link.setAttribute('title', 'External link');
    container.appendChild(link);

    const result = detectLinkOpensNewWindow();
    expect(result).toBeNull();
  });

  it('should pass when child img has alt with warning phrase', () => {
    const link = document.createElement('a');
    link.href = 'https://example.com';
    link.target = '_blank';

    const img = document.createElement('img');
    img.alt = 'Opens in new tab icon';
    link.appendChild(img);
    container.appendChild(link);

    const result = detectLinkOpensNewWindow();
    expect(result).toBeNull();
  });

  it('should pass when child svg has aria-label with warning phrase', () => {
    const link = document.createElement('a');
    link.href = 'https://example.com';
    link.target = '_blank';
    link.textContent = 'Docs';

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('aria-label', 'external link icon');
    link.appendChild(svg);
    container.appendChild(link);

    const result = detectLinkOpensNewWindow();
    expect(result).toBeNull();
  });

  it('should also flag links with target="_new"', () => {
    const link = document.createElement('a');
    link.href = 'https://example.com';
    link.setAttribute('target', '_new');
    link.id = 'new-link';
    link.textContent = 'Another Site';
    container.appendChild(link);

    const result = detectLinkOpensNewWindow();
    expect(result).not.toBeNull();
    expect(result?.id).toBe('link-opens-new-window');
  });

  it('should return null when there are no target="_blank" links', () => {
    const link = document.createElement('a');
    link.href = 'https://example.com';
    link.textContent = 'Normal link';
    container.appendChild(link);

    const result = detectLinkOpensNewWindow();
    expect(result).toBeNull();
  });

  it('should pass when aria-labelledby text contains a warning signal', () => {
    const label = document.createElement('span');
    label.id = 'link-desc';
    label.textContent = 'Visit docs (opens in new tab)';
    container.appendChild(label);

    const link = document.createElement('a');
    link.href = 'https://example.com';
    link.target = '_blank';
    link.textContent = 'Docs';
    link.setAttribute('aria-labelledby', 'link-desc');
    container.appendChild(link);

    const result = detectLinkOpensNewWindow();
    expect(result).toBeNull();
  });
});
