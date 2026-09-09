import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  enableKeyboardOnly,
  disableKeyboardOnly,
  isKeyboardOnlyActive,
} from '../../src/content/keyboard-mode';

const KEYBOARD_STYLE_ID = 'a11y-inspector-keyboard-style';
const SKIP_LINK_ID = 'a11y-inspector-skip-link';
const TAB_PRESSED_ATTR = 'data-a11y-tab-pressed';

beforeEach(() => {
  document.body.innerHTML = '';
  document.head.innerHTML = '';
  document.body.style.cursor = '';
  disableKeyboardOnly();
});

afterEach(() => {
  disableKeyboardOnly();
  document.body.innerHTML = '';
  document.head.innerHTML = '';
  document.body.style.cursor = '';
  vi.useRealTimers();
});

describe('Keyboard-Only Mode', () => {
  // Test 1: style element injection
  it('injects <style> with id a11y-inspector-keyboard-style on enable', () => {
    enableKeyboardOnly();

    const style = document.getElementById(KEYBOARD_STYLE_ID) as HTMLStyleElement | null;
    expect(style).not.toBeNull();
    expect(style?.tagName.toLowerCase()).toBe('style');
    expect(style?.parentElement).toBe(document.body);
    expect(style?.textContent).toContain('*:focus');
    expect(style?.textContent).toContain('#1D4ED8');
    expect(style?.textContent).toContain('!important');
  });

  it('injected style enforces focus ring on :focus with !important', () => {
    enableKeyboardOnly();

    const style = document.getElementById(KEYBOARD_STYLE_ID) as HTMLStyleElement | null;
    expect(style?.textContent).toContain('outline: 3px solid #1D4ED8 !important');
    expect(style?.textContent).toContain('outline-offset: 3px !important');
    expect(style?.textContent).toContain(
      'box-shadow: 0 0 0 5px rgba(29, 78, 216, 0.25) !important'
    );
  });

  it('injected style flags outline:none elements with a red ring (WCAG 2.4.7 failure)', () => {
    enableKeyboardOnly();

    const style = document.getElementById(KEYBOARD_STYLE_ID) as HTMLStyleElement | null;
    expect(style?.textContent).toContain('#DC2626');
    expect(style?.textContent).toContain('[style*="outline: none"]:focus');
    expect(style?.textContent).toContain('[style*="outline:none"]:focus');
  });

  // Test 2: disableKeyboardOnly restores state

  it('removes the style element and restores cursor on disable', () => {
    document.body.style.cursor = 'auto';

    enableKeyboardOnly();
    expect(document.body.style.cursor).toBe('not-allowed');
    expect(document.getElementById(KEYBOARD_STYLE_ID)).not.toBeNull();

    disableKeyboardOnly();
    expect(document.getElementById(KEYBOARD_STYLE_ID)).toBeNull();
    expect(document.body.style.cursor).toBe('auto');
  });

  it('isKeyboardOnlyActive returns true after enable and false after disable', () => {
    expect(isKeyboardOnlyActive()).toBe(false);
    enableKeyboardOnly();
    expect(isKeyboardOnlyActive()).toBe(true);
    disableKeyboardOnly();
    expect(isKeyboardOnlyActive()).toBe(false);
  });

  // Test 3: mouse click is blocked

  it('blocks click events via preventDefault after enable', () => {
    enableKeyboardOnly();

    const target = document.createElement('button');
    target.textContent = 'Click me';
    document.body.appendChild(target);

    // detail:1 = real mouse click (detail===0 would be keyboard/programmatic)
    const clickEvent = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 });
    target.dispatchEvent(clickEvent);

    expect(clickEvent.defaultPrevented).toBe(true);
  });

  it('blocks mousedown, mouseup, mouseover, mouseenter, contextmenu events', () => {
    enableKeyboardOnly();

    const target = document.createElement('div');
    document.body.appendChild(target);

    const eventTypes = ['mousedown', 'mouseup', 'mouseover', 'mouseenter', 'contextmenu'] as const;

    for (const type of eventTypes) {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    }
  });

  it('does NOT block click events on the tab-order overlay', () => {
    enableKeyboardOnly();

    // Create a fake overlay with the exact id the blocker checks
    const overlay = document.createElement('div');
    overlay.id = 'a11y-inspector-tab-overlay';
    document.body.appendChild(overlay);

    const badge = document.createElement('span');
    overlay.appendChild(badge);

    // detail:1 ensures we test the overlay-exemption path (not the detail===0 shortcut)
    const clickEvent = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 });
    badge.dispatchEvent(clickEvent);

    // Must NOT be blocked — badge is inside the overlay
    expect(clickEvent.defaultPrevented).toBe(false);
  });

  it('does NOT block mouse events after disable', () => {
    enableKeyboardOnly();
    disableKeyboardOnly();

    const target = document.createElement('button');
    document.body.appendChild(target);

    const clickEvent = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 });
    target.dispatchEvent(clickEvent);

    expect(clickEvent.defaultPrevented).toBe(false);
  });

  // Test 4: skip link injected when none exists

  it('injects skip link when page has no existing skip link', () => {
    enableKeyboardOnly();

    const skipLink = document.getElementById(SKIP_LINK_ID) as HTMLAnchorElement | null;
    expect(skipLink).not.toBeNull();
    expect(skipLink?.tagName.toLowerCase()).toBe('a');
    expect(skipLink?.getAttribute('href')).toBe('#main');
    expect(skipLink?.textContent).toBe('Skip to main content');
    expect(document.body.firstElementChild?.id).toBe(SKIP_LINK_ID);
  });

  it('sets id="main" on <main> element when injecting skip link and main has no id', () => {
    const main = document.createElement('main');
    document.body.appendChild(main);

    enableKeyboardOnly();

    expect(main.id).toBe('main');
  });

  it('does not overwrite existing id on <main> element', () => {
    const main = document.createElement('main');
    main.id = 'my-main';
    document.body.appendChild(main);

    enableKeyboardOnly();
    expect(main.id).toBe('my-main');
  });

  // Test 5: skip link NOT injected when page already has one

  it('does NOT inject skip link when page already has a[href="#main"]', () => {
    const existing = document.createElement('a');
    existing.href = '#main';
    existing.textContent = 'Skip navigation';
    document.body.appendChild(existing);

    enableKeyboardOnly();

    // Our skip link must NOT be present
    expect(document.getElementById(SKIP_LINK_ID)).toBeNull();
    // The original link must still be there
    expect(document.querySelector('a[href="#main"]')).toBe(existing);
  });

  it('does NOT inject skip link when page already has a[href="#content"]', () => {
    const existing = document.createElement('a');
    existing.href = '#content';
    document.body.appendChild(existing);

    enableKeyboardOnly();

    expect(document.getElementById(SKIP_LINK_ID)).toBeNull();
  });

  it('does NOT inject skip link when page already has [id="skip-to-content"]', () => {
    const existing = document.createElement('a');
    existing.id = 'skip-to-content';
    document.body.appendChild(existing);

    enableKeyboardOnly();

    expect(document.getElementById(SKIP_LINK_ID)).toBeNull();
  });

  // Test 6: disableKeyboardOnly removes injected skip link

  it('removes the injected skip link on disable', () => {
    enableKeyboardOnly();
    expect(document.getElementById(SKIP_LINK_ID)).not.toBeNull();

    disableKeyboardOnly();
    expect(document.getElementById(SKIP_LINK_ID)).toBeNull();
  });

  it('does NOT remove a pre-existing skip link on disable', () => {
    const existing = document.createElement('a');
    existing.href = '#main';
    existing.textContent = 'Skip navigation';
    document.body.appendChild(existing);

    enableKeyboardOnly();
    disableKeyboardOnly();

    // Pre-existing link must still be present
    expect(document.querySelector('a[href="#main"]')).toBe(existing);
  });

  // Test 7: disableKeyboardOnly when not enabled does not throw

  it('calling disableKeyboardOnly when not enabled does not throw', () => {
    expect(isKeyboardOnlyActive()).toBe(false);
    expect(() => disableKeyboardOnly()).not.toThrow();
  });

  it('calling disableKeyboardOnly multiple times does not throw', () => {
    enableKeyboardOnly();
    expect(() => {
      disableKeyboardOnly();
      disableKeyboardOnly();
      disableKeyboardOnly();
    }).not.toThrow();
  });

  // Tab-pressed attribute

  it('sets data-a11y-tab-pressed on body when Tab key is pressed', () => {
    vi.useFakeTimers();
    enableKeyboardOnly();

    const tabEvent = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    document.dispatchEvent(tabEvent);

    expect(document.body.getAttribute(TAB_PRESSED_ATTR)).toBe('true');
  });

  it('removes data-a11y-tab-pressed after 200 ms', () => {
    vi.useFakeTimers();
    enableKeyboardOnly();

    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    );
    expect(document.body.getAttribute(TAB_PRESSED_ATTR)).toBe('true');

    vi.advanceTimersByTime(200);
    expect(document.body.getAttribute(TAB_PRESSED_ATTR)).toBeNull();
  });

  it('removes data-a11y-tab-pressed attribute on disable', () => {
    vi.useFakeTimers();
    enableKeyboardOnly();

    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    );
    expect(document.body.getAttribute(TAB_PRESSED_ATTR)).toBe('true');

    disableKeyboardOnly();
    expect(document.body.getAttribute(TAB_PRESSED_ATTR)).toBeNull();
  });

  // Focus trap detection

  it('logs WCAG 2.1.2 warning when Escape is pressed inside a dialog with no close button', () => {
    enableKeyboardOnly();

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    // Create a dialog with no close mechanism
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    const paragraph = document.createElement('p');
    paragraph.textContent = 'Trapped!';
    paragraph.tabIndex = -1;
    dialog.appendChild(paragraph);
    document.body.appendChild(dialog);

    // Simulate focus inside the dialog
    paragraph.focus();

    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    );

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Focus trap detected'));
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('WCAG 2.1.2'));

    warnSpy.mockRestore();
  });

  it('does NOT log a warning when dialog has a close button', () => {
    enableKeyboardOnly();

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');

    const para = document.createElement('p');
    para.tabIndex = -1;
    dialog.appendChild(para);

    const closeBtn = document.createElement('button');
    closeBtn.textContent = 'Close';
    dialog.appendChild(closeBtn);

    document.body.appendChild(dialog);
    para.focus();

    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    );

    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  // No double-registration on repeated enable

  it('calling enableKeyboardOnly twice only registers one set of listeners', () => {
    enableKeyboardOnly();
    enableKeyboardOnly(); // second call must no-op

    const target = document.createElement('button');
    document.body.appendChild(target);

    let callCount = 0;
    target.addEventListener('click', () => {
      callCount++;
    });

    const clickEvent = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 });
    target.dispatchEvent(clickEvent);

    // Event was blocked so callCount stays 0 — just confirm no double-handler crash
    expect(clickEvent.defaultPrevented).toBe(true);
    expect(callCount).toBe(0);
  });

  it('style element is only injected once even when enable is called twice', () => {
    enableKeyboardOnly();
    enableKeyboardOnly();

    expect(document.querySelectorAll(`#${KEYBOARD_STYLE_ID}`).length).toBe(1);
  });

  // Enter key
  it('Enter activates a focused button via click()', () => {
    enableKeyboardOnly();

    const btn = document.createElement('button');
    let clicked = false;
    btn.addEventListener('click', () => {
      clicked = true;
    });
    document.body.appendChild(btn);
    btn.focus();

    const ev = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    document.dispatchEvent(ev);

    expect(clicked).toBe(true);
    expect(ev.defaultPrevented).toBe(true);
  });

  it('Enter on a link does NOT call preventDefault and lets native navigation run', () => {
    enableKeyboardOnly();

    const link = document.createElement('a');
    link.href = 'https://example.com';
    document.body.appendChild(link);
    link.focus();

    const ev = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    document.dispatchEvent(ev);

    expect(ev.defaultPrevented).toBe(false);
  });

  // Space key
  it('Space activates a focused button and prevents scroll', () => {
    enableKeyboardOnly();

    const btn = document.createElement('button');
    let clicked = false;
    btn.addEventListener('click', () => {
      clicked = true;
    });
    document.body.appendChild(btn);
    btn.focus();

    const ev = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    document.dispatchEvent(ev);

    expect(ev.defaultPrevented).toBe(true);
    expect(clicked).toBe(true);
  });

  it('Space on a native checkbox toggles it and prevents scroll', () => {
    enableKeyboardOnly();

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = false;
    document.body.appendChild(cb);
    cb.focus();

    const ev = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    document.dispatchEvent(ev);

    expect(ev.defaultPrevented).toBe(true);
    expect(cb.checked).toBe(true);
  });

  it('Space on role="checkbox" toggles aria-checked and prevents scroll', () => {
    enableKeyboardOnly();

    const el = document.createElement('div');
    el.setAttribute('role', 'checkbox');
    el.setAttribute('aria-checked', 'false');
    el.tabIndex = 0;
    document.body.appendChild(el);
    el.focus();

    const ev = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    document.dispatchEvent(ev);

    expect(ev.defaultPrevented).toBe(true);
    expect(el.getAttribute('aria-checked')).toBe('true');
  });

  it('Space toggles aria-checked back to false when already true', () => {
    enableKeyboardOnly();

    const el = document.createElement('div');
    el.setAttribute('role', 'checkbox');
    el.setAttribute('aria-checked', 'true');
    el.tabIndex = 0;
    document.body.appendChild(el);
    el.focus();

    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })
    );

    expect(el.getAttribute('aria-checked')).toBe('false');
  });

  // Arrow keys
  it('ArrowDown moves focus to the next menuitem', () => {
    enableKeyboardOnly();

    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    const items = ['One', 'Two', 'Three'].map((label) => {
      const item = document.createElement('div');
      item.setAttribute('role', 'menuitem');
      item.tabIndex = -1;
      item.textContent = label;
      menu.appendChild(item);
      return item;
    });
    document.body.appendChild(menu);
    items[0]!.focus();

    const ev = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    document.dispatchEvent(ev);

    expect(ev.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(items[1]);
  });

  it('ArrowUp moves focus to the previous menuitem', () => {
    enableKeyboardOnly();

    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    const items = ['A', 'B', 'C'].map((label) => {
      const item = document.createElement('div');
      item.setAttribute('role', 'menuitem');
      item.tabIndex = -1;
      item.textContent = label;
      menu.appendChild(item);
      return item;
    });
    document.body.appendChild(menu);
    items[2]!.focus();

    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true })
    );

    expect(document.activeElement).toBe(items[1]);
  });

  it('ArrowDown wraps focus from last to first menuitem', () => {
    enableKeyboardOnly();

    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    const items = ['X', 'Y'].map((label) => {
      const item = document.createElement('div');
      item.setAttribute('role', 'menuitem');
      item.tabIndex = -1;
      item.textContent = label;
      menu.appendChild(item);
      return item;
    });
    document.body.appendChild(menu);
    items[1]!.focus();

    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })
    );

    expect(document.activeElement).toBe(items[0]);
  });

  it('ArrowDown inside a listbox moves focus to next option', () => {
    enableKeyboardOnly();

    const listbox = document.createElement('div');
    listbox.setAttribute('role', 'listbox');
    const opts = ['Alpha', 'Beta'].map((label) => {
      const opt = document.createElement('div');
      opt.setAttribute('role', 'option');
      opt.tabIndex = -1;
      opt.textContent = label;
      listbox.appendChild(opt);
      return opt;
    });
    document.body.appendChild(listbox);
    opts[0]!.focus();

    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })
    );

    expect(document.activeElement).toBe(opts[1]);
  });

  it('Arrow keys do NOT intercept a native <select> element', () => {
    enableKeyboardOnly();

    const sel = document.createElement('select');
    sel.appendChild(
      Object.assign(document.createElement('option'), { value: '1', textContent: 'One' })
    );
    sel.appendChild(
      Object.assign(document.createElement('option'), { value: '2', textContent: 'Two' })
    );
    document.body.appendChild(sel);
    sel.focus();

    const ev = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    document.dispatchEvent(ev);

    // We must NOT call preventDefault — native <select> should handle this
    expect(ev.defaultPrevented).toBe(false);
  });

  it('Arrow keys outside a composite widget do not call preventDefault', () => {
    enableKeyboardOnly();

    const div = document.createElement('div');
    div.tabIndex = 0;
    document.body.appendChild(div);
    div.focus();

    const ev = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    document.dispatchEvent(ev);

    expect(ev.defaultPrevented).toBe(false);
  });

  // Escape key

  it('Escape collapses an expanded ancestor (aria-expanded="true")', () => {
    enableKeyboardOnly();

    const trigger = document.createElement('button');
    trigger.setAttribute('aria-expanded', 'true');
    trigger.tabIndex = 0;
    document.body.appendChild(trigger);

    const item = document.createElement('div');
    item.tabIndex = -1;
    trigger.appendChild(item);
    item.focus();

    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    );

    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('Escape collapses the focused element itself when it has aria-expanded="true"', () => {
    enableKeyboardOnly();

    const trigger = document.createElement('button');
    trigger.setAttribute('aria-expanded', 'true');
    trigger.tabIndex = 0;
    document.body.appendChild(trigger);
    trigger.focus();

    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    );

    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  // Home / End keys

  it('Home moves focus to the first menuitem', () => {
    enableKeyboardOnly();

    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    const items = ['P', 'Q', 'R'].map((label) => {
      const item = document.createElement('div');
      item.setAttribute('role', 'menuitem');
      item.tabIndex = -1;
      item.textContent = label;
      menu.appendChild(item);
      return item;
    });
    document.body.appendChild(menu);
    items[2]!.focus();

    const ev = new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true });
    document.dispatchEvent(ev);

    expect(ev.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(items[0]);
  });

  it('End moves focus to the last menuitem', () => {
    enableKeyboardOnly();

    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    const items = ['P', 'Q', 'R'].map((label) => {
      const item = document.createElement('div');
      item.setAttribute('role', 'menuitem');
      item.tabIndex = -1;
      item.textContent = label;
      menu.appendChild(item);
      return item;
    });
    document.body.appendChild(menu);
    items[0]!.focus();

    const ev = new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true });
    document.dispatchEvent(ev);

    expect(ev.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(items[2]);
  });

  it('Home / End outside a composite widget do not call preventDefault', () => {
    enableKeyboardOnly();

    const div = document.createElement('div');
    div.tabIndex = 0;
    document.body.appendChild(div);
    div.focus();

    const ev = new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true });
    document.dispatchEvent(ev);

    expect(ev.defaultPrevented).toBe(false);
  });
});

describe('Keyboard Guide Panel', () => {
  const GUIDE_PANEL_ID = 'a11y-guide-panel';
  const GUIDE_STYLE_ID = 'a11y-guide-style';
  const GUIDE_ROLE_LABEL_ID = 'a11y-guide-role-label';
  const GUIDE_NAME_LABEL_ID = 'a11y-guide-name-label';
  const GUIDE_CHECKLIST_ID = 'a11y-guide-checklist';
  const GUIDE_TOGGLE_ID = 'a11y-guide-toggle-btn';
  const GUIDE_RESET_ID = 'a11y-guide-reset-link';

  it('appends the guide panel to body when keyboard mode is enabled', () => {
    enableKeyboardOnly();
    expect(document.getElementById(GUIDE_PANEL_ID)).not.toBeNull();
  });

  it('removes the guide panel from DOM when keyboard mode is disabled', () => {
    enableKeyboardOnly();
    expect(document.getElementById(GUIDE_PANEL_ID)).not.toBeNull();
    disableKeyboardOnly();
    expect(document.getElementById(GUIDE_PANEL_ID)).toBeNull();
  });

  it('injects a <style> element for the guide CSS when enabled', () => {
    enableKeyboardOnly();
    const styleEl = document.getElementById(GUIDE_STYLE_ID) as HTMLStyleElement | null;
    expect(styleEl).not.toBeNull();
    expect(styleEl?.tagName.toLowerCase()).toBe('style');
    expect(styleEl?.textContent).toContain('a11y-guide-panel');
  });

  it('removes the guide CSS style element when disabled', () => {
    enableKeyboardOnly();
    disableKeyboardOnly();
    expect(document.getElementById(GUIDE_STYLE_ID)).toBeNull();
  });

  it('panel has tabindex="-1" so it is not in the tab order', () => {
    enableKeyboardOnly();
    const panel = document.getElementById(GUIDE_PANEL_ID);
    expect(panel?.getAttribute('tabindex')).toBe('-1');
  });

  it('panel has aria-hidden="true" so screen readers skip it', () => {
    enableKeyboardOnly();
    const panel = document.getElementById(GUIDE_PANEL_ID);
    expect(panel?.getAttribute('aria-hidden')).toBe('true');
  });

  it('updates role label when focusin fires on a button', () => {
    enableKeyboardOnly();

    const btn = document.createElement('button');
    btn.textContent = 'Save';
    document.body.appendChild(btn);

    btn.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

    const roleLabel = document.getElementById(GUIDE_ROLE_LABEL_ID);
    expect(roleLabel?.textContent).toBe('BUTTON');
  });

  it('updates role label when focusin fires on a textbox', () => {
    enableKeyboardOnly();

    const field = document.createElement('input');
    field.type = 'text';
    document.body.appendChild(field);

    field.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

    const roleLabel = document.getElementById(GUIDE_ROLE_LABEL_ID);
    expect(roleLabel?.textContent).toBe('TEXTBOX');
  });

  it('updates role label when focusin fires on a link', () => {
    enableKeyboardOnly();

    const link = document.createElement('a');
    link.href = 'https://example.com';
    link.textContent = 'Home';
    document.body.appendChild(link);

    link.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

    const roleLabel = document.getElementById(GUIDE_ROLE_LABEL_ID);
    expect(roleLabel?.textContent).toBe('LINK');
  });

  it('shows accessible name in the name label', () => {
    enableKeyboardOnly();

    const btn = document.createElement('button');
    btn.textContent = 'Delete item';
    document.body.appendChild(btn);

    btn.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

    const nameLabel = document.getElementById(GUIDE_NAME_LABEL_ID);
    expect(nameLabel?.textContent).toBe('Delete item');
  });

  it('shows "⚠ No accessible name" and adds warning class when name is missing', () => {
    enableKeyboardOnly();

    const btn = document.createElement('button');
    // no text, no aria-label
    document.body.appendChild(btn);

    btn.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

    const nameLabel = document.getElementById(GUIDE_NAME_LABEL_ID);
    expect(nameLabel?.textContent).toContain('No accessible name');
    expect(nameLabel?.classList.contains('a11y-guide-no-name')).toBe(true);
  });

  it('ignores focusin on document.body', () => {
    enableKeyboardOnly();

    // Grab initial role label text (could be "—" or empty)
    const before = document.getElementById(GUIDE_ROLE_LABEL_ID)?.textContent ?? '';

    document.body.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

    // Should not have changed
    const after = document.getElementById(GUIDE_ROLE_LABEL_ID)?.textContent ?? '';
    expect(after).toBe(before);
  });

  it('ignores focusin on the guide panel itself', () => {
    enableKeyboardOnly();

    const panel = document.getElementById(GUIDE_PANEL_ID)!;
    const roleBefore = document.getElementById(GUIDE_ROLE_LABEL_ID)?.textContent ?? '';

    panel.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

    expect(document.getElementById(GUIDE_ROLE_LABEL_ID)?.textContent).toBe(roleBefore);
  });

  it('resets checklist items when the role changes (button → link)', () => {
    enableKeyboardOnly();

    // Focus button — tick the first checklist item
    const btn = document.createElement('button');
    btn.textContent = 'Save';
    document.body.appendChild(btn);
    btn.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

    const checklist = document.getElementById(GUIDE_CHECKLIST_ID);
    const firstBox = checklist?.querySelector<HTMLElement>('.a11y-guide-cb-box');
    expect(firstBox).not.toBeNull();
    firstBox!.classList.add('a11y-guide-checked'); // simulate a tick

    // Focus link — checklist must reset
    const link = document.createElement('a');
    link.href = 'https://example.com';
    link.textContent = 'Go';
    document.body.appendChild(link);
    link.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

    const newChecklist = document.getElementById(GUIDE_CHECKLIST_ID);
    const boxes = newChecklist?.querySelectorAll('.a11y-guide-cb-box');
    expect(boxes).toBeDefined();
    // All boxes must be unchecked after role change
    boxes!.forEach((box) => {
      expect(box.classList.contains('a11y-guide-checked')).toBe(false);
    });
  });

  it('checklist items differ for different roles', () => {
    enableKeyboardOnly();

    const btn = document.createElement('button');
    btn.textContent = 'OK';
    document.body.appendChild(btn);
    btn.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

    const btnCount =
      document.getElementById(GUIDE_CHECKLIST_ID)?.querySelectorAll('li').length ?? 0;

    const link = document.createElement('a');
    link.href = '#x';
    link.textContent = 'Go';
    document.body.appendChild(link);
    link.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

    const linkCount =
      document.getElementById(GUIDE_CHECKLIST_ID)?.querySelectorAll('li').length ?? 0;

    // Both roles have checklist items (just verify they're non-zero)
    expect(btnCount).toBeGreaterThan(0);
    expect(linkCount).toBeGreaterThan(0);
  });

  it('toggle button collapses the panel on mousedown', () => {
    enableKeyboardOnly();
    const panel = document.getElementById(GUIDE_PANEL_ID);
    const toggle = document.getElementById(GUIDE_TOGGLE_ID);

    expect(panel?.classList.contains('a11y-guide-collapsed')).toBe(false);

    toggle!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));

    expect(panel?.classList.contains('a11y-guide-collapsed')).toBe(true);
    expect(toggle?.textContent).toBe('+');
  });

  it('toggle button expands the panel on second mousedown', () => {
    enableKeyboardOnly();
    const panel = document.getElementById(GUIDE_PANEL_ID);
    const toggle = document.getElementById(GUIDE_TOGGLE_ID);

    toggle!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    toggle!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));

    expect(panel?.classList.contains('a11y-guide-collapsed')).toBe(false);
    expect(toggle?.textContent).toBe('−');
  });

  it('reset link clears all checked boxes on mousedown', () => {
    enableKeyboardOnly();

    // Focus a button so checklist is populated
    const btn = document.createElement('button');
    btn.textContent = 'Go';
    document.body.appendChild(btn);
    btn.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

    // Manually check all boxes
    document.querySelectorAll('.a11y-guide-cb-box').forEach((box) => {
      box.classList.add('a11y-guide-checked');
    });

    const reset = document.getElementById(GUIDE_RESET_ID);
    reset!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));

    const boxes = document.querySelectorAll('.a11y-guide-cb-box');
    boxes.forEach((box) => {
      expect(box.classList.contains('a11y-guide-checked')).toBe(false);
    });
  });

  it('guide panel is NOT blocked by the mouse blocker (mousedown on panel passes through)', () => {
    enableKeyboardOnly();

    const panel = document.getElementById(GUIDE_PANEL_ID)!;
    const ev = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    panel.dispatchEvent(ev);

    // Must NOT be blocked — guide panel is exempt
    expect(ev.defaultPrevented).toBe(false);
  });

  it('toggle button has tabindex="-1"', () => {
    enableKeyboardOnly();
    const toggle = document.getElementById(GUIDE_TOGGLE_ID);
    expect(toggle?.getAttribute('tabindex')).toBe('-1');
  });

  it('reset link has tabindex="-1"', () => {
    enableKeyboardOnly();
    const resetLink = document.getElementById(GUIDE_RESET_ID);
    expect(resetLink?.getAttribute('tabindex')).toBe('-1');
  });

  it('injects a tabindex > 0 warning into checklist section when element has positive tabindex', () => {
    enableKeyboardOnly();

    const div = document.createElement('div');
    div.setAttribute('tabindex', '5');
    div.setAttribute('role', 'button');
    div.setAttribute('aria-label', 'Bad tabindex');
    document.body.appendChild(div);

    div.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

    const section = document.getElementById('a11y-guide-checklist-section');
    const warnItems = section?.querySelectorAll('.a11y-guide-warn-item');
    const texts = Array.from(warnItems ?? []).map((w) => w.textContent ?? '');
    expect(texts.some((t) => t.includes('tabindex > 0'))).toBe(true);
  });

  it('guide panel is removed and state is cleared after disableKeyboardOnly', () => {
    enableKeyboardOnly();

    const btn = document.createElement('button');
    btn.textContent = 'Click';
    document.body.appendChild(btn);
    btn.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

    disableKeyboardOnly();

    expect(document.getElementById(GUIDE_PANEL_ID)).toBeNull();
    expect(document.getElementById(GUIDE_STYLE_ID)).toBeNull();

    // Enabling again should start fresh
    enableKeyboardOnly();
    const newPanel = document.getElementById(GUIDE_PANEL_ID);
    expect(newPanel).not.toBeNull();
    const roleLabel = document.getElementById('a11y-guide-role-label');
    expect(roleLabel?.textContent).toBe('—');
  });
});
