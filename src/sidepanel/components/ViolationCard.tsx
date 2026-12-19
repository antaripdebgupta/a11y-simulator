import React, { useState, useCallback, useMemo, useEffect } from 'react';
import type { Result } from 'axe-core';
import { MessageType } from '../../shared/messages';
import { sendToActiveTab } from '../../shared/messaging';
import { getCodeFix, hasCodeFix, type FixContext } from '../../shared/code-fixes';
import { getCriterionForRule } from '../../shared/wcag-criteria';
import { safeHttpUrl } from '../../shared/utils';

interface ViolationCardProps {
  violation: Result;
  isNeedsReview?: boolean;
  /** When provided, the card skips its own storage lookup (M8). */
  isIgnored?: boolean;
}

interface ImpactStyle {
  bg: string;
  text: string;
  label: string;
}

const IMPACT_STYLES: Record<string, ImpactStyle> = {
  critical: { bg: '#FCEBEB', text: '#A32D2D', label: 'Critical' },
  serious: { bg: '#FAECE7', text: '#993C1D', label: 'Serious' },
  moderate: { bg: '#FAEEDA', text: '#854F0B', label: 'Moderate' },
  minor: { bg: '#F1EFE8', text: '#5F5E5A', label: 'Minor' },
};

const FALLBACK_IMPACT_STYLE: ImpactStyle = IMPACT_STYLES['minor'] as ImpactStyle;

const resolveSelector = (raw: unknown): string | undefined => {
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw) && typeof raw[0] === 'string') return raw[0] as string;
  return undefined;
};

const CopyIcon: React.FC = () => (
  <svg
    width="12"
    height="12"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);

const CheckIcon: React.FC = () => (
  <svg
    width="12"
    height="12"
    viewBox="0 0 24 24"
    fill="none"
    stroke="#16a34a"
    strokeWidth="3"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

const CopyButton: React.FC<{ text: string }> = ({ text }) => {
  const [state, setState] = useState<'idle' | 'copied'>('idle');

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
      setTimeout(() => {
        setState('idle');
      }, 1500);
    } catch (err) {
      console.error('Failed to copy text:', err);
    }
  }, [text]);

  return (
    <button
      className="copy-selector-btn"
      aria-label="Copy CSS selector"
      title={text}
      onClick={handleCopy}
      type="button"
    >
      {state === 'copied' ? <CheckIcon /> : <CopyIcon />}
    </button>
  );
};

const AXE_LIMITATION_RULES: Record<string, string> = {
  'color-contrast': 'axe may miss elements with inherited/layered backgrounds',
  'link-name': 'axe catches empty links only — meaningless text (click here) requires manual check',
  label: 'axe may pass inputs with placeholder text even when label association is broken',
  'label-for-id-mismatch': 'axe only catches this when no other labelling method exists',
  'svg-img-alt': 'axe misses inline SVGs that are not inside a button or link it already flags',
  'placeholder-label-only': 'axe passes inputs that have a placeholder but no visible label',
  'role-button-keyboard': 'axe misses div[role="button"] without tabindex="0"',
  'focus-style-removed': 'axe cannot reliably detect missing focus styles at scale',
};

const CUSTOM_RULE_IDS = new Set([
  'label-for-id-mismatch',
  'svg-img-alt',
  'placeholder-label-only',
  'role-button-keyboard',
  'focus-style-removed',
  'text-spacing-whitespace',
  'viewport-text-resize',
  'focus-obscured-sticky',
  'select-options-grouped',
  'color-contrast-unknown',
  'table-headers-exists',
  'autocomplete-missing',
  'skip-link-functional',
  'heading-hierarchy-skip',
  'aria-label-matches-visible-text',
  'link-text-generic',
  'focus-order-dom-visual-mismatch',
]);

export const ViolationCard: React.FC<ViolationCardProps> = ({
  violation,
  isNeedsReview,
  isIgnored: isIgnoredProp,
}) => {
  const impact = violation.impact ?? 'minor';
  const impactStyle: ImpactStyle = IMPACT_STYLES[impact] ?? FALLBACK_IMPACT_STYLE;

  const [showFix, setShowFix] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'copied'>('idle');

  const wcagLevel = useMemo(() => {
    const tags = violation.tags || [];
    if (tags.includes('wcag2aaa')) return 'AAA';
    if (tags.includes('wcag22aa')) return 'WCAG 2.2 AA';
    if (tags.includes('wcag2aa')) return 'AA';
    if (tags.includes('wcag2a')) return 'A';
    return 'best-practice';
  }, [violation.tags]);

  const firstNode = violation.nodes?.[0];

  const fixContext: FixContext = useMemo(() => {
    return {
      outerHTML: firstNode?.html?.slice(0, 300) ?? '',
      selector: String(firstNode?.target?.[0] ?? ''),
      impact: violation.impact ?? '',
      contrastRatio:
        (firstNode?.any?.find((c: { id: string; data?: Record<string, unknown> }) =>
          ['color-contrast', 'color-contrast-enhanced'].includes(c.id)
        )?.data?.contrastRatio as number) ?? null,
      fgColor:
        (firstNode?.any?.find((c: { id: string; data?: Record<string, unknown> }) =>
          ['color-contrast', 'color-contrast-enhanced'].includes(c.id)
        )?.data?.fgColor as string) ?? null,
      bgColor:
        (firstNode?.any?.find((c: { id: string; data?: Record<string, unknown> }) =>
          ['color-contrast', 'color-contrast-enhanced'].includes(c.id)
        )?.data?.bgColor as string) ?? null,
      expectedContrastRatio:
        (firstNode?.any?.find((c: { id: string; data?: Record<string, unknown> }) =>
          ['color-contrast', 'color-contrast-enhanced'].includes(c.id)
        )?.data?.expectedContrastRatio as string) ?? null,
      labelFor: (() => {
        const html = firstNode?.html ?? '';
        const m = html.match(/for=["']([^"']*)["']/);
        return m?.[1] ?? undefined;
      })(),
      tagName: (() => {
        const m = (firstNode?.html ?? '').match(/^<([a-z][a-z0-9-]*)/i);
        return m?.[1]?.toLowerCase();
      })(),
      inputType: (() => {
        const m = (firstNode?.html ?? '').match(/type=["']([^"']*)["']/i);
        return m?.[1];
      })(),
    };
  }, [firstNode, violation.impact]);

  const fix = useMemo(() => {
    if (!hasCodeFix(violation.id)) return null;
    try {
      return getCodeFix(violation.id, fixContext);
    } catch {
      return null;
    }
  }, [violation.id, fixContext]);

  const handleCopy = useCallback(() => {
    if (!fix) return;
    navigator.clipboard
      .writeText(fix.code)
      .then(() => {
        setCopyState('copied');
        setTimeout(() => setCopyState('idle'), 2000);
      })
      .catch(() => {});
  }, [fix]);

  const allSelectors = useMemo((): string[] => {
    return (violation.nodes || [])
      .flatMap((node) => node.target.map(resolveSelector))
      .filter((sel): sel is string => typeof sel === 'string');
  }, [violation.nodes]);

  const firstSelector = allSelectors[0];
  const nodeCount = useMemo(() => (violation.nodes || []).length, [violation.nodes]);

  const [isIgnoredLocal, setIsIgnored] = useState(false);
  const isControlled = isIgnoredProp !== undefined;
  const isIgnored = isControlled ? isIgnoredProp : isIgnoredLocal;

  const loadIgnoreStatus = useCallback(async () => {
    if (!firstSelector) return;
    try {
      const stored = await chrome.storage.local.get('ignoredViolations');
      const ignoredMap: Record<string, string[]> =
        (stored.ignoredViolations as Record<string, string[]>) || {};
      const ignoredRules = ignoredMap[firstSelector] || [];
      const ignored = ignoredRules.includes(violation.id);
      if (ignored) {
        console.debug('[ViolationCard] Hidden by ignore:', violation.id, firstSelector);
      }
      setIsIgnored(ignored);
    } catch (err) {
      console.error('[ViolationCard] Failed to load ignore status:', err);
    }
  }, [firstSelector, violation.id]);

  useEffect(() => {
    // Parent supplies ignore status — avoid one storage read + listener per card
    if (isControlled) return;
    void loadIgnoreStatus();

    const handleIgnoredUpdated = () => {
      void loadIgnoreStatus();
    };

    window.addEventListener('a11y:ignored-updated', handleIgnoredUpdated);
    return () => {
      window.removeEventListener('a11y:ignored-updated', handleIgnoredUpdated);
    };
  }, [loadIgnoreStatus, isControlled]);

  const handleToggleIgnore = useCallback(async () => {
    if (!firstSelector) return;
    try {
      const stored = await chrome.storage.local.get('ignoredViolations');
      const ignoredMap: Record<string, string[]> =
        (stored.ignoredViolations as Record<string, string[]>) || {};
      const ignoredRules = ignoredMap[firstSelector] || [];

      let nextRules: string[];
      if (ignoredRules.includes(violation.id)) {
        nextRules = ignoredRules.filter((r) => r !== violation.id);
      } else {
        nextRules = [...ignoredRules, violation.id];
      }

      const nextMap = { ...ignoredMap };
      if (nextRules.length === 0) {
        delete nextMap[firstSelector];
      } else {
        nextMap[firstSelector] = nextRules;
      }

      await chrome.storage.local.set({ ignoredViolations: nextMap });
      window.dispatchEvent(new window.CustomEvent('a11y:ignored-updated'));
    } catch (err) {
      console.error('[ViolationCard] Failed to toggle ignore:', err);
    }
  }, [firstSelector, violation.id]);

  const handleHighlight = useCallback(async (): Promise<void> => {
    if (allSelectors.length === 0) return;
    try {
      await sendToActiveTab({
        type: MessageType.HIGHLIGHT_ELEMENT,
        payload: {
          selector: firstSelector,
          selectors: allSelectors,
        },
      });
    } catch (err) {
      console.error('[ViolationCard] Highlight failed:', err);
    }
  }, [firstSelector, allSelectors]);

  return (
    <article
      className="violation-card"
      style={undefined}
      aria-label={`${isNeedsReview ? 'Needs Review' : impactStyle.label} violation: ${violation.id}`}
    >
      <header className="violation-card__header">
        {isNeedsReview ? (
          <span
            className="impact-pill"
            style={{ backgroundColor: '#FEF3C7', color: '#92400E' }}
            aria-label="Manual check required"
          >
            Manual check required
          </span>
        ) : (
          <span
            className="impact-pill"
            style={{ backgroundColor: impactStyle.bg, color: impactStyle.text }}
            aria-label={`Impact: ${impactStyle.label}`}
          >
            {impactStyle.label}
          </span>
        )}
        {wcagLevel === 'AAA' && (
          <span
            className="impact-pill"
            style={{
              backgroundColor: '#f3f4f6',
              color: '#4b5563',
              border: '1px solid #d1d5db',
              textTransform: 'none',
              fontWeight: 500,
            }}
            title="Your target conformance level is likely AA. This is shown for completeness."
            aria-label="AAA — informational"
          >
            AAA — informational
          </span>
        )}
        <code className="violation-card__id">{violation.id}</code>
        {CUSTOM_RULE_IDS.has(violation.id) && (
          <span className="violation-card__custom-badge">Custom rule</span>
        )}
      </header>

      <p className="violation-card__help">{violation.help}</p>

      {firstSelector && (
        <div className="violation-card__selector">
          <span className="violation-card__selector-label">Element:</span>
          <code className="violation-card__selector-code" title={firstSelector}>
            {firstSelector.length > 48 ? `${firstSelector.slice(0, 45)}...` : firstSelector}
          </code>
          <CopyButton text={firstSelector} />
          <span className="violation-card__node-count">
            {nodeCount} element{nodeCount !== 1 ? 's' : ''} affected
          </span>
        </div>
      )}

      {isNeedsReview ? (
        <p className="violation-card__contrast-note">
          ⚠ Background colour cannot be determined automatically — verify contrast manually.
        </p>
      ) : (
        (violation.id === 'color-contrast' || violation.id === 'color-contrast-enhanced') && (
          <p className="violation-card__contrast-note">
            ⚠ Background colour inheritance may cause underreporting. Elements with CSS-layered or
            gradient backgrounds may be missed. Verify manually with a contrast checker.
          </p>
        )
      )}

      {getCriterionForRule(violation.id) === '4.1.1' && (
        <p className="violation-card__axe-note">
          Note: WCAG 4.1.1 was retired in WCAG 2.2 but duplicate IDs remain a confirmed screen
          reader interoperability failure.
        </p>
      )}

      {AXE_LIMITATION_RULES[violation.id] && (
        <p className="violation-card__axe-note">
          ℹ axe limitation: {AXE_LIMITATION_RULES[violation.id]}
        </p>
      )}

      {fix && (
        <div className="violation-fix">
          <button
            className="violation-fix__toggle"
            aria-expanded={showFix}
            onClick={() => setShowFix((v) => !v)}
            type="button"
          >
            <span className="violation-fix__chevron" aria-hidden="true">
              {showFix ? '▾' : '▸'}
            </span>
            How to fix
          </button>

          {showFix && (
            <div
              className="violation-fix__body"
              role="region"
              aria-label={`Fix suggestion for ${violation.id}`}
            >
              <p className="violation-fix__explanation">{fix.explanation}</p>

              <div className="violation-fix__code-wrap">
                <div className="violation-fix__code-header">
                  <span className="violation-fix__lang">{fix.language}</span>
                  <button
                    className={`violation-fix__copy ${copyState === 'copied' ? 'is-copied' : ''}`}
                    onClick={handleCopy}
                    type="button"
                    aria-label={
                      copyState === 'copied' ? 'Code copied to clipboard' : 'Copy fix to clipboard'
                    }
                  >
                    {copyState === 'copied' ? '✓ Copied' : 'Copy'}
                  </button>
                </div>
                <pre className="violation-fix__pre">
                  <code>{fix.code}</code>
                </pre>
              </div>

              <a
                href={safeHttpUrl(fix.docsUrl)}
                target="_blank"
                rel="noopener noreferrer"
                className="violation-fix__docs"
              >
                WCAG docs ↗
              </a>
            </div>
          )}
        </div>
      )}

      <footer className="violation-card__footer">
        {!fix && (
          <a
            href={safeHttpUrl(violation.helpUrl)}
            target="_blank"
            rel="noopener noreferrer"
            className="violation-card__learn-more"
            aria-label={`Learn more about ${violation.id} violation`}
          >
            Learn more ↗
          </a>
        )}

        {firstSelector && (
          <>
            <button
              className="violation-card__ignore-btn"
              onClick={handleToggleIgnore}
              type="button"
              aria-label={`${isIgnored ? 'Unignore' : 'Ignore'} violation: ${violation.id}`}
            >
              {isIgnored ? 'Unignore' : 'Ignore'}
            </button>
            <button
              className="violation-card__highlight-btn"
              onClick={() => void handleHighlight()}
              type="button"
              aria-label={`Highlight element: ${firstSelector}`}
            >
              Highlight
            </button>
          </>
        )}
      </footer>
    </article>
  );
};
