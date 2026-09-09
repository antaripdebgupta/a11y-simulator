import { describe, it, expect, beforeEach } from 'vitest';
import { getRole, getAccessibleName, NO_NAME } from '../../src/content/aria-utils';

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {}
): HTMLElementTagNameMap[K] => {
  const element = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    element.setAttribute(k, v);
  }
  return element;
};

const input = (type: string, attrs: Record<string, string> = {}): HTMLInputElement => {
  const i = el('input', { type, ...attrs });
  return i;
};

describe('getRole', () => {
  it('returns explicit role attribute when set', () => {
    const div = el('div', { role: 'banner' });
    expect(getRole(div)).toBe('banner');
  });

  it('trims whitespace from explicit role', () => {
    const div = el('div', { role: '  button  ' });
    expect(getRole(div)).toBe('button');
  });

  it('returns "link" for <a> with no role attr', () => {
    expect(getRole(el('a'))).toBe('link');
  });

  it('returns "button" for <button> with no role attr', () => {
    expect(getRole(el('button'))).toBe('button');
  });

  it.each([
    ['h1', 'heading'],
    ['h2', 'heading'],
    ['h3', 'heading'],
    ['h4', 'heading'],
    ['h5', 'heading'],
    ['h6', 'heading'],
  ])('returns "heading" for <%s>', (tag, expected) => {
    expect(getRole(el(tag as keyof HTMLElementTagNameMap))).toBe(expected);
  });

  it('returns "navigation" for <nav>', () => {
    expect(getRole(el('nav'))).toBe('navigation');
  });

  it('returns "main" for <main>', () => {
    expect(getRole(el('main'))).toBe('main');
  });

  it('returns "banner" for <header>', () => {
    expect(getRole(el('header'))).toBe('banner');
  });

  it('returns "contentinfo" for <footer>', () => {
    expect(getRole(el('footer'))).toBe('contentinfo');
  });

  it('returns "dialog" for <dialog>', () => {
    expect(getRole(el('dialog'))).toBe('dialog');
  });

  it('returns "img" for <img>', () => {
    expect(getRole(el('img'))).toBe('img');
  });

  it('returns "textbox" for <textarea>', () => {
    expect(getRole(el('textarea'))).toBe('textbox');
  });

  it('returns "combobox" for <select>', () => {
    expect(getRole(el('select'))).toBe('combobox');
  });

  it('returns "form" for <form>', () => {
    expect(getRole(el('form'))).toBe('form');
  });

  it('returns "complementary" for <aside>', () => {
    expect(getRole(el('aside'))).toBe('complementary');
  });

  // INPUT type map
  it.each([
    ['checkbox', 'checkbox'],
    ['radio', 'radio'],
    ['range', 'slider'],
    ['search', 'searchbox'],
    ['button', 'button'],
    ['submit', 'button'],
    ['reset', 'button'],
    ['email', 'textbox'],
    ['tel', 'textbox'],
    ['url', 'textbox'],
    ['text', 'textbox'],
    ['password', 'textbox'],
    ['number', 'spinbutton'],
  ])('returns correct role for input[type="%s"]', (type, expected) => {
    expect(getRole(input(type))).toBe(expected);
  });

  it('returns "textbox" for input with unknown type', () => {
    expect(getRole(input('color'))).toBe('textbox');
  });

  it('returns "generic" for a plain <div>', () => {
    expect(getRole(el('div'))).toBe('generic');
  });

  it('returns "generic" for a plain <span>', () => {
    expect(getRole(el('span'))).toBe('generic');
  });
});

// ─── getAccessibleName ────────────────────────────────────────────────────────

describe('getAccessibleName', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('returns name from aria-labelledby (single id)', () => {
    const label = document.createElement('span');
    label.id = 'my-label';
    label.textContent = 'Full Name';
    document.body.appendChild(label);

    const field = input('text', { 'aria-labelledby': 'my-label' });
    expect(getAccessibleName(field)).toBe('Full Name');
  });

  it('returns concatenated names from aria-labelledby (multiple ids)', () => {
    const first = document.createElement('span');
    first.id = 'lbl-first';
    first.textContent = 'First';
    document.body.appendChild(first);

    const last = document.createElement('span');
    last.id = 'lbl-last';
    last.textContent = 'Last';
    document.body.appendChild(last);

    const field = input('text', { 'aria-labelledby': 'lbl-first lbl-last' });
    expect(getAccessibleName(field)).toBe('First Last');
  });

  it('skips missing ids in aria-labelledby', () => {
    const span = document.createElement('span');
    span.id = 'exists';
    span.textContent = 'Exists';
    document.body.appendChild(span);

    const field = input('text', { 'aria-labelledby': 'missing exists' });
    expect(getAccessibleName(field)).toBe('Exists');
  });

  it('returns name from aria-label', () => {
    const btn = el('button', { 'aria-label': 'Close dialog' });
    expect(getAccessibleName(btn)).toBe('Close dialog');
  });

  it('prefers aria-labelledby over aria-label', () => {
    const span = document.createElement('span');
    span.id = 'lbl';
    span.textContent = 'Labelledby text';
    document.body.appendChild(span);

    const btn = el('button', {
      'aria-labelledby': 'lbl',
      'aria-label': 'Aria-label text',
    });
    expect(getAccessibleName(btn)).toBe('Labelledby text');
  });

  it('returns name from label[for] on an input', () => {
    const label = document.createElement('label');
    label.setAttribute('for', 'my-input');
    label.textContent = 'Email address';
    document.body.appendChild(label);

    const field = input('email', { id: 'my-input' });
    document.body.appendChild(field);

    expect(getAccessibleName(field)).toBe('Email address');
  });

  it('returns name from wrapping <label>', () => {
    const label = document.createElement('label');
    label.textContent = 'Username';
    const field = input('text');
    label.appendChild(field);
    document.body.appendChild(label);

    expect(getAccessibleName(field)).toBe('Username');
  });

  it('returns "(decorative)" for img with empty alt=""', () => {
    const image = el('img', { alt: '' });
    expect(getAccessibleName(image)).toBe('(decorative)');
  });

  it('returns alt text for img with non-empty alt', () => {
    const image = el('img', { alt: 'A dog running on grass' });
    expect(getAccessibleName(image)).toBe('A dog running on grass');
  });

  it('returns name from placeholder for input without label', () => {
    const field = input('text', { placeholder: 'Search…' });
    expect(getAccessibleName(field)).toBe('Search…');
  });

  it('returns name from title attribute', () => {
    const div = el('div', { title: 'More options' });
    expect(getAccessibleName(div)).toBe('More options');
  });

  it('returns name from text content', () => {
    const btn = el('button');
    btn.textContent = 'Submit form';
    expect(getAccessibleName(btn)).toBe('Submit form');
  });

  it('truncates text content longer than 100 characters', () => {
    const div = el('div');
    div.textContent = 'a'.repeat(150);
    const name = getAccessibleName(div);
    expect(name).toHaveLength(101); // 100 chars + '…'
    expect(name.endsWith('…')).toBe(true);
  });

  it('returns NO_NAME when no name can be computed', () => {
    const div = el('div');
    expect(getAccessibleName(div)).toBe(NO_NAME);
  });

  it('NO_NAME constant is "(no name)"', () => {
    expect(NO_NAME).toBe('(no name)');
  });

  it('returns NO_NAME for a button with no text, label, or aria attrs', () => {
    const btn = el('button');
    expect(getAccessibleName(btn)).toBe(NO_NAME);
  });

  it('returns NO_NAME for an input with no label, placeholder, title, or aria attrs', () => {
    const field = input('text');
    expect(getAccessibleName(field)).toBe(NO_NAME);
  });
});
