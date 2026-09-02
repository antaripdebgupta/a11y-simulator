import React, { useState, useMemo, useEffect } from 'react';
import type { Result } from 'axe-core';
import { ViolationCard } from './components/ViolationCard';
import { FilterBar } from './components/FilterBar';
import { ComponentGroupCard, type ComponentGroup } from './components/ComponentGroupCard';
import {
  getWcagVersion,
  getCriterionForRule,
  splitViolations,
  isBestPracticeViolation,
  WCAG_TAGGED_BEST_PRACTICE_IDS,
} from '../shared/wcag-criteria';
import type { EnrichedAxeNode } from '../shared/messages';
import './ViolationsTab.css';

export type ImpactFilter =
  'All' | 'Critical' | 'Serious' | 'Moderate' | 'Minor' | 'Best Practice' | 'Needs Review';
export type GroupMode = 'rule' | 'component';

const WCAG_TAG_RE = /^wcag\d{3,4}$/;
const IMPACT_ORDER: string[] = ['critical', 'serious', 'moderate', 'minor'];
const WCAG_TAGGED_BEST_PRACTICE = WCAG_TAGGED_BEST_PRACTICE_IDS;

const extractWcagTag = (tags: string[], ruleId?: string): string => {
  let wcagTag = 'other';
  if (ruleId) {
    const code = getCriterionForRule(ruleId);
    if (code) {
      wcagTag = `wcag${code.replace(/\./g, '')}`;
    }
  }
  if (wcagTag === 'other') {
    wcagTag = tags.find((t) => WCAG_TAG_RE.test(t)) ?? 'other';
  }
  return ruleId ? `${wcagTag}::${ruleId}` : wcagTag;
};

const formatWcagCriterion = (tag: string): string => {
  const baseTag = tag.split('::')[0] || '';
  if (baseTag === 'other') return 'Other';
  const d = baseTag.replace('wcag', '');
  if (d.length === 3) return `WCAG ${d[0]}.${d[1]}.${d[2]}`;
  if (d.length === 4) return `WCAG ${d[0]}.${d[1]}.${d[2]}${d[3]}`;
  return baseTag.toUpperCase();
};

const sortByImpact = (a: Result, b: Result): number =>
  IMPACT_ORDER.indexOf(a.impact ?? 'minor') - IMPACT_ORDER.indexOf(b.impact ?? 'minor');

export const extractViolationSelectors = (violations: Result[]): string[] =>
  violations.flatMap((v) =>
    v.nodes.flatMap((n) =>
      n.target.map((t) => (Array.isArray(t) ? (t[0] as string) : t)).filter(Boolean)
    )
  );

const WCAG_CRITERION_RE = /^wcag(\d)(\d)(\d+)$/;

const tagToCriterionCode = (tag: string): string | null => {
  const baseTag = tag.split('::')[0] || '';
  const m = WCAG_CRITERION_RE.exec(baseTag);
  return m ? `${m[1]}.${m[2]}.${m[3]}` : null;
};

const VERSION_BADGE: Record<'2.0' | '2.1' | '2.2', { bg: string; color: string; tooltip: string }> =
  {
    '2.0': {
      bg: '#e5e7eb',
      color: '#374151',
      tooltip: 'Web Content Accessibility Guidelines 2.0 (2008)',
    },
    '2.1': {
      bg: '#dbeafe',
      color: '#1e40af',
      tooltip: 'WCAG 2.1 added mobile and cognitive criteria (2018)',
    },
    '2.2': {
      bg: '#ede9fe',
      color: '#6d28d9',
      tooltip: 'WCAG 2.2 added focus and target size criteria (2023)',
    },
  };

interface WcagVersionBadgeProps {
  wcagTag: string;
}

const WcagVersionBadge: React.FC<WcagVersionBadgeProps> = ({ wcagTag }) => {
  const code = tagToCriterionCode(wcagTag);
  if (!code) return null;
  const version = getWcagVersion(code);
  if (!version) return null;
  const s = VERSION_BADGE[version];
  return (
    <span
      className="wcag-version-badge"
      style={{ backgroundColor: s.bg, color: s.color }}
      title={s.tooltip}
      aria-label={`WCAG ${version}`}
    >
      WCAG {version}
    </span>
  );
};

const EmptyStateIcon: React.FC = () => (
  <svg
    className="empty-state__icon"
    width="56"
    height="56"
    viewBox="0 0 56 56"
    fill="none"
    aria-hidden="true"
    focusable="false"
  >
    <circle cx="28" cy="28" r="26" fill="#dcfce7" stroke="#16a34a" strokeWidth="2" />
    <path
      d="M16 29l8 8 16-17"
      stroke="#16a34a"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const InfoIcon: React.FC = () => (
  <svg
    className="empty-state__icon"
    width="56"
    height="56"
    viewBox="0 0 56 56"
    fill="none"
    aria-hidden="true"
    focusable="false"
  >
    <circle cx="28" cy="28" r="26" fill="#f3f4f6" stroke="#9ca3af" strokeWidth="2" />
    <path d="M28 24v14" stroke="#6b7280" strokeWidth="4" strokeLinecap="round" />
    <circle cx="28" cy="17" r="2.5" fill="#6b7280" />
  </svg>
);

const resolveSelector = (raw: unknown): string | undefined => {
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw) && typeof raw[0] === 'string') return raw[0] as string;
  return undefined;
};

const isViolationIgnored = (violation: Result, ignoredMap: Record<string, string[]>): boolean => {
  const firstSelector = violation.nodes[0] ? resolveSelector(violation.nodes[0].target) : undefined;
  if (!firstSelector) return false;
  const ruleId = violation.id;
  return ignoredMap[firstSelector]?.includes(ruleId) ?? false;
};

const UTILITY_CLASS_RE =
  /^(flex|grid|block|inline|hidden|relative|absolute|fixed|overflow|opacity|ease|duration|transition|rounded|border|text|font|bg|p-|m-|w-|h-|gap|items|justify|z-)/;

const MAX_SELECTORS_PER_GROUP = 5;

const getSelectorGroupKey = (selector: string): string => {
  const classNames = [...selector.matchAll(/\.([A-Za-z0-9_-]+)/g)]
    .map((m) => m[1])
    .filter((v): v is string => typeof v === 'string');
  const meaningfulClass = classNames.find(
    (v) => /[A-Za-z]/.test(v) && v.length > 3 && !UTILITY_CLASS_RE.test(v)
  );
  if (meaningfulClass) return `.${meaningfulClass}`;
  if (classNames.length > 0) return `.${classNames[0]}`;
  const tagMatch = selector.match(/(^|[\s>+~])([a-zA-Z][a-zA-Z0-9-]*)/);
  if (tagMatch?.[2]) return tagMatch[2];
  return 'Other selectors';
};

export interface ViolationsTabProps {
  violations: Result[];
  needsReview: Result[];
  isScanning: boolean;
  ignoredMap: Record<string, string[]>;
  showIgnored: boolean;
  setShowIgnored: (show: boolean) => void;
  onHighlight: (selector: string) => Promise<void>;
}

export const ViolationsTab: React.FC<ViolationsTabProps> = ({
  violations,
  needsReview,
  isScanning,
  ignoredMap,
  showIgnored,
  setShowIgnored,
  onHighlight,
}) => {
  const [impactFilter, setImpactFilter] = useState<ImpactFilter>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [groupMode, setGroupMode] = useState<GroupMode>('rule');
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [selectorFilter, setSelectorFilter] = useState<string>('all');

  const toggleGroup = (key: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  };

  const [visibleViolations, ignoredViolationsList] = useMemo((): [Result[], Result[]] => {
    const visible: Result[] = [];
    const ignored: Result[] = [];
    for (const v of violations) {
      if (isViolationIgnored(v, ignoredMap)) {
        ignored.push(v);
      } else {
        visible.push(v);
      }
    }
    return [visible, ignored];
  }, [violations, ignoredMap]);

  const filteredViolations = useMemo((): Result[] => {
    const lc = searchQuery.toLowerCase();
    if (impactFilter === 'Needs Review') {
      return needsReview.filter(
        (v) => !lc || v.id.toLowerCase().includes(lc) || v.help.toLowerCase().includes(lc)
      );
    }
    return visibleViolations.filter((v) => {
      const isBestPractice = isBestPracticeViolation(v);
      const isPromoted = WCAG_TAGGED_BEST_PRACTICE.has(v.id);

      let matchImpact = false;
      if (impactFilter === 'Best Practice') {
        matchImpact = isBestPractice;
      } else {
        if (isBestPractice) return false;

        if (impactFilter === 'All') {
          matchImpact = true;
        } else if (impactFilter === 'Serious' && isPromoted) {
          matchImpact = true;
        } else {
          matchImpact = (v.impact ?? '').toLowerCase() === impactFilter.toLowerCase();
        }
      }

      const matchSearch =
        !lc || v.id.toLowerCase().includes(lc) || v.help.toLowerCase().includes(lc);
      return matchImpact && matchSearch;
    });
  }, [visibleViolations, needsReview, impactFilter, searchQuery]);

  useEffect(() => {
    setSelectorFilter('all');
  }, [filteredViolations]);

  /** Violations grouped by WCAG criterion tag, each group sorted by impact. */
  const groupedViolations = useMemo((): Map<string, Result[]> => {
    const map = new Map<string, Result[]>();
    for (const v of [...filteredViolations].sort(sortByImpact)) {
      const tag = extractWcagTag(v.tags, v.id);
      const bucket = map.get(tag) ?? [];
      bucket.push(v);
      map.set(tag, bucket);
    }
    return new Map(
      [...map.entries()].sort(([a], [b]) => {
        if (a === 'other') return 1;
        if (b === 'other') return -1;
        return a.localeCompare(b);
      })
    );
  }, [filteredViolations]);

  // Component grouping
  const componentGroups = useMemo((): ComponentGroup[] | null => {
    if (groupMode !== 'component') return null;

    const map = new Map<
      string,
      {
        componentName: string;
        framework: ComponentGroup['framework'];
        file: string | null;
        violations: Result[];
        nodeCount: number;
        worstImpact: string;
      }
    >();

    for (const violation of filteredViolations) {
      for (const node of violation.nodes ?? []) {
        const enriched = node as unknown as EnrichedAxeNode;
        const key = enriched.componentName ?? 'Unknown Component';

        if (!map.has(key)) {
          map.set(key, {
            componentName: key,
            framework: enriched.componentFramework ?? null,
            file: enriched.componentFile ?? null,
            violations: [],
            nodeCount: 0,
            worstImpact: 'minor',
          });
        }

        const group = map.get(key)!;
        group.nodeCount++;

        // Deduplicate violations by rule id
        if (!group.violations.find((v) => v.id === violation.id)) {
          group.violations.push(violation);
        }

        // Update worst impact
        const currentIdx = IMPACT_ORDER.indexOf(group.worstImpact);
        const newIdx = IMPACT_ORDER.indexOf(violation.impact ?? 'minor');
        if (newIdx >= 0 && newIdx < currentIdx) {
          group.worstImpact = violation.impact ?? 'minor';
        }
      }
    }

    // Sort: worst impact first, then by nodeCount descending
    return Array.from(map.values()).sort((a, b) => {
      const impactDiff = IMPACT_ORDER.indexOf(a.worstImpact) - IMPACT_ORDER.indexOf(b.worstImpact);
      if (impactDiff !== 0) return impactDiff;
      return b.nodeCount - a.nodeCount;
    });
  }, [filteredViolations, groupMode]);

  const isAllUnknownComponents = useMemo(
    () =>
      !!componentGroups &&
      componentGroups.length > 0 &&
      componentGroups.every((g) => g.componentName === 'Unknown Component'),
    [componentGroups]
  );

  const unknownSelectorGroups = useMemo(() => {
    if (!isAllUnknownComponents) return [] as { key: string; selectors: string[] }[];

    const selectorMap = new Map<string, Set<string>>();

    for (const violation of filteredViolations) {
      for (const node of violation.nodes ?? []) {
        const selector = resolveSelector(node.target);
        if (!selector) continue;
        const key = getSelectorGroupKey(selector);
        const bucket = selectorMap.get(key) ?? new Set<string>();
        bucket.add(selector);
        selectorMap.set(key, bucket);
      }
    }

    return [...selectorMap.entries()]
      .map(([key, selectors]) => ({ key, selectors: [...selectors].sort() }))
      .sort((a, b) => {
        if (a.key === 'Other selectors') return 1;
        if (b.key === 'Other selectors') return -1;
        return a.key.localeCompare(b.key);
      });
  }, [filteredViolations, isAllUnknownComponents]);

  const visibleSelectorGroups = useMemo(() => {
    return selectorFilter === 'all'
      ? unknownSelectorGroups
      : unknownSelectorGroups.filter((g) => g.key === selectorFilter);
  }, [unknownSelectorGroups, selectorFilter]);

  const { visibleWcag, visibleBp } = useMemo(() => {
    const { wcag, bp } = splitViolations(visibleViolations);
    return { visibleWcag: wcag, visibleBp: bp };
  }, [visibleViolations]);

  const wcagTotalCount = visibleWcag.length;

  const totalCount = useMemo(() => {
    if (impactFilter === 'Best Practice') {
      return visibleBp.length;
    }
    if (impactFilter === 'Needs Review') {
      return needsReview.length;
    }
    return wcagTotalCount;
  }, [visibleBp, needsReview, impactFilter, wcagTotalCount]);

  const bestPracticeCount = useMemo(() => {
    const { bp } = splitViolations(violations);
    return bp.length;
  }, [violations]);

  return (
    <>
      {/* Sticky filter bar + group mode toggle */}
      <FilterBar
        impact={impactFilter}
        search={searchQuery}
        total={totalCount}
        filtered={filteredViolations.length}
        onImpactChange={(v) => setImpactFilter(v as ImpactFilter)}
        onSearchChange={setSearchQuery}
      />

      {bestPracticeCount > 0 && impactFilter !== 'Best Practice' && (
        <p className="bp-notice">
          + {bestPracticeCount} best practice{bestPracticeCount > 1 ? 's' : ''} shown under{' '}
          <button
            className="bp-notice__link"
            onClick={() => setImpactFilter('Best Practice')}
            type="button"
          >
            Best Practice
          </button>
        </p>
      )}

      <div className="group-mode-toggle" role="group" aria-label="Group violations by">
        <button
          className={`group-mode-btn ${groupMode === 'rule' ? 'active' : ''}`}
          onClick={() => setGroupMode('rule')}
          aria-pressed={groupMode === 'rule'}
          type="button"
        >
          By Rule
        </button>
        <button
          className={`group-mode-btn ${groupMode === 'component' ? 'active' : ''}`}
          onClick={() => setGroupMode('component')}
          aria-pressed={groupMode === 'component'}
          type="button"
        >
          By Component
        </button>
      </div>

      {/* Ignored toggle banner */}
      {ignoredViolationsList.length > 0 && (
        <div className="ignored-banner">
          <span className="ignored-banner__text">
            {ignoredViolationsList.length}{' '}
            {ignoredViolationsList.length === 1 ? 'violation' : 'violations'} hidden (ignored)
          </span>
          <button
            className="ignored-banner__toggle"
            onClick={() => setShowIgnored(!showIgnored)}
            type="button"
            aria-label={showIgnored ? 'Hide ignored violations' : 'Show ignored violations'}
          >
            {showIgnored ? 'Hide' : 'Show'}
          </button>
        </div>
      )}

      {/* Ignored list */}
      {showIgnored && ignoredViolationsList.length > 0 && (
        <div className="ignored-list">
          {ignoredViolationsList.map((v) => (
            <ViolationCard key={v.id} violation={v} />
          ))}
        </div>
      )}

      {/* Scrollable violations list */}
      <div className="violations-list">
        {/* Scanning state */}
        {isScanning && (
          <p className="status-msg" role="status" aria-live="polite">
            Scanning page for accessibility issues…
          </p>
        )}

        {/* Zero violations — green pass state */}
        {!isScanning && violations.length === 0 && (
          <div className="empty-state" role="status">
            <EmptyStateIcon />
            <p className="empty-state__title">No violations found</p>
            <p className="empty-state__subtitle">This page passes WCAG 2.2 AA automated checks</p>
            <p className="empty-state__note">
              Automated checks catch ~30% of issues. Manual testing is still required.
            </p>
          </div>
        )}

        {/* Active filters returned nothing but violations exist */}
        {!isScanning && violations.length > 0 && filteredViolations.length === 0 && (
          <div className="empty-state" role="status">
            <InfoIcon />
            <p className="empty-state__title" style={{ color: '#4b5563' }}>
              No violations match the current filter
            </p>
            <p className="empty-state__subtitle">
              Try adjusting your search query or impact filters to see other violations.
            </p>
          </div>
        )}

        {/* Grouped violation cards — by-rule or by-component */}
        {!isScanning && impactFilter === 'Needs Review' ? (
          filteredViolations.map((v) => (
            <ViolationCard key={v.id} violation={v} isNeedsReview={true} />
          ))
        ) : !isScanning && groupMode === 'component' && componentGroups ? (
          isAllUnknownComponents ? (
            <div className="component-detection-failed-view">
              {isAllUnknownComponents && unknownSelectorGroups.length > 1 && (
                <div
                  className="selector-filter-bar"
                  role="group"
                  aria-label="Filter by selector group"
                >
                  <button
                    className={`selector-filter-pill ${selectorFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setSelectorFilter('all')}
                    type="button"
                  >
                    All ({unknownSelectorGroups.reduce((n, g) => n + g.selectors.length, 0)})
                  </button>
                  {unknownSelectorGroups.map((g) => (
                    <button
                      key={g.key}
                      className={`selector-filter-pill ${selectorFilter === g.key ? 'active' : ''}`}
                      onClick={() => setSelectorFilter(g.key)}
                      type="button"
                    >
                      {g.key} ({g.selectors.length})
                    </button>
                  ))}
                </div>
              )}

              <div className="selector-group-list">
                {visibleSelectorGroups.map((group) => {
                  const isExpanded = expandedGroups.has(group.key);
                  const visibleSelectors = isExpanded
                    ? group.selectors
                    : group.selectors.slice(0, MAX_SELECTORS_PER_GROUP - 1);
                  const remaining = group.selectors.length - visibleSelectors.length;

                  return (
                    <section key={group.key} className="selector-group">
                      <h3 className="selector-group__heading">{group.key}</h3>
                      <ul className="selector-group__items">
                        {visibleSelectors.map((selector) => (
                          <li key={selector} className="selector-group__item">
                            <code className="selector-group__selector" title={selector}>
                              {selector}
                            </code>
                            <button
                              className="selector-group__highlight-btn"
                              onClick={() => void onHighlight(selector)}
                              type="button"
                              aria-label={`Highlight selector ${selector}`}
                            >
                              Highlight
                            </button>
                          </li>
                        ))}
                        {remaining > 0 && (
                          <li className="selector-group__overflow">
                            <button
                              className="selector-group__show-more-btn"
                              onClick={() => toggleGroup(group.key)}
                              type="button"
                            >
                              + {remaining} more selectors
                            </button>
                          </li>
                        )}
                        {isExpanded && group.selectors.length > MAX_SELECTORS_PER_GROUP && (
                          <li className="selector-group__overflow">
                            <button
                              className="selector-group__show-more-btn"
                              onClick={() => toggleGroup(group.key)}
                              type="button"
                            >
                              Show less ▲
                            </button>
                          </li>
                        )}
                      </ul>
                    </section>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="component-groups">
              {componentGroups.length === 0 && (
                <p className="component-groups__empty">
                  No component names detected. This page may not use React, Vue, or Angular, or
                  components may be minified in production builds.
                </p>
              )}
              {componentGroups.map((cg) => (
                <ComponentGroupCard key={cg.componentName} group={cg} onHighlight={onHighlight} />
              ))}
            </div>
          )
        ) : (
          !isScanning &&
          [...groupedViolations.entries()].map(([tag, group]) => (
            <div key={tag} className="violation-group">
              <h2 className="violation-group__header">
                <span className="violation-group__criterion">{formatWcagCriterion(tag)}</span>
                <WcagVersionBadge wcagTag={tag} />
                <span
                  className="violation-group__count"
                  aria-label={`${group.length} violations in this group`}
                >
                  {group.length}
                </span>
              </h2>
              {group.map((v) => (
                <ViolationCard key={v.id} violation={v} />
              ))}
            </div>
          ))
        )}
      </div>
    </>
  );
};
