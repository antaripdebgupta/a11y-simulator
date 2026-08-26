import React, { useMemo } from 'react';
import { computeScore, type SeverityCounts } from '../../shared/score';

interface ScoreBadgeProps {
  counts: SeverityCounts;
  size?: 'sm' | 'md'; // sm=popup, md=side panel header
}

export const ScoreBadge: React.FC<ScoreBadgeProps> = ({ counts, size = 'md' }) => {
  const { score, grade, label, color } = useMemo(() => computeScore(counts), [counts]);

  const dim = size === 'sm' ? 56 : 72;
  const r = (dim - 8) / 2; // radius
  const circ = 2 * Math.PI * r;
  const dash = (score / 100) * circ;

  return (
    <div
      className={`score-badge score-badge--${size}`}
      role="img"
      aria-label={`Accessibility score: ${score} out of 100, grade ${grade} — ${label}`}
      title="Score is based on automated checks only (~30–40% of WCAG issues). A score of 100 does not mean the page is fully accessible."
    >
      <svg width={dim} height={dim} viewBox={`0 0 ${dim} ${dim}`} aria-hidden="true">
        {/* Track */}
        <circle
          cx={dim / 2}
          cy={dim / 2}
          r={r}
          fill="none"
          stroke="var(--color-border-tertiary)"
          strokeWidth="6"
        />
        {/* Progress */}
        <circle
          cx={dim / 2}
          cy={dim / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circ}`}
          transform={`rotate(-90 ${dim / 2} ${dim / 2})`}
          style={{ transition: 'stroke-dasharray 0.6s ease' }}
        />
      </svg>
      <div className="score-badge__inner">
        <span className="score-badge__number" style={{ color }}>
          {score}
        </span>
        <span className="score-badge__grade" style={{ color }}>
          {grade}
        </span>
      </div>
      <span className="score-badge__label">{label}</span>
    </div>
  );
};
