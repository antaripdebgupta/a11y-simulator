import React, { useState } from 'react';
import type { Result } from 'axe-core';
import type { ComponentFramework, EnrichedAxeNode } from '../../shared/messages';

export interface ComponentGroup {
  componentName: string;
  framework: ComponentFramework | null;
  file: string | null;
  violations: Result[];
  nodeCount: number;
  worstImpact: string;
}

interface Props {
  group: ComponentGroup;
  onHighlight: (selector: string) => void;
}

const FRAMEWORK_BADGES: Record<string, string> = {
  react: 'React',
  vue: 'Vue',
  angular: 'Angular',
};

export const ComponentGroupCard: React.FC<Props> = ({ group, onHighlight }) => {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className={`component-group-card component-group-card--${group.worstImpact}`}>
      <button
        className="component-group-card__header"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        aria-label={`${group.componentName} component — ${group.nodeCount} violations`}
        type="button"
      >
        <div className="component-group-card__title-row">
          <span className={`sev-tag sev-tag--${group.worstImpact}`}>{group.worstImpact}</span>
          <span className="component-group-card__name">&lt;{group.componentName}&gt;</span>
          {group.framework && group.framework !== 'unknown' && (
            <span className="component-group-card__fw-badge">
              {FRAMEWORK_BADGES[group.framework] ?? group.framework}
            </span>
          )}
        </div>

        <div className="component-group-card__meta">
          <span className="component-group-card__count">
            {group.nodeCount} node{group.nodeCount !== 1 ? 's' : ''} affected
          </span>
          <span className="component-group-card__rules">
            {group.violations.length} rule{group.violations.length !== 1 ? 's' : ''} failing
          </span>
          {group.file && (
            <span className="component-group-card__file" title={group.file}>
              📄 {group.file}
            </span>
          )}
          <span className="component-group-card__chevron" aria-hidden="true">
            {expanded ? '▾' : '▸'}
          </span>
        </div>
      </button>

      {expanded && (
        <div className="component-group-card__body">
          {group.violations.map((v) => {
            const componentNodes = v.nodes.filter(
              (n) => (n as unknown as EnrichedAxeNode).componentName === group.componentName
            );

            return (
              <div key={v.id} className="component-group-card__violation">
                <div className="component-group-card__v-header">
                  <span className={`sev-tag sev-tag--${v.impact ?? 'minor'}`}>
                    {v.impact ?? 'minor'}
                  </span>
                  <span className="component-group-card__rule-id">{v.id}</span>
                  <a
                    href={v.helpUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="component-group-card__learn"
                    onClick={(e) => e.stopPropagation()}
                  >
                    Learn more ↗
                  </a>
                </div>
                <p className="component-group-card__v-desc">{v.help}</p>
                {componentNodes.map((node, i) => {
                  const selectorStr =
                    Array.isArray(node.target) && typeof node.target[0] === 'string'
                      ? (node.target[0] as string)
                      : '';
                  return (
                    <div key={i} className="component-group-card__node">
                      <code className="component-group-card__selector">
                        {selectorStr.slice(0, 60)}
                      </code>
                      <button
                        className="component-group-card__highlight-btn"
                        onClick={() => onHighlight(selectorStr)}
                        aria-label={`Highlight element ${selectorStr}`}
                        type="button"
                      >
                        Highlight
                      </button>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
