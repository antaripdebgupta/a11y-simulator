import type { BrowserContext, Worker } from '@playwright/test';
import { EXTENSION_PATHS, TIMEOUTS } from '../constants';
import { MessageType } from '../../src/shared/messages';

/**
 * Resolves the extension's MV3 service worker, re-acquiring it if it was
 * suspended or restarted.
 */
export async function getServiceWorker(context: BrowserContext): Promise<Worker> {
  const isExtWorker = (w: Worker): boolean =>
    w.url().startsWith('chrome-extension://') && w.url().endsWith(EXTENSION_PATHS.serviceWorker);

  const existing = context.serviceWorkers().find(isExtWorker);
  if (existing) {
    return existing;
  }

  return await context.waitForEvent('serviceworker', {
    predicate: isExtWorker,
    timeout: TIMEOUTS.serviceWorker,
  });
}

/** Extracts the dynamic Chrome extension ID from the service worker URL. */
export function getExtensionIdFromWorker(worker: Worker): string {
  const host = new URL(worker.url()).hostname;
  if (!host) {
    throw new Error(`[service-worker] Could not derive extensionId from URL: ${worker.url()}`);
  }
  return host;
}

/** Builds a chrome-extension://<id>/<path> URL from verified EXTENSION_PATHS. */
export function getExtensionUrl(extensionId: string, target: keyof typeof EXTENSION_PATHS): string {
  return `chrome-extension://${extensionId}/${EXTENSION_PATHS[target]}`;
}

/** Finds the Chrome tab ID matching an exact URL or URL prefix via the service worker. */
export async function findTabIdByUrl(context: BrowserContext, urlMatch: string): Promise<number> {
  const sw = await getServiceWorker(context);
  const tabId = await sw.evaluate(async (target: string) => {
    const tabs = await chrome.tabs.query({});
    const match = tabs.find((t) => t.url === target || (t.url?.startsWith(target) ?? false));
    return match?.id ?? null;
  }, urlMatch);

  if (typeof tabId !== 'number' || tabId <= 0) {
    throw new Error(`[findTabIdByUrl] No tab found matching "${urlMatch}"`);
  }
  return tabId;
}

/** Activates a specific tab so chrome.tabs.query({ active: true }) resolves to it. */
export async function activateTab(context: BrowserContext, tabId: number): Promise<void> {
  const sw = await getServiceWorker(context);
  await sw.evaluate(async (id: number) => {
    await chrome.tabs.update(id, { active: true });
  }, tabId);
}

/** Triggers a WCAG axe scan on a specific tab via the content script / service worker. */
export async function triggerScanOnTab(
  context: BrowserContext,
  tabId: number
): Promise<{ violations: unknown[]; needsReview?: unknown[] }> {
  const sw = await getServiceWorker(context);
  return await sw.evaluate(
    async ({ id, msgType }: { id: number; msgType: string }) => {
      // chrome.tabs.sendMessage response is untyped inside serviceWorker.evaluate
      const res: any = await chrome.tabs.sendMessage(id, {
        type: msgType,
        payload: { tabId: id },
      });
      return {
        violations: Array.isArray(res?.violations) ? res.violations : [],
        needsReview: Array.isArray(res?.needsReview) ? res.needsReview : [],
      };
    },
    { id: tabId, msgType: MessageType.REQUEST_AXE_SCAN }
  );
}

/** Triggers a full content-script scan + VIOLATION_COUNT reporting on a tab (src/content/index.ts:690). */
export async function runFullScanOnTab(context: BrowserContext, tabId: number): Promise<void> {
  const sw = await getServiceWorker(context);
  await sw.evaluate(async (id: number) => {
    await chrome.tabs.sendMessage(id, { type: 'RUN_SCAN' });
  }, tabId);
}

/** Reads the extension action badge text for a given tab ID. */
export async function getBadgeText(context: BrowserContext, tabId: number): Promise<string> {
  const sw = await getServiceWorker(context);
  return await sw.evaluate(async (id: number) => {
    return await chrome.action.getBadgeText({ tabId: id });
  }, tabId);
}

/** Sends a runtime message to a specific tab's content script from the service worker. */
export async function sendMessageToTab<TResponse = unknown>(
  context: BrowserContext,
  tabId: number,
  message: { type: string; payload?: unknown }
): Promise<TResponse> {
  const sw = await getServiceWorker(context);
  return (await sw.evaluate(
    async ({ id, msg }: { id: number; msg: { type: string; payload?: unknown } }) => {
      return await chrome.tabs.sendMessage(id, msg);
    },
    { id: tabId, msg: message }
  )) as TResponse;
}

/** Lists all open Chrome tab URLs via the service worker (used to assert zero leaked crawl tabs). */
export async function listOpenTabUrls(context: BrowserContext): Promise<string[]> {
  const sw = await getServiceWorker(context);
  return await sw.evaluate(async () => {
    const tabs = await chrome.tabs.query({});
    return tabs.map((t) => t.url ?? '');
  });
}

/** Stops the MV3 service worker via CDP and wakes it again to test SW lifecycle resilience. */
export async function stopAndRestartServiceWorker(
  context: BrowserContext,
  extensionId: string
): Promise<Worker> {
  const wakePage = await context.newPage();
  try {
    await wakePage.goto(getExtensionUrl(extensionId, 'popup'));
    const cdp = await context.newCDPSession(wakePage);
    try {
      await cdp.send('ServiceWorker.enable');
      await cdp.send('ServiceWorker.stopAllWorkers');
    } finally {
      await cdp.detach().catch(() => {});
    }

    const pingOk = await wakePage.evaluate(async () => {
      // chrome.runtime.sendMessage response is untyped in browser context
      const res: any = await chrome.runtime.sendMessage({ type: 'PING_SW' });
      return res?.alive === true;
    });
    if (!pingOk) {
      throw new Error('[stopAndRestartServiceWorker] PING_SW did not return alive:true');
    }
  } finally {
    await wakePage.close();
  }

  return await getServiceWorker(context);
}
