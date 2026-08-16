import type { Result } from 'axe-core';
import { isBestPracticeViolation, splitViolations } from './wcag-criteria';

export { splitViolations };

export function isBestPractice(v: Result): boolean {
  return isBestPracticeViolation(v);
}

export function computeSeverityCounts(wcagViolations: Result[]): {
  critical: number;
  serious: number;
  moderate: number;
  minor: number;
} {
  const counts = { critical: 0, serious: 0, moderate: 0, minor: 0 };
  for (const v of wcagViolations) {
    const impact = v.impact;
    if (
      impact === 'critical' ||
      impact === 'serious' ||
      impact === 'moderate' ||
      impact === 'minor'
    ) {
      counts[impact]++;
    }
  }
  return counts;
}

export function countWcagViolations(violations: Result[]): number {
  let count = 0;
  for (const v of violations) {
    if (isBestPracticeViolation(v)) {
      continue;
    }
    const nodesCount = Array.isArray(v.nodes) && v.nodes.length > 0 ? v.nodes.length : 1;
    count += nodesCount;
  }
  return count;
}

export function countWcagViolationsBySeverity(violations: Result[]): {
  critical: number;
  serious: number;
  moderate: number;
  minor: number;
  total: number;
} {
  const counts = { critical: 0, serious: 0, moderate: 0, minor: 0, total: 0 };
  for (const v of violations) {
    if (isBestPracticeViolation(v)) {
      continue;
    }
    const nodesCount = Array.isArray(v.nodes) && v.nodes.length > 0 ? v.nodes.length : 1;
    const impact = v.impact;
    if (
      impact === 'critical' ||
      impact === 'serious' ||
      impact === 'moderate' ||
      impact === 'minor'
    ) {
      counts[impact] += nodesCount;
    }
    counts.total += nodesCount;
  }
  return counts;
}
