import type { CrawlPageResult, CrawlSummary } from '../../shared/crawl';
import { computeScore } from '../../shared/score';

// WCAG 2.1 criteria for VPAT — all Level A and AA
const WCAG_CRITERIA: Array<{
  id: string;
  level: 'A' | 'AA';
  name: string;
  desc: string;
}> = [
  {
    id: '1.1.1',
    level: 'A',
    name: 'Non-text Content',
    desc: 'All non-text content has a text alternative.',
  },
  {
    id: '1.2.1',
    level: 'A',
    name: 'Audio-only and Video-only (Prerecorded)',
    desc: 'Prerecorded audio-only and video-only has an alternative.',
  },
  {
    id: '1.2.2',
    level: 'A',
    name: 'Captions (Prerecorded)',
    desc: 'Captions are provided for prerecorded audio content.',
  },
  {
    id: '1.2.3',
    level: 'A',
    name: 'Audio Description or Media Alternative',
    desc: 'An alternative is provided for prerecorded video content.',
  },
  {
    id: '1.2.4',
    level: 'AA',
    name: 'Captions (Live)',
    desc: 'Captions are provided for live audio content.',
  },
  {
    id: '1.2.5',
    level: 'AA',
    name: 'Audio Description (Prerecorded)',
    desc: 'Audio description is provided for prerecorded video.',
  },
  {
    id: '1.3.1',
    level: 'A',
    name: 'Info and Relationships',
    desc: 'Information, structure, and relationships are programmatically determined.',
  },
  {
    id: '1.3.2',
    level: 'A',
    name: 'Meaningful Sequence',
    desc: 'Correct reading sequence can be programmatically determined.',
  },
  {
    id: '1.3.3',
    level: 'A',
    name: 'Sensory Characteristics',
    desc: 'Instructions do not rely solely on sensory characteristics.',
  },
  {
    id: '1.3.4',
    level: 'AA',
    name: 'Orientation',
    desc: 'Content does not restrict its view to a single orientation.',
  },
  {
    id: '1.3.5',
    level: 'AA',
    name: 'Identify Input Purpose',
    desc: 'Input purpose can be programmatically determined.',
  },
  {
    id: '1.4.1',
    level: 'A',
    name: 'Use of Color',
    desc: 'Color is not the only visual means of conveying information.',
  },
  {
    id: '1.4.2',
    level: 'A',
    name: 'Audio Control',
    desc: 'A mechanism is available to pause or stop audio.',
  },
  {
    id: '1.4.3',
    level: 'AA',
    name: 'Contrast (Minimum)',
    desc: 'Text has a contrast ratio of at least 4.5:1.',
  },
  {
    id: '1.4.4',
    level: 'AA',
    name: 'Resize Text',
    desc: 'Text can be resized up to 200% without loss of content.',
  },
  {
    id: '1.4.5',
    level: 'AA',
    name: 'Images of Text',
    desc: 'Text is used instead of images of text where possible.',
  },
  {
    id: '1.4.10',
    level: 'AA',
    name: 'Reflow',
    desc: 'Content can be presented without scrolling in two dimensions.',
  },
  {
    id: '1.4.11',
    level: 'AA',
    name: 'Non-text Contrast',
    desc: 'UI components have a contrast ratio of at least 3:1.',
  },
  {
    id: '1.4.12',
    level: 'AA',
    name: 'Text Spacing',
    desc: 'No loss of content when text spacing is adjusted.',
  },
  {
    id: '1.4.13',
    level: 'AA',
    name: 'Content on Hover or Focus',
    desc: 'Additional content triggered by hover or focus is dismissible.',
  },
  {
    id: '2.1.1',
    level: 'A',
    name: 'Keyboard',
    desc: 'All functionality is accessible from a keyboard.',
  },
  {
    id: '2.1.2',
    level: 'A',
    name: 'No Keyboard Trap',
    desc: 'Keyboard focus can be moved away from any component.',
  },
  {
    id: '2.1.4',
    level: 'A',
    name: 'Character Key Shortcuts',
    desc: 'Character key shortcuts can be remapped or disabled.',
  },
  {
    id: '2.2.1',
    level: 'A',
    name: 'Timing Adjustable',
    desc: 'Time limits can be turned off, adjusted, or extended.',
  },
  {
    id: '2.2.2',
    level: 'A',
    name: 'Pause, Stop, Hide',
    desc: 'Moving or auto-updating content can be paused.',
  },
  {
    id: '2.3.1',
    level: 'A',
    name: 'Three Flashes or Below Threshold',
    desc: 'Content does not flash more than three times per second.',
  },
  {
    id: '2.4.1',
    level: 'A',
    name: 'Bypass Blocks',
    desc: 'A mechanism to bypass repeated content blocks is available.',
  },
  {
    id: '2.4.2',
    level: 'A',
    name: 'Page Titled',
    desc: 'Pages have titles that describe their topic or purpose.',
  },
  {
    id: '2.4.3',
    level: 'A',
    name: 'Focus Order',
    desc: 'Focus order preserves meaning and operability.',
  },
  {
    id: '2.4.4',
    level: 'A',
    name: 'Link Purpose (In Context)',
    desc: 'Purpose of each link can be determined from context.',
  },
  {
    id: '2.4.5',
    level: 'AA',
    name: 'Multiple Ways',
    desc: 'More than one way to locate a page within a set of pages.',
  },
  {
    id: '2.4.6',
    level: 'AA',
    name: 'Headings and Labels',
    desc: 'Headings and labels describe topic or purpose.',
  },
  { id: '2.4.7', level: 'AA', name: 'Focus Visible', desc: 'Keyboard focus indicator is visible.' },
  {
    id: '2.5.1',
    level: 'A',
    name: 'Pointer Gestures',
    desc: 'All functionality using multipoint gestures has single-pointer alternative.',
  },
  {
    id: '2.5.2',
    level: 'A',
    name: 'Pointer Cancellation',
    desc: 'Functionality using single-pointer can be cancelled.',
  },
  {
    id: '2.5.3',
    level: 'A',
    name: 'Label in Name',
    desc: 'Accessible name contains visible label text.',
  },
  {
    id: '2.5.4',
    level: 'A',
    name: 'Motion Actuation',
    desc: 'Functionality triggered by motion can be operated by UI.',
  },
  {
    id: '2.5.8',
    level: 'AA',
    name: 'Target Size (Minimum)',
    desc: 'Target size is at least 24×24 CSS pixels.',
  },
  {
    id: '3.1.1',
    level: 'A',
    name: 'Language of Page',
    desc: 'Default human language of each page can be determined.',
  },
  {
    id: '3.1.2',
    level: 'AA',
    name: 'Language of Parts',
    desc: 'Language of passages can be programmatically determined.',
  },
  {
    id: '3.2.1',
    level: 'A',
    name: 'On Focus',
    desc: 'Receiving focus does not automatically change context.',
  },
  {
    id: '3.2.2',
    level: 'A',
    name: 'On Input',
    desc: 'Changing a UI component does not automatically change context.',
  },
  {
    id: '3.2.3',
    level: 'AA',
    name: 'Consistent Navigation',
    desc: 'Navigational mechanisms are consistent across pages.',
  },
  {
    id: '3.2.4',
    level: 'AA',
    name: 'Consistent Identification',
    desc: 'Components with same functionality are identified consistently.',
  },
  {
    id: '3.3.1',
    level: 'A',
    name: 'Error Identification',
    desc: 'Input errors are identified and described in text.',
  },
  {
    id: '3.3.2',
    level: 'A',
    name: 'Labels or Instructions',
    desc: 'Labels or instructions are provided for user input.',
  },
  {
    id: '3.3.3',
    level: 'AA',
    name: 'Error Suggestion',
    desc: 'Error correction suggestions are provided where possible.',
  },
  {
    id: '3.3.4',
    level: 'AA',
    name: 'Error Prevention',
    desc: 'Legal, financial, or data submissions are reversible or verifiable.',
  },
  {
    id: '4.1.1',
    level: 'A',
    name: 'Parsing',
    desc: 'Markup has complete start/end tags and no duplicate attributes.',
  },
  {
    id: '4.1.2',
    level: 'A',
    name: 'Name, Role, Value',
    desc: 'Name, role, and value can be programmatically determined.',
  },
  {
    id: '4.1.3',
    level: 'AA',
    name: 'Status Messages',
    desc: 'Status messages can be programmatically determined.',
  },
];

// Map axe rule IDs to WCAG criterion IDs
const RULE_TO_WCAG: Record<string, string> = {
  'image-alt': '1.1.1',
  'input-image-alt': '1.1.1',
  'object-alt': '1.1.1',
  'video-caption': '1.2.2',
  'video-autoplay-audio': '1.4.2',
  label: '1.3.1',
  'label-for-id-mismatch': '1.3.1',
  'placeholder-label-only': '3.3.2',
  'select-name': '1.3.1',
  'color-contrast': '1.4.3',
  'color-contrast-enhanced': '1.4.6',
  'color-only-meaning': '1.4.1',
  'link-in-text-block': '1.4.1',
  bypass: '2.4.1',
  'document-title': '2.4.2',
  'focus-order-semantics': '2.4.3',
  'link-name': '2.4.4',
  'heading-order': '2.4.6',
  'focus-style-removed': '2.4.7',
  'html-has-lang': '3.1.1',
  'html-lang-valid': '3.1.1',
  'aria-roles': '4.1.2',
  'aria-hidden-focus': '4.1.2',
  'button-name': '4.1.2',
  'frame-title': '4.1.2',
  'duplicate-id-active': '4.1.1',
  'duplicate-id': '4.1.1',
  'label-content-name-mismatch': '2.5.3',
  'target-size': '2.5.8',
  'role-button-keyboard': '2.1.1',
  'svg-img-alt': '1.1.1',
  'css-animation-no-stop': '2.2.2',
  'nested-interactive': '4.1.2',
};

const NEW_TAB_SUFFIX = '<span class="sr-only"> (opens in new window)</span>';

function escHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getConformanceStatus(
  criterionId: string,
  pages: CrawlPageResult[]
): { status: string; cls: string; failingPages: CrawlPageResult[] } {
  const failingPages = pages.filter((p) =>
    p.violations.some((v) => {
      const mapped = RULE_TO_WCAG[v.ruleId];
      return mapped === criterionId;
    })
  );

  if (failingPages.length === 0) {
    return { status: 'Supports', cls: 'supports', failingPages: [] };
  }
  const allPages = pages.filter((p) => !p.error);
  if (failingPages.length === allPages.length) {
    return { status: 'Does Not Support', cls: 'does-not-support', failingPages };
  }
  return {
    status: `Partially Supports (${failingPages.length}/${allPages.length} pages)`,
    cls: 'partially-supports',
    failingPages,
  };
}

export function exportVpat(summary: CrawlSummary, pages: CrawlPageResult[]): void {
  const successPages = pages.filter((p) => !p.error);
  const scannedAt = new Date(summary.startedAt).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  const { score, grade } = computeScore({
    critical: Math.round(summary.severityCounts.critical / Math.max(successPages.length, 1)),
    serious: Math.round(summary.severityCounts.serious / Math.max(successPages.length, 1)),
    moderate: Math.round(summary.severityCounts.moderate / Math.max(successPages.length, 1)),
    minor: Math.round(summary.severityCounts.minor / Math.max(successPages.length, 1)),
  });

  // Build WCAG table rows
  const wcagRows = WCAG_CRITERIA.map((c) => {
    const { status, cls, failingPages } = getConformanceStatus(c.id, successPages);

    // Build evidence: list failing pages + their violations for this criterion
    let evidence = '';
    if (failingPages.length > 0) {
      const items = failingPages
        .map((p) => {
          const matchingViolations = p.violations.filter((v) => RULE_TO_WCAG[v.ruleId] === c.id);
          const violationList = matchingViolations
            .map(
              (v) =>
                `<li><code>${escHtml(v.ruleId)}</code> — ${escHtml(v.description)}
             (${v.nodeCount} element${v.nodeCount !== 1 ? 's' : ''} affected)</li>`
            )
            .join('');
          return `<li>
            <a href="${escHtml(p.url)}" target="_blank" rel="noopener">${escHtml(p.title || p.url)}${NEW_TAB_SUFFIX}</a>
            <ul>${violationList}</ul>
          </li>`;
        })
        .join('');
      evidence = `<ul class="evidence-list">${items}</ul>`;
    } else {
      evidence =
        '<span class="no-issues">No automated violations detected on scanned pages.</span>';
    }

    return `
        <tr class="criterion-row ${cls}">
          <td class="criterion-id">
            <a href="https://www.w3.org/WAI/WCAG21/Understanding/${c.id.replace(/\./g, '-')}.html"
               target="_blank" rel="noopener">${c.id}${NEW_TAB_SUFFIX}</a>
          </td>
          <td class="criterion-level">
            <span class="level-badge level-badge--${c.level.toLowerCase()}">${c.level}</span>
          </td>
          <td class="criterion-name">${escHtml(c.name)}</td>
          <td class="criterion-desc">${escHtml(c.desc)}</td>
          <td class="criterion-status">
            <span class="status-badge status-badge--${cls}">${escHtml(status)}</span>
          </td>
          <td class="criterion-remarks">${evidence}</td>
        </tr>`;
  }).join('');

  // Per-page detail section
  const pageDetails = successPages
    .map((p, i) => {
      const { score: ps, grade: pg } = computeScore(p.severityCounts);
      const gradeColor =
        ps >= 75 ? '#16a34a' : ps >= 55 ? '#d97706' : ps >= 35 ? '#ea580c' : '#dc2626';

      const violationRows = p.violations
        .map(
          (v) => `
        <tr>
          <td><code>${escHtml(v.ruleId)}</code>
            ${
              v.ruleId.startsWith('svg-img') ||
              v.ruleId.startsWith('placeholder') ||
              v.ruleId.startsWith('role-button') ||
              v.ruleId.startsWith('focus-style') ||
              v.ruleId.startsWith('css-animation') ||
              v.ruleId.startsWith('color-only')
                ? '<span class="custom-rule-badge">Custom rule</span>'
                : ''
            }
          </td>
          <td><span class="impact-badge impact-badge--${escHtml(v.impact)}">${escHtml(v.impact)}</span></td>
          <td>${escHtml(v.description)}</td>
          <td>${RULE_TO_WCAG[v.ruleId] ?? '—'}</td>
          <td>${v.nodeCount}</td>
        </tr>`
        )
        .join('');

      return `
        <section class="page-detail" id="page-${i}">
          <div class="page-detail__header">
            <span class="page-detail__index">${i + 1}</span>
            <div class="page-detail__info">
              <h3 class="page-detail__title">${escHtml(p.title || p.url)}</h3>
              <a class="page-detail__url" href="${escHtml(p.url)}"
                 target="_blank" rel="noopener">${escHtml(p.url)}${NEW_TAB_SUFFIX}</a>
            </div>
            <div class="page-detail__score" style="color:${gradeColor}">
              <span class="page-detail__score-num">${ps}</span>
              <span class="page-detail__score-grade">${pg}</span>
            </div>
          </div>
          <div class="page-detail__summary">
             <span>${p.severityCounts.critical} critical</span>
             <span>${p.severityCounts.serious} serious</span>
             <span>${p.severityCounts.moderate} moderate</span>
             <span>${p.severityCounts.minor} minor</span>
           </div>
          ${
            p.violations.length > 0
              ? `
            <table class="page-violations-table">
              <thead>
                <tr>
                  <th>Rule</th><th>Severity</th><th>Description</th>
                  <th>WCAG</th><th>Elements</th>
                </tr>
              </thead>
              <tbody>${violationRows}</tbody>
            </table>`
              : '<p class="no-violations">No violations detected on this page.</p>'
          }
        </section>`;
    })
    .join('');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Accessibility Report — ${escHtml(summary.startUrl)}</title>
  <style>
    *,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
    body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;
      font-size:14px;line-height:1.6;color:#111827;background:#f9fafb}
    .container{max-width:1100px;margin:0 auto;padding:24px 16px}

    /* Cover */
    .cover{background:#1a1a2e;color:#fff;padding:40px 48px;border-radius:12px;
      margin-bottom:32px;display:flex;justify-content:space-between;align-items:center}
    .cover__title{font-size:26px;font-weight:700;margin-bottom:6px}
    .cover__subtitle{font-size:14px;color:#c3ccdb}
    .cover__meta{font-size:13px;color:#94a3b8;margin-top:16px;line-height:2}
    .cover__meta strong{color:#e2e8f0}
    .cover__score-ring{text-align:center}
    .cover__score-num{font-size:48px;font-weight:700;display:block}
    .cover__score-grade{font-size:24px;font-weight:600;display:block}
    .cover__score-lbl{font-size:12px;color:#94a3b8;margin-top:4px}

    /* Disclaimer */
    .disclaimer{background:#fef3c7;border:1px solid #fcd34d;border-radius:8px;
      padding:16px;margin-bottom:28px;font-size:13px;color:#92400e;line-height:1.6}
    .disclaimer strong{display:block;margin-bottom:4px;font-size:14px}

    /* Summary stats */
    .stats-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;
      margin-bottom:32px}
    .stat-card{background:#fff;border:1px solid #e5e7eb;border-radius:8px;
      padding:16px;text-align:center}
    .stat-card__num{font-size:28px;font-weight:700;color:#111827}
    .stat-card__lbl{font-size:11px;color:#6b7280;margin-top:4px;
      text-transform:uppercase;letter-spacing:0.05em}

    /* Section headings */
    .section{margin-bottom:40px}
    .section__title{font-size:20px;font-weight:600;color:#111827;
      border-bottom:2px solid #e5e7eb;padding-bottom:8px;margin-bottom:16px}

    /* VPAT table */
    .vpat-table{width:100%;border-collapse:collapse;font-size:13px;
      border:1px solid #e5e7eb;border-radius:8px;overflow:hidden}
    .vpat-table th{background:#f1f5f9;padding:10px 12px;text-align:left;
      font-weight:600;color:#374151;font-size:12px;border-bottom:1px solid #e5e7eb}
    .vpat-table td{padding:10px 12px;border-top:1px solid #f1f5f9;
      vertical-align:top}
    .criterion-row.supports td{background:#f0fdf4}
    .criterion-row.partially-supports td{background:#fffbeb}
    .criterion-row.does-not-support td{background:#fef2f2}
    .criterion-id a{color:#1d4ed8;font-weight:600;text-decoration:none}
    .criterion-id a:hover{text-decoration:underline}
    .level-badge{font-size:10px;font-weight:700;padding:2px 7px;border-radius:4px}
    .level-badge--a{background:#dcfce7;color:#166534}
    .level-badge--aa{background:#dbeafe;color:#1e40af}
    .criterion-name{font-weight:500;white-space:nowrap}

    /* Status badges */
    .status-badge{font-size:11px;font-weight:600;padding:3px 8px;border-radius:4px}
    .status-badge--supports{background:#dcfce7;color:#166534}
    .status-badge--partially-supports{background:#fef9c3;color:#854d0e}
    .status-badge--does-not-support{background:#fee2e2;color:#991b1b}

    /* Evidence */
    .evidence-list{list-style:none;padding:0}
    .evidence-list>li{margin-bottom:8px}
    .evidence-list>li>a{color:#1d4ed8;font-size:12px;word-break:break-all}
    .evidence-list>li>ul{list-style:disc;padding-left:16px;margin-top:4px}
    .evidence-list>li>ul>li{font-size:12px;color:#374151;margin-bottom:2px}
    .evidence-list code{background:#f1f5f9;padding:1px 5px;border-radius:3px;
      font-size:11px}
    .no-issues{font-size:12px;color:#6b7280}

    /* Impact badges */
    .impact-badge{font-size:10px;font-weight:600;padding:2px 7px;border-radius:4px}
    .impact-badge--critical{background:#fee2e2;color:#991b1b}
    .impact-badge--serious{background:#ffedd5;color:#9a3412}
    .impact-badge--moderate{background:#fef9c3;color:#854d0e}
    .impact-badge--minor{background:#f0fdf4;color:#166534}

    /* Custom rule badge */
    .custom-rule-badge{font-size:9px;padding:1px 5px;border-radius:3px;
      background:#eff6ff;color:#1d4ed8;border:1px solid #bfdbfe;
      vertical-align:middle;margin-left:4px}

    /* Pages summary table */
    .pages-table{width:100%;border-collapse:collapse;font-size:13px}
    .pages-table th{background:#f1f5f9;padding:8px 10px;text-align:left;
      font-size:12px;font-weight:600;color:#374151;border-bottom:1px solid #e5e7eb}
    .pages-table td{padding:8px 10px;border-top:1px solid #f1f5f9;vertical-align:middle}
    .pages-table a{color:#1d4ed8;text-decoration:none}
    .pages-table a:hover{text-decoration:underline}

    /* Page detail sections */
    .page-detail{background:#fff;border:1px solid #e5e7eb;border-radius:8px;
      margin-bottom:16px;overflow:hidden}
    .page-detail__header{display:flex;align-items:center;gap:14px;
      padding:14px 16px;border-bottom:1px solid #f1f5f9;background:#f8fafc}
    .page-detail__index{width:28px;height:28px;border-radius:50%;background:#e0e7ff;
      color:#3730a3;font-size:12px;font-weight:700;display:flex;align-items:center;
      justify-content:center;flex-shrink:0}
    .page-detail__info{flex:1;min-width:0}
    .page-detail__title{font-size:14px;font-weight:600;color:#111827;
      overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .page-detail__url{font-size:11px;color:#6b7280;word-break:break-all}
    .page-detail__score{text-align:center;min-width:56px}
    .page-detail__score-num{font-size:22px;font-weight:700;display:block}
    .page-detail__score-grade{font-size:14px;font-weight:600}
    .page-detail__summary{display:flex;gap:8px}
    .page-detail__summary span:not(:last-child)::after{content:"·";margin-left:8px;color:#d1d5db}
    .page-violations-table{width:100%;border-collapse:collapse;font-size:12px}
    .page-violations-table th{background:#f8fafc;padding:7px 10px;
      text-align:left;font-weight:600;color:#374151;font-size:11px;
      border-bottom:1px solid #f1f5f9}
    .page-violations-table td{padding:7px 10px;border-top:1px solid #f9fafb;
      vertical-align:top}
    .no-violations{padding:14px 16px;font-size:13px;color:#16a34a}

    /* Footer */
    .report-footer{text-align:center;font-size:12px;color:#6b7280;
      margin-top:40px;padding-top:20px;border-top:1px solid #e5e7eb}

    .sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;
      overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}

    /* Print */
    @media print {
      .container{max-width:100%;padding:0}
      .cover{border-radius:0}
      .page-detail{break-inside:avoid}
      .vpat-table{font-size:11px}
    }
  </style>
</head>
<body>
<div class="container">

  <!-- Cover -->
  <header class="cover">
    <div>
      <h1 class="cover__title">Accessibility Conformance Report</h1>
      <div class="cover__subtitle">WCAG 2.1 Level AA</div>
      <div class="cover__meta">
        <strong>Site:</strong> ${escHtml(summary.startUrl)}<br>
        <strong>Scanned:</strong> ${scannedAt}<br>
        <strong>Tool:</strong> A11y Simulator (axe-core ${
          pages[0]?.violations?.[0] ? 'v4.x' : 'v4.x'
        })<br>
        <strong>Pages scanned:</strong> ${summary.pagesScanned}<br>
        <strong>Scan method:</strong> Automated only
      </div>
    </div>
    <div class="cover__score-ring">
      <span class="cover__score-num" style="color:${
        score >= 75 ? '#4ade80' : score >= 55 ? '#fbbf24' : '#f87171'
      }">${score}</span>
      <span class="cover__score-grade" style="color:${
        score >= 75 ? '#4ade80' : score >= 55 ? '#fbbf24' : '#f87171'
      }">${grade}</span>
      <div class="cover__score-lbl">Site Score</div>
    </div>
  </header>

  <main>
  <!-- Disclaimer -->
  <div class="disclaimer">
    <strong>Important Notice</strong>
    This report was generated by automated scanning tools and covers approximately
    30–40% of possible WCAG issues. Automated tools cannot detect all accessibility
    barriers, including cognitive accessibility issues, screen reader compatibility,
    and many keyboard interaction patterns. This report should be supplemented with
    manual testing by assistive technology users before making conformance claims.
    A11y Simulator is not a substitute for a full accessibility audit.
  </div>

  <!-- Summary stats -->
  <div class="stats-grid">
    <div class="stat-card">
      <div class="stat-card__num">${summary.pagesScanned}</div>
      <div class="stat-card__lbl">Pages scanned</div>
    </div>
    <div class="stat-card">
      <div class="stat-card__num" style="color:#dc2626">
        ${summary.severityCounts.critical}
      </div>
      <div class="stat-card__lbl">Critical issues</div>
    </div>
    <div class="stat-card">
      <div class="stat-card__num" style="color:#ea580c">
        ${summary.severityCounts.serious}
      </div>
      <div class="stat-card__lbl">Serious issues</div>
    </div>
    <div class="stat-card">
      <div class="stat-card__num">${summary.totalViolations}</div>
      <div class="stat-card__lbl">Total violations</div>
    </div>
  </div>

  <!-- Pages overview -->
  <div class="section">
    <h2 class="section__title">Pages Scanned</h2>
    <table class="pages-table">
      <thead>
        <tr>
          <th>#</th><th>Page</th><th>Score</th>
          <th>Critical</th><th>Serious</th><th>Violations</th>
        </tr>
      </thead>
      <tbody>
        ${successPages
          .map((p, i) => {
            const { score: ps, grade: pg } = computeScore(p.severityCounts);
            const gc =
              ps >= 75 ? '#16a34a' : ps >= 55 ? '#d97706' : ps >= 35 ? '#ea580c' : '#dc2626';
            return `<tr>
            <td>${i + 1}</td>
            <td><a href="#page-${i}">${escHtml(p.title || p.url)}</a><br>
              <small style="color:#6b7280">${escHtml(p.url)}</small></td>
            <td><strong style="color:${gc}">${ps} ${pg}</strong></td>
            <td style="color:#dc2626">${p.severityCounts.critical}</td>
            <td style="color:#ea580c">${p.severityCounts.serious}</td>
            <td>${p.violationCount}</td>
          </tr>`;
          })
          .join('')}
      </tbody>
    </table>
  </div>

  <!-- VPAT conformance table -->
  <div class="section">
    <h2 class="section__title">
      WCAG 2.1 Conformance — Level A &amp; AA
    </h2>
    <p style="font-size:13px;color:#6b7280;margin-bottom:16px">
      Conformance status is derived from automated scanning only.
      "Supports" means no automated violations were detected — it does
      not confirm full conformance without manual testing.
    </p>
    <table class="vpat-table">
      <thead>
        <tr>
          <th style="width:70px">Criterion</th>
          <th style="width:50px">Level</th>
          <th style="width:180px">Name</th>
          <th style="width:220px">Description</th>
          <th style="width:180px">Conformance Status</th>
          <th>Remarks &amp; Evidence</th>
        </tr>
      </thead>
      <tbody>${wcagRows}</tbody>
    </table>
  </div>

  <!-- Per-page detail -->
  <div class="section">
    <h2 class="section__title">Page-by-Page Detail</h2>
    ${pageDetails}
  </div>
  </main>

  <footer class="report-footer">
    Generated by <strong>A11y Simulator</strong> on ${scannedAt} &nbsp;·&nbsp;
    <a href="https://github.com/antaripdebgupta/a11y-simulator">
      github.com/antaripdebgupta/a11y-simulator${NEW_TAB_SUFFIX}
    </a>
  </footer>

</div>
</body>
</html>`;

  // Trigger download
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  let hostname = 'report';
  try {
    hostname = new URL(summary.startUrl).hostname.replace(/\./g, '_');
  } catch {
    /* fallback */
  }
  const date = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `report-${hostname}-${date}.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
