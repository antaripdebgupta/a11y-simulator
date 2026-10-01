/// <reference types="chrome" />

import { act } from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { SidePanel } from '../../src/sidepanel/SidePanel';

beforeEach(() => {
  vi.clearAllMocks();
  (globalThis.chrome as unknown as Record<string, unknown>).tabs = {
    query: vi.fn().mockResolvedValue([{ id: 1, url: 'chrome://extensions/' }]),
  };
  (globalThis.chrome as unknown as Record<string, unknown>).storage = {
    local: {
      get: vi.fn().mockResolvedValue({}),
    },
    onChanged: {
      addListener: vi.fn(),
      removeListener: vi.fn(),
    },
  };
  (globalThis.chrome as unknown as Record<string, unknown>).runtime = {
    sendMessage: vi.fn().mockResolvedValue({ violations: [] }),
    onMessage: {
      addListener: vi.fn(),
      removeListener: vi.fn(),
    },
  };
});

describe('SidePanel: Unscannable / Blocked URLs', () => {
  it('renders blocked state when tab URL is chrome://extensions/', async () => {
    let container: HTMLElement;
    await act(async () => {
      const res = render(<SidePanel />);
      container = res.container;
    });

    expect(screen.getByText('This page cannot be scanned')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Browser internal pages are not accessible to the scanner. Navigate to a regular website and re-open the panel.'
      )
    ).toBeInTheDocument();

    const rescanBtn = screen.getByRole('button', { name: /re-scan page/i });
    expect(rescanBtn).toBeDisabled();

    const blockedContainer = container!.querySelector('.empty-state--blocked');
    expect(blockedContainer).toBeInTheDocument();
  });

  it('renders normal empty state with updated subtitle on scannable pages', async () => {
    vi.mocked(chrome.tabs.query as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 2, url: 'https://example.com' } as chrome.tabs.Tab,
    ]);

    await act(async () => {
      render(<SidePanel />);
    });

    expect(screen.getByText('No violations found')).toBeInTheDocument();
    expect(
      screen.getByText('Automated checks passed — manual testing is still required.')
    ).toBeInTheDocument();
  });
});
