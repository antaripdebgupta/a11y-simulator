import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { detectSelectOptionsGrouped } from '../../src/content/axe-runner';

describe('detectSelectOptionsGrouped', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
  });

  it('should flag select dropdowns with > 5 direct options and no optgroups', () => {
    const select = document.createElement('select');
    select.id = 'large-select';
    for (let i = 1; i <= 6; i++) {
      const opt = document.createElement('option');
      opt.textContent = `Option ${i}`;
      select.appendChild(opt);
    }
    container.appendChild(select);

    const result = detectSelectOptionsGrouped();
    expect(result).not.toBeNull();
    expect(result?.id).toBe('select-options-grouped');
    expect(result?.nodes).toHaveLength(1);
    expect(result?.nodes?.[0]?.target?.[0]).toBe('select#large-select');
  });

  it('should pass select dropdowns with <= 5 direct options', () => {
    const select = document.createElement('select');
    for (let i = 1; i <= 5; i++) {
      const opt = document.createElement('option');
      opt.textContent = `Option ${i}`;
      select.appendChild(opt);
    }
    container.appendChild(select);

    const result = detectSelectOptionsGrouped();
    expect(result).toBeNull();
  });

  it('should pass select dropdowns with optgroups', () => {
    const select = document.createElement('select');
    const group = document.createElement('optgroup');
    group.label = 'Group 1';
    for (let i = 1; i <= 6; i++) {
      const opt = document.createElement('option');
      opt.textContent = `Option ${i}`;
      group.appendChild(opt);
    }
    select.appendChild(group);
    container.appendChild(select);

    const result = detectSelectOptionsGrouped();
    expect(result).toBeNull();
  });
});
