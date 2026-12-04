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

interface SectionGroup {
  sectionLabel: string;
  violations: Result[];
  nodeCount: number;
  worstImpact: string;
  selectors: string[];
  impactCounts: { critical: number; serious: number; moderate: number; minor: number };
}

const getSectionLabel = (selector: string): string => {
  const lower = selector.toLowerCase();

  if (/(?:^|[\s>+~])nav(?:\b|[.#[:]|$)/.test(lower)) return 'Navigation';
  if (/(?:^|[\s>+~])header(?:\b|[.#[:]|$)/.test(lower)) return 'Navigation';
  if (/(?:^|[\s>+~])footer(?:\b|[.#[:]|$)/.test(lower)) return 'Navigation';
  if (/(?:^|[\s>+~])main(?:\b|[.#[:]|$)/.test(lower)) return 'Navigation';
  if (/(?:^|[\s>+~])aside(?:\b|[.#[:]|$)/.test(lower)) return 'Navigation';

  if (/\[role=["']?(navigation|banner|contentinfo|complementary)["']?]/.test(lower))
    return 'Navigation';
  if (/\[role=["']?(search|form)["']?]/.test(lower)) return 'Form Controls';

  if (/#(nav|menu|header|footer|sidebar|main-nav)/i.test(selector)) return 'Navigation';
  if (/#(search|login|signup|contact|form)/i.test(selector)) return 'Form Controls';

  const tag = lower.match(/(?:^|[\s>+~])([a-z][a-z0-9-]*)(?:\b|[.#[:]|$)/)?.[1] ?? '';

  if (
    [
      'input',
      'select',
      'textarea',
      'button',
      'fieldset',
      'label',
      'output',
      'datalist',
      'optgroup',
      'option',
    ].includes(tag)
  )
    return 'Form Controls';
  if (tag === 'a') return 'Links';
  if (['img', 'figure', 'picture', 'svg', 'canvas'].includes(tag)) return 'Images';
  if (['video', 'audio', 'track', 'source'].includes(tag)) return 'Media';
  if (
    ['table', 'th', 'td', 'tr', 'thead', 'tbody', 'tfoot', 'caption', 'col', 'colgroup'].includes(
      tag
    )
  )
    return 'Tables';
  if (['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].includes(tag)) return 'Headings';
  if (['iframe', 'embed', 'object'].includes(tag)) return 'Embedded Content';
  if (['html', 'body'].includes(tag)) return 'Page Root';

  return 'Other';
};

export interface ViolationsTabProps {
  violations: Result[];
  needsReview: Result[];
  isScanning: boolean;
  ignoredMap: Record<string, string[]>;
  showIgnored: boolean;
  setShowIgnored: (show: boolean) => void;
  onHighlight: (selector: string | string[]) => Promise<void>;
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
  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set());
  const [expandedRules, setExpandedRules] = useState<Set<string>>(new Set());
  const [sectionFilter, setSectionFilter] = useState<string>('all');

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

  // Semantic section groups — used when no framework components are detected
  const sectionGroups = useMemo((): SectionGroup[] => {
    if (!isAllUnknownComponents) return [];

    const map = new Map<string, SectionGroup>();

    for (const violation of filteredViolations) {
      for (const node of violation.nodes ?? []) {
        const selector = resolveSelector(node.target);
        if (!selector) continue;
        const label = getSectionLabel(selector);

        if (!map.has(label)) {
          map.set(label, {
            sectionLabel: label,
            violations: [],
            nodeCount: 0,
            worstImpact: 'minor',
            selectors: [],
            impactCounts: { critical: 0, serious: 0, moderate: 0, minor: 0 },
          });
        }

        const group = map.get(label)!;
        group.nodeCount++;
        const imp = (violation.impact ?? 'minor') as keyof SectionGroup['impactCounts'];
        if (imp in group.impactCounts) group.impactCounts[imp]++;

        if (!group.selectors.includes(selector)) {
          group.selectors.push(selector);
        }

        if (!group.violations.find((v) => v.id === violation.id)) {
          group.violations.push(violation);
        }

        const currentIdx = IMPACT_ORDER.indexOf(group.worstImpact);
        const newIdx = IMPACT_ORDER.indexOf(violation.impact ?? 'minor');
        if (newIdx >= 0 && newIdx < currentIdx) {
          group.worstImpact = violation.impact ?? 'minor';
        }
      }
    }

    return [...map.values()].sort((a, b) => {
      if (a.sectionLabel === 'Other') return 1;
      if (b.sectionLabel === 'Other') return -1;
      const impactDiff = IMPACT_ORDER.indexOf(a.worstImpact) - IMPACT_ORDER.indexOf(b.worstImpact);
      if (impactDiff !== 0) return impactDiff;
      return b.nodeCount - a.nodeCount;
    });
  }, [filteredViolations, isAllUnknownComponents]);

  useEffect(() => {
    if (sectionGroups.length === 0) return;
    setExpandedSections(
      new Set(
        sectionGroups
          .filter((g) => g.worstImpact === 'critical' || g.worstImpact === 'serious')
          .map((g) => g.sectionLabel)
      )
    );
    setExpandedRules(new Set());
    setSectionFilter('all');
  }, [sectionGroups.length]);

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
            <div className="section-groups-view">
              {/* Info notice */}
              <div className="sgv-notice" role="note">
                No React / Vue / Angular components detected on this page. Violations are grouped by{' '}
                <strong>page section</strong>.
              </div>

              {/* Section filter pills */}
              {sectionGroups.length > 1 && (
                <div className="sgv-pills" role="group" aria-label="Filter by section">
                  <button
                    className={`sgv-pill ${sectionFilter === 'all' ? 'sgv-pill--active' : ''}`}
                    onClick={() => setSectionFilter('all')}
                    type="button"
                  >
                    All
                    <span className="sgv-pill__count">
                      {sectionGroups.reduce((n, g) => n + g.nodeCount, 0)}
                    </span>
                  </button>
                  {sectionGroups.map((g) => (
                    <button
                      key={g.sectionLabel}
                      className={`sgv-pill ${sectionFilter === g.sectionLabel ? 'sgv-pill--active' : ''}`}
                      onClick={() => setSectionFilter(g.sectionLabel)}
                      type="button"
                    >
                      {g.sectionLabel}
                      <span className="sgv-pill__count">{g.nodeCount}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Empty state */}
              {sectionGroups.length === 0 && (
                <p className="sgv-empty">No violations match the current filter.</p>
              )}

              {/* Section cards */}
              {sectionGroups
                .filter((g) => sectionFilter === 'all' || g.sectionLabel === sectionFilter)
                .map((group) => {
                  const isExpanded = expandedSections.has(group.sectionLabel);
                  const totalImpact =
                    group.impactCounts.critical +
                    group.impactCounts.serious +
                    group.impactCounts.moderate +
                    group.impactCounts.minor;

                  return (
                    <section key={group.sectionLabel} className="sgv-card">
                      {/* Collapsible header */}
                      <button
                        className="sgv-card__header"
                        onClick={() =>
                          setExpandedSections((prev) => {
                            const next = new Set(prev);
                            next.has(group.sectionLabel)
                              ? next.delete(group.sectionLabel)
                              : next.add(group.sectionLabel);
                            return next;
                          })
                        }
                        aria-expanded={isExpanded}
                        type="button"
                      >
                        <div className="sgv-card__title-row">
                          <span className={`sev-tag sev-tag--${group.worstImpact}`}>
                            {group.worstImpact}
                          </span>
                          <span className="sgv-card__label">{group.sectionLabel}</span>
                          <span className="sgv-card__meta">
                            {group.violations.length} rule{group.violations.length !== 1 ? 's' : ''}
                            {' · '}
                            {group.nodeCount} element{group.nodeCount !== 1 ? 's' : ''}
                          </span>
                          <span className="sgv-card__chevron" aria-hidden="true">
                            {isExpanded ? '▾' : '▸'}
                          </span>
                        </div>

                        {/* Severity distribution bar */}
                        {totalImpact > 0 && (
                          <div className="sgv-card__sev-bar" aria-hidden="true">
                            {group.impactCounts.critical > 0 && (
                              <span
                                className="sgv-sev-seg sgv-sev-seg--critical"
                                style={{ flex: group.impactCounts.critical }}
                                title={`${group.impactCounts.critical} critical`}
                              />
                            )}
                            {group.impactCounts.serious > 0 && (
                              <span
                                className="sgv-sev-seg sgv-sev-seg--serious"
                                style={{ flex: group.impactCounts.serious }}
                                title={`${group.impactCounts.serious} serious`}
                              />
                            )}
                            {group.impactCounts.moderate > 0 && (
                              <span
                                className="sgv-sev-seg sgv-sev-seg--moderate"
                                style={{ flex: group.impactCounts.moderate }}
                                title={`${group.impactCounts.moderate} moderate`}
                              />
                            )}
                            {group.impactCounts.minor > 0 && (
                              <span
                                className="sgv-sev-seg sgv-sev-seg--minor"
                                style={{ flex: group.impactCounts.minor }}
                                title={`${group.impactCounts.minor} minor`}
                              />
                            )}
                          </div>
                        )}
                      </button>

                      {/* Expanded body */}
                      {isExpanded && (
                        <div className="sgv-card__body">
                          {/* Highlight all */}
                          {group.selectors.length > 1 && (
                            <div className="sgv-card__actions">
                              <button
                                className="sgv-card__highlight-all-btn"
                                onClick={() => void onHighlight(group.selectors)}
                                type="button"
                              >
                                Highlight all {group.nodeCount} element
                                {group.nodeCount !== 1 ? 's' : ''}
                              </button>
                            </div>
                          )}

                          {/* Rules list */}
                          {group.violations.sort(sortByImpact).map((v) => {
                            const ruleKey = `${group.sectionLabel}::${v.id}`;
                            const ruleSelectors = group.selectors.filter((sel) =>
                              v.nodes.some((n) => resolveSelector(n.target) === sel)
                            );
                            const isRuleExpanded = expandedRules.has(ruleKey);
                            const visibleSelectors = isRuleExpanded
                              ? ruleSelectors
                              : ruleSelectors.slice(0, 3);
                            const hiddenCount = ruleSelectors.length - 3;

                            return (
                              <div key={v.id} className="sgv-rule">
                                <div className="sgv-rule__header">
                                  <span className={`sev-tag sev-tag--${v.impact ?? 'minor'}`}>
                                    {v.impact ?? 'minor'}
                                  </span>
                                  <code className="sgv-rule__id">{v.id}</code>
                                  <a
                                    href={v.helpUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="sgv-rule__learn"
                                    onClick={(e) => e.stopPropagation()}
                                    aria-label={`Learn more about ${v.id}`}
                                  >
                                    Learn more
                                  </a>
                                </div>
                                <p className="sgv-rule__desc">{v.help}</p>

                                <div className="sgv-rule__selectors">
                                  {visibleSelectors.map((sel) => (
                                    <div key={sel} className="sgv-sel-row">
                                      <code className="sgv-sel-row__code" title={sel}>
                                        {sel.length > 60 ? sel.slice(0, 59) + '…' : sel}
                                      </code>
                                      <button
                                        className="sgv-sel-row__btn"
                                        onClick={() => void onHighlight(sel)}
                                        type="button"
                                        aria-label={`Highlight ${sel}`}
                                      >
                                        Highlight
                                      </button>
                                    </div>
                                  ))}

                                  {!isRuleExpanded && hiddenCount > 0 && (
                                    <button
                                      className="sgv-rule__show-more"
                                      onClick={() =>
                                        setExpandedRules((prev) => new Set([...prev, ruleKey]))
                                      }
                                      type="button"
                                    >
                                      Show {hiddenCount} more element{hiddenCount !== 1 ? 's' : ''}
                                    </button>
                                  )}
                                  {isRuleExpanded && ruleSelectors.length > 3 && (
                                    <button
                                      className="sgv-rule__show-more"
                                      onClick={() =>
                                        setExpandedRules((prev) => {
                                          const next = new Set(prev);
                                          next.delete(ruleKey);
                                          return next;
                                        })
                                      }
                                      type="button"
                                    >
                                      Show less
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  );
                })}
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
