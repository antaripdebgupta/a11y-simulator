import type { Result } from 'axe-core';
import type {
  CrawlPageResult,
  CrawlSummary,
  CrawlViolationSummary,
  CrawlViolationNode,
} from '../../shared/crawl';
import { computeScore } from '../../shared/score';
import { IS_FIREFOX } from '../../shared/platform';
import { safeHttpUrl } from '../../shared/utils';
import { triggerDownload } from './exportReport';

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

const WCAG_UNDERSTANDING_SLUGS: Record<string, string> = {
  '1.1.1': 'non-text-content',
  '1.2.1': 'audio-only-and-video-only-prerecorded',
  '1.2.2': 'captions-prerecorded',
  '1.2.3': 'audio-description-or-media-alternative-prerecorded',
  '1.2.4': 'captions-live',
  '1.2.5': 'audio-description-prerecorded',
  '1.3.1': 'info-and-relationships',
  '1.3.2': 'meaningful-sequence',
  '1.3.3': 'sensory-characteristics',
  '1.3.4': 'orientation',
  '1.3.5': 'identify-input-purpose',
  '1.4.1': 'use-of-color',
  '1.4.2': 'audio-control',
  '1.4.3': 'contrast-minimum',
  '1.4.4': 'resize-text',
  '1.4.5': 'images-of-text',
  '1.4.6': 'contrast-enhanced',
  '1.4.10': 'reflow',
  '1.4.11': 'non-text-contrast',
  '1.4.12': 'text-spacing',
  '1.4.13': 'content-on-hover-or-focus',
  '2.1.1': 'keyboard',
  '2.1.2': 'no-keyboard-trap',
  '2.1.4': 'character-key-shortcuts',
  '2.2.1': 'timing-adjustable',
  '2.2.2': 'pause-stop-hide',
  '2.3.1': 'three-flashes-or-below-threshold',
  '2.4.1': 'bypass-blocks',
  '2.4.2': 'page-titled',
  '2.4.3': 'focus-order',
  '2.4.4': 'link-purpose-in-context',
  '2.4.5': 'multiple-ways',
  '2.4.6': 'headings-and-labels',
  '2.4.7': 'focus-visible',
  '2.4.11': 'focus-not-obscured-minimum',
  '2.5.1': 'pointer-gestures',
  '2.5.2': 'pointer-cancellation',
  '2.5.3': 'label-in-name',
  '2.5.4': 'motion-actuation',
  '2.5.7': 'dragging-movements',
  '2.5.8': 'target-size-minimum',
  '3.1.1': 'language-of-page',
  '3.1.2': 'language-of-parts',
  '3.2.1': 'on-focus',
  '3.2.2': 'on-input',
  '3.2.3': 'consistent-navigation',
  '3.2.4': 'consistent-identification',
  '3.2.6': 'consistent-help',
  '3.3.1': 'error-identification',
  '3.3.2': 'labels-or-instructions',
  '3.3.3': 'error-suggestion',
  '3.3.4': 'error-prevention-legal-financial-data',
  '3.3.7': 'redundant-entry',
  '3.3.8': 'accessible-authentication-minimum',
  '4.1.1': 'parsing',
  '4.1.2': 'name-role-value',
  '4.1.3': 'status-messages',
};

export function getWcagUnderstandingUrl(criterionId: string): string {
  const slug = WCAG_UNDERSTANDING_SLUGS[criterionId.trim()];
  if (!slug) {
    return 'https://www.w3.org/WAI/WCAG22/Understanding/';
  }
  return `https://www.w3.org/WAI/WCAG22/Understanding/${slug}.html`;
}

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
  'aria-allowed-attr': '4.1.2',
  'aria-prohibited-attr': '4.1.2',
};

const NEW_TAB_SUFFIX = '<span class="sr-only"> (opens in new tab)</span>';

function escHtml(s: string): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function inferElementType(tag: string, selector: string): string {
  const formTags = ['input', 'select', 'textarea', 'fieldset', 'label', 'form'];
  const linkTags = ['a'];
  const imgTags = ['img', 'svg', 'picture'];
  const frameTags = ['iframe', 'frame'];
  const structTags = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'th', 'td', 'caption'];
  const landmarkTags = ['nav', 'main', 'header', 'footer', 'aside', 'section', 'article'];

  if (formTags.includes(tag)) return 'Forms';
  if (linkTags.includes(tag)) return 'Links';
  if (imgTags.includes(tag)) return 'Images';
  if (frameTags.includes(tag)) return 'Frames';
  if (structTags.includes(tag)) return 'Structure';
  if (landmarkTags.includes(tag)) return 'Landmark';
  if (tag === 'button') return 'Interactive';
  if (selector.includes('role=')) return 'ARIA';
  return 'General';
}

function capitalise(s: string): string {
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function isCustomRule(ruleId: string): boolean {
  return new Set([
    'label-for-id-mismatch',
    'svg-img-alt',
    'placeholder-label-only',
    'role-button-keyboard',
    'focus-style-removed',
    'css-animation-no-stop',
    'color-only-meaning',
    'video-autoplay-audio',
  ]).has(ruleId);
}

function getConformanceStatus(
  criterionId: string,
  pages: CrawlPageResult[]
): { statusText: string; statusIcon: string; statusCls: string; failingPages: CrawlPageResult[] } {
  const failingPages = pages.filter((p) =>
    p.violations.some((v) => RULE_TO_WCAG[v.ruleId] === criterionId)
  );

  if (failingPages.length === 0) {
    return {
      statusText: 'Supports',
      statusIcon: '✓',
      statusCls: 'pass',
      failingPages: [],
    };
  }
  const allPages = pages.filter((p) => !p.error);
  if (failingPages.length === allPages.length) {
    return {
      statusText: 'Does Not Support',
      statusIcon: '✗',
      statusCls: 'fail',
      failingPages,
    };
  }
  return {
    statusText: `Partially Supports (${failingPages.length}/${allPages.length} pages)`,
    statusIcon: '◑',
    statusCls: 'partial',
    failingPages,
  };
}

export function exportVpat(
  summary: CrawlSummary,
  pages: CrawlPageResult[],
  browserName: 'Chrome' | 'Firefox' = IS_FIREFOX ? 'Firefox' : 'Chrome'
): void {
  const successPages = pages.filter((p) => !p.error);
  const scannedAtDate = new Date(summary.startedAt || Date.now());
  const scannedAt = scannedAtDate.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  });

  let hostDomain = summary.startUrl || 'unknown';
  try {
    hostDomain = new URL(summary.startUrl).hostname || 'unknown';
  } catch {
    /* fallback */
  }

  const { score, grade } = computeScore({
    critical: Math.round(summary.severityCounts.critical / Math.max(successPages.length, 1)),
    serious: Math.round(summary.severityCounts.serious / Math.max(successPages.length, 1)),
    moderate: Math.round(summary.severityCounts.moderate / Math.max(successPages.length, 1)),
    minor: Math.round(summary.severityCounts.minor / Math.max(successPages.length, 1)),
  });

  const scoreColor =
    score >= 75 ? '#155e2b' : score >= 55 ? '#5c3400' : score >= 35 ? '#8a2400' : '#7a1212';

  // Header Score Ring SVG (88px diameter)
  const r88 = 36;
  const c88 = 2 * Math.PI * r88;
  const dashOffset88 = c88 - (score / 100) * c88;
  const scoreRingSvg88 = `
    <svg width="88" height="88" viewBox="0 0 88 88" role="img" aria-label="Automated score ${score} out of 100, Grade ${grade}">
      <circle cx="44" cy="44" r="36" fill="none" stroke="var(--c-surface-2)" stroke-width="6" />
      <circle cx="44" cy="44" r="36" fill="none" stroke="${scoreColor}" stroke-width="6"
              stroke-dasharray="${c88.toFixed(4)}" stroke-dashoffset="${dashOffset88.toFixed(4)}"
              stroke-linecap="round" transform="rotate(-90 44 44)" />
      <text x="44" y="38" text-anchor="middle" dominant-baseline="central" fill="${scoreColor}" font-size="28" font-weight="800">${score}</text>
      <text x="44" y="60" text-anchor="middle" dominant-baseline="central" fill="${scoreColor}" font-size="14" font-weight="700">Grade ${grade}</text>
    </svg>
  `;

  // Severity breakdown bar percentages
  const totalSev =
    summary.severityCounts.critical +
    summary.severityCounts.serious +
    summary.severityCounts.moderate +
    summary.severityCounts.minor;

  const getPct = (n: number) => (totalSev > 0 ? (n / totalSev) * 100 : 0);

  const criticalPct = getPct(summary.severityCounts.critical);
  const seriousPct = getPct(summary.severityCounts.serious);
  const moderatePct = getPct(summary.severityCounts.moderate);
  const minorPct = getPct(summary.severityCounts.minor);

  // Top issues list (top 5 rules sorted by pages affected descending)
  const rulePagesMap = new Map<string, Set<string>>();
  const ruleMetaMap = new Map<string, { description: string; impact: string }>();

  for (const p of successPages) {
    for (const v of p.violations) {
      if (!rulePagesMap.has(v.ruleId)) {
        rulePagesMap.set(v.ruleId, new Set());
        ruleMetaMap.set(v.ruleId, { description: v.description, impact: v.impact });
      }
      rulePagesMap.get(v.ruleId)!.add(p.url);
    }
  }

  const topIssues = Array.from(rulePagesMap.entries())
    .map(([ruleId, pageSet]) => ({
      ruleId,
      pagesCount: pageSet.size,
      description: ruleMetaMap.get(ruleId)?.description || '',
      impact: ruleMetaMap.get(ruleId)?.impact || 'minor',
    }))
    .sort((a, b) => b.pagesCount - a.pagesCount || a.ruleId.localeCompare(b.ruleId))
    .slice(0, 5);

  const topIssuesHtml =
    topIssues.length > 0
      ? topIssues
          .map(
            (issue, rankIdx) => `
        <li class="top-issues__item">
          <span class="top-issues__rank">${rankIdx + 1}</span>
          <span class="top-issues__rule">${escHtml(issue.ruleId)}</span>
          <span class="sev-pill sev-pill--${escHtml(issue.impact)}">● ${escHtml(issue.impact)}</span>
          <span class="top-issues__pages">${issue.pagesCount} page${issue.pagesCount !== 1 ? 's' : ''} affected</span>
        </li>`
          )
          .join('')
      : '<p style="padding: 12px 16px; margin: 0; color: var(--c-text-3); font-style: italic;">No violations detected across scanned pages.</p>';

  // Pages overview table rows
  const pagesOverviewRows = successPages
    .map((p, i) => {
      const { score: ps, grade: pg } = computeScore(p.severityCounts);
      const gc = ps >= 75 ? '#155e2b' : ps >= 55 ? '#5c3400' : ps >= 35 ? '#8a2400' : '#7a1212';
      const cCount = p.severityCounts.critical;
      const sCount = p.severityCounts.serious;
      const mCount = p.severityCounts.moderate;
      const mnCount = p.severityCounts.minor;
      const totalCount = cCount + sCount + mCount + mnCount;

      return `<tr>
        <td style="text-align: center; color: var(--c-text-3); font-weight: 600;">${i + 1}</td>
        <td>
          <a href="#page-${i}" style="color: var(--c-accent); font-weight: 600; text-decoration: none;">${escHtml(p.title || p.url)}</a>
        </td>
        <td>
          <span style="font-weight: 700; color: ${gc};">${ps} ${pg}</span>
        </td>
        <td style="${cCount > 0 ? 'color: var(--c-critical); font-weight: 700;' : 'color: var(--c-text-3);'}">${cCount}</td>
        <td style="${sCount > 0 ? 'color: var(--c-serious); font-weight: 600;' : 'color: var(--c-text-3);'}">${sCount}</td>
        <td style="${mCount > 0 ? 'color: var(--c-moderate);' : 'color: var(--c-text-3);'}">${mCount}</td>
        <td style="${mnCount > 0 ? 'color: var(--c-minor);' : 'color: var(--c-text-3);'}">${mnCount}</td>
        <td style="font-weight: 700; color: var(--c-text);">${totalCount}</td>
      </tr>`;
    })
    .join('');

  // WCAG Conformance Table sections
  const PRINCIPLES = [
    { prefix: '1.', name: '1. Perceivable' },
    { prefix: '2.', name: '2. Operable' },
    { prefix: '3.', name: '3. Understandable' },
    { prefix: '4.', name: '4. Robust' },
  ];

  const wcagSectionsHtml = PRINCIPLES.map((principle, index) => {
    const criteriaList = WCAG_CRITERIA.filter((c) => c.id.startsWith(principle.prefix));
    const sectionResults = criteriaList.map((c) => ({
      c,
      result: getConformanceStatus(c.id, successPages),
    }));

    const failingCount = sectionResults.filter((sr) => sr.result.failingPages.length > 0).length;
    const isOpen = index === 0 ? 'open' : '';

    const tableRows = sectionResults
      .map(({ c, result }) => {
        const { statusText, statusCls, failingPages } = result;

        let evidence = '';
        if (failingPages.length > 0) {
          const pageItems = failingPages
            .map((p) => {
              const pageIdx = successPages.findIndex((sp) => sp.url === p.url);
              const matchingRules = p.violations.filter((v) => RULE_TO_WCAG[v.ruleId] === c.id);
              const ruleChips = matchingRules
                .map((v) => `<code class="rule-chip">${escHtml(v.ruleId)}</code>`)
                .join(' ');
              return `<li style="margin-bottom: 6px;">
                <a href="#page-${pageIdx >= 0 ? pageIdx : 0}" style="color: var(--c-accent); font-weight: 500;">${escHtml(p.title || p.url)}</a>
                <div style="margin-top: 2px;">${ruleChips}</div>
              </li>`;
            })
            .join('');
          evidence = `<ul style="margin: 0; padding-left: 18px; font-size: 12px;">${pageItems}</ul>`;
        } else {
          evidence =
            '<span style="font-style: italic; color: var(--c-text-3);">No automated violations detected</span>';
        }

        return `
          <tr class="criterion-row criterion-row--${statusCls}">
            <td class="font-mono" style="white-space: nowrap;">
              <a href="${escHtml(getWcagUnderstandingUrl(c.id))}"
                 target="_blank" rel="noopener" title="View WCAG Understanding for criterion ${c.id}" style="color: var(--c-accent); font-weight: 600;">${c.id}${NEW_TAB_SUFFIX}</a>
            </td>
            <td>
              <span class="level-pill level-pill--${c.level.toLowerCase()}">${c.level}</span>
            </td>
            <td>
              <strong style="color: var(--c-text); font-weight: 500;">${escHtml(c.name)}</strong>
            </td>
            <td style="color: var(--c-text-2); font-size: 12px;">${escHtml(c.desc)}</td>
            <td>
              <span class="status-pill status-pill--${statusCls}">
                ${escHtml(statusText)}
              </span>
            </td>
            <td>${evidence}</td>
          </tr>`;
      })
      .join('');

    return `
      <details ${isOpen}>
        <summary>
          <span>${escHtml(principle.name)}</span>
          ${failingCount > 0 ? `<span class="badge-pill badge-pill--fail">${failingCount} failing</span>` : ''}
          <span class="badge-pill badge-pill--total">${criteriaList.length} criteria</span>
        </summary>
        <table class="conformance-table">
          <thead>
            <tr>
              <th scope="col" style="width: 80px;">Criterion</th>
              <th scope="col" style="width: 55px;">Level</th>
              <th scope="col" style="width: 180px;">Name</th>
              <th scope="col" style="width: 220px;">Description</th>
              <th scope="col" style="width: 170px;">Status</th>
              <th scope="col">Evidence</th>
            </tr>
          </thead>
          <tbody>
            ${tableRows}
          </tbody>
        </table>
      </details>`;
  }).join('');

  // Per-page detail section
  const pageDetailsHtml = successPages
    .map((p, i) => {
      const { score: ps, grade: pg } = computeScore(p.severityCounts);
      const gc = ps >= 75 ? '#155e2b' : ps >= 55 ? '#5c3400' : ps >= 35 ? '#8a2400' : '#7a1212';

      const cCount = p.severityCounts.critical;
      const sCount = p.severityCounts.serious;
      const mCount = p.severityCounts.moderate;
      const mnCount = p.severityCounts.minor;

      const miniSevPills: string[] = [];
      if (cCount > 0)
        miniSevPills.push(
          `<span style="color: var(--c-critical); font-weight: 700;">${cCount}C</span>`
        );
      if (sCount > 0)
        miniSevPills.push(
          `<span style="color: var(--c-serious); font-weight: 600;">${sCount}S</span>`
        );
      if (mCount > 0)
        miniSevPills.push(`<span style="color: var(--c-moderate);">${mCount}M</span>`);
      if (mnCount > 0) miniSevPills.push(`<span style="color: var(--c-minor);">${mnCount}m</span>`);

      const violationRowsHtml = p.violations
        .map((v, ruleIdx) => {
          const nodes = v.nodes ?? [];
          const count = nodes.length || v.nodeCount;
          const helpUrl = `https://dequeuniversity.com/rules/axe/4.10/${v.ruleId}`;

          const nodeRows = nodes
            .map((node: CrawlViolationNode, nodeIdx: number) => {
              const selector = node.selector ?? '';
              const html = node.html ?? '';

              // Attribute display — extract meaningful identifier
              const idMatch = selector.match(/#([\w-]+)/);
              const classMatch = selector.match(/\.([\w-]+)/);
              const attrDisplay = idMatch
                ? `id="${idMatch[1]}"`
                : classMatch
                  ? `class="${classMatch[1]}"`
                  : escHtml(selector.slice(0, 60));

              // Element type from opening tag
              const tagMatch = html.match(/^<([a-z][a-z0-9-]*)/i);
              const tag = tagMatch?.[1]?.toLowerCase() ?? '';
              const elementType = inferElementType(tag, selector);

              // WCAG criterion display
              const wcagCode = RULE_TO_WCAG[v.ruleId] ?? v.wcag ?? '';
              const wcagCriterion = WCAG_CRITERIA.find((c) => c.id === wcagCode);

              // If html is empty (node data not available), show selector as code
              const codeDisplay = html
                ? escHtml(html)
                : `<span style="color:var(--c-text-3);font-style:italic">${escHtml(selector)}</span>`;

              return `
                <tr>
                  <td class="el-num">${nodeIdx + 1}.</td>
                  <td><code class="el-attr">${attrDisplay}</code></td>
                  <td class="el-type">${escHtml(elementType)}</td>
                  <td><code class="element-code">${codeDisplay}</code></td>
                  <td>
                    <a href="${escHtml(getWcagUnderstandingUrl(wcagCode))}"
                      target="_blank" rel="noopener" class="criterion-link">
                      <strong>${escHtml(wcagCode)}</strong>
                      ${escHtml(wcagCriterion?.name ?? '')}
                    </a>
                  </td>
                  <td>
                    <span class="impact-pill impact-pill--${escHtml(v.impact)}">
                      &#9679; ${escHtml(capitalise(v.impact))}
                    </span>
                  </td>
                </tr>`;
            })
            .join('');

          // Guard: if nodeRows is empty, show a fallback message and log so
          // future debugging is easier. Old stored results from before node
          // preservation was added will hit this path.
          let nodeRowsFinal: string;
          if (nodeRows.length > 0) {
            nodeRowsFinal = nodeRows;
          } else {
            console.warn(
              `[exportVpat] No node data for rule "${v.ruleId}" on page "${p.url}". ` +
                'Element detail requires a fresh crawl — old stored results do not carry node data.'
            );
            nodeRowsFinal = `<tr>
                  <td colspan="6" style="padding:12px;text-align:center;font-size:12px;color:var(--c-text-3);font-style:italic">
                    Element detail not available — re-run the crawl to capture node data.
                  </td>
                 </tr>`;
          }

          return `
            <tr class="rule-row" data-impact="${escHtml(v.impact)}">
              <td class="rule-num">${ruleIdx + 1}</td>
              <td>
                <a href="${escHtml(safeHttpUrl(helpUrl))}" target="_blank" rel="noopener"
                   class="rule-link">${escHtml(v.ruleId)}</a>
                ${isCustomRule(v.ruleId) ? '<span class="custom-badge">Custom</span>' : ''}
              </td>
              <td>
                <span class="impact-pill impact-pill--${escHtml(v.impact)}">
                  &#9679; ${escHtml(capitalise(v.impact))}
                </span>
              </td>
              <td>
                <a href="${escHtml(getWcagUnderstandingUrl(RULE_TO_WCAG[v.ruleId] ?? ''))}" target="_blank" rel="noopener" class="wcag-link">
                  ${escHtml(RULE_TO_WCAG[v.ruleId] ?? '—')}
                </a>
              </td>
              <td class="rule-desc">${escHtml(v.description)}</td>
              <td class="rule-count">${count}</td>
              <td class="rule-expand">
                <button class="expand-btn" aria-expanded="false"
                  aria-label="Show details for ${escHtml(v.ruleId)}"
                  type="button">
                  <span class="sr-only">Show details for ${escHtml(v.ruleId)}</span>
                  <span class="expand-chevron" aria-hidden="true">&#9654;</span>
                </button>
              </td>
            </tr>
            <tr class="element-detail-row">
              <td colspan="7">
                <table class="element-table">
                  <thead>
                    <tr>
                      <th scope="col" style="width:40px">Sr. No.</th>
                      <th scope="col">Attribute</th>
                      <th scope="col">Element</th>
                      <th scope="col">Code</th>
                      <th scope="col">Success Criteria</th>
                      <th scope="col">Severity</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${nodeRowsFinal}
                  </tbody>
                </table>
              </td>
            </tr>`;
        })
        .join('');

      return `
        <article class="page-card" id="page-${i}">
          <div class="page-card__header">
            <div class="page-card__index">${i + 1}</div>
            <div class="page-card__info">
              <h3 class="page-card__title">${escHtml(p.title || p.url)}</h3>
              <div class="page-card__url font-mono">${escHtml(p.url)}</div>
            </div>
            <div class="page-card__score">
              <div>
                <span class="page-card__score-num" style="color: ${gc};">${ps} ${pg}</span>
                <span style="font-size: 11px; color: var(--c-text-3);">/ 100</span>
              </div>
              ${miniSevPills.length > 0 ? `<div class="page-card__mini-sev">${miniSevPills.join(' · ')}</div>` : ''}
            </div>
          </div>
          ${
            p.violations.length === 0
              ? '<div class="no-violations-banner">✓ No violations detected on this page</div>'
              : `
            <table class="page-violations-table">
              <thead>
                <tr>
                  <th scope="col" style="width:32px">#</th>
                  <th scope="col">Rule</th>
                  <th scope="col">Severity</th>
                  <th scope="col">WCAG</th>
                  <th scope="col">Description</th>
                  <th scope="col" style="text-align:right">Elements</th>
                  <th scope="col" style="width:36px">
                    <span class="sr-only">Expand details</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                ${violationRowsHtml}
              </tbody>
            </table>`
          }
          ${p.loadTimeMs ? `<div class="page-load-note">Page loaded in ${p.loadTimeMs}ms</div>` : ''}
        </article>`;
    })
    .join('');

  const truncatedStartUrl =
    summary.startUrl.length > 60 ? summary.startUrl.slice(0, 57) + '…' : summary.startUrl;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Accessibility Report — ${escHtml(hostDomain)} — A11y Simulator</title>
  <style>
    :root {
      --c-bg:           #f8f9fa;
      --c-surface:      #ffffff;
      --c-surface-2:    #f1f3f5;
      --c-border:       #dee2e6;
      --c-border-light: #e9ecef;

      --c-text:         #212529;
      --c-text-2:       #343a40;
      --c-text-3:       #3d4349;
      --c-text-inv:     #ffffff;

      --c-accent:       #0f4c8a;
      --c-accent-bg:    #e7f5ff;
      --c-accent-light: #d0ebff;

      --c-critical:     #a61e1e;
      --c-critical-bg:  #fff5f5;
      --c-critical-bd:  #ffc9c9;
      --c-serious:      #bf3e00;
      --c-serious-bg:   #fff4e6;
      --c-serious-bd:   #ffd8a8;
      --c-moderate:     #8a4400;
      --c-moderate-bg:  #fff9db;
      --c-moderate-bd:  #ffec99;
      --c-minor:        #1e7b34;
      --c-minor-bg:     #ebfbee;
      --c-minor-bd:     #b2f2bb;

      --c-pass:         #155e2b;
      --c-pass-bg:      #ebfbee;
      --c-partial:      #5c3400;
      --c-partial-bg:   #fff9db;
      --c-fail:         #7a1212;
      --c-fail-bg:      #fff5f5;

      --radius-sm:  4px;
      --radius-md:  6px;
      --radius-lg:  10px;
      --shadow-sm:  0 1px 3px rgba(0,0,0,0.06), 0 1px 2px rgba(0,0,0,0.04);
      --shadow-md:  0 4px 12px rgba(0,0,0,0.08);
    }

    *, *::before, *::after {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    html {
      scroll-behavior: smooth;
    }

    body {
      font-family: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
      font-size: 14px;
      line-height: 1.6;
      color: var(--c-text);
      background-color: var(--c-bg);
      -webkit-font-smoothing: antialiased;
    }

    .font-mono {
      font-family: ui-monospace, 'Cascadia Code', 'Fira Code', 'Consolas', 'Liberation Mono', monospace;
    }

    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }

    a:focus-visible, button:focus-visible, summary:focus-visible {
      outline: 2px solid var(--c-accent);
      outline-offset: 2px;
      border-radius: var(--radius-sm);
    }

    .page-wrap {
      max-width: 1100px;
      margin: 0 auto;
      padding: 0 24px 48px;
    }

    /* HEADER */
    .report-header {
      background: var(--c-surface);
      border-left: 4px solid var(--c-accent);
      border-bottom: 1px solid var(--c-border);
      padding: 24px 32px 20px;
      margin-bottom: 0;
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 32px;
    }

    .report-header__branding {
      font-size: 18px;
      color: var(--c-text-2);
      display: flex;
      align-items: center;
    }

    .report-header__title {
      font-size: 22px;
      font-weight: 700;
      color: var(--c-text);
      margin-top: 6px;
      line-height: 1.3;
    }

    .report-header__url {
      font-size: 12px;
      color: var(--c-accent);
      text-decoration: underline;
      word-break: break-all;
      margin-top: 4px;
      display: inline-block;
    }
    .report-header__url:hover {
      color: var(--c-accent);
      text-decoration: none;
    }

    .score-block {
      background: var(--c-surface);
      border: 1px solid var(--c-border);
      border-radius: var(--radius-lg);
      padding: 16px 24px;
      text-align: center;
      min-width: 140px;
      box-shadow: var(--shadow-sm);
    }

    .score-block__label {
      font-size: 11px;
      color: var(--c-text-3);
      margin-top: 4px;
    }

    .score-block__note {
      font-size: 11px;
      color: var(--c-text-3);
      font-weight: 600;
    }

    /* META BAND */
    .meta-band {
      background: var(--c-surface-2);
      border-bottom: 1px solid var(--c-border);
      padding: 14px 32px;
    }

    .meta-grid {
      display: grid;
      grid-template-columns: repeat(4, auto);
      gap: 12px 40px;
      align-items: start;
    }

    .meta-item {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .meta-label {
      font-size: 10px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--c-text-3);
    }

    .meta-value {
      font-size: 13px;
      font-weight: 500;
      color: var(--c-text);
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .meta-value--mono {
      font-family: ui-monospace, 'Cascadia Code', 'Fira Code', 'Consolas', monospace;
      font-size: 12px;
    }

    .browser-pill {
      display: inline-block;
      font-size: 10px;
      font-weight: 700;
      padding: 1px 6px;
      border-radius: 10px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .browser-pill--chrome {
      background: #fef3c7;
      color: #92400e;
    }
    .browser-pill--firefox {
      background: #fff3e0;
      color: #e65100;
    }

    /* STATS SECTION */
    .stats-section {
      padding: 24px 0 16px;
    }

    .stats-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 12px;
      margin-bottom: 16px;
    }

    .stat-card {
      background: var(--c-surface);
      border: 1px solid var(--c-border);
      border-radius: var(--radius-md);
      padding: 20px 16px;
      text-align: center;
      box-shadow: var(--shadow-sm);
    }

    .stat-num {
      font-size: 36px;
      font-weight: 800;
      line-height: 1;
      display: block;
    }

    .stat-label {
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--c-text-3);
      margin-top: 6px;
      display: block;
    }

    .breakdown-bar-wrap {
      padding: 4px 0 8px;
    }

    .breakdown-bar {
      height: 10px;
      border-radius: 5px;
      overflow: hidden;
      display: flex;
      margin-bottom: 10px;
      background: var(--c-surface-2);
    }

    .breakdown-segment {
      height: 100%;
      transition: width 0.3s ease;
    }

    .breakdown-legend {
      display: flex;
      flex-wrap: wrap;
      gap: 20px;
      font-size: 12px;
      color: var(--c-text-2);
    }

    .breakdown-legend__item {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .breakdown-legend__dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      display: inline-block;
    }

    /* DISCLAIMER */
    .disclaimer-section {
      background: #fff9db;
      border: 1px solid #ffec99;
      border-left: 3px solid var(--c-moderate);
      border-radius: var(--radius-md);
      padding: 10px 16px;
      font-size: 12px;
      color: #5c3d11;
      margin-bottom: 28px;
      display: flex;
      align-items: flex-start;
      gap: 10px;
      line-height: 1.5;
    }

    .disclaimer-icon {
      font-size: 14px;
      color: var(--c-moderate);
      line-height: 1.2;
    }

    /* SECTION TITLES */
    .section-title {
      font-size: 16px;
      font-weight: 600;
      color: var(--c-text);
      border-bottom: 1px solid var(--c-border);
      padding-bottom: 8px;
      margin-bottom: 16px;
    }

    /* PAGES OVERVIEW */
    .pages-overview {
      margin-bottom: 32px;
    }

    .overview-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
      border: 1px solid var(--c-border);
      border-radius: var(--radius-md);
      overflow: hidden;
      box-shadow: var(--shadow-sm);
      background: var(--c-surface);
    }

    .overview-table thead tr {
      background: var(--c-surface-2);
    }

    .overview-table th {
      padding: 10px 12px;
      text-align: left;
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--c-text-3);
      border-bottom: 1px solid var(--c-border);
    }

    .overview-table td {
      padding: 10px 12px;
      border-bottom: 1px solid var(--c-border-light);
      vertical-align: middle;
    }

    .overview-table tr:last-child td {
      border-bottom: none;
    }

    .overview-table tbody tr:hover {
      background: var(--c-surface-2);
    }

    .top-issues {
      margin-top: 20px;
      background: var(--c-surface);
      border: 1px solid var(--c-border);
      border-radius: var(--radius-md);
      overflow: hidden;
      box-shadow: var(--shadow-sm);
    }

    .top-issues__header {
      padding: 12px 16px;
      background: var(--c-surface-2);
      border-bottom: 1px solid var(--c-border);
      font-size: 13px;
      font-weight: 600;
      color: var(--c-text);
    }

    .top-issues__list {
      list-style: none;
      margin: 0;
      padding: 0;
    }

    .top-issues__item {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 16px;
      border-bottom: 1px solid var(--c-border-light);
      font-size: 12px;
    }

    .top-issues__item:last-child {
      border-bottom: none;
    }

    .top-issues__rank {
      width: 20px;
      height: 20px;
      border-radius: 50%;
      background: var(--c-surface-2);
      color: var(--c-text-3);
      font-size: 11px;
      font-weight: 700;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .top-issues__rule {
      font-family: ui-monospace, 'Cascadia Code', 'Fira Code', 'Consolas', monospace;
      font-size: 11px;
      font-weight: 600;
      color: var(--c-accent);
      flex: 1;
    }

    .top-issues__pages {
      font-size: 11px;
      color: var(--c-text-3);
      white-space: nowrap;
    }

    /* CONFORMANCE SECTION */
    .conformance-section {
      margin-bottom: 36px;
    }

    details {
      margin-bottom: 12px;
      border: 1px solid var(--c-border);
      border-radius: var(--radius-md);
      overflow: hidden;
      background: var(--c-surface);
    }

    summary {
      padding: 12px 16px;
      background: var(--c-surface-2);
      cursor: pointer;
      font-size: 14px;
      font-weight: 600;
      color: var(--c-text);
      display: flex;
      align-items: center;
      gap: 12px;
      list-style: none;
      user-select: none;
    }

    summary::-webkit-details-marker {
      display: none;
    }

    summary::before {
      content: '▶';
      font-size: 10px;
      color: var(--c-text-3);
      transition: transform 0.2s;
      flex-shrink: 0;
    }

    details[open] summary::before {
      transform: rotate(90deg);
    }

    .badge-pill {
      font-size: 11px;
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 12px;
    }

    .badge-pill--fail {
      background: var(--c-fail-bg);
      color: var(--c-fail);
      border: 1px solid var(--c-critical-bd);
    }

    .badge-pill--total {
      background: #e9ecef;
      color: #3d4349;
      border: 1px solid var(--c-border);
    }

    .conformance-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }

    .conformance-table th {
      padding: 8px 10px;
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--c-text-3);
      background: var(--c-surface-2);
      border-bottom: 1px solid var(--c-border);
      text-align: left;
      white-space: nowrap;
    }

    .conformance-table td {
      padding: 9px 10px;
      font-size: 12px;
      border-bottom: 1px solid var(--c-border-light);
      vertical-align: top;
    }

    .criterion-row--fail {
      background: var(--c-fail-bg);
      border-left: 3px solid var(--c-fail);
    }

    .criterion-row--partial {
      background: var(--c-partial-bg);
      border-left: 3px solid var(--c-partial);
    }

    .criterion-row--pass {
      background: var(--c-surface);
    }

    .level-pill {
      display: inline-block;
      font-size: 10px;
      font-weight: 700;
      padding: 1px 6px;
      border-radius: 4px;
      border: 1px solid transparent;
    }
    .level-pill--a {
      background: #f3f0ff;
      color: #5f3dc4;
      border-color: #d0bfff;
    }
    .level-pill--aa {
      background: #e7f5ff;
      color: #1971c2;
      border-color: #a5d8ff;
    }

    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 11px;
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 4px;
      white-space: nowrap;
    }
    .status-pill--pass {
      color: var(--c-pass);
      background: var(--c-pass-bg);
    }
    .status-pill--partial {
      color: var(--c-partial);
      background: var(--c-partial-bg);
    }
    .status-pill--fail {
      color: var(--c-fail);
      background: var(--c-fail-bg);
    }

    .rule-chip {
      display: inline-block;
      font-family: ui-monospace, 'Cascadia Code', 'Fira Code', 'Consolas', monospace;
      font-size: 11px;
      background: var(--c-surface-2);
      border: 1px solid var(--c-border-light);
      padding: 1px 5px;
      border-radius: 3px;
      color: var(--c-text-2);
    }

    /* PER-PAGE DETAIL SECTIONS */
    .page-details {
      margin-bottom: 32px;
    }

    .page-card {
      background: var(--c-surface);
      border: 1px solid var(--c-border);
      border-radius: var(--radius-lg);
      margin-bottom: 20px;
      overflow: hidden;
      box-shadow: var(--shadow-sm);
    }

    .page-card__header {
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 16px 20px;
      background: var(--c-surface-2);
      border-bottom: 1px solid var(--c-border);
    }

    .page-card__index {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: var(--c-accent);
      color: #ffffff;
      font-size: 12px;
      font-weight: 700;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .page-card__info {
      flex: 1;
      min-width: 0;
    }

    .page-card__title {
      font-size: 14px;
      font-weight: 600;
      color: var(--c-text);
      margin: 0;
    }

    .page-card__url {
      font-size: 11px;
      color: var(--c-text-3);
      word-break: break-all;
      max-width: 600px;
    }

    .page-card__score {
      text-align: right;
      flex-shrink: 0;
    }

    .page-card__score-num {
      font-size: 20px;
      font-weight: 700;
    }

    .page-card__mini-sev {
      font-size: 11px;
      color: var(--c-text-3);
      margin-top: 2px;
    }

    .no-violations-banner {
      padding: 20px;
      background: var(--c-pass-bg);
      border-left: 3px solid var(--c-pass);
      margin: 16px;
      border-radius: var(--radius-md);
      font-size: 13px;
      color: var(--c-pass);
      font-weight: 500;
    }

    .page-violations-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }

    .page-violations-table th {
      padding: 8px 12px;
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--c-text-3);
      background: var(--c-surface-2);
      border-bottom: 1px solid var(--c-border);
      text-align: left;
    }

    .page-violations-table td {
      padding: 9px 12px;
      border-bottom: 1px solid var(--c-border-light);
      vertical-align: middle;
    }

    tr.rule-row {
      cursor: pointer;
      border-bottom: 1px solid var(--c-border-light);
      transition: background 0.12s;
    }
    tr.rule-row:hover {
      background: var(--c-surface-2);
    }
    tr.rule-row:focus {
      outline: 2px solid var(--c-accent);
      outline-offset: -2px;
    }
    tr.rule-row td {
      padding: 10px 12px;
      vertical-align: middle;
      font-size: 13px;
    }

    tr.rule-row[data-impact="critical"] td:first-child {
      border-left: 3px solid var(--c-critical);
    }
    tr.rule-row[data-impact="serious"] td:first-child {
      border-left: 3px solid var(--c-serious);
    }
    tr.rule-row[data-impact="moderate"] td:first-child {
      border-left: 3px solid var(--c-moderate);
    }
    tr.rule-row[data-impact="minor"] td:first-child {
      border-left: 3px solid var(--c-minor);
    }

    .rule-num {
      font-size: 11px;
      color: var(--c-text-3);
      text-align: right;
      width: 32px;
    }
    .rule-link {
      font-family: ui-monospace, monospace;
      font-size: 12px;
      font-weight: 600;
      color: var(--c-accent);
      text-decoration: none;
      display: inline-block;
      padding: 6px 4px;
      margin: -6px -4px;
      min-height: 24px;
      line-height: 1.2;
    }
    .rule-link:hover { text-decoration: underline; }
    .rule-desc { font-size: 12px; color: var(--c-text-2); }
    .rule-count {
      font-size: 13px;
      font-weight: 700;
      text-align: right;
      color: var(--c-text);
      white-space: nowrap;
    }
    .rule-expand { text-align: center; width: 36px; }

    .expand-btn {
      background: none;
      border: none;
      cursor: pointer;
      color: var(--c-text-3);
      padding: 4px 6px;
      border-radius: var(--radius-sm);
      transition: color 0.15s, background 0.15s;
      font-size: 11px;
    }
    .expand-btn:hover { color: var(--c-accent); background: var(--c-accent-bg); }
    .expand-btn:focus-visible {
      outline: 2px solid var(--c-accent);
      outline-offset: 2px;
    }
    .expand-chevron { display: inline-block; transition: transform 0.2s; }

    .element-detail-row {
      display: none;
      background: #fafafa;
    }
    .element-detail-row.is-open {
      display: table-row;
    }
    .element-detail-row td {
      padding: 0;
      border-bottom: 2px solid var(--c-border);
    }

    .element-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }
    .element-table th {
      padding: 7px 10px;
      font-size: 10px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--c-text-3);
      background: var(--c-surface-2);
      border-bottom: 1px solid var(--c-border);
      text-align: left;
      white-space: nowrap;
    }
    .element-table td {
      padding: 8px 10px;
      border-bottom: 1px solid var(--c-border-light);
      vertical-align: top;
    }
    .element-table tbody tr:last-child td { border-bottom: none; }
    .element-table tbody tr:hover { background: var(--c-accent-bg); }

    .el-num {
      font-size: 11px;
      color: var(--c-text-3);
      text-align: right;
      width: 40px;
      padding-right: 14px;
    }
    .el-attr {
      font-family: ui-monospace, monospace;
      font-size: 11px;
      color: var(--c-text-2);
      background: var(--c-surface-2);
      border: 1px solid var(--c-border-light);
      border-radius: 3px;
      padding: 2px 6px;
      white-space: nowrap;
    }
    .el-type {
      font-size: 12px;
      color: var(--c-text-2);
      white-space: nowrap;
    }
    .element-code {
      font-family: ui-monospace, monospace;
      font-size: 11px;
      color: var(--c-text);
      background: var(--c-surface);
      border: 1px solid var(--c-border-light);
      border-radius: 4px;
      padding: 4px 8px;
      display: block;
      white-space: pre-wrap;
      word-break: break-all;
      max-height: 120px;
      overflow-y: auto;
      line-height: 1.5;
    }
    .criterion-link {
      font-size: 12px;
      color: var(--c-text-2);
      text-decoration: none;
      display: inline-block;
      padding: 6px 4px;
      margin: -6px -4px;
      min-height: 24px;
      line-height: 1.2;
    }
    .criterion-link:hover { color: var(--c-accent); text-decoration: underline; }
    .criterion-link strong {
      font-family: ui-monospace, monospace;
      font-size: 11px;
      font-weight: 700;
      color: var(--c-accent);
      display: block;
      margin-bottom: 2px;
    }
    .wcag-link {
      font-family: ui-monospace, monospace;
      font-size: 12px;
      font-weight: 600;
      color: var(--c-accent);
      text-decoration: none;
      display: inline-block;
      padding: 6px 4px;
      margin: -6px -4px;
      min-height: 24px;
      line-height: 1.2;
    }
    .wcag-link:hover { text-decoration: underline; }
    .custom-badge {
      display: inline-block;
      font-size: 9px;
      font-weight: 700;
      padding: 1px 5px;
      border-radius: 3px;
      background: var(--c-accent-bg);
      color: var(--c-accent);
      border: 1px solid var(--c-accent-light);
      margin-left: 5px;
      vertical-align: middle;
      letter-spacing: 0.04em;
    }
    .impact-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 11px;
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 12px;
      text-transform: capitalize;
      white-space: nowrap;
    }
    .impact-pill--critical {
      background: var(--c-critical-bg);
      color: var(--c-critical);
      border: 1px solid var(--c-critical-bd);
    }
    .impact-pill--serious {
      background: var(--c-serious-bg);
      color: var(--c-serious);
      border: 1px solid var(--c-serious-bd);
    }
    .impact-pill--moderate {
      background: var(--c-moderate-bg);
      color: var(--c-moderate);
      border: 1px solid var(--c-moderate-bd);
    }
    .impact-pill--minor {
      background: var(--c-minor-bg);
      color: var(--c-minor);
      border: 1px solid var(--c-minor-bd);
    }

    .sev-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 11px;
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 12px;
      text-transform: capitalize;
    }
    .sev-pill--critical {
      background: var(--c-critical-bg);
      color: var(--c-critical);
      border: 1px solid var(--c-critical-bd);
    }
    .sev-pill--serious {
      background: var(--c-serious-bg);
      color: var(--c-serious);
      border: 1px solid var(--c-serious-bd);
    }
    .sev-pill--moderate {
      background: var(--c-moderate-bg);
      color: var(--c-moderate);
      border: 1px solid var(--c-moderate-bd);
    }
    .sev-pill--minor {
      background: var(--c-minor-bg);
      color: var(--c-minor);
      border: 1px solid var(--c-minor-bd);
    }

    .custom-pill {
      display: inline-block;
      font-size: 10px;
      font-weight: 600;
      padding: 1px 5px;
      border-radius: 4px;
      background: #e7f5ff;
      color: #1971c2;
      margin-left: 4px;
    }

    .page-load-note {
      font-size: 11px;
      color: var(--c-text-3);
      padding: 6px 12px 10px;
      text-align: right;
    }

    /* FOOTER */
    .report-footer {
      margin-top: 48px;
      padding: 24px 0;
      border-top: 1px solid var(--c-border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 12px;
      font-size: 12px;
      color: var(--c-text-3);
    }

    .report-footer a {
      color: var(--c-text-3);
      text-decoration: underline;
    }

    .new-tab-notice {
      font-size: 11px;
      color: var(--c-text-3);
      margin-bottom: 8px;
      font-style: italic;
    }

    .print-note {
      text-align: center;
      font-size: 11px;
      color: var(--c-text-3);
      padding: 8px 0 0;
    }

    /* PRINT STYLES */
    @media print {
      @page {
        margin: 15mm 20mm;
        size: A4;
      }

      body {
        background: #ffffff;
        font-size: 12px;
      }

      .page-wrap {
        max-width: 100%;
        padding: 0;
      }

      * {
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
        box-shadow: none !important;
      }

      .page-card {
        break-inside: avoid;
      }

      details {
        break-inside: avoid;
      }

      .print-note, button[data-print] {
        display: none !important;
      }

      a[href]::after {
        content: " (" attr(href) ")";
        font-size: 10px;
        color: var(--c-text-3);
      }

      a[href^="#"]::after {
        content: "";
      }
    }

    /* RESPONSIVE BREAKPOINTS */
    @media (max-width: 700px) {
      .report-header {
        flex-direction: column;
      }
      .meta-grid {
        grid-template-columns: repeat(2, 1fr);
        gap: 12px;
      }
      .stats-grid {
        grid-template-columns: repeat(2, 1fr);
      }
      .overview-table {
        font-size: 11px;
      }
      .overview-table th:nth-child(5),
      .overview-table td:nth-child(5),
      .overview-table th:nth-child(6),
      .overview-table td:nth-child(6) {
        display: none;
      }
      .conformance-table {
        overflow-x: auto;
        display: block;
      }
    }
  </style>
</head>
<body>
  <div class="page-wrap">
    <header class="report-header">
      <div class="report-header__left">
        <div class="report-header__branding">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true" style="vertical-align: middle; margin-right: 6px;">
            <rect width="14" height="14" rx="3" fill="var(--c-accent)"/>
            <path d="M3.5 7L5.5 9L10.5 4" stroke="white" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          <strong>A11y Simulator</strong> — Accessibility Report
        </div>
        <h1 class="report-header__title">Accessibility Report — ${escHtml(hostDomain)}</h1>
        <a href="${escHtml(safeHttpUrl(summary.startUrl, '#'))}" target="_blank" rel="noopener" class="report-header__url font-mono">${escHtml(summary.startUrl)}${NEW_TAB_SUFFIX}</a>
      </div>
      <div class="score-block">
        ${scoreRingSvg88}
        <div class="score-block__label">Automated Score</div>
        <div class="score-block__note">WCAG 2.1 AA</div>
      </div>
    </header>

    <main>
      <section class="meta-band">
        <div class="meta-grid">
          <div class="meta-item">
            <span class="meta-label">Tool</span>
            <span class="meta-value">A11y Simulator</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Version</span>
            <span class="meta-value">axe-core v4.x</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Element</span>
            <span class="meta-value">All Elements</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Guideline</span>
            <span class="meta-value">WCAG 2.1 AA</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Browser</span>
            <span class="meta-value">
              <span class="browser-pill browser-pill--${browserName.toLowerCase()}">${escHtml(browserName)}</span>
            </span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Audit Time</span>
            <span class="meta-value">${escHtml(scannedAt)}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">URL</span>
            <a href="${escHtml(safeHttpUrl(summary.startUrl, '#'))}" target="_blank" rel="noopener" class="meta-value meta-value--mono" title="${escHtml(summary.startUrl)}" style="color: var(--c-accent); text-decoration: underline;">${escHtml(truncatedStartUrl)}${NEW_TAB_SUFFIX}</a>
          </div>
          <div class="meta-item">
            <span class="meta-label">Scan Method</span>
            <span class="meta-value">Automated only</span>
          </div>
        </div>
      </section>

      <section class="stats-section">
        <div class="stats-grid">
          ${[
            { label: 'Pages Scanned', value: summary.pagesScanned, color: 'var(--c-text)' },
            {
              label: 'Critical',
              value: summary.severityCounts.critical,
              color: 'var(--c-critical)',
            },
            { label: 'Serious', value: summary.severityCounts.serious, color: 'var(--c-serious)' },
            { label: 'Total', value: summary.totalViolations, color: 'var(--c-accent)' },
          ]
            .map(
              (card) => `
          <div class="stat-card">
            <span class="stat-num" style="color: ${card.color};">${card.value}</span>
            <span class="stat-label">${card.label}</span>
          </div>`
            )
            .join('')}
        </div>

        <div class="breakdown-bar-wrap">
          <div class="breakdown-bar">
            ${[
              {
                label: 'Critical',
                pct: criticalPct,
                count: summary.severityCounts.critical,
                color: 'var(--c-critical)',
              },
              {
                label: 'Serious',
                pct: seriousPct,
                count: summary.severityCounts.serious,
                color: 'var(--c-serious)',
              },
              {
                label: 'Moderate',
                pct: moderatePct,
                count: summary.severityCounts.moderate,
                color: 'var(--c-moderate)',
              },
              {
                label: 'Minor',
                pct: minorPct,
                count: summary.severityCounts.minor,
                color: 'var(--c-minor)',
              },
            ]
              .filter((s) => s.pct > 0)
              .map(
                (s) =>
                  `<div class="breakdown-segment" style="width: ${s.pct}%; background: ${s.color};" title="${s.label}: ${s.count}"></div>`
              )
              .join('\n            ')}
          </div>
          <div class="breakdown-legend">
            ${[
              {
                label: 'Critical',
                count: summary.severityCounts.critical,
                color: 'var(--c-critical)',
              },
              {
                label: 'Serious',
                count: summary.severityCounts.serious,
                color: 'var(--c-serious)',
              },
              {
                label: 'Moderate',
                count: summary.severityCounts.moderate,
                color: 'var(--c-moderate)',
              },
              { label: 'Minor', count: summary.severityCounts.minor, color: 'var(--c-minor)' },
            ]
              .map(
                (item) => `
            <div class="breakdown-legend__item">
              <span class="breakdown-legend__dot" style="background: ${item.color};"></span>
              <span>${item.label}: ${item.count}</span>
            </div>`
              )
              .join('')}
          </div>
        </div>
      </section>

      <section class="disclaimer-section">
        <span class="disclaimer-icon" aria-hidden="true">⚠</span>
        <div>
          Automated tools detect approximately 30% of WCAG issues.
          This report does not constitute a legal conformance claim.
          Supplement with manual testing using assistive technologies.
        </div>
      </section>

      <section class="pages-overview">
        <h2 class="section-title">Pages Scanned</h2>
        <table class="overview-table">
          <thead>
            <tr>
              <th scope="col" style="width: 40px; text-align: center;">#</th>
              <th scope="col">Page</th>
              <th scope="col" style="width: 90px;">Score</th>
              <th scope="col" style="width: 75px;">Critical</th>
              <th scope="col" style="width: 75px;">Serious</th>
              <th scope="col" style="width: 75px;">Moderate</th>
              <th scope="col" style="width: 75px;">Minor</th>
              <th scope="col" style="width: 75px;">Total</th>
            </tr>
          </thead>
          <tbody>
            ${pagesOverviewRows}
          </tbody>
        </table>

        ${
          successPages.length > 1
            ? `
        <div class="top-issues">
          <div class="top-issues__header">Top Common Issues Across Pages</div>
          <ol class="top-issues__list">
            ${topIssuesHtml}
          </ol>
        </div>`
            : ''
        }
      </section>

      <section class="conformance-section">
        <h2 class="section-title">WCAG 2.1 Conformance — Level A &amp; AA</h2>
        <p class="new-tab-notice">All criterion and rule links open in a new tab.</p>
        ${wcagSectionsHtml}
      </section>

      <section class="page-details">
        <h2 class="section-title">Page-by-Page Detail</h2>
        ${pageDetailsHtml}
      </section>
    </main>

    <footer class="report-footer">
      <div>Generated by A11y Simulator · <a href="https://github.com/antaripdebgupta/a11y-simulator" target="_blank" rel="noopener">GitHub</a></div>
      <div>Scanned: ${escHtml(scannedAt.split(',')[0] || '')} · ${summary.pagesScanned} page${summary.pagesScanned !== 1 ? 's' : ''} · Score: ${score}/100</div>
      <div>WCAG 2.1 Level AA · Automated scan only</div>
      <div class="print-note">Save as PDF: press Ctrl+P (Cmd+P on Mac)</div>
    </footer>
  </div>

  <script>
    // 1. Print button event listeners
    document.querySelectorAll('[data-print]').forEach(function(btn) {
      btn.addEventListener('click', function() { window.print(); });
    });

    // 2. Smooth scroll for internal anchor links
    document.querySelectorAll('a[href^="#"]').forEach(function(a) {
      a.addEventListener('click', function(e) {
        var targetId = a.getAttribute('href').slice(1);
        var target = document.getElementById(targetId);
        if (target) {
          e.preventDefault();
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });

    // 3. Add print button to footer dynamically
    var footer = document.querySelector('.report-footer');
    if (footer) {
      var btn = document.createElement('button');
      btn.setAttribute('data-print', '');
      btn.setAttribute('aria-label', 'Print / Save PDF');
      btn.textContent = 'Print / Save PDF';
      btn.style.cssText = [
        'font-size:12px', 'padding:6px 14px',
        'border:1px solid var(--c-border)', 'border-radius:4px',
        'background:var(--c-surface)', 'color:var(--c-text-2)',
        'cursor:pointer'
      ].join(';');
      btn.addEventListener('click', function() { window.print(); });
      footer.appendChild(btn);
    }

    // Per-page violation row expand/collapse
    document.querySelectorAll('.rule-row').forEach(function(row) {
      row.addEventListener('click', function(e) {
        if (e.target && e.target.closest('a')) return;
        var detailRow = row.nextElementSibling;
        if (!detailRow || !detailRow.classList.contains('element-detail-row')) {
          return;
        }
        var isOpen = detailRow.classList.toggle('is-open');
        var chevron = row.querySelector('.expand-chevron');
        var btn = row.querySelector('.expand-btn');

        if (chevron) {
          chevron.textContent = isOpen ? '▼' : '▶';
        }
        if (btn) {
          btn.setAttribute('aria-expanded', String(isOpen));
        }
      });
    });
  </script>
</body>
</html>`;

  const safeHostname = hostDomain.replace(/[^a-z0-9.-]/gi, '_');
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');
  const filename = `vpat-${safeHostname}-${yyyy}-${mm}-${dd}.html`;

  triggerDownload(html, filename, 'text/html;charset=utf-8;');
}

export function exportSinglePageVpat(
  url: string,
  title: string,
  violations: Array<Result | CrawlViolationSummary>,
  browserName: 'Chrome' | 'Firefox' = IS_FIREFOX ? 'Firefox' : 'Chrome'
): void {
  const formattedViolations: CrawlViolationSummary[] = violations.map((v) => {
    if ('ruleId' in v) {
      return v as CrawlViolationSummary;
    }
    const res = v as Result;
    const ruleId = res.id || 'unknown';
    const impact = res.impact || 'minor';
    const description = res.description || '';
    const nodeCount = res.nodes?.length || 0;
    const wcag = RULE_TO_WCAG[ruleId] || '';
    const level = (res.tags?.includes('wcag2aa') || res.tags?.includes('wcag21aa') ? 'AA' : 'A') as
      'A' | 'AA';

    const nodes: CrawlViolationNode[] = (res.nodes ?? []).slice(0, 50).map((n) => {
      const rawTarget = n.target?.[0];
      const selector = Array.isArray(rawTarget)
        ? String(rawTarget[0] ?? '')
        : String(rawTarget ?? '');
      const fullHtml = n.html ?? (n as { outerHTML?: string }).outerHTML ?? '';
      const openingTag = fullHtml.match(/^<[^>]+>/)?.[0] ?? fullHtml.slice(0, 100);
      return {
        selector,
        html: openingTag.replace(/\svalue=("[^"]*"|'[^']*')/gi, ' value="…"'),
        failureSummary: n.failureSummary ?? '',
      };
    });

    return {
      ruleId,
      impact,
      description,
      nodeCount,
      wcag,
      level,
      nodes,
    };
  });

  const severityCounts = {
    critical: formattedViolations.filter((v) => v.impact === 'critical').length,
    serious: formattedViolations.filter((v) => v.impact === 'serious').length,
    moderate: formattedViolations.filter((v) => v.impact === 'moderate').length,
    minor: formattedViolations.filter((v) => v.impact === 'minor').length,
  };

  const { score, grade } = computeScore(severityCounts);

  const pageResult: CrawlPageResult = {
    url,
    title: title || url,
    score,
    grade,
    violationCount: formattedViolations.length,
    severityCounts,
    violations: formattedViolations,
    loadTimeMs: 0,
    error: null,
  };

  const now = new Date().toISOString();
  const summary: CrawlSummary = {
    crawlId: 'single-page',
    startUrl: url,
    startedAt: now,
    finishedAt: now,
    durationMs: 0,
    pagesScanned: 1,
    pagesErrored: 0,
    avgScore: score,
    minScore: score,
    maxScore: score,
    minScoreUrl: url,
    totalViolations: formattedViolations.length,
    totalNodes: formattedViolations.reduce((sum, v) => sum + v.nodeCount, 0),
    mostCommonRule: formattedViolations[0]?.ruleId || '',
    siteGrade: grade,
    severityCounts,
  };

  exportVpat(summary, [pageResult], browserName);
}
