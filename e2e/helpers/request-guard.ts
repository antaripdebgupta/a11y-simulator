import type { BrowserContext } from '@playwright/test';

const ALLOWED_PROTOCOLS = new Set(['chrome-extension:', 'chrome:', 'about:', 'data:', 'blob:']);

const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export interface RequestGuard {
  getBlockedRequests(): string[];
  reset(): void;
}

/**
 * Installs a context-level route guard that blocks and records any request
 * targeting an external (non-localhost) origin.
 */
export async function installLocalhostRequestGuard(context: BrowserContext): Promise<RequestGuard> {
  const blocked: string[] = [];

  await context.route('**/*', async (route) => {
    const urlStr = route.request().url();
    try {
      const parsed = new URL(urlStr);
      if (ALLOWED_PROTOCOLS.has(parsed.protocol) || ALLOWED_HOSTS.has(parsed.hostname)) {
        await route.continue();
        return;
      }
    } catch {
      // Unparseable URL — fall through to block
    }

    blocked.push(urlStr);
    await route.abort('blockedbyclient');
  });

  return {
    getBlockedRequests(): string[] {
      return [...blocked];
    },
    reset(): void {
      blocked.length = 0;
    },
  };
}
