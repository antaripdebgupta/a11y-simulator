/**
 * Platform detection and cross-browser API abstraction.
 * Import IS_FIREFOX anywhere you need browser-conditional logic.
 * Never use IS_FIREFOX for feature differences — only API differences.
 */

export const IS_FIREFOX: boolean = (() => {
  try {
    // Works in popup, sidepanel, content script
    if (typeof navigator !== 'undefined') {
      return navigator.userAgent.includes('Firefox');
    }
    // Service worker fallback — check chrome.runtime
    // Firefox service workers expose browser namespace
    if (typeof (globalThis as Record<string, unknown>).browser !== 'undefined') {
      return true;
    }
    return false;
  } catch {
    return false;
  }
})();

export const BUILD_TARGET: 'chrome' | 'firefox' =
  typeof __BUILD_TARGET__ !== 'undefined' ? __BUILD_TARGET__ : 'chrome';

/**
 * Open the side panel (Chrome) or sidebar (Firefox).
 * Call this instead of chrome.sidePanel.open() everywhere.
 */
export async function openSidePanel(tabId: number): Promise<void> {
  if (IS_FIREFOX) {
    try {
      const g = globalThis as any;
      const b = g.browser || g.chrome;
      if (b?.sidebarAction?.open) {
        await new Promise<void>((resolve, reject) => {
          try {
            const res = b.sidebarAction.open();
            if (res && typeof res.then === 'function') {
              res.then(() => resolve(), reject);
            } else {
              resolve();
            }
          } catch (e) {
            reject(e);
          }
        });
      } else if (b?.sidebarAction?.toggle) {
        await b.sidebarAction.toggle();
      } else if (g.chrome?.sidePanel?.open) {
        await g.chrome.sidePanel.open({ tabId });
      }
    } catch (err) {
      console.warn('[A11y] Failed to open Firefox sidebar:', err);
    }
  } else {
    await chrome.sidePanel.open({ tabId });
  }
}

/**
 * Set the badge text on the extension action icon.
 * Identical API in both browsers — provided for consistency.
 */
export function setBadgeText(text: string): void {
  chrome.action.setBadgeText({ text });
}

export function setBadgeColor(color: string): void {
  chrome.action.setBadgeBackgroundColor({ color });
}
