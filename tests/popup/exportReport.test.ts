import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { Mock } from 'vitest';
import { exportAsJSON, exportAsCSV, exportAsCompact } from '../../src/popup/utils/exportReport';
import type { Result } from 'axe-core';

const mockCreateObjectURL = vi.fn().mockReturnValue('blob:test-url');
const mockRevokeObjectURL = vi.fn();
window.URL.createObjectURL = mockCreateObjectURL;
window.URL.revokeObjectURL = mockRevokeObjectURL;

describe('Export Report Utils', () => {
  let blobContents: any[] = [];
  let blobOptions: any[] = [];
  let originalBlob: any;

  beforeEach(() => {
    blobContents = [];
    blobOptions = [];
    originalBlob = window.Blob;

    (window as any).Blob = class MockBlob {
      constructor(content: any[], options: any) {
        blobContents.push(content);
        blobOptions.push(options);
      }
    };

    (chrome.tabs.query as Mock).mockResolvedValue([
      { id: 123, url: 'https://example.com/test-page' },
    ]);

    (chrome.storage.local.get as Mock).mockResolvedValue({
      violations_123: [
        {
          id: 'heading-order',
          impact: 'moderate',
          description: 'Headings must be in order',
          tags: ['cat.semantics', 'best-practice'],
          helpUrl: 'https://dequeuniversity.com/rules/axe/4.9/heading-order',
          nodes: [
            {
              html: '<h3>Subheading</h3>',
              target: ['h3'],
              failureSummary: 'Heading level should not skip',
              any: [],
              all: [],
              none: [],
            },
          ],
        },
        {
          id: 'color-contrast',
          impact: 'serious',
          description: 'Text elements must have sufficient color contrast',
          tags: ['cat.color', 'wcag2aa', 'wcag143'],
          helpUrl: 'https://dequeuniversity.com/rules/axe/4.9/color-contrast',
          nodes: [
            {
              html: '<button style="color: red;">Click me</button>',
              target: ['#btn1'],
              failureSummary: 'Fix the contrast!',
              any: [
                {
                  id: 'color-contrast',
                  impact: 'serious',
                  message: 'Element has insufficient contrast',
                  data: {
                    contrastRatio: 2.5,
                    fgColor: '#ff0000',
                    bgColor: '#ffffff',
                    fontSize: '12px',
                    fontWeight: 'bold',
                  },
                },
              ],
              all: [],
              none: [],
            },
            {
              html: '<p style="color: pink;">Another one</p>',
              target: ['p.low-contrast'],
              failureSummary: 'Fix this too!',
              any: [
                {
                  id: 'color-contrast',
                  impact: 'serious',
                  message: 'Element has insufficient contrast',
                  data: {
                    contrastRatio: 3.1,
                    fgColor: '#ffc0cb',
                    bgColor: '#ffffff',
                    fontSize: '14px',
                    fontWeight: 'normal',
                  },
                },
              ],
              all: [],
              none: [],
            },
          ],
        },
        {
          id: 'bypass-nav',
          impact: 'critical',
          description: 'Repeated content needs skip links',
          tags: ['wcag2a', 'wcag241'],
          helpUrl: 'https://dequeuniversity.com/rules/axe/4.9/bypass',
          nodes: [
            {
              html: '<div>Main content</div>',
              target: ['div#main'],
              failureSummary: 'No skip link found',
              any: [],
              all: [],
              none: [],
            },
          ],
        },
      ] as unknown as Result[],
    });
  });

  afterEach(() => {
    window.Blob = originalBlob;
    vi.clearAllMocks();
  });

  describe('exportAsJSON', () => {
    it('wraps violations in a metadata object with URL, timestamp, axeVersion', async () => {
      await exportAsJSON();

      expect(blobContents).toHaveLength(1);
      const parsed = JSON.parse(blobContents[0][0]);

      expect(parsed).toHaveProperty('url', 'https://example.com/test-page');
      expect(parsed).toHaveProperty('timestamp');
      expect(parsed).toHaveProperty('axeVersion');
      expect(parsed).toHaveProperty('violations');
      expect(Array.isArray(parsed.violations)).toBe(true);
    });

    it('sorts violations by severity: critical first, then serious, moderate, minor', async () => {
      await exportAsJSON();

      const parsed = JSON.parse(blobContents[0][0]);
      const violations = parsed.violations;

      expect(violations[0].impact).toBe('critical');
      expect(violations[1].impact).toBe('serious');
      expect(violations[2].impact).toBe('moderate');
    });

    it('sorts within the same severity group by node count descending', async () => {
      (chrome.storage.local.get as Mock).mockResolvedValue({
        violations_123: [
          {
            id: 'serious-few-nodes',
            impact: 'serious',
            nodes: [{ html: '<span>1</span>', target: ['span'] }],
            tags: [],
          },
          {
            id: 'serious-many-nodes',
            impact: 'serious',
            nodes: [
              { html: '<span>1</span>', target: ['span'] },
              { html: '<div>2</div>', target: ['div'] },
            ],
            tags: [],
          },
        ] as unknown as Result[],
      });

      await exportAsJSON();

      const parsed = JSON.parse(blobContents[0][0]);
      const violations = parsed.violations;

      expect(violations[0].id).toBe('serious-many-nodes');
      expect(violations[1].id).toBe('serious-few-nodes');
    });

    it('enriches node results with outerHTML, failureSummary and contrast data', async () => {
      await exportAsJSON();

      const parsed = JSON.parse(blobContents[0][0]);
      const colorContrast = parsed.violations.find((v: any) => v.id === 'color-contrast');

      expect(colorContrast).toBeDefined();
      expect(colorContrast.wcagLevel).toBe('AA');

      const firstNode = colorContrast.nodes[0];
      expect(firstNode.outerHTML).toBe('<button style="color: red;">Click me</button>');
      expect(firstNode.failureSummary).toBe('Fix the contrast!');
      expect(firstNode.contrastRatio).toBe(2.5);
      expect(firstNode.fgColor).toBe('#ff0000');
      expect(firstNode.bgColor).toBe('#ffffff');
      expect(firstNode.fontSize).toBe('12px');
      expect(firstNode.fontWeight).toBe('bold');
    });

    it('derives wcagLevel based on tags', async () => {
      (chrome.storage.local.get as Mock).mockResolvedValue({
        violations_123: [
          { id: 'v1', tags: ['wcag2aaa'] },
          { id: 'v2', tags: ['wcag22aa'] },
          { id: 'v3', tags: ['wcag2aa'] },
          { id: 'v4', tags: ['wcag2a'] },
          { id: 'v5', tags: [] },
        ] as any[],
      });

      await exportAsJSON();
      const parsed = JSON.parse(blobContents[0][0]);
      const violations = parsed.violations;

      expect(violations.find((v: any) => v.id === 'v1').wcagLevel).toBe('AAA');
      expect(violations.find((v: any) => v.id === 'v2').wcagLevel).toBe('WCAG 2.2 AA');
      expect(violations.find((v: any) => v.id === 'v3').wcagLevel).toBe('AA');
      expect(violations.find((v: any) => v.id === 'v4').wcagLevel).toBe('A');
      expect(violations.find((v: any) => v.id === 'v5').wcagLevel).toBe('best-practice');
    });
  });

  describe('exportAsCompact', () => {
    it('creates a compact JSON report matching the schema', async () => {
      const testMetadata = {
        url: 'https://test-compact.com',
        at: '2026-05-21T09:38:24.123Z',
        axe: '4.11.4',
      };

      await exportAsCompact(null, testMetadata);

      expect(blobContents).toHaveLength(1);
      const parsed = JSON.parse(blobContents[0][0]);

      // Schema checks
      expect(parsed).toHaveProperty('url', 'https://test-compact.com');
      expect(parsed).toHaveProperty('at', '2026-05-21 09:38');
      expect(parsed).toHaveProperty('axe', '4.11.4');

      // Summary checks
      expect(parsed).toHaveProperty('summary');
      expect(parsed.summary).toEqual({
        rules_failed: 3,
        critical: 1,
        serious: 1,
        moderate: 1,
        minor: 0,
        total_nodes: 4,
      });

      expect(parsed).toHaveProperty('violations');
      expect(parsed.violations).toHaveLength(3);

      const v0 = parsed.violations[0];
      const v1 = parsed.violations[1];
      const v2 = parsed.violations[2];

      expect(v0.rule).toBe('bypass-nav');
      expect(v0.impact).toBe('critical');
      expect(v0.wcag).toBe('2.4.1');
      expect(v0.level).toBe('A');
      expect(v0.desc).toBe('Repeated content needs skip links');
      expect(v0.ref).toBe('https://dequeuniversity.com/rules/axe/4.9/bypass');

      expect(v1.rule).toBe('color-contrast');
      expect(v1.impact).toBe('serious');
      expect(v1.wcag).toBe('1.4.3');
      expect(v1.level).toBe('AA');
      expect(v1.desc).toBe('Text elements must have sufficient color contrast');
      expect(v1.ref).toBe('https://dequeuniversity.com/rules/axe/4.9/color-contrast');

      expect(v2.rule).toBe('heading-order');
      expect(v2.impact).toBe('moderate');
      expect(v2.wcag).toBe('');
      expect(v2.level).toBe('best-practice');
      expect(v2.desc).toBe('Headings must be in order');
      expect(v2.ref).toBe('https://dequeuniversity.com/rules/axe/4.9/heading-order');

      // Check fields dropped
      expect(v0).not.toHaveProperty('tags');

      // Check node grouping and flattening (count === 1)
      expect(v2.nodes).toHaveLength(1);
      expect(v2.nodes[0]).toEqual({
        fix: 'Heading level should not skip',
        s: 'h3',
        html: '<h3>Subheading</h3>',
      });

      // Check node grouping and flattening for color-contrast (different fixes/ratios)
      expect(v1.nodes).toHaveLength(2);
      expect(v1.nodes[0]).toEqual({
        fix: 'Fix the contrast!',
        contrast: {
          ratio: 2.5,
          fg: '#ff0000',
          bg: '#ffffff',
        },
        s: '#btn1',
        html: '<button style="color: red;">Click me</button>',
      });
      expect(v1.nodes[1]).toEqual({
        fix: 'Fix this too!',
        contrast: {
          ratio: 3.1,
          fg: '#ffc0cb',
          bg: '#ffffff',
        },
        s: 'p.low-contrast',
        html: '<p style="color: pink;">Another one</p>',
      });
    });

    it('groups nodes with identical fix message and contrast ratio', async () => {
      // Mock data to have two nodes with identical fix message and contrast ratio
      (chrome.storage.local.get as any).mockResolvedValue({
        violations_123: [
          {
            id: 'color-contrast',
            impact: 'serious',
            description: 'Text elements must have sufficient color contrast',
            tags: ['cat.color', 'wcag2aa', 'wcag143'],
            helpUrl: 'https://dequeuniversity.com/rules/axe/4.9/color-contrast?some-query=1',
            nodes: [
              {
                html: '<button style="color: red;">Click me</button>',
                target: ['#btn1'],
                failureSummary: 'Fix the contrast!',
                any: [
                  {
                    id: 'color-contrast',
                    data: {
                      contrastRatio: 2.5,
                      fgColor: '#ff0000',
                      bgColor: '#ffffff',
                    },
                  },
                ],
              },
              {
                html: '<button style="color: red;">Click me 2</button>',
                target: ['#btn2'],
                failureSummary: 'Fix the contrast!',
                any: [
                  {
                    id: 'color-contrast',
                    data: {
                      contrastRatio: 2.5,
                      fgColor: '#ff0000',
                      bgColor: '#ffffff',
                    },
                  },
                ],
              },
            ],
          },
        ] as unknown as Result[],
      });

      await exportAsCompact();

      expect(blobContents).toHaveLength(1);
      const parsed = JSON.parse(blobContents[0][0]);
      const v = parsed.violations[0];

      expect(v.nodes).toHaveLength(1);
      expect(v.nodes[0]).toEqual({
        fix: 'Fix the contrast!',
        contrast: {
          ratio: 2.5,
          fg: '#ff0000',
          bg: '#ffffff',
        },
        count: 2,
        selectors: ['#btn1', '#btn2'],
        html_example: '<button style="color: red;">Click me</button>',
      });
    });

    it('correctly handles link-in-text-block contrast extraction', async () => {
      (chrome.storage.local.get as any).mockResolvedValue({
        violations_123: [
          {
            id: 'link-in-text-block',
            impact: 'serious',
            description: 'Links must be distinguishable from surrounding text',
            tags: ['cat.color', 'wcag2a', 'wcag141'],
            helpUrl: 'https://dequeuniversity.com/rules/axe/4.9/link-in-text-block',
            nodes: [
              {
                html: '<a href="#">Link</a>',
                target: ['a'],
                failureSummary: 'Fix the link contrast',
                any: [
                  {
                    id: 'link-in-text-block',
                    data: {
                      contrastRatio: 3.5,
                      nodeColor: '#0000ee',
                      parentColor: '#ffffff',
                    },
                  },
                ],
              },
            ],
          },
        ] as unknown as Result[],
      });

      await exportAsCompact();

      expect(blobContents).toHaveLength(1);
      const parsed = JSON.parse(blobContents[0][0]);
      const v = parsed.violations[0];

      expect(v.nodes).toHaveLength(1);
      expect(v.nodes[0]).toEqual({
        fix: 'Fix the link contrast',
        contrast: {
          ratio: 3.5,
          fg: '#0000ee',
          bg: '#ffffff',
        },
        s: 'a',
        html: '<a href="#">Link</a>',
      });
    });
  });

  describe('exportAsCSV', () => {
    it('creates correct CSV header order and rows', async () => {
      await exportAsCSV();

      expect(blobContents).toHaveLength(1);
      const csvStr = blobContents[0][0] as string;
      const lines = csvStr.split('\r\n').map((l) => l.replace(/"/g, '').split(','));

      const headers = lines[0];
      expect(headers).toEqual([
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
      ]);

      // Row corresponding to the first node of the color-contrast violation
      // ID: color-contrast, Impact: serious, Level: AA, Selector: #btn1
      const ccRow1 = lines.find((r) => r[0] === 'color-contrast' && r[4] === '#btn1');
      expect(ccRow1).toBeDefined();
      expect(ccRow1![1]).toBe('serious');
      expect(ccRow1![2]).toBe('AA');
      expect(ccRow1![5]).toBe('Fix the contrast!');
      expect(ccRow1![6]).toBe('<button style=color: red;>Click me</button>'); // outer HTML contains double quotes which were removed in our test parser or escaped in csv
      expect(ccRow1![7]).toBe('2.5');
      expect(ccRow1![8]).toBe('#ff0000');
      expect(ccRow1![9]).toBe('#ffffff');
    });

    it('correctly extracts contrast data for color-contrast-enhanced and link-in-text-block in CSV', async () => {
      (chrome.storage.local.get as any).mockResolvedValue({
        violations_123: [
          {
            id: 'color-contrast-enhanced',
            impact: 'serious',
            description: 'Text elements must have sufficient color contrast',
            tags: ['cat.color', 'wcag2aa', 'wcag143'],
            helpUrl: 'https://dequeuniversity.com/rules/axe/4.9/color-contrast',
            nodes: [
              {
                html: '<button>Click</button>',
                target: ['#btn1'],
                failureSummary: 'Fix the contrast!',
                any: [
                  {
                    id: 'color-contrast-enhanced',
                    data: {
                      contrastRatio: 4.6,
                      fgColor: '#000000',
                      bgColor: '#ffffff',
                    },
                  },
                ],
              },
            ],
          },
          {
            id: 'link-in-text-block',
            impact: 'serious',
            description: 'Links must be distinguishable from surrounding text',
            tags: ['cat.color', 'wcag2a', 'wcag141'],
            helpUrl: 'https://dequeuniversity.com/rules/axe/4.9/link-in-text-block',
            nodes: [
              {
                html: '<a href="#">Link</a>',
                target: ['a'],
                failureSummary: 'Fix the link contrast',
                any: [
                  {
                    id: 'link-in-text-block',
                    data: {
                      contrastRatio: 3.5,
                      nodeColor: '#0000ee',
                      parentColor: '#ffffff',
                    },
                  },
                ],
              },
            ],
          },
        ] as unknown as Result[],
      });

      await exportAsCSV();

      expect(blobContents).toHaveLength(1);
      const csvStr = blobContents[0][0] as string;
      const lines = csvStr.split('\r\n').map((l) => l.replace(/"/g, '').split(','));

      const row1 = lines.find((r) => r[0] === 'color-contrast-enhanced');
      expect(row1).toBeDefined();
      expect(row1![7]).toBe('4.6');
      expect(row1![8]).toBe('#000000');
      expect(row1![9]).toBe('#ffffff');

      const row2 = lines.find((r) => r[0] === 'link-in-text-block');
      expect(row2).toBeDefined();
      expect(row2![7]).toBe('3.5');
      expect(row2![8]).toBe('#0000ee');
      expect(row2![9]).toBe('#ffffff');
    });
  });
});
