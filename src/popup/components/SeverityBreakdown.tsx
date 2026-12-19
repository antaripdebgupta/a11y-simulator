import React, { useState, useEffect } from 'react';

interface SeverityCounts {
  critical: number;
  serious: number;
  moderate: number;
  minor: number;
  best_practice?: number;
}

const DEFAULT_COUNTS: SeverityCounts = {
  critical: 0,
  serious: 0,
  moderate: 0,
  minor: 0,
  best_practice: 0,
};

export const SeverityBreakdown: React.FC = () => {
  const [counts, setCounts] = useState<SeverityCounts>(DEFAULT_COUNTS);

  useEffect(() => {
    // Read counts from storage on mount
    chrome.storage.local.get('a11y_severity_counts', (result) => {
      const stored = (result as Record<string, any>).a11y_severity_counts;
      if (stored) {
        setCounts(stored as SeverityCounts);
      } else {
        setCounts(DEFAULT_COUNTS);
      }
    });

    // Listen for storage changes
    const handleStorageChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
      areaName: string
    ) => {
      if (areaName === 'local' && changes.a11y_severity_counts) {
        const newValue = changes.a11y_severity_counts.newValue;
        if (newValue) {
          setCounts(newValue as SeverityCounts);
        } else {
          setCounts(DEFAULT_COUNTS);
        }
      }
    };

    chrome.storage.onChanged.addListener(handleStorageChange);
    return () => {
      chrome.storage.onChanged.removeListener(handleStorageChange);
    };
  }, []);

  const severityItems = [
    { key: 'critical', label: 'CRITICAL', color: '#b91c1c', bg: '#fee6e6' }, // was #dc2626 (4.06:1) → #b91c1c (~6.9:1)
    { key: 'serious', label: 'SERIOUS', color: '#c2410c', bg: '#fff4e6' }, // was #ea580c (3.27:1) → #c2410c (~5.9:1)
    { key: 'moderate', label: 'MODERATE', color: '#b45309', bg: '#fffde6' }, // was #d97706 (3.1:1)  → #b45309 (~5.4:1)
    { key: 'minor', label: 'MINOR', color: '#15803d', bg: '#f0fdf4' }, // was #16a34a (3.14:1) → #15803d (~6.1:1)
  ] as const;

  return (
    <div className="severity-breakdown" role="region" aria-label="Accessibility severity breakdown">
      {severityItems.map((item) => {
        const count = counts[item.key] || 0;
        const isZero = count === 0;

        // Custom inline styling overrides when count is 0 vs. populated
        const cellStyle = isZero
          ? { color: '#4b5563', backgroundColor: '#f3f4f6' }
          : { color: item.color, backgroundColor: item.bg };

        return (
          <div
            key={item.key}
            className={`severity-cell ${isZero ? 'severity-cell--zero' : ''}`}
            style={cellStyle}
          >
            <span className="severity-count">{count}</span>
            <span className="severity-label">{item.label}</span>
          </div>
        );
      })}
    </div>
  );
};
