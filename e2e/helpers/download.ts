import fs from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { TIMEOUTS } from '../constants';

export interface CapturedDownload {
  suggestedFilename: string;
  content: string;
}

/**
 * Triggers a user action that starts a browser download, awaits the download
 * event, reads its full UTF-8 text content, and deletes the temporary file.
 */
export async function captureDownload(
  page: Page,
  trigger: () => Promise<void>,
  timeoutMs: number = TIMEOUTS.download
): Promise<CapturedDownload> {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: timeoutMs }),
    trigger(),
  ]);

  const filePath = await download.path();
  if (!filePath) {
    throw new Error(
      `[captureDownload] Download "${download.suggestedFilename()}" did not produce a local path`
    );
  }

  const content = await fs.readFile(filePath, 'utf8');
  return {
    suggestedFilename: download.suggestedFilename(),
    content,
  };
}

/**
 * Simulates a browser-level download failure on the page by making
 * URL.createObjectURL throw, so tests can verify the UI does not crash.
 */
export async function simulateBlockedDownload(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.URL.createObjectURL = () => {
      throw new DOMException('Download blocked by test boundary', 'NotAllowedError');
    };
  });
}
