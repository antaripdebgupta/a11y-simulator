import React, { useEffect, useRef, useState } from 'react';

export interface ViolationBadgeProps {
  count: number;
  previousCount?: number | null;
  deltaDirection?: 'up' | 'down' | 'same' | null;
  textColor?: string;
  score?: number;
  grade?: string;
}

type Severity = 'green' | 'amber' | 'red';

const getSeverity = (count: number): Severity => {
  if (count === 0) return 'green';
  if (count < 5) return 'amber';
  return 'red';
};

const SEVERITY_COLORS: Record<Severity, string> = {
  green: '#15803d',
  amber: '#b45309',
  red: '#b91c1c',
};

export const ViolationBadge: React.FC<ViolationBadgeProps> = ({
  count,
  previousCount,
  deltaDirection,
  textColor,
  score,
  grade,
}) => {
  const [isPulsing, setIsPulsing] = useState(false);
  const prevCountRef = useRef<number | null>(null);

  useEffect(() => {
    if (prevCountRef.current !== null && prevCountRef.current !== count) {
      setIsPulsing(true);
    }
    prevCountRef.current = count;
  }, [count]);

  const severity = getSeverity(count);
  const color = SEVERITY_COLORS[severity];
  const delta = typeof previousCount === 'number' ? count - previousCount : 0;

  return (
    <div
      className="violation-badge"
      role="status"
      aria-live="polite"
      aria-label={
        typeof score === 'number' && grade
          ? `${count} WCAG violations — Score ${score}/100 grade ${grade}`
          : `${count} WCAG violations on this page`
      }
    >
      <span
        className={`violation-count${isPulsing ? ' violation-count--pulse' : ''}`}
        style={{ color: textColor || color }}
        onAnimationEnd={() => setIsPulsing(false)}
      >
        {count}
      </span>
      <span className="violation-label">WCAG violations on this page</span>
      {deltaDirection === 'up' && typeof previousCount === 'number' && count > 0 && delta > 0 && (
        <span className="delta-chip delta-up">↑{delta} since last scan</span>
      )}
      {deltaDirection === 'down' &&
        typeof previousCount === 'number' &&
        count > 0 &&
        Math.abs(delta) > 0 && (
          <span className="delta-chip delta-down">↓{Math.abs(delta)} since last scan</span>
        )}
    </div>
  );
};
