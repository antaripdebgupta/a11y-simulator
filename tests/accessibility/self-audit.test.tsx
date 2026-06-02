/// <reference types="chrome" />

import { act } from 'react';
import { render, fireEvent } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Result } from 'axe-core';
import axe from 'axe-core';
import { Popup } from '../../src/popup/Popup';
import { SidePanel } from '../../src/sidepanel/SidePanel';

function formatViolations(violations: Result[]): string {
  if (violations.length === 0) return '';
  const lines = violations.map(
    (v) =>
      `  [${v.impact ?? 'unknown'}] ${v.id}: ${v.help}\n` +
      `    Help URL: ${v.helpUrl}\n` +
      v.nodes
        .slice(0, 3)
        .map((n) => `    Node: ${n.html.slice(0, 120)}`)
        .join('\n'),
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
    },
  );
});

describe('Self-audit: Popup', () => {
  it('has zero axe violations in default state (all toggles off)', async () => {
    const { container } = render(<Popup />);
    await assertNoViolations(container);
  });

  it('has zero axe violations with all feature toggles switched on', async () => {
    const { container, getByLabelText } = render(<Popup />);

    const labels = [
      'Toggle WCAG Scanner',
      'Toggle Tab Order',
      'Toggle Screen Reader',
      'Toggle Keyboard Only',
    ];

    for (const label of labels) {
      await act(async () => {
        fireEvent.click(getByLabelText(label));
      });
    }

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
});
