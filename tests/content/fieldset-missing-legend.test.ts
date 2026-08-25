import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { detectFieldsetMissingLegend } from '../../src/content/axe-runner';

describe('detectFieldsetMissingLegend', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
  });

  it('should flag a fieldset without a legend', () => {
    const fieldset = document.createElement('fieldset');
    fieldset.id = 'no-legend';
    const input = document.createElement('input');
    input.type = 'text';
    fieldset.appendChild(input);
    container.appendChild(fieldset);

    const result = detectFieldsetMissingLegend();
    expect(result).not.toBeNull();
    expect(result?.id).toBe('fieldset-missing-legend');
    expect(result?.nodes).toHaveLength(1);
    expect(result?.nodes?.[0]?.target?.[0]).toBe('fieldset#no-legend');
  });

  it('should pass when fieldset has a legend with text', () => {
    const fieldset = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = 'Personal Information';
    fieldset.appendChild(legend);

    const input = document.createElement('input');
    input.type = 'text';
    fieldset.appendChild(input);
    container.appendChild(fieldset);

    const result = detectFieldsetMissingLegend();
    expect(result).toBeNull();
  });

  it('should pass when fieldset has aria-label', () => {
    const fieldset = document.createElement('fieldset');
    fieldset.setAttribute('aria-label', 'Personal Information');

    const input = document.createElement('input');
    input.type = 'text';
    fieldset.appendChild(input);
    container.appendChild(fieldset);

    const result = detectFieldsetMissingLegend();
    expect(result).toBeNull();
  });

  it('should pass when fieldset has aria-labelledby pointing to a non-empty element', () => {
    const heading = document.createElement('h2');
    heading.id = 'section-heading';
    heading.textContent = 'Contact Details';
    container.appendChild(heading);

    const fieldset = document.createElement('fieldset');
    fieldset.setAttribute('aria-labelledby', 'section-heading');

    const input = document.createElement('input');
    input.type = 'text';
    fieldset.appendChild(input);
    container.appendChild(fieldset);

    const result = detectFieldsetMissingLegend();
    expect(result).toBeNull();
  });

  it('should flag fieldset with empty legend text', () => {
    const fieldset = document.createElement('fieldset');
    fieldset.id = 'empty-legend';
    const legend = document.createElement('legend');
    legend.textContent = '  '; // whitespace only
    fieldset.appendChild(legend);
    container.appendChild(fieldset);

    const result = detectFieldsetMissingLegend();
    expect(result).not.toBeNull();
    expect(result?.id).toBe('fieldset-missing-legend');
  });

  it('should return null when there are no fieldsets', () => {
    const result = detectFieldsetMissingLegend();
    expect(result).toBeNull();
  });

  it('should flag fieldset with aria-labelledby pointing to non-existent element', () => {
    const fieldset = document.createElement('fieldset');
    fieldset.id = 'bad-labelledby';
    fieldset.setAttribute('aria-labelledby', 'does-not-exist');
    container.appendChild(fieldset);

    const result = detectFieldsetMissingLegend();
    expect(result).not.toBeNull();
    expect(result?.id).toBe('fieldset-missing-legend');
  });
});
