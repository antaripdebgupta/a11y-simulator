import type { Page } from '@playwright/test';

/**
 * Installs an in-page navigator.clipboard.writeText spy that records written
 * text (or rejects with NotAllowedError when deny=true).
 */
export async function installClipboardStub(
  page: Page,
  options: { deny?: boolean } = {}
): Promise<void> {
  const deny = options.deny === true;
  await page.evaluate((shouldDeny: boolean) => {
    const g = window as unknown as { __e2eClipboardWrites?: string[] };
    g.__e2eClipboardWrites = [];

    const stub = {
      writeText: async (text: string): Promise<void> => {
        if (shouldDeny) {
          throw new DOMException('Clipboard write denied', 'NotAllowedError');
        }
        g.__e2eClipboardWrites?.push(text);
      },
      readText: async (): Promise<string> => {
        const list = g.__e2eClipboardWrites ?? [];
        return list[list.length - 1] ?? '';
      },
    };

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: stub,
    });
  }, deny);
}

/** Returns all strings written to the stubbed clipboard on this page. */
export async function getClipboardWrites(page: Page): Promise<string[]> {
  return await page.evaluate(() => {
    const g = window as unknown as { __e2eClipboardWrites?: string[] };
    return g.__e2eClipboardWrites ?? [];
  });
}
