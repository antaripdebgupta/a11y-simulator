import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import type { AriaTreeNode as AriaTreeNodeType } from '../../shared/messages';

interface AriaTreeNodeProps {
  node: AriaTreeNodeType;
  depth: number;
  isRootFirst?: boolean;
  searchQuery: string;
  onHighlight: (selector: string) => void;
}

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

const STRUCTURAL_ROLES = new Set([
  'heading',
  'list',
  'listitem',
  'img',
  'table',
  'row',
  'cell',
  'figure',
  'article',
  'dialog',
  'group',
  'progressbar',
  'meter',
]);

const getRoleCategory = (role: string): 'landmark' | 'interactive' | 'structural' | 'generic' => {
  if (LANDMARK_ROLES.has(role)) return 'landmark';
  if (INTERACTIVE_ROLES.has(role)) return 'interactive';
  if (STRUCTURAL_ROLES.has(role)) return 'structural';
  return 'generic';
};

const hasIssueDescendant = (node: AriaTreeNodeType): boolean => {
  return node.children.some((child) => child.hasIssue || hasIssueDescendant(child));
};

const shouldNodeStartExpanded = (node: AriaTreeNodeType, depth: number): boolean => {
  if (depth === 0) return true;
  if (node.hasIssue || hasIssueDescendant(node)) return true;
  if (LANDMARK_ROLES.has(node.role)) return true;
  if (node.role === 'generic') {
    return node.children.some((child) => child.role !== 'generic' || child.hasIssue);
  }
  return false;
};

const moveRovingTreeFocus = (currentRow: HTMLElement, nextRow: HTMLElement | undefined): void => {
  if (!nextRow || nextRow === currentRow) return;
  const tree = currentRow.closest('[role="tree"]');
  if (tree) {
    tree.querySelectorAll<HTMLElement>('[role="treeitem"]').forEach((item) => {
      item.tabIndex = item === nextRow ? 0 : -1;
    });
  } else {
    currentRow.tabIndex = -1;
    nextRow.tabIndex = 0;
  }
  nextRow.focus();
};

export const AriaTreeNode: React.FC<AriaTreeNodeProps> = ({
  node,
  depth,
  isRootFirst = false,
  searchQuery,
  onHighlight,
}) => {
  const [expanded, setExpanded] = useState(() => shouldNodeStartExpanded(node, depth));
  const [isFocused, setIsFocused] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setExpanded(shouldNodeStartExpanded(node, depth));
  }, [node, depth]);

  const hasChildren = node.children.length > 0;
  const isTruncated = node.tagName === '…';

  const toggleExpand = useCallback((): void => {
    if (hasChildren) setExpanded((prev) => !prev);
  }, [hasChildren]);

  const handleRowClick = useCallback((): void => {
    if (hasChildren) {
      toggleExpand();
    } else if (node.selector && !isTruncated) {
      onHighlight(node.selector);
    }
  }, [hasChildren, toggleExpand, node.selector, isTruncated, onHighlight]);

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>): void => {
      const currentEl = event.currentTarget;
      const tree = currentEl.closest('[role="tree"]');
      const visibleItems = tree
        ? Array.from(tree.querySelectorAll<HTMLElement>('[role="treeitem"]'))
        : [];
      const currentIdx = visibleItems.indexOf(currentEl);

      switch (event.key) {
        case 'Enter':
        case ' ':
          event.preventDefault();
          handleRowClick();
          break;
        case 'h':
        case 'H':
          if (node.selector && !isTruncated) {
            event.preventDefault();
            onHighlight(node.selector);
          }
          break;
        case 'ArrowDown':
          if (currentIdx !== -1 && currentIdx + 1 < visibleItems.length) {
            event.preventDefault();
            moveRovingTreeFocus(currentEl, visibleItems[currentIdx + 1]);
          }
          break;
        case 'ArrowUp':
          if (currentIdx > 0) {
            event.preventDefault();
            moveRovingTreeFocus(currentEl, visibleItems[currentIdx - 1]);
          }
          break;
        case 'ArrowRight':
          if (hasChildren) {
            event.preventDefault();
            if (!expanded) {
              setExpanded(true);
            } else if (currentIdx !== -1 && currentIdx + 1 < visibleItems.length) {
              moveRovingTreeFocus(currentEl, visibleItems[currentIdx + 1]);
            }
          }
          break;
        case 'ArrowLeft':
          event.preventDefault();
          if (hasChildren && expanded) {
            setExpanded(false);
          } else {
            const parentGroup = currentEl.parentElement?.closest('[role="group"]');
            const parentItem = parentGroup?.previousElementSibling as HTMLElement | null;
            if (parentItem && parentItem.getAttribute('role') === 'treeitem') {
              moveRovingTreeFocus(currentEl, parentItem);
            }
          }
          break;
        case 'Home':
          if (visibleItems.length > 0) {
            event.preventDefault();
            moveRovingTreeFocus(currentEl, visibleItems[0]);
          }
          break;
        case 'End':
          if (visibleItems.length > 0) {
            event.preventDefault();
            moveRovingTreeFocus(currentEl, visibleItems[visibleItems.length - 1]);
          }
          break;
      }
    },
    [handleRowClick, hasChildren, expanded, node.selector, isTruncated, onHighlight]
  );

  const handleInspectClick = useCallback(
    (e: React.MouseEvent): void => {
      e.stopPropagation();
      if (node.selector && !isTruncated) {
        onHighlight(node.selector);
      }
    },
    [node.selector, isTruncated, onHighlight]
  );

  const indentStyle: React.CSSProperties = {
    paddingLeft: `${depth * 16 + 8}px`,
  };

  const query = searchQuery.trim().toLowerCase();
  const isSearchActive = query !== '';
  const isMatch = useMemo(() => {
    if (!isSearchActive) return false;
    return (
      node.role.toLowerCase().includes(query) ||
      node.tagName.toLowerCase().includes(query) ||
      node.name.toLowerCase().includes(query)
    );
  }, [query, isSearchActive, node.role, node.tagName, node.name]);

  const shouldDim = isSearchActive && !isMatch;

  const category = getRoleCategory(node.role);

  const rowClasses = [
    'aria-tree__row',
    node.hasIssue ? 'aria-tree__row--has-issue' : '',
    isTruncated ? 'aria-tree__row--truncated' : '',
    shouldDim ? 'aria-tree__row--dimmed' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const rolePillClass = `aria-tree__role-pill aria-tree__role-pill--${category}`;

  const renderHighlightedName = () => {
    if (!node.name) return null;
    if (!isSearchActive || !node.name.toLowerCase().includes(query)) {
      return <span className="aria-tree__name">{node.name}</span>;
    }
    const escapedQuery = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const parts = node.name.split(new RegExp(`(${escapedQuery})`, 'gi'));
    return (
      <span className="aria-tree__name">
        {parts.map((part, index) =>
          part.toLowerCase() === query ? (
            <mark key={index} className="aria-tree__highlight">
              {part}
            </mark>
          ) : (
            part
          )
        )}
      </span>
    );
  };

  const WARNING_ICON = (
    <span
      className="aria-tree__issue-icon"
      aria-label="Has accessibility issue"
      title="Has accessibility issue"
      role="img"
    >
      ⚠
    </span>
  );

  return (
    <div className="aria-tree__subtree">
      <div
        ref={rowRef}
        className={rowClasses}
        style={indentStyle}
        role="treeitem"
        aria-expanded={hasChildren ? expanded : undefined}
        aria-selected={isFocused}
        tabIndex={isRootFirst ? 0 : -1}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        onClick={handleRowClick}
        onKeyDown={handleKeyDown}
        aria-label={`${node.role} ${node.name || node.tagName}${node.hasIssue ? ', has accessibility issue' : ''}`}
      >
        {/* Expand/collapse chevron */}
        <span className="aria-tree__toggle" aria-hidden="true">
          {hasChildren ? (expanded ? '▾' : '▸') : ' '}
        </span>

        {/* Role pill */}
        <span className={rolePillClass} aria-hidden="true">
          {node.role}
        </span>

        {renderHighlightedName()}

        {!isTruncated && (
          <code className="aria-tree__tag" aria-hidden="true">
            {`<${node.tagName}>`}
          </code>
        )}

        {node.hasIssue && WARNING_ICON}

        {!isTruncated && node.selector && (
          <span
            className="aria-tree__inspect-btn"
            aria-hidden="true"
            onClick={handleInspectClick}
            title="Highlight element in page (or press H)"
          >
            ◎
          </span>
        )}
      </div>

      {hasChildren && expanded && (
        <div role="group">
          {node.children.map((child, index) => (
            <AriaTreeNode
              key={`${child.tagName}-${child.role}-${depth}-${index}`}
              node={child}
              depth={depth + 1}
              searchQuery={searchQuery}
              onHighlight={onHighlight}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export const AriaTreeNodeItem = AriaTreeNode;
export default AriaTreeNode;
