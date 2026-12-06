import React, { useState, useEffect, useCallback, useMemo } from 'react';
import type { Result } from 'axe-core';
import { MessageType, type AriaTreeNode, type RequestAriaTreePayload } from '../shared/messages';
import { sendToActiveTab } from '../shared/messaging';
import { AriaTreeNodeItem } from './components/AriaTreeNode';
import { extractViolationSelectors } from './ViolationsTab';
import './AriaTreeTab.css';

const LANDMARK_ROLES = new Set([
  'banner',
  'complementary',
  'contentinfo',
  'form',
  'main',
  'navigation',
  'region',
  'search',
]);

const INTERACTIVE_ROLES = new Set([
  'button',
  'checkbox',
  'combobox',
  'link',
  'listbox',
  'menuitem',
  'option',
  'radio',
  'searchbox',
  'slider',
  'spinbutton',
  'switch',
  'tab',
  'textbox',
  'treeitem',
]);

const getFilteredTree = (
  nodes: AriaTreeNode[],
  mode: 'smart' | 'issues' | 'all'
): AriaTreeNode[] => {
  if (mode === 'all') {
    return nodes;
  }

  const result: AriaTreeNode[] = [];

  for (const node of nodes) {
    const filteredChildren = getFilteredTree(node.children, mode);

    let isVisible = false;
    if (mode === 'smart') {
      isVisible = node.role !== 'generic' || node.hasIssue || filteredChildren.length > 0;
    } else if (mode === 'issues') {
      isVisible = node.hasIssue || filteredChildren.length > 0;
    }

    if (isVisible) {
      result.push({
        ...node,
        children: filteredChildren,
      });
    }
  }

  return result;
};

export interface AriaTreeTabProps {
  violations: Result[];
  onHighlight: (selector: string) => Promise<void>;
}

export const AriaTreeTab: React.FC<AriaTreeTabProps> = ({ violations, onHighlight }) => {
  const [ariaTree, setAriaTree] = useState<AriaTreeNode[]>([]);
  const [isLoadingTree, setIsLoadingTree] = useState(false);
  const [treeHasLoaded, setTreeHasLoaded] = useState(false);
  const [treeFilterMode, setTreeFilterMode] = useState<'smart' | 'issues' | 'all'>('smart');
  const [treeSearchQuery, setTreeSearchQuery] = useState('');
  const [readingOrderStats, setReadingOrderStats] = useState<{
    total: number;
    mismatches: number;
    active: boolean;
  } | null>(null);

  useEffect(() => {
    chrome.storage.local
      .get('ariaTreeFilterMode')
      .then((stored) => {
        if (stored.ariaTreeFilterMode) {
          setTreeFilterMode(stored.ariaTreeFilterMode as 'smart' | 'issues' | 'all');
        }
      })
      .catch(console.error);
  }, []);

  const handleFilterModeChange = useCallback(
    async (mode: 'smart' | 'issues' | 'all'): Promise<void> => {
      setTreeFilterMode(mode);
      await chrome.storage.local.set({ ariaTreeFilterMode: mode });
    },
    []
  );

  useEffect(() => {
    let active = true;
    const fetchStats = async () => {
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.id || tab.id < 0) return;

        const stats = await chrome.tabs.sendMessage(tab.id, {
          type: MessageType.REQUEST_READING_ORDER_STATS,
        });
        if (active && stats) {
          setReadingOrderStats(stats);
        }
      } catch {
        if (active) {
          setReadingOrderStats(null);
        }
      }
    };

    fetchStats();
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void fetchStats();
    }, 1500);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  const loadAriaTree = useCallback(async (): Promise<void> => {
    setIsLoadingTree(true);
    try {
      const payload: RequestAriaTreePayload = {
        violationSelectors: extractViolationSelectors(violations),
      };
      const response = await sendToActiveTab<{ tree?: AriaTreeNode[] }>({
        type: MessageType.REQUEST_ARIA_TREE,
        payload,
      });
      setAriaTree(response?.tree ?? []);
    } catch (err) {
      console.error('[SidePanel] ARIA tree load failed:', err);
    } finally {
      setIsLoadingTree(false);
      setTreeHasLoaded(true);
    }
  }, [violations]);

  useEffect(() => {
    void loadAriaTree();
  }, [loadAriaTree]);

  // Compute live stats by walking the full tree
  const stats = useMemo(() => {
    let landmarks = 0;
    let interactive = 0;
    let violationCount = 0;
    let total = 0;

    const walk = (node: AriaTreeNode) => {
      total++;
      if (node.hasIssue) {
        violationCount++;
      }
      if (LANDMARK_ROLES.has(node.role)) {
        landmarks++;
      }
      if (INTERACTIVE_ROLES.has(node.role)) {
        interactive++;
      }
      node.children.forEach(walk);
    };

    ariaTree.forEach(walk);

    return { landmarks, interactive, violations: violationCount, total };
  }, [ariaTree]);

  // ARIA tree with filter mode applied.
  const displayTree = useMemo(() => {
    return getFilteredTree(ariaTree, treeFilterMode);
  }, [ariaTree, treeFilterMode]);

  return (
    <>
      {readingOrderStats && readingOrderStats.active && (
        <div
          className="reading-order-banner"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            padding: '10px 12px',
            margin: '8px 12px',
            borderRadius: '6px',
            backgroundColor: readingOrderStats.mismatches > 0 ? '#fef2f2' : '#f0fdf4',
            border: `1px solid ${readingOrderStats.mismatches > 0 ? '#fca5a5' : '#bbf7d0'}`,
            fontSize: '12px',
            color: readingOrderStats.mismatches > 0 ? '#991b1b' : '#166534',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
            <span>Reading Order Overlay Active</span>
            <span>{readingOrderStats.total} elements tracked</span>
          </div>
          <div>
            {readingOrderStats.mismatches > 0 ? (
              <div>
                <span style={{ fontWeight: 700 }}>
                  {readingOrderStats.mismatches} elements may violate{' '}
                  <a
                    href="https://www.w3.org/WAI/WCAG21/Understanding/meaningful-sequence"
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      color: '#b91c1c',
                      textDecoration: 'underline',
                      fontWeight: 700,
                    }}
                  >
                    WCAG 1.3.2 (Meaningful Sequence)
                  </a>
                </span>
              </div>
            ) : (
              <span>
                No reading order mismatches detected. DOM order matches visual order sequence.
              </span>
            )}
          </div>
        </div>
      )}
      <div className="aria-tree-toolbar">
        <div className="aria-tree-stats" role="status">
          <span className="aria-tree-stat-item">{stats.landmarks} landmarks</span>
          <span className="aria-tree-stat-item">{stats.interactive} interactive</span>
          <span
            className={`aria-tree-stat-item ${stats.violations > 0 ? 'aria-tree-stat-item--has-violations' : ''}`}
          >
            {stats.violations} violations
          </span>
          <span className="aria-tree-stat-item">{stats.total} total</span>
        </div>
        <div className="aria-tree-filters" role="group" aria-label="Filter tree by content">
          <button
            type="button"
            className={`aria-tree-filter-btn ${treeFilterMode === 'smart' ? 'aria-tree-filter-btn--active' : ''}`}
            onClick={() => void handleFilterModeChange('smart')}
            aria-pressed={treeFilterMode === 'smart'}
          >
            Smart
          </button>
          <button
            type="button"
            className={`aria-tree-filter-btn ${treeFilterMode === 'issues' ? 'aria-tree-filter-btn--active' : ''}`}
            onClick={() => void handleFilterModeChange('issues')}
            aria-pressed={treeFilterMode === 'issues'}
          >
            Issues only
          </button>
          <button
            type="button"
            className={`aria-tree-filter-btn ${treeFilterMode === 'all' ? 'aria-tree-filter-btn--active' : ''}`}
            onClick={() => void handleFilterModeChange('all')}
            aria-pressed={treeFilterMode === 'all'}
          >
            All elements
          </button>
        </div>
        <div className="aria-tree-search-container">
          <input
            type="text"
            placeholder="Search by role, tag, or name..."
            className="aria-tree-search-input"
            value={treeSearchQuery}
            onChange={(e) => setTreeSearchQuery(e.target.value)}
            aria-label="Search accessibility tree"
          />
        </div>
      </div>

      {isLoadingTree && (
        <p className="status-msg" role="status" aria-live="polite">
          Building accessibility tree…
        </p>
      )}

      {!isLoadingTree && treeHasLoaded && displayTree.length === 0 && (
        <p className="status-msg">No accessible elements found on this page.</p>
      )}

      {!isLoadingTree && displayTree.length > 0 && (
        <div
          className="aria-tree-container"
          role="tree"
          aria-label="Accessibility tree of page elements"
        >
          {displayTree.map((node, i) => (
            <AriaTreeNodeItem
              key={`root-${node.tagName}-${i}`}
              node={node}
              depth={0}
              searchQuery={treeSearchQuery}
              onHighlight={onHighlight}
            />
          ))}
        </div>
      )}
    </>
  );
};
