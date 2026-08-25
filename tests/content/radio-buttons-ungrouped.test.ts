import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { detectUngroupedRadioButtons } from '../../src/content/axe-runner';

describe('detectUngroupedRadioButtons', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
  });

  it('should flag radio groups not wrapped in a fieldset with legend', () => {
    const radio1 = document.createElement('input');
    radio1.type = 'radio';
    radio1.name = 'color';
    radio1.id = 'color-red';

    const radio2 = document.createElement('input');
    radio2.type = 'radio';
    radio2.name = 'color';
    radio2.id = 'color-blue';

    container.appendChild(radio1);
    container.appendChild(radio2);

    const result = detectUngroupedRadioButtons();
    expect(result).not.toBeNull();
    expect(result?.id).toBe('radio-buttons-ungrouped');
    expect(result?.nodes).toHaveLength(1);
    // Only the first radio in the group should be flagged
    expect(result?.nodes?.[0]?.target?.[0]).toBe('input#color-red');
  });

  it('should pass when radios are wrapped in a fieldset with a legend', () => {
    const fieldset = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = 'Choose a color';
    fieldset.appendChild(legend);

    const radio1 = document.createElement('input');
    radio1.type = 'radio';
    radio1.name = 'color';

    const radio2 = document.createElement('input');
    radio2.type = 'radio';
    radio2.name = 'color';

    fieldset.appendChild(radio1);
    fieldset.appendChild(radio2);
    container.appendChild(fieldset);

    const result = detectUngroupedRadioButtons();
    expect(result).toBeNull();
  });

  it('should pass when all radios share a common aria-labelledby pointing to a non-empty element', () => {
    const groupLabel = document.createElement('span');
    groupLabel.id = 'color-group-label';
    groupLabel.textContent = 'Choose a color';
    container.appendChild(groupLabel);

    const radio1 = document.createElement('input');
    radio1.type = 'radio';
    radio1.name = 'color';
    radio1.setAttribute('aria-labelledby', 'color-group-label');

    const radio2 = document.createElement('input');
    radio2.type = 'radio';
    radio2.name = 'color';
    radio2.setAttribute('aria-labelledby', 'color-group-label');

    container.appendChild(radio1);
    container.appendChild(radio2);

    const result = detectUngroupedRadioButtons();
    expect(result).toBeNull();
  });

  it('should return null when there are no radio buttons', () => {
    const result = detectUngroupedRadioButtons();
    expect(result).toBeNull();
  });

  it('should return null when there is only one radio with a given name', () => {
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'solo';
    container.appendChild(radio);

    const result = detectUngroupedRadioButtons();
    expect(result).toBeNull();
  });

  it('should flag when fieldset exists but legend is empty', () => {
    const fieldset = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = '   '; // whitespace only
    fieldset.appendChild(legend);

    const radio1 = document.createElement('input');
    radio1.type = 'radio';
    radio1.name = 'size';
    radio1.id = 'size-s';

    const radio2 = document.createElement('input');
    radio2.type = 'radio';
    radio2.name = 'size';

    fieldset.appendChild(radio1);
    fieldset.appendChild(radio2);
    container.appendChild(fieldset);

    const result = detectUngroupedRadioButtons();
    expect(result).not.toBeNull();
    expect(result?.id).toBe('radio-buttons-ungrouped');
  });
});
