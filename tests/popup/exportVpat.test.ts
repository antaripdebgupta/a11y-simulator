import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { Result } from 'axe-core';
import {
  exportVpat,
  exportSinglePageVpat,
  getWcagUnderstandingUrl,
} from '../../src/popup/utils/exportVpat';
import type { CrawlPageResult, CrawlSummary, CrawlViolationSummary } from '../../src/shared/crawl';

// ─── Browser API stubs ───────────────────────────────────────────────────────

const mockCreateObjectURL = vi.fn().mockReturnValue('blob:test-url');
const mockRevokeObjectURL = vi.fn();
window.URL.createObjectURL = mockCreateObjectURL;
window.URL.revokeObjectURL = mockRevokeObjectURL;

// Capture Blob content so we can inspect the generated HTML
let capturedHtml = '';
let originalBlob: typeof window.Blob;

// Stub document.createElement / body so triggerDownload does not throw.
// Defined here; spies are (re-)applied in beforeEach after vi.restoreAllMocks().
const mockAnchor = {
  href: '',
  download: '',
  click: vi.fn(),
} as unknown as HTMLAnchorElement;

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeSummary(overrides: Partial<CrawlSummary> = {}): CrawlSummary {
  return {
    crawlId: 'test-crawl',
    startUrl: 'https://example.com',
    startedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
    durationMs: 1000,
    pagesScanned: 1,
    pagesErrored: 0,
    avgScore: 70,
    minScore: 70,
    maxScore: 70,
    minScoreUrl: 'https://example.com',
    totalViolations: 1,
    totalNodes: 2,
    mostCommonRule: 'image-alt',
    siteGrade: 'C',
    severityCounts: { critical: 0, serious: 1, moderate: 0, minor: 0 },
    ...overrides,
  };
}

function makeViolationSummary(
  overrides: Partial<CrawlViolationSummary> = {}
): CrawlViolationSummary {
  return {
    ruleId: 'image-alt',
    impact: 'critical',
    description: 'Images must have alt text',
    nodeCount: 2,
    wcag: '1.1.1',
    level: 'wcag2a',
    nodes: [
      {
        selector: 'img#logo',
        html: '<img id="logo" src="logo.png">',
        failureSummary: 'Add alt text',
      },
      {
        selector: '.banner img',
        html: '<img class="banner-img" src="banner.jpg">',
        failureSummary: 'Add alt text',
      },
    ],
    ...overrides,
  };
}

function makePage(violations: CrawlViolationSummary[]): CrawlPageResult {
  return {
    url: 'https://example.com',
    title: 'Home',
    score: 70,
    grade: 'C',
    violationCount: violations.length,
    severityCounts: { critical: 1, serious: 0, moderate: 0, minor: 0 },
    violations,
    loadTimeMs: 500,
    error: null,
  };
}

// ─── Setup / teardown ─────────────────────────────────────────────────────────

beforeEach(() => {
  capturedHtml = '';
  mockAnchor.download = '';
  (mockAnchor as unknown as { click: ReturnType<typeof vi.fn> }).click = vi.fn();
  vi.spyOn(document, 'createElement').mockReturnValue(mockAnchor);
  vi.spyOn(document.body, 'appendChild').mockReturnValue(mockAnchor);
  vi.spyOn(document.body, 'removeChild').mockReturnValue(mockAnchor);
  originalBlob = window.Blob;
  (window as unknown as Record<string, unknown>).Blob = class MockBlob {
    constructor(content: unknown[]) {
      capturedHtml = (content as string[])[0] ?? '';
    }
  };
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  window.Blob = originalBlob;
  vi.restoreAllMocks();
});

// ─── exportVpat ──────────────────────────────────────────────────────────────

describe('exportVpat', () => {
  describe('element rows — nodes present', () => {
    it('renders a table row for each node in the violation', () => {
      const violation = makeViolationSummary();
      const page = makePage([violation]);
      const summary = makeSummary();

      exportVpat(summary, [page]);

      // Two nodes → two <tr> rows inside the element-table
      const rowCount = (capturedHtml.match(/class="el-num"/g) ?? []).length;
      expect(rowCount).toBe(2);
    });

    it('renders the selector as an attribute display for each node', () => {
      const violation = makeViolationSummary({
        nodes: [
          { selector: '#hero-image', html: '<img id="hero-image">', failureSummary: 'Add alt' },
        ],
      });
      const page = makePage([violation]);

      exportVpat(makeSummary(), [page]);

      expect(capturedHtml).toContain('id=&quot;hero-image&quot;');
    });

    it('renders opening HTML tag in the Code column', () => {
      const violation = makeViolationSummary({
        nodes: [
          {
            selector: 'button.cta',
            html: '<button class="cta">Buy</button>',
            failureSummary: 'Fix it',
          },
        ],
      });
      const page = makePage([violation]);

      exportVpat(makeSummary(), [page]);

      // Opening tag is extracted and HTML-escaped
      expect(capturedHtml).toContain('&lt;button class=&quot;cta&quot;&gt;');
    });

    it('renders class-based selector as class attribute display', () => {
      const violation = makeViolationSummary({
        nodes: [{ selector: '.nav-link', html: '<a class="nav-link">', failureSummary: 'Fix it' }],
      });
      const page = makePage([violation]);

      exportVpat(makeSummary(), [page]);

      expect(capturedHtml).toContain('class=&quot;nav-link&quot;');
    });

    it('uses selector as italic fallback when html is empty string', () => {
      const violation = makeViolationSummary({
        nodes: [{ selector: 'div > span', html: '', failureSummary: 'Fix it' }],
      });
      const page = makePage([violation]);

      exportVpat(makeSummary(), [page]);

      // Falls back to selector display in italic span
      expect(capturedHtml).toContain('div &gt; span');
    });

    it('does NOT emit a console.warn when nodes are present', () => {
      const violation = makeViolationSummary(); // has 2 nodes
      const page = makePage([violation]);

      exportVpat(makeSummary(), [page]);

      expect(console.warn).not.toHaveBeenCalled();
    });

    it('shows the correct node count in the rule row', () => {
      const violation = makeViolationSummary(); // 2 nodes
      const page = makePage([violation]);

      exportVpat(makeSummary(), [page]);

      expect(capturedHtml).toContain('Show details for image-alt');
      expect(capturedHtml).toContain('class="rule-count">2</td>');
    });
  });

  describe('element rows — nodes absent (fallback)', () => {
    it('shows the fallback message when nodes array is empty', () => {
      const violation = makeViolationSummary({ nodes: [], nodeCount: 3 });
      const page = makePage([violation]);

      exportVpat(makeSummary(), [page]);

      expect(capturedHtml).toContain('Element detail not available');
    });

    it('shows the fallback message when nodes field is undefined', () => {
      // Omit the nodes key entirely to simulate old stored results without node data
      const { nodes: _omit, ...rest } = makeViolationSummary({ nodeCount: 2 });
      const violation: CrawlViolationSummary = rest as CrawlViolationSummary;
      const page = makePage([violation]);

      exportVpat(makeSummary(), [page]);

      expect(capturedHtml).toContain('Element detail not available');
    });

    it('emits console.warn with rule id and page url when nodes are missing', () => {
      const violation = makeViolationSummary({ nodes: [], nodeCount: 1 });
      const page = makePage([violation]);

      exportVpat(makeSummary(), [page]);

      expect(console.warn).toHaveBeenCalledOnce();
      const msg = (console.warn as ReturnType<typeof vi.fn>).mock.calls[0]![0] as string;
      expect(msg).toContain('image-alt');
      expect(msg).toContain('https://example.com');
      expect(msg).toContain('fresh crawl');
    });

    it('emits one warn per rule with missing nodes, not per page', () => {
      const v1 = makeViolationSummary({ ruleId: 'image-alt', nodes: [] });
      const v2 = makeViolationSummary({ ruleId: 'label', nodes: [] });
      const page = makePage([v1, v2]);

      exportVpat(makeSummary(), [page]);

      expect(console.warn).toHaveBeenCalledTimes(2);
    });

    it('uses nodeCount (not nodes.length) as the displayed count when nodes are absent', () => {
      const { nodes: _omit, ...rest } = makeViolationSummary({ nodeCount: 7 });
      const violation: CrawlViolationSummary = rest as CrawlViolationSummary;
      const page = makePage([violation]);

      exportVpat(makeSummary(), [page]);

      expect(capturedHtml).toContain('>7<');
    });
  });

  describe('mixed pages', () => {
    it('renders node rows for pages with data and fallback for pages without', () => {
      const withNodes = makeViolationSummary({
        nodes: [{ selector: '#a', html: '<a id="a">', failureSummary: 'Fix' }],
      });
      const withoutNodes = makeViolationSummary({ ruleId: 'label', nodes: [] });

      const page1 = makePage([withNodes]);
      const page2: CrawlPageResult = {
        ...makePage([withoutNodes]),
        url: 'https://example.com/about',
        title: 'About',
      };

      exportVpat(makeSummary({ pagesScanned: 2 }), [page1, page2]);

      expect(capturedHtml).toContain('class="el-num"'); // page1 has rows
      expect(capturedHtml).toContain('Element detail not available'); // page2 fallback
      expect(console.warn).toHaveBeenCalledOnce();
    });
  });

  describe('pages with errors are skipped', () => {
    it('does not render element rows for error pages', () => {
      const page: CrawlPageResult = {
        ...makePage([]),
        error: 'Page load failed',
      };

      exportVpat(makeSummary({ pagesScanned: 0, pagesErrored: 1 }), [page]);

      expect(capturedHtml).not.toContain('class="el-num"');
      expect(console.warn).not.toHaveBeenCalled();
    });
  });
});

// ─── exportSinglePageVpat ─────────────────────────────────────────────────────

describe('exportSinglePageVpat', () => {
  const makeAxeResult = (overrides: Partial<Result> = {}): Result =>
    ({
      id: 'color-contrast',
      impact: 'serious',
      description: 'Text must have sufficient contrast',
      help: 'Text must have sufficient contrast',
      helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/color-contrast',
      tags: ['wcag2aa', 'wcag143'],
      nodes: [
        {
          html: '<p style="color:#999">Low contrast text</p>',
          target: ['p.low-contrast'],
          failureSummary: 'Fix the contrast ratio',
          any: [],
          all: [],
          none: [],
        },
      ],
      ...overrides,
    }) as unknown as Result;

  it('maps axe Result nodes into element rows', () => {
    const violation = makeAxeResult();
    exportSinglePageVpat('https://example.com', 'Home', [violation]);

    expect(capturedHtml).toContain('class="el-num"');
    // Selector is extracted from target[0]
    expect(capturedHtml).toContain('low-contrast');
  });

  it('extracts the opening tag from node html', () => {
    const violation = makeAxeResult();
    exportSinglePageVpat('https://example.com', 'Home', [violation]);

    expect(capturedHtml).toContain('&lt;p style=');
  });

  it('handles multiple nodes on the same rule', () => {
    const violation = makeAxeResult({
      nodes: [
        {
          html: '<p>one</p>',
          target: ['p.one'],
          failureSummary: 'Fix',
          any: [],
          all: [],
          none: [],
        },
        {
          html: '<p>two</p>',
          target: ['p.two'],
          failureSummary: 'Fix',
          any: [],
          all: [],
          none: [],
        },
      ],
    });

    exportSinglePageVpat('https://example.com', 'Home', [violation]);

    const rowCount = (capturedHtml.match(/class="el-num"/g) ?? []).length;
    expect(rowCount).toBe(2);
  });

  it('accepts CrawlViolationSummary objects passthrough (ruleId branch)', () => {
    const summary: CrawlViolationSummary = makeViolationSummary({
      nodes: [{ selector: '#x', html: '<div id="x">', failureSummary: 'Fix' }],
    });

    exportSinglePageVpat('https://example.com', 'Home', [summary]);

    expect(capturedHtml).toContain('class="el-num"');
    expect(capturedHtml).toContain('id=&quot;x&quot;');
  });

  it('does not emit console.warn when axe nodes are present', () => {
    const violation = makeAxeResult();
    exportSinglePageVpat('https://example.com', 'Home', [violation]);

    expect(console.warn).not.toHaveBeenCalled();
  });

  it('emits console.warn when axe violation has no nodes', () => {
    const violation = makeAxeResult({ nodes: [] });
    exportSinglePageVpat('https://example.com', 'Home', [violation]);

    expect(console.warn).toHaveBeenCalledOnce();
    const msg = (console.warn as ReturnType<typeof vi.fn>).mock.calls[0]![0] as string;
    expect(msg).toContain('color-contrast');
  });

  it("generates a filename with the hostname and today's date", () => {
    const violation = makeAxeResult();
    exportSinglePageVpat('https://mysite.io/page', 'Test Page', [violation]);

    const downloadAttr = mockAnchor.download as string;
    expect(downloadAttr).toMatch(/^vpat-mysite\.io-\d{4}-\d{2}-\d{2}\.html$/);
  });

  it('uses canonical W3C WCAG 2.2 Understanding slug URLs instead of 404 numeric IDs (BUG-03)', () => {
    expect(getWcagUnderstandingUrl('1.1.1')).toBe(
      'https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html'
    );
    expect(getWcagUnderstandingUrl('1.4.3')).toBe(
      'https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html'
    );
    expect(getWcagUnderstandingUrl('2.5.8')).toBe(
      'https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html'
    );

    const violation = makeAxeResult({
      helpUrl: 'javascript:alert(1)',
    });
    exportSinglePageVpat('javascript:alert(2)', 'Home', [violation]);

    expect(capturedHtml).not.toMatch(/Understanding\/\d+-\d+-\d+\.html/);
    expect(capturedHtml).toContain('Understanding/contrast-minimum.html');
    expect(capturedHtml).not.toContain('href="javascript:');
  });
});
