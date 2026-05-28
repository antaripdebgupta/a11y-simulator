import React, { useState, useCallback, useEffect, useMemo } from 'react';
import type { AriaTreeNode as AriaTreeNodeType } from '../../shared/messages';

interface AriaTreeNodeProps {
  node: AriaTreeNodeType;
  depth: number;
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

export const AriaTreeNode: React.FC<AriaTreeNodeProps> = ({
  node,
  depth,
  searchQuery,
  onHighlight,
}) => {
  const [expanded, setExpanded] = useState(() => shouldNodeStartExpanded(node, depth));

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
    (event: React.KeyboardEvent): void => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        handleRowClick();
      }
    },
    [handleRowClick]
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
        className={rowClasses}
        style={indentStyle}
        role="treeitem"
        aria-expanded={hasChildren ? expanded : undefined}
        aria-selected={false}
        tabIndex={0}
        onClick={handleRowClick}
        onKeyDown={handleKeyDown}
        aria-label={`${node.role} ${node.name || node.tagName}`}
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
          <button
            type="button"
            className="aria-tree__inspect-btn"
            onClick={handleInspectClick}
            aria-label={`Highlight element: ${node.selector}`}
            title="Highlight element in page"
          >
            ◎
          </button>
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
