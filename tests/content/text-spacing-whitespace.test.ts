import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { detectTextSpacingWhitespace } from '../../src/content/axe-runner';

describe('detectTextSpacingWhitespace', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
  });

  it('should flag elements containing consecutive space characters', () => {
    const p = document.createElement('p');
    p.id = 'spaced-text';
    p.textContent = 'This  has  multiple  spaces.';
    container.appendChild(p);

    const result = detectTextSpacingWhitespace();
    expect(result).not.toBeNull();
    expect(result?.id).toBe('text-spacing-whitespace');
    expect(result?.nodes).toHaveLength(1);
    expect(result?.nodes?.[0]?.target?.[0]).toBe('p#spaced-text');
  });

  it('should pass elements with normal single spacing', () => {
    const p = document.createElement('p');
    p.textContent = 'This has normal single spaces.';
    container.appendChild(p);

    const result = detectTextSpacingWhitespace();
    expect(result).toBeNull();
  });

  it('should ignore consecutive spaces inside pre elements', () => {
    const pre = document.createElement('pre');
    pre.textContent = 'function foo() {  return true; }';
    container.appendChild(pre);

    const result = detectTextSpacingWhitespace();
    expect(result).toBeNull();
  });

  it('should ignore consecutive spaces inside code elements', () => {
    const code = document.createElement('code');
    code.textContent = 'const a =  1;';
    container.appendChild(code);

    const result = detectTextSpacingWhitespace();
    expect(result).toBeNull();
  });
});
