import type { Message } from './messages';

const isConnectionError = (error: unknown): boolean => {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    msg.includes('Could not establish connection') ||
    msg.includes('Receiving end does not exist') ||
    msg.includes('No tab with id')
  );
};

export const sendToTab = async <T = unknown>(
  tabId: number,
  message: Message
): Promise<T | null> => {
  try {
    const response = await chrome.tabs.sendMessage(tabId, message);
    return response as T;
  } catch (error) {
    if (!isConnectionError(error)) {
      console.error('Error sending message to tab:', error);
    }
    return null;
  }
};

export const getActiveWebTab = async (): Promise<chrome.tabs.Tab | null> => {
  const tabs = await chrome.tabs.query({});
  const webTabs = tabs.filter(
    (candidate) =>
      typeof candidate.url === 'string' &&
      /^(https?:\/\/|file:\/\/|about:)/.test(candidate.url) &&
      typeof candidate.id === 'number'
  );
  return (
    webTabs.find((candidate) => candidate.active) ??
    webTabs.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0] ??
    tabs.find((candidate) => candidate.active) ??
    tabs[0] ??
    null
  );
};

export const sendToActiveTab = async <T = unknown>(message: Message): Promise<T | null> => {
  try {
    const tab = await getActiveWebTab();
    if (!tab?.id) {
      return null;
    }
    if (typeof tab.url === 'string' && !/^(https?:\/\/|file:\/\/)/.test(tab.url)) {
      return null;
    }
    return await sendToTab<T>(tab.id, message);
  } catch {
    return null;
  }
};
