export interface SeverityCounts {
  critical: number;
  serious: number;
  moderate: number;
  minor: number;
}

export interface AccessibilityScore {
  score: number; // 0–100
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  label: string;
  color: string;
  penalty: number;
}

const WEIGHTS = {
  critical: 10,
  serious: 5,
  moderate: 2,
  minor: 1,
} as const;

const GRADE_THRESHOLDS: Array<[number, AccessibilityScore['grade'], string, string]> = [
  [90, 'A', 'Excellent', '#155e2b'],
  [75, 'B', 'Good', '#155e2b'],
  [55, 'C', 'Needs Work', '#5c3400'],
  [35, 'D', 'Poor', '#8a2400'],
  [0, 'F', 'Critical', '#7a1212'],
];

export function computeScore(counts: SeverityCounts): AccessibilityScore {
  const penalty =
    counts.critical * WEIGHTS.critical +
    counts.serious * WEIGHTS.serious +
    counts.moderate * WEIGHTS.moderate +
    counts.minor * WEIGHTS.minor;

  const score = Math.max(0, 100 - penalty);

  const match =
    GRADE_THRESHOLDS.find(([threshold]) => score >= threshold) ??
    GRADE_THRESHOLDS[GRADE_THRESHOLDS.length - 1]!;
  const [, grade, label, color] = match;

  return { score, grade, label, color, penalty };
}

// Convenience: build counts from any violation array
export function countsFromViolations(
  wcagViolations: Array<{ impact?: string | null }>
): SeverityCounts {
  return {
    critical: wcagViolations.filter((v) => v.impact === 'critical').length,
    serious: wcagViolations.filter((v) => v.impact === 'serious').length,
    moderate: wcagViolations.filter((v) => v.impact === 'moderate').length,
    minor: wcagViolations.filter((v) => v.impact === 'minor').length,
  };
}
