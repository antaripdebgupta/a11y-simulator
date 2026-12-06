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

export const sendToActiveTab = async <T = unknown>(message: Message): Promise<T | null> => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) {
      throw new Error('No active tab found');
    }
    return await sendToTab<T>(tab.id, message);
  } catch (error) {
    if (!isConnectionError(error)) {
      console.error('Error sending message to active tab:', error);
    }
    return null;
  }
};
