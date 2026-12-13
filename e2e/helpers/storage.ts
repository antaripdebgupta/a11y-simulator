import type { BrowserContext } from '@playwright/test';
import { getServiceWorker } from './service-worker';

export interface ExtensionStorage {
  getLocal<T = Record<string, unknown>>(keys?: string | string[] | null): Promise<T>;
  setLocal(items: Record<string, unknown>): Promise<void>;
  removeLocal(keys: string | string[]): Promise<void>;
  getSync<T = Record<string, unknown>>(keys?: string | string[] | null): Promise<T>;
  setSync(items: Record<string, unknown>): Promise<void>;
  clearAll(): Promise<void>;
  seedCleanState(overrides?: {
    local?: Record<string, unknown>;
    sync?: Record<string, unknown>;
  }): Promise<void>;
  dumpAll(): Promise<{ local: Record<string, unknown>; sync: Record<string, unknown> }>;
}

/**
 * Isolates all chrome.storage.local and chrome.storage.sync operations behind
 * a re-acquirable service worker handle.
 */
export function createExtensionStorage(context: BrowserContext): ExtensionStorage {
  const withSwRetry = async <T>(
    fn: (sw: Awaited<ReturnType<typeof getServiceWorker>>) => Promise<T>
  ): Promise<T> => {
    try {
      const sw = await getServiceWorker(context);
      return await fn(sw);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Service worker restarted') || msg.includes('Target closed')) {
        const sw = await getServiceWorker(context);
        return await fn(sw);
      }
      throw err;
    }
  };

  const getLocal = async <T = Record<string, unknown>>(
    keys?: string | string[] | null
  ): Promise<T> => {
    return (await withSwRetry((sw) =>
      sw.evaluate(async (k: string | string[] | null) => {
        if (k === null) {
          return await chrome.storage.local.get();
        }
        return await chrome.storage.local.get<Record<string, unknown>>(k);
      }, keys ?? null)
    )) as T;
  };

  const setLocal = async (items: Record<string, unknown>): Promise<void> => {
    await withSwRetry((sw) =>
      sw.evaluate(async (data: Record<string, unknown>) => {
        await chrome.storage.local.set(data);
      }, items)
    );
  };

  const removeLocal = async (keys: string | string[]): Promise<void> => {
    await withSwRetry((sw) =>
      sw.evaluate(async (k: string | string[]) => {
        await chrome.storage.local.remove(k);
      }, keys)
    );
  };

  const getSync = async <T = Record<string, unknown>>(
    keys?: string | string[] | null
  ): Promise<T> => {
    return (await withSwRetry((sw) =>
      sw.evaluate(async (k: string | string[] | null) => {
        if (k === null) {
          return await chrome.storage.sync.get();
        }
        return await chrome.storage.sync.get<Record<string, unknown>>(k);
      }, keys ?? null)
    )) as T;
  };

  const setSync = async (items: Record<string, unknown>): Promise<void> => {
    await withSwRetry((sw) =>
      sw.evaluate(async (data: Record<string, unknown>) => {
        await chrome.storage.sync.set(data);
      }, items)
    );
  };

  const clearAll = async (): Promise<void> => {
    await withSwRetry((sw) =>
      sw.evaluate(async () => {
        await Promise.all([chrome.storage.local.clear(), chrome.storage.sync.clear()]);
      })
    );
  };

  const seedCleanState = async (overrides?: {
    local?: Record<string, unknown>;
    sync?: Record<string, unknown>;
  }): Promise<void> => {
    await clearAll();
    await setLocal({ onboarding_complete: true, ...(overrides?.local ?? {}) });
    if (overrides?.sync && Object.keys(overrides.sync).length > 0) {
      await setSync(overrides.sync);
    }
  };

  const dumpAll = async (): Promise<{
    local: Record<string, unknown>;
    sync: Record<string, unknown>;
  }> => {
    const [local, sync] = await Promise.all([getLocal(), getSync()]);
    return { local, sync };
  };

  return {
    getLocal,
    setLocal,
    removeLocal,
    getSync,
    setSync,
    clearAll,
    seedCleanState,
    dumpAll,
  };
}
