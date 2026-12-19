/// <reference types="chrome" />

import { act } from 'react';
import { render, fireEvent } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Result } from 'axe-core';
import axe from 'axe-core';
import { Popup } from '../../src/popup/Popup';
import { SidePanel } from '../../src/sidepanel/SidePanel';
import { AriaTreeTab } from '../../src/sidepanel/AriaTreeTab';

function formatViolations(violations: Result[]): string {
  if (violations.length === 0) return '';
  const lines = violations.map(
    (v) =>
      `  [${v.impact ?? 'unknown'}] ${v.id}: ${v.help}\n` +
      `    Help URL: ${v.helpUrl}\n` +
      v.nodes
        .slice(0, 3)
        .map((n) => `    Node: ${n.html.slice(0, 120)}`)
        .join('\n')
  );
  return `\n\nAccessibility violations found:\n${lines.join('\n\n')}`;
}

async function assertNoViolations(container: HTMLElement): Promise<void> {
  const results = await axe.run(container, {
    rules: {
      'color-contrast': { enabled: false },
      'scrollable-region-focusable': { enabled: false },
    },
  });

  expect(results.violations, formatViolations(results.violations)).toHaveLength(0);
}

beforeEach(() => {
  (globalThis.chrome as unknown as Record<string, unknown>).sidePanel = {
    open: vi.fn().mockResolvedValue(undefined),
  };

  vi.mocked(chrome.storage.local.get).mockImplementation(
    (_keys: unknown, callback?: (result: Record<string, unknown>) => void) => {
      if (callback) callback({});
      return Promise.resolve({});
    }
  );
});

describe('Self-audit: Popup', () => {
  it('has zero axe violations in default state (all toggles off)', async () => {
    const { container } = render(<Popup />);
    await assertNoViolations(container);
  });

  it('has zero axe violations with all feature toggles switched on', async () => {
    const { container, getByLabelText } = render(<Popup />);

    // Toggle main view features
    const mainLabels = ['Toggle Tab Order', 'Toggle Screen Reader', 'Toggle Keyboard Only'];

    for (const label of mainLabels) {
      await act(async () => {
        fireEvent.click(getByLabelText(label));
      });
    }

    // Switch to settings view and toggle WCAG Scanner
    await act(async () => {
      fireEvent.click(getByLabelText('Settings'));
    });

    await act(async () => {
      fireEvent.click(getByLabelText('Toggle WCAG Scanner'));
    });

    await assertNoViolations(container);
  });
});

describe('Self-audit: SidePanel', () => {
  it('has zero axe violations on the violations tab (default)', async () => {
    const { container } = render(<SidePanel />);
    await assertNoViolations(container);
  });

  it('has zero axe violations on the ARIA tree tab', async () => {
    const { container, getByRole } = render(<SidePanel />);

    // Switch to the ARIA tree tab
    await act(async () => {
      const ariaTreeTab = getByRole('tab', { name: /aria tree/i });
      fireEvent.click(ariaTreeTab);
    });

    await assertNoViolations(container);
  });

  it('has zero axe violations on the checklist tab', async () => {
    const { container, getByRole } = render(<SidePanel />);

    await act(async () => {
      const checklistTab = getByRole('tab', { name: /checklist/i });
      fireEvent.click(checklistTab);
    });

    await assertNoViolations(container);
  });

  it('has zero axe violations on the score tab', async () => {
    const { container, getByRole } = render(<SidePanel />);

    await act(async () => {
      const scoreTab = getByRole('tab', { name: /score/i });
      fireEvent.click(scoreTab);
    });

    await assertNoViolations(container);
  });

  it('has zero axe violations on the crawl tab', async () => {
    const { container, getByRole } = render(<SidePanel />);

    await act(async () => {
      const crawlTab = getByRole('tab', { name: /crawl/i });
      fireEvent.click(crawlTab);
    });

    await assertNoViolations(container);
  });

  it('has zero axe violations on a populated ARIA tree and supports roving tabindex Arrow navigation (A11Y-02)', async () => {
    (chrome.tabs.query as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (_queryInfo: unknown, cb?: (tabs: Array<{ id: number }>) => void) => {
        const tabs = [{ id: 1 }];
        if (typeof cb === 'function') cb(tabs);
        return Promise.resolve(tabs);
      }
    );
    vi.mocked(chrome.tabs.sendMessage).mockImplementation(((
      _tabId: number,
      msg: { type?: string }
    ) => {
      if (msg?.type === 'REQUEST_ARIA_TREE') {
        return Promise.resolve({
          tree: [
            {
              tagName: 'body',
              role: 'generic',
              name: '',
              depth: 0,
              hasIssue: false,
              selector: 'body',
              children: [
                {
                  tagName: 'main',
                  role: 'main',
                  name: 'Main Content',
                  depth: 1,
                  hasIssue: false,
                  selector: 'main',
                  children: [
                    {
                      tagName: 'button',
                      role: 'button',
                      name: 'Submit',
                      depth: 2,
                      hasIssue: true,
                      selector: 'button#submit',
                      children: [],
                    },
                  ],
                },
              ],
            },
          ],
        });
      }
      return Promise.resolve({ total: 0, mismatches: 0, active: false });
    }) as unknown as typeof chrome.tabs.sendMessage);

    const { container, findAllByRole } = render(
      <AriaTreeTab violations={[]} onHighlight={vi.fn()} />
    );

    const treeItems = await findAllByRole('treeitem');
    expect(treeItems.length).toBe(3);
    // Roving tabindex: only root item starts tabbable
    expect(treeItems[0]?.tabIndex).toBe(0);
    expect(treeItems[1]?.tabIndex).toBe(-1);

    // ArrowDown moves roving focus to second item
    await act(async () => {
      treeItems[0]?.focus();
      fireEvent.keyDown(treeItems[0]!, { key: 'ArrowDown' });
    });
    expect(treeItems[1]?.tabIndex).toBe(0);
    expect(document.activeElement).toBe(treeItems[1]);

    // Verify 0 nested-interactive or ARIA violations on populated tree
    await assertNoViolations(container);
  });
});
