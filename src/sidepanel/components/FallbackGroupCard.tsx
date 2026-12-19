import React, { useState } from 'react';
import { safeHttpUrl } from '../../shared/utils';

export interface FallbackGroup {
  ruleId: string;
  impact: string;
  helpUrl: string;
  description: string;
  elementTag: string;
  elementCount: number;
  selectors: string[];
}

interface FallbackGroupCardProps {
  group: FallbackGroup;
  onHighlight: (selector: string) => void;
  onHighlightAll: (selectors: string[]) => void;
}

const IMPACT_COLOR_MAP: Record<string, string> = {
  critical: '#dc2626',
  serious: '#ea580c',
  moderate: '#d97706',
  minor: '#16a34a',
};

export const FallbackGroupCard: React.FC<FallbackGroupCardProps> = ({
  group,
  onHighlight,
  onHighlightAll,
}) => {
  const [expandedSelectors, setExpandedSelectors] = useState(false);

  const borderColor = IMPACT_COLOR_MAP[group.impact] || '#9ca3af';
  const selectorsToShow = expandedSelectors ? group.selectors : group.selectors.slice(0, 3);
  const overflowCount = group.selectors.length - 3;

  return (
    <div className="fallback-group-card" style={{ borderLeftColor: borderColor }}>
      <div className="fallback-group-card__header">
        <div className="fallback-group-card__title-row">
          <span className={`sev-tag sev-tag--${group.impact}`}>{group.impact}</span>
          <code className="fallback-group-card__rule-id">{group.ruleId}</code>
          <a
            href={safeHttpUrl(group.helpUrl)}
            target="_blank"
            rel="noopener noreferrer"
            className="fallback-group-card__learn-more"
            aria-label={`Learn more about ${group.ruleId}`}
          >
            Learn more ↗
          </a>
        </div>

        <div className="fallback-group-card__summary-row">
          <span className="fallback-group-card__element-summary">
            {group.elementCount} &lt;{group.elementTag}&gt;{' '}
            {group.elementCount === 1 ? 'element' : 'elements'}
          </span>
          <button
            className="fallback-group-card__highlight-all-btn"
            onClick={() => void onHighlightAll(group.selectors)}
            type="button"
            aria-label={`Highlight all ${group.elementCount} elements`}
          >
            Highlight all {group.elementCount}
          </button>
        </div>

        <p className="fallback-group-card__description">{group.description}</p>
      </div>

      <div className="fallback-group-card__selectors">
        {selectorsToShow.map((selector: string) => (
          <div key={selector} className="fallback-group-card__selector-row">
            <code className="fallback-group-card__selector-code" title={selector}>
              {selector}
            </code>
            <button
              className="fallback-group-card__selector-highlight"
              onClick={() => void onHighlight(selector)}
              type="button"
              aria-label={`Highlight selector ${selector}`}
            >
              Highlight
            </button>
          </div>
        ))}

        {!expandedSelectors && overflowCount > 0 && (
          <button
            className="fallback-group-card__expand-btn"
            onClick={() => setExpandedSelectors(true)}
            type="button"
          >
            + {overflowCount} more selector{overflowCount === 1 ? '' : 's'}
          </button>
        )}
      </div>
    </div>
  );
};
