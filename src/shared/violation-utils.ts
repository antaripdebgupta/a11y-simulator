import type { Result, NodeResult } from 'axe-core';
import { isBestPracticeViolation, splitViolations } from './wcag-criteria';

export { splitViolations };

export function buildSyntheticViolation(params: {
  id: string;
  impact: 'critical' | 'serious' | 'moderate' | 'minor';
  wcagCriterion: string;
  wcagLevel: string;
  description: string;
  help: string;
  helpUrl: string;
  nodes: Array<{
    selector: string;
    html: string;
    fix: string;
  }>;
}): Result {
  return {
    id: params.id,
    impact: params.impact,
    tags: [params.wcagLevel, params.wcagCriterion, 'cat.a11y-simulator'],
    description: params.description,
    help: params.help,
    helpUrl: params.helpUrl,
    nodes: params.nodes.map((n) => ({
      html: n.html.slice(0, 150),
      target: [n.selector],
      failureSummary: `Fix: ${n.fix}`,
      impact: params.impact,
      any: [],
      all: [],
      none: [],
      componentName: null,
      componentFramework: null,
      componentFile: null,
    })) as unknown as NodeResult[],
  } as Result;
}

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
