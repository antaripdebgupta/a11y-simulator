export const getFromStorage = async <T>(
  key: string,
  defaultValue?: T,
  area: 'sync' | 'local' = 'local'
): Promise<T | null> => {
  try {
    const storageArea = area === 'sync' ? chrome.storage.sync : chrome.storage.local;
    const result = await storageArea.get(key);
    if (result[key] !== undefined && result[key] !== null) {
      return result[key] as T;
    }
    return defaultValue !== undefined ? defaultValue : null;
  } catch (error) {
    console.error(`Error getting from storage (area: ${area}):`, error);
    return defaultValue !== undefined ? defaultValue : null;
  }
};

export const setInStorage = async <T>(
  key: string,
  value: T,
  area: 'sync' | 'local' = 'local'
): Promise<boolean> => {
  try {
    const storageArea = area === 'sync' ? chrome.storage.sync : chrome.storage.local;
    await storageArea.set({ [key]: value });
    return true;
  } catch (error) {
    console.error(`Error setting storage (area: ${area}):`, error);
    return false;
  }
};

export const removeFromStorage = async (
  key: string,
  area: 'sync' | 'local' = 'local'
): Promise<boolean> => {
  try {
    const storageArea = area === 'sync' ? chrome.storage.sync : chrome.storage.local;
    await storageArea.remove(key);
    return true;
  } catch (error) {
    console.error(`Error removing from storage (area: ${area}):`, error);
    return false;
  }
};

export const clearStorage = async (area: 'sync' | 'local' = 'local'): Promise<boolean> => {
  try {
    const storageArea = area === 'sync' ? chrome.storage.sync : chrome.storage.local;
    await storageArea.clear();
    return true;
  } catch (error) {
    console.error(`Error clearing storage (area: ${area}):`, error);
    return false;
  }
};

export const normaliseChecklistUrl = (url: string): string => {
  try {
    const u = new URL(url);
    return u.hostname + (u.pathname.replace(/\/$/, '') || '/');
  } catch {
    return url;
  }
};

import type { SeverityCounts } from './score';

export interface ScanHistoryEntry {
  url: string;
  timestamp: string;
  violationCount: number;
  severityCounts: SeverityCounts;
  score: number;
  grade: string;
}
