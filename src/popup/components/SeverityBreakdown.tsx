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
    { key: 'critical', label: 'CRITICAL', color: '#dc2626', bg: '#fee2e2' },
    { key: 'serious', label: 'SERIOUS', color: '#ea580c', bg: '#ffedd5' },
    { key: 'moderate', label: 'MODERATE', color: '#d97706', bg: '#fef9c3' },
    { key: 'minor', label: 'MINOR', color: '#16a34a', bg: '#f0fdf4' },
  ] as const;

  return (
    <div className="severity-breakdown" role="region" aria-label="Accessibility severity breakdown">
      {severityItems.map((item) => {
        const count = counts[item.key] || 0;
        const isZero = count === 0;

        // Custom inline styling overrides when count is 0 vs. populated
        const cellStyle = isZero
          ? { color: '#9ca3af', backgroundColor: '#f3f4f6' }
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
