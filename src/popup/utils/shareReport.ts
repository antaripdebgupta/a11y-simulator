import { computeScore, countsFromViolations } from '../../shared/score';
import { splitViolations } from '../../shared/violation-utils';

export function buildPayload(
  report: { url: string; at: string; summary: any; violations?: any[] },
  violationsMapped: any
) {
  const { wcag } = splitViolations(report.violations ?? []);
  const counts = countsFromViolations(wcag);
  const { score, grade } = computeScore(counts);

  return {
    url: report.url,
    at: report.at,
    sum: { ...report.summary, score, grade },
    v: violationsMapped,
  };
}
