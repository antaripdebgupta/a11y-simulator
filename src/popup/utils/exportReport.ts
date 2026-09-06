import axe from 'axe-core';
import type { Result } from 'axe-core';
import type { EnrichedAxeNode } from '../../shared/messages';
import { getCriterionForRule, getWcagVersion } from '../../shared/wcag-criteria';
import { splitViolations, computeSeverityCounts } from '../../shared/violation-utils';
import { computeScore, countsFromViolations } from '../../shared/score';
import { IS_FIREFOX } from '../../shared/platform';

const getExportFilename = async (ext: string): Promise<string> => {
  let hostname = 'unknown';
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.url) {
      hostname = new URL(tab.url).hostname || 'unknown';
    }
  } catch (error) {
    console.error('Failed to get active tab hostname for export:', error);
  }

  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');
  const dateStr = `${yyyy}-${mm}-${dd}`;

  return `a11y-report-${hostname}-${dateStr}.${ext}`;
};

const triggerDownload = (content: string, filename: string, mimeType: string): void => {
  const blob = new window.Blob([content], { type: mimeType });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

const CONTRAST_IDS = ['color-contrast', 'color-contrast-enhanced', 'color-contrast-aaa'];

function extractContrastData(node: any, violationId: string) {
  const check = node.any?.find((c: any) => CONTRAST_IDS.includes(c.id));
  if (check?.data && 'contrastRatio' in check.data) {
    return {
      contrastRatio: check.data.contrastRatio as number,
      fgColor: (check.data.fgColor ?? null) as string | null,
      bgColor: (check.data.bgColor ?? null) as string | null,
    };
  }
  if (violationId === 'link-in-text-block') {
    const c = node.any?.find((c: any) => c.id === 'link-in-text-block');
    if (c?.data) {
      return {
        contrastRatio: (c.data.contrastRatio ?? null) as number | null,
        fgColor: (c.data.nodeColor ?? null) as string | null,
        bgColor: (c.data.parentColor ?? null) as string | null,
      };
    }
  }
  return null;
}

const getWcagLevel = (tags?: string[]): string => {
  if (!tags) return 'best-practice';
  if (tags.includes('wcag22aa')) return 'WCAG 2.2 AA';
  if (tags.includes('wcag2aaa')) return 'AAA';
  if (tags.includes('wcag2aa')) return 'AA';
  if (tags.includes('wcag2a')) return 'A';
  if (tags.some((t) => /^wcag\d{3,4}$/.test(t))) return 'WCAG';
  if (tags.includes('best-practice')) return 'best-practice';
  return 'best-practice';
};

const SEVERITY_ORDER: Record<string, number> = {
  critical: 0,
  serious: 1,
  moderate: 2,
  minor: 3,
};

export const exportAsJSON = async (
  violations?: Result[] | null,
  needsReview?: Result[] | null
): Promise<void> => {
  let dataToExport = violations;
  let needsReviewData = needsReview;
  let activeTabUrl = '';
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) {
      activeTabUrl = tab.url || '';
      if (tab.id) {
        if (!dataToExport) {
          const key = `violations_${tab.id}`;
          const res = await chrome.storage.local.get(key);
          dataToExport = ((res as Record<string, any>)[key] as Result[]) || [];
        }
        if (!needsReviewData) {
          const nrKey = `needs_review_${tab.id}`;
          const nrRes = await chrome.storage.local.get([nrKey, `needsReview_${tab.id}`]);
          needsReviewData =
            ((nrRes as Record<string, any>)[nrKey] as Result[]) ||
            ((nrRes as Record<string, any>)[`needsReview_${tab.id}`] as Result[]) ||
            [];
        }
      }
    }
  } catch (error) {
    console.error('Failed to query tab or read violations for JSON export:', error);
  }

  if (!dataToExport) {
    dataToExport = [];
  }
  if (!needsReviewData) {
    needsReviewData = [];
  }

  const enrichedViolations = dataToExport.map((v) => {
    const enrichedNodes = (v.nodes || []).map((node) => {
      const ccData = extractContrastData(node, v.id || '');
      const rawCcData = node.any?.find((c) => c.id === 'color-contrast')?.data;
      const enrichedMeta = node as unknown as EnrichedAxeNode;
      return {
        ...node,
        outerHTML: node.html,
        failureSummary: node.failureSummary,
        contrastRatio: ccData?.contrastRatio ?? undefined,
        fgColor: ccData?.fgColor ?? undefined,
        bgColor: ccData?.bgColor ?? undefined,
        fontSize: rawCcData?.fontSize,
        fontWeight: rawCcData?.fontWeight,
        ...(enrichedMeta.componentName
          ? {
              component: enrichedMeta.componentName,
              framework: enrichedMeta.componentFramework,
            }
          : {}),
      };
    });

    return {
      ...v,
      wcagLevel: getWcagLevel(v.tags),
      nodes: enrichedNodes,
    };
  });

  const sortedViolations = [...enrichedViolations].sort((a, b) => {
    const sevA = SEVERITY_ORDER[a.impact ?? ''] ?? 4;
    const sevB = SEVERITY_ORDER[b.impact ?? ''] ?? 4;
    if (sevA !== sevB) {
      return sevA - sevB;
    }
    const countA = a.nodes?.length ?? 0;
    const countB = b.nodes?.length ?? 0;
    return countB - countA;
  });

  const enrichedNeedsReview = needsReviewData.map((v) => {
    const enrichedNodes = (v.nodes || []).map((node) => {
      const ccData = extractContrastData(node, v.id || '');
      const rawCcData = node.any?.find((c) => c.id === 'color-contrast')?.data;
      const enrichedMeta = node as unknown as EnrichedAxeNode;
      return {
        ...node,
        outerHTML: node.html,
        failureSummary: node.failureSummary,
        contrastRatio: ccData?.contrastRatio ?? undefined,
        fgColor: ccData?.fgColor ?? undefined,
        bgColor: ccData?.bgColor ?? undefined,
        fontSize: rawCcData?.fontSize,
        fontWeight: rawCcData?.fontWeight,
        ...(enrichedMeta.componentName
          ? {
              component: enrichedMeta.componentName,
              framework: enrichedMeta.componentFramework,
            }
          : {}),
      };
    });

    return {
      ...v,
      wcagLevel: getWcagLevel(v.tags),
      reviewReason: 'Background colour or context cannot be determined automatically',
      nodes: enrichedNodes,
    };
  });

  // construct axeResults metadata structure
  const axeResults = {
    testEngine: {
      name: 'axe-core',
      version: axe.version,
    },
  };

  const { wcag, bp: bestPractice } = splitViolations(dataToExport);
  const counts = countsFromViolations(wcag);
  const { score, grade, label } = computeScore(counts);

  const summary = {
    rules_failed: dataToExport.length,
    critical: wcag.filter((v) => v.impact === 'critical').length,
    serious: wcag.filter((v) => v.impact === 'serious').length,
    moderate: wcag.filter((v) => v.impact === 'moderate').length,
    minor: wcag.filter((v) => v.impact === 'minor').length,
    best_practice: bestPractice.length,
    total_nodes: dataToExport.reduce((n, v) => n + (v.nodes?.length ?? 0), 0),
  };

  const jsonWrapper = {
    url: activeTabUrl || window.location.href,
    timestamp: new Date().toISOString(),
    browser: IS_FIREFOX ? 'Firefox' : 'Chrome',
    axeVersion: axeResults.testEngine?.version ?? 'unknown',
    score: { value: score, grade, label },
    summary,
    violations: sortedViolations,
    needsReview: enrichedNeedsReview,
  };

  const content = JSON.stringify(jsonWrapper, null, 2);
  const filename = await getExportFilename('json');
  triggerDownload(content, filename, 'application/json;charset=utf-8;');
};

export const exportAsCSV = async (
  violations?: Result[] | null,
  needsReview?: Result[] | null
): Promise<void> => {
  let dataToExport = violations;
  let needsReviewData = needsReview;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      if (!dataToExport) {
        const key = `violations_${tab.id}`;
        const res = await chrome.storage.local.get(key);
        dataToExport = ((res as Record<string, any>)[key] as Result[]) || [];
      }
      if (!needsReviewData) {
        const nrKey = `needs_review_${tab.id}`;
        const nrRes = await chrome.storage.local.get([nrKey, `needsReview_${tab.id}`]);
        needsReviewData =
          ((nrRes as Record<string, any>)[nrKey] as Result[]) ||
          ((nrRes as Record<string, any>)[`needsReview_${tab.id}`] as Result[]) ||
          [];
      }
    }
  } catch (error) {
    console.error('Failed to read violations from storage for CSV export:', error);
  }

  if (!dataToExport) {
    dataToExport = [];
  }
  if (!needsReviewData) {
    needsReviewData = [];
  }

  const { wcag } = splitViolations(dataToExport);
  const counts = countsFromViolations(wcag);
  const { score, grade, label } = computeScore(counts);

  const scoreRows = [
    ['Accessibility Score', String(score), grade, label],
    ['Formula', '100 - (critical×10 + serious×5 + moderate×2 + minor×1)', '', ''],
  ];

  const headers = [
    'Violation ID',
    'Impact',
    'WCAG Level',
    'Description',
    'Element Selector',
    'Component Name',
    'Framework',
    'Failure Summary',
    'Outer HTML',
    'Contrast Ratio',
    'FG Color',
    'BG Color',
    'Help URL',
    'WCAG Tags',
  ];
  const rows: string[][] = [...scoreRows, headers];

  dataToExport.forEach((v) => {
    const id = v.id || '';
    const impact = v.impact || '';
    const wcagLevel = getWcagLevel(v.tags);
    const description = v.description || '';
    const helpUrl = v.helpUrl || '';
    const tags = (v.tags || []).join('; ');

    if (v.nodes && v.nodes.length > 0) {
      v.nodes.forEach((node) => {
        const selector = Array.isArray(node.target)
          ? node.target.join(' ')
          : String(node.target || '');
        const failureSummary = node.failureSummary || '';
        const outerHTML = node.html || '';
        const enrichedMeta = node as unknown as EnrichedAxeNode;
        const componentName = enrichedMeta.componentName ?? '';
        const framework = enrichedMeta.componentFramework ?? '';

        const ccData = extractContrastData(node, id);
        const contrastRatio =
          ccData?.contrastRatio !== null && ccData?.contrastRatio !== undefined
            ? String(ccData.contrastRatio)
            : '';
        const fgColor = ccData?.fgColor || '';
        const bgColor = ccData?.bgColor || '';

        rows.push([
          id,
          impact,
          wcagLevel,
          description,
          selector,
          componentName,
          framework,
          failureSummary,
          outerHTML,
          contrastRatio,
          fgColor,
          bgColor,
          helpUrl,
          tags,
        ]);
      });
    } else {
      rows.push([
        id,
        impact,
        wcagLevel,
        description,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        helpUrl,
        tags,
      ]);
    }
  });

  if (needsReviewData.length > 0) {
    rows.push([]);
    rows.push(['--- NEEDS REVIEW (manual verification required) ---']);
    rows.push(headers);

    needsReviewData.forEach((v) => {
      const id = v.id || '';
      const impact = v.impact || '';
      const wcagLevel = getWcagLevel(v.tags);
      const description = v.description || '';
      const helpUrl = v.helpUrl || '';
      const tags = (v.tags || []).join('; ');

      if (v.nodes && v.nodes.length > 0) {
        v.nodes.forEach((node) => {
          const selector = Array.isArray(node.target)
            ? node.target.join(' ')
            : String(node.target || '');
          const failureSummary = node.failureSummary || '';
          const outerHTML = node.html || '';
          const enrichedMeta = node as unknown as EnrichedAxeNode;
          const componentName = enrichedMeta.componentName ?? '';
          const framework = enrichedMeta.componentFramework ?? '';

          const ccData = extractContrastData(node, id);
          const contrastRatio =
            ccData?.contrastRatio !== null && ccData?.contrastRatio !== undefined
              ? String(ccData.contrastRatio)
              : '';
          const fgColor = ccData?.fgColor || '';
          const bgColor = ccData?.bgColor || '';

          rows.push([
            id,
            impact,
            wcagLevel,
            description,
            selector,
            componentName,
            framework,
            failureSummary,
            outerHTML,
            contrastRatio,
            fgColor,
            bgColor,
            helpUrl,
            tags,
          ]);
        });
      } else {
        rows.push([
          id,
          impact,
          wcagLevel,
          description,
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          helpUrl,
          tags,
        ]);
      }
    });
  }

  //summary block
  let activeTabUrl = '';
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.url) activeTabUrl = tab.url;
  } catch {
    /* ignore */
  }

  const { bp: bestPractice } = splitViolations(dataToExport);
  const summary = {
    rules_failed: dataToExport.length,
    critical: wcag.filter((v) => v.impact === 'critical').length,
    serious: wcag.filter((v) => v.impact === 'serious').length,
    moderate: wcag.filter((v) => v.impact === 'moderate').length,
    minor: wcag.filter((v) => v.impact === 'minor').length,
    best_practice: bestPractice.length,
    total_nodes: dataToExport.reduce((n, v) => n + (v.nodes?.length ?? 0), 0),
  };

  const at = new Date().toISOString().slice(0, 16).replace('T', ' ');

  const q = (s: string) => `"${String(s).replace(/"/g, '""')}"`;

  const summaryBlock = [
    [q('A11y Simulator Report'), q('')],
    [q('Page'), q(activeTabUrl)],
    [q('Scanned'), q(at)],
    [q('Browser'), q(IS_FIREFOX ? 'Firefox' : 'Chrome')],
    [q('Axe-core version'), q(axe.version ?? 'unknown')],
    [q('Rules failed'), q(String(summary.rules_failed))],
    [q('Critical'), q(String(summary.critical))],
    [q('Serious'), q(String(summary.serious))],
    [q('Moderate'), q(String(summary.moderate))],
    [q('Minor'), q(String(summary.minor))],
    [q('Best practice'), q(String(summary.best_practice))],
    [q('Total nodes'), q(String(summary.total_nodes))],
  ]
    .map((r) => r.join(','))
    .join('\r\n');

  // violations table
  const violationsTable = rows
    .map((row) =>
      row
        .map((cell) => {
          const escaped = String(cell).replace(/"/g, '""');
          return `"${escaped}"`;
        })
        .join(',')
    )
    .join('\r\n');

  const csvContent = summaryBlock + '\r\n\r\n' + violationsTable;

  const filename = await getExportFilename('csv');
  triggerDownload(csvContent, filename, 'text/csv;charset=utf-8;');
};

interface CompactNode {
  fix: string;
  contrast?:
    | {
        ratio?: number | undefined;
        required?: number | undefined;
        fg?: string | undefined;
        bg?: string | undefined;
      }
    | undefined;
  s?: string | undefined;
  html?: string | undefined;
  count?: number | undefined;
  selectors?: string[] | undefined;
  html_example?: string | undefined;
  component?: string | undefined;
  framework?: string | undefined;
}

interface CompactViolation {
  rule: string;
  impact: string;
  wcag: string;
  level: string;
  desc: string;
  ref: string;
  nodes: CompactNode[];
}

interface CompactReport {
  url: string;
  at: string;
  browser: string;
  axe: string;
  summary: {
    rules_failed: number;
    critical: number;
    serious: number;
    moderate: number;
    minor: number;
    best_practice: number;
    total_nodes: number;
    score: number;
    grade: string;
  };
  violations: CompactViolation[];
  needs_review: CompactViolation[];
}

const buildCompactViolations = (data: Result[]): CompactViolation[] => {
  const deriveWcag = (tags?: string[]): string => {
    if (!tags) return '';
    const matchTag = tags.find((t) => /^wcag\d+$/.test(t));
    if (!matchTag) return '';
    const digits = matchTag.substring(4);
    if (digits.length >= 3) {
      return `${digits[0] || ''}.${digits[1] || ''}.${digits.substring(2)}`;
    }
    return digits.split('').join('.');
  };

  const sortedRaw = [...data].sort((a, b) => {
    const sevA = SEVERITY_ORDER[a.impact ?? ''] ?? 4;
    const sevB = SEVERITY_ORDER[b.impact ?? ''] ?? 4;
    if (sevA !== sevB) {
      return sevA - sevB;
    }
    const countA = a.nodes?.length ?? 0;
    const countB = b.nodes?.length ?? 0;
    return countB - countA;
  });

  return sortedRaw.map((v) => {
    const wcag = deriveWcag(v.tags);
    const level = getWcagLevel(v.tags);
    const ref = v.helpUrl ? (v.helpUrl.split('?')[0] ?? '') : '';

    const processedNodes = (v.nodes || []).map((node) => {
      let fix = '';
      if (node.failureSummary) {
        const lines = node.failureSummary
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean);
        const fixLine = lines.find((l) => !/^Fix (any|all) of the following:?/i.test(l));
        fix = fixLine || '';
      }

      const outerHTML = node.html || '';
      const selector = node.target && node.target[0] ? String(node.target[0]) : '';
      const enrichedMeta = node as unknown as EnrichedAxeNode;

      let contrast: CompactNode['contrast'] = undefined;
      const ccData = extractContrastData(node, v.id || '');
      if (ccData) {
        const check = node.any?.find(
          (c) => CONTRAST_IDS.includes(c.id) || c.id === 'link-in-text-block'
        );
        const expectedRatio = check?.data?.expectedContrastRatio ?? check?.data?.required;
        contrast = {
          ratio: ccData.contrastRatio !== null ? ccData.contrastRatio : undefined,
          required: typeof expectedRatio === 'number' ? expectedRatio : undefined,
          fg: ccData.fgColor !== null ? ccData.fgColor : undefined,
          bg: ccData.bgColor !== null ? ccData.bgColor : undefined,
        };
      }

      return {
        fix,
        outerHTML,
        selector,
        contrast,
        component: enrichedMeta.componentName ?? undefined,
        framework: enrichedMeta.componentFramework ?? undefined,
      };
    });

    const groups: Record<
      string,
      { fix: string; contrast?: CompactNode['contrast']; nodes: typeof processedNodes }
    > = {};
    processedNodes.forEach((n) => {
      const groupKey =
        n.contrast !== undefined && n.contrast.ratio !== undefined
          ? `${n.fix}|${n.contrast.ratio}`
          : n.fix;

      if (!groups[groupKey]) {
        groups[groupKey] = {
          fix: n.fix,
          contrast: n.contrast,
          nodes: [],
        };
      }
      groups[groupKey]!.nodes.push(n);
    });

    const finalNodes = Object.values(groups).map((g): CompactNode => {
      const count = g.nodes.length;
      const firstNode = g.nodes[0];

      const nodeObj: CompactNode = {
        fix: g.fix,
      };

      if (g.contrast !== undefined) {
        nodeObj.contrast = g.contrast;
      }

      if (firstNode) {
        if (count === 1) {
          nodeObj.s = firstNode.selector;
          nodeObj.html = firstNode.outerHTML.slice(0, 100);
        } else {
          nodeObj.count = count;
          nodeObj.selectors = g.nodes.map((n) => n.selector);
          nodeObj.html_example = firstNode.outerHTML.slice(0, 100);
        }
        if (firstNode.component) {
          nodeObj.component = firstNode.component;
          nodeObj.framework = firstNode.framework;
        }
      }

      return nodeObj;
    });

    return {
      rule: v.id || 'unknown',
      impact: v.impact || 'unknown',
      wcag,
      level,
      desc: v.description || '',
      ref,
      nodes: finalNodes,
    };
  });
};

export const exportAsCompact = async (
  violations?: Result[] | null,
  metadata?: { url?: string; at?: string; axe?: string } | null,
  needsReview?: Result[] | null
): Promise<void> => {
  let dataToExport = violations;
  let needsReviewData = needsReview;
  let activeTabUrl = '';
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) {
      activeTabUrl = tab.url || '';
      if (tab.id) {
        if (!dataToExport) {
          const key = `violations_${tab.id}`;
          const res = await chrome.storage.local.get(key);
          dataToExport = ((res as Record<string, any>)[key] as Result[]) || [];
        }
        if (!needsReviewData) {
          const nrKey = `needs_review_${tab.id}`;
          const nrRes = await chrome.storage.local.get([nrKey, `needsReview_${tab.id}`]);
          needsReviewData =
            ((nrRes as Record<string, any>)[nrKey] as Result[]) ||
            ((nrRes as Record<string, any>)[`needsReview_${tab.id}`] as Result[]) ||
            [];
        }
      }
    }
  } catch (error) {
    console.error('Failed to query tab or read violations for compact export:', error);
  }

  if (!dataToExport) {
    dataToExport = [];
  }
  if (!needsReviewData) {
    needsReviewData = [];
  }

  // derive metadata fields
  const url = metadata?.url || activeTabUrl || window.location.href;
  const rawTimestamp = metadata?.at || (metadata as any)?.timestamp || new Date().toISOString();
  const at = rawTimestamp.slice(0, 16).replace('T', ' ');
  const axeVersion = metadata?.axe || (metadata as any)?.axeVersion || axe.version || 'unknown';

  const { wcag, bp: bestPractice } = splitViolations(dataToExport);
  const counts = countsFromViolations(wcag);
  const { score, grade } = computeScore(counts);

  const summary = {
    rules_failed: dataToExport.length, // total including BP
    critical: wcag.filter((v) => v.impact === 'critical').length,
    serious: wcag.filter((v) => v.impact === 'serious').length,
    moderate: wcag.filter((v) => v.impact === 'moderate').length,
    minor: wcag.filter((v) => v.impact === 'minor').length,
    best_practice: bestPractice.length,
    total_nodes: dataToExport.reduce((n, v) => n + (v.nodes?.length ?? 0), 0),
    score,
    grade,
  };

  const compactViolations = buildCompactViolations(dataToExport);
  const compactNeedsReview = buildCompactViolations(needsReviewData);

  const jsonWrapper: CompactReport = {
    url,
    at,
    browser: (metadata as any)?.browser || (IS_FIREFOX ? 'Firefox' : 'Chrome'),
    axe: axeVersion,
    summary,
    violations: compactViolations,
    needs_review: compactNeedsReview,
  };

  let hostname = 'unknown';
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.url) {
      hostname = new URL(tab.url).hostname || 'unknown';
    }
  } catch (error) {
    console.error('Failed to get active tab hostname for compact export:', error);
  }

  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');
  const dateStr = `${yyyy}-${mm}-${dd}`;
  const filename = `a11y-report-compact-${hostname}-${dateStr}.json`;

  const content = JSON.stringify(jsonWrapper, null, 2);
  triggerDownload(content, filename, 'application/json;charset=utf-8;');
};

export type Violation = Result;

const getSelectorText = (target: unknown): string => {
  if (typeof target === 'string') {
    return target;
  }
  if (Array.isArray(target)) {
    return target
      .map((item) => {
        if (typeof item === 'string') return item;
        if (Array.isArray(item)) return item.join(' ');
        return String(item || '');
      })
      .join(' ');
  }
  return String(target || '');
};

const getWcagCriterionStr = (tags?: string[]): string => {
  if (!tags) return '';
  const wcagTag = tags.find((t) => /^wcag\d{3,4}$/.test(t));
  if (!wcagTag) return '';

  const digits = wcagTag.slice(4);
  let formatted = '';
  if (digits.length >= 3) {
    formatted = `${digits[0]}.${digits[1]}.${digits.substring(2)}`;
  } else {
    formatted = digits.split('').join('.');
  }

  let level = '';
  if (tags.includes('wcag2a')) {
    level = 'A';
  } else if (tags.includes('wcag2aa') || tags.includes('wcag21aa') || tags.includes('wcag22aa')) {
    level = 'AA';
  } else if (tags.includes('wcag2aaa')) {
    level = 'AAA';
  }

  if (level) {
    return `${formatted} (${level})`;
  }
  return formatted;
};

export function exportAsMarkdown(
  violations: Violation[],
  pageUrl: string,
  scanTime: Date,
  needsReview: Violation[] = []
): string {
  const escapeHtmlInText = (text: string): string => text.replace(/</g, '\\<').replace(/>/g, '\\>');

  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  const day = String(scanTime.getDate()).padStart(2, '0');
  const month = months[scanTime.getMonth()];
  const year = scanTime.getFullYear();
  const hours = String(scanTime.getHours()).padStart(2, '0');
  const minutes = String(scanTime.getMinutes()).padStart(2, '0');
  const formattedDate = `${day} ${month} ${year}, ${hours}:${minutes}`;

  const { wcag, bp: bestPractice } = splitViolations(violations);
  const counts = computeSeverityCounts(wcag);
  const { score, grade, label } = computeScore(counts);
  const wcagRuleCount = wcag.length;
  const bpCount = bestPractice.length;

  const critical = wcag.filter((v) => v.impact === 'critical');
  const serious = wcag.filter((v) => v.impact === 'serious');
  const moderate = wcag.filter((v) => v.impact === 'moderate');
  const minor = wcag.filter((v) => v.impact === 'minor');

  const totalLine =
    bpCount > 0
      ? `**Total violations:** ${wcagRuleCount} WCAG + ${bpCount} best practice`
      : `**Total violations:** ${wcagRuleCount} WCAG`;

  const severityLine =
    `**Severity:** ${counts.critical} critical, ${counts.serious} serious, ` +
    `${counts.moderate} moderate, ${counts.minor} minor`;

  let md = `## Accessibility Report\n\n`;
  md += `**Page:** ${pageUrl}\n`;
  md += `**Scanned:** ${formattedDate}\n`;
  md += `**Browser:** ${IS_FIREFOX ? 'Firefox' : 'Chrome'}\n`;
  md += `**Tool:** A11y Simulator (axe-core)\n`;
  md += `**Accessibility Score:** ${score}/100 — Grade ${grade} (${label})\n`;
  md += `${totalLine}\n`;
  md += `${severityLine}\n`;
  md +=
    `> Score formula: 100 − (${counts.critical}×10 + ${counts.serious}×5 + ` +
    `${counts.moderate}×2 + ${counts.minor}×1) = ${score}\n` +
    `> This score covers automated checks only (~30–40% of WCAG issues).\n\n`;
  md += `---\n`;

  const renderTable = (title: string, list: Violation[]) => {
    let tableMd = `\n### ${title} (${list.length})\n\n`;
    const isBp = title === 'Best Practice';
    const lastColHeader = isBp ? 'Note' : 'WCAG';
    tableMd += `| Rule | Description | Element | ${lastColHeader} |\n`;
    tableMd += `|------|-------------|---------|------|\n`;
    for (const v of list) {
      const ruleId = `\`${escapeHtmlInText(v.id)}\``;
      const desc = escapeHtmlInText(v.description || '').replace(/\|/g, '\\|');

      const firstNode = v.nodes && v.nodes[0];
      let selectorStr = '';
      if (firstNode) {
        const rawSel = getSelectorText(firstNode.target);
        let truncated = rawSel;
        if (truncated.length > 60) {
          truncated = truncated.slice(0, 60) + '…';
        }
        selectorStr = `\`${truncated.replace(/\|/g, '\\|')}\``;
        if (v.nodes.length > 1) {
          selectorStr += ` (+${v.nodes.length - 1} more)`;
        }
      }

      let lastColVal = '';
      if (isBp) {
        const criterionCode = getCriterionForRule(v.id);
        const hasWcagTag = v.tags && v.tags.some((t) => /^wcag\d/.test(t));
        lastColVal =
          hasWcagTag && criterionCode
            ? `${getWcagVersion(criterionCode) || ''} ${criterionCode}`.trim()
            : 'Best practice';
      } else {
        lastColVal = getWcagCriterionStr(v.tags);
      }

      tableMd += `| ${ruleId} | ${desc} | ${selectorStr} | ${lastColVal} |\n`;
    }
    return tableMd;
  };

  if (critical.length > 0) md += renderTable('Critical', critical);
  if (serious.length > 0) md += renderTable('Serious', serious);
  if (moderate.length > 0) md += renderTable('Moderate', moderate);
  if (minor.length > 0) md += renderTable('Minor', minor);
  if (bestPractice.length > 0) md += renderTable('Best Practice', bestPractice);

  if (needsReview && needsReview.length > 0) {
    md += `\n### ⚠ Needs Review (${needsReview.length})\n\n`;
    md += `> These items require manual verification — automated tools cannot determine contrast ratios for gradient, image, or layered backgrounds.\n\n`;
    md += `| Rule | Description | Element | WCAG |\n`;
    md += `|------|-------------|---------|------|\n`;
    for (const v of needsReview) {
      const ruleId = `\`${escapeHtmlInText(v.id)}\``;
      const desc = escapeHtmlInText(v.description || '').replace(/\|/g, '\\|');
      const firstNode = v.nodes && v.nodes[0];
      let selectorStr = '';
      if (firstNode) {
        const rawSel = getSelectorText(firstNode.target);
        let truncated = rawSel;
        if (truncated.length > 60) {
          truncated = truncated.slice(0, 60) + '…';
        }
        selectorStr = `\`${truncated.replace(/\|/g, '\\|')}\``;
        if (v.nodes.length > 1) {
          selectorStr += ` (+${v.nodes.length - 1} more)`;
        }
      }
      const lastColVal = getWcagCriterionStr(v.tags);
      md += `| ${ruleId} | ${desc} | ${selectorStr} | ${lastColVal} |\n`;
    }
  }

  md += `\n---\n`;
  md += `*Generated by [A11y Simulator](https://github.com/antaripdebgupta/a11y-simulator)*\n`;

  return md;
}
