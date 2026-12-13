import { expect } from '@playwright/test';
import type { Result } from 'axe-core';
import type { SeverityCounts } from '../../src/shared/score';
import { splitViolations } from '../../src/shared/violation-utils';
import { TIMEOUTS } from '../constants';
import type { ExtensionStorage } from './storage';

export interface StoredScanResult {
  violations: Result[];
  needsReview: Result[];
  violationCount: number;
  severityCounts: SeverityCounts;
  score: number;
  grade: string;
}

export interface WaitForTabScanOptions {
  timeoutMs?: number;
  /** Wait for content-script enrichment + VIOLATION_COUNT sync (default: true). */
  requireEnrichedSync?: boolean;
}

export interface ScanWaiter {
  waitForTabScan(
    tabId: number,
    url: string,
    opts?: number | WaitForTabScanOptions
  ): Promise<StoredScanResult>;
  waitForStorageValue<T>(
    area: 'local' | 'sync',
    key: string,
    predicate: (value: T | undefined) => boolean,
    description: string,
    timeoutMs?: number
  ): Promise<T>;
}

/**
 * Provides condition-based polling helpers for scan completion and storage
 * state transitions, wrapping failures with tab and storage context.
 */
export function createScanWaiter(storage: ExtensionStorage): ScanWaiter {
  const waitForTabScan = async (
    tabId: number,
    url: string,
    opts: number | WaitForTabScanOptions = {}
  ): Promise<StoredScanResult> => {
    const timeoutMs = typeof opts === 'number' ? opts : (opts.timeoutMs ?? TIMEOUTS.scan);
    const requireEnrichedSync =
      typeof opts === 'number' ? true : (opts.requireEnrichedSync ?? true);

    const violationsKey = `violations_${tabId}`;
    const needsReviewKey = `needs_review_${tabId}`;
    const countKey = `violationCount_${tabId}`;

    try {
      await expect
        .poll(
          async () => {
            const data = await storage.getLocal<Record<string, unknown>>([
              violationsKey,
              countKey,
              'a11y_violation_count',
              'a11y_severity_counts',
            ]);
            const violations = data[violationsKey];
            const a11yCount = data['a11y_violation_count'];
            if (
              !Array.isArray(violations) ||
              typeof data[countKey] !== 'number' ||
              typeof a11yCount !== 'number' ||
              data['a11y_severity_counts'] === undefined
            ) {
              return false;
            }
            if (!requireEnrichedSync) {
              return true;
            }
            // Wait until content/axe-runner.ts enrichment (componentName property on nodes)
            // and VIOLATION_COUNT sync (a11y_violation_count === wcag.length) have both landed.
            const typed = violations as Result[];
            if (typed.length > 0) {
              const firstNode = typed[0]?.nodes?.[0] as Record<string, unknown> | undefined;
              if (firstNode && !('componentName' in firstNode)) {
                return false;
              }
            }
            return splitViolations(typed).wcag.length === a11yCount;
          },
          {
            message: `[ScanWaiter.waitForTabScan] Timed out waiting for scan results for tab ${tabId} (${url})`,
            timeout: timeoutMs,
            intervals: TIMEOUTS.pollIntervals,
          }
        )
        .toBe(true);
    } catch (err) {
      const snapshot = await storage.dumpAll().catch(() => ({ local: {}, sync: {} }));
      throw new Error(
        `[ScanWaiter.waitForTabScan] Failed for tab=${tabId} url=${url}. Last storage=${JSON.stringify(snapshot)}. Cause: ${err instanceof Error ? err.message : String(err)}`
      );
    }

    const stored = await storage.getLocal<Record<string, unknown>>([
      violationsKey,
      needsReviewKey,
      'a11y_violation_count',
      'a11y_severity_counts',
      'a11y_score',
      'a11y_grade',
    ]);

    return {
      violations: (stored[violationsKey] as Result[]) ?? [],
      needsReview: (stored[needsReviewKey] as Result[]) ?? [],
      violationCount: Number(stored['a11y_violation_count'] ?? 0),
      severityCounts: (stored['a11y_severity_counts'] as SeverityCounts) ?? {
        critical: 0,
        serious: 0,
        moderate: 0,
        minor: 0,
      },
      score: Number(stored['a11y_score'] ?? 100),
      grade: String(stored['a11y_grade'] ?? 'A'),
    };
  };

  const waitForStorageValue = async <T>(
    area: 'local' | 'sync',
    key: string,
    predicate: (value: T | undefined) => boolean,
    description: string,
    timeoutMs: number = TIMEOUTS.expect
  ): Promise<T> => {
    let lastValue: T | undefined;
    try {
      await expect
        .poll(
          async () => {
            const raw =
              area === 'local'
                ? await storage.getLocal<Record<string, unknown>>(key)
                : await storage.getSync<Record<string, unknown>>(key);
            lastValue = raw[key] as T | undefined;
            return predicate(lastValue);
          },
          {
            message: `[ScanWaiter.waitForStorageValue] Timed out waiting for ${area}.${key} (${description})`,
            timeout: timeoutMs,
            intervals: TIMEOUTS.pollIntervals,
          }
        )
        .toBe(true);
    } catch (err) {
      const snapshot = await storage.dumpAll().catch(() => ({ local: {}, sync: {} }));
      throw new Error(
        `[ScanWaiter.waitForStorageValue] Failed for ${area}.${key} (${description}). Last value=${JSON.stringify(lastValue)}. Storage=${JSON.stringify(snapshot)}. Cause: ${err instanceof Error ? err.message : String(err)}`
      );
    }

    return lastValue as T;
  };

  return { waitForTabScan, waitForStorageValue };
}
