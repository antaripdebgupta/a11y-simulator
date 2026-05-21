import axe from 'axe-core';
import type { Result } from 'axe-core';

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
  if (tags.includes('wcag2aaa')) return 'AAA';
  if (tags.includes('wcag22aa')) return 'WCAG 2.2 AA';
  if (tags.includes('wcag2aa')) return 'AA';
  if (tags.includes('wcag2a')) return 'A';
  return 'best-practice';
};

const SEVERITY_ORDER: Record<string, number> = {
  critical: 0,
  serious: 1,
  moderate: 2,
  minor: 3,
};

export const exportAsJSON = async (violations?: Result[] | null): Promise<void> => {
  let dataToExport = violations;
  let activeTabUrl = '';
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) {
      activeTabUrl = tab.url || '';
      if (!dataToExport && tab.id) {
        const key = `violations_${tab.id}`;
        const res = await chrome.storage.local.get(key);
        dataToExport = ((res as Record<string, any>)[key] as Result[]) || [];
      }
    }
  } catch (error) {
    console.error('Failed to query tab or read violations for JSON export:', error);
  }

  if (!dataToExport) {
    dataToExport = [];
  }

  const enrichedViolations = dataToExport.map((v) => {
    const enrichedNodes = (v.nodes || []).map((node) => {
      const ccData = extractContrastData(node, v.id || '');
      const rawCcData = node.any?.find((c) => c.id === 'color-contrast')?.data;
      return {
        ...node,
        outerHTML: node.html,
        failureSummary: node.failureSummary,
        contrastRatio: ccData?.contrastRatio ?? undefined,
        fgColor: ccData?.fgColor ?? undefined,
        bgColor: ccData?.bgColor ?? undefined,
        fontSize: rawCcData?.fontSize,
        fontWeight: rawCcData?.fontWeight,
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

  // construct axeResults metadata structure
  const axeResults = {
    testEngine: {
      name: 'axe-core',
      version: axe.version,
    },
  };

  const jsonWrapper = {
    url: activeTabUrl || window.location.href,
    timestamp: new Date().toISOString(),
    axeVersion: axeResults.testEngine?.version ?? 'unknown',
    violations: sortedViolations,
  };

  const content = JSON.stringify(jsonWrapper, null, 2);
  const filename = await getExportFilename('json');
  triggerDownload(content, filename, 'application/json;charset=utf-8;');
};

export const exportAsCSV = async (violations?: Result[] | null): Promise<void> => {
  let dataToExport = violations;
  if (!dataToExport) {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id) {
        const key = `violations_${tab.id}`;
        const res = await chrome.storage.local.get(key);
        dataToExport = ((res as Record<string, any>)[key] as Result[]) || [];
      }
    } catch (error) {
      console.error('Failed to read violations from storage for CSV export:', error);
    }
  }

  if (!dataToExport) {
    dataToExport = [];
  }

  const headers = [
    'Violation ID',
    'Impact',
    'WCAG Level',
    'Description',
    'Element Selector',
    'Failure Summary',
    'Outer HTML',
    'Contrast Ratio',
    'FG Color',
    'BG Color',
    'Help URL',
    'WCAG Tags',
  ];
  const rows: string[][] = [headers];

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
      rows.push([id, impact, wcagLevel, description, '', '', '', '', '', '', helpUrl, tags]);
    }
  });

  const csvContent = rows
    .map((row) =>
      row
        .map((cell) => {
          const escaped = String(cell).replace(/"/g, '""');
          return `"${escaped}"`;
        })
        .join(',')
    )
    .join('\r\n');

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
  axe: string;
  summary: {
    rules_failed: number;
    critical: number;
    serious: number;
    moderate: number;
    minor: number;
    total_nodes: number;
  };
  violations: CompactViolation[];
}

export const exportAsCompact = async (
  violations?: Result[] | null,
  metadata?: { url?: string; at?: string; axe?: string } | null
): Promise<void> => {
  let dataToExport = violations;
  let activeTabUrl = '';
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) {
      activeTabUrl = tab.url || '';
      if (!dataToExport && tab.id) {
        const key = `violations_${tab.id}`;
        const res = await chrome.storage.local.get(key);
        dataToExport = ((res as Record<string, any>)[key] as Result[]) || [];
      }
    }
  } catch (error) {
    console.error('Failed to query tab or read violations for compact export:', error);
  }

  if (!dataToExport) {
    dataToExport = [];
  }

  // derive metadata fields
  const url = metadata?.url || activeTabUrl || window.location.href;
  const rawTimestamp = metadata?.at || (metadata as any)?.timestamp || new Date().toISOString();
  const at = rawTimestamp.slice(0, 16).replace('T', ' ');
  const axeVersion = metadata?.axe || (metadata as any)?.axeVersion || axe.version || 'unknown';

  let rules_failed = 0;
  let critical = 0;
  let serious = 0;
  let moderate = 0;
  let minor = 0;
  let total_nodes = 0;

  dataToExport.forEach((v) => {
    rules_failed++;
    const impact = v.impact;
    if (impact === 'critical') critical++;
    else if (impact === 'serious') serious++;
    else if (impact === 'moderate') moderate++;
    else if (impact === 'minor') minor++;

    if (v.nodes) {
      total_nodes += v.nodes.length;
    }
  });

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

  // sort raw violations using the same priority logic (severity and node count)
  const sortedRawViolations = [...dataToExport].sort((a, b) => {
    const sevA = SEVERITY_ORDER[a.impact ?? ''] ?? 4;
    const sevB = SEVERITY_ORDER[b.impact ?? ''] ?? 4;
    if (sevA !== sevB) {
      return sevA - sevB;
    }
    const countA = a.nodes?.length ?? 0;
    const countB = b.nodes?.length ?? 0;
    return countB - countA;
  });

  const compactViolations: CompactViolation[] = sortedRawViolations.map((v) => {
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

  const summary = {
    rules_failed,
    critical,
    serious,
    moderate,
    minor,
    total_nodes,
  };

  const jsonWrapper: CompactReport = {
    url,
    at,
    axe: axeVersion,
    summary,
    violations: compactViolations,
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
