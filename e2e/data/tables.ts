import type { ColourBlindMode } from '../../src/shared/messages';
import type { ExportFormatOption } from '../pages/PopupPage';
import type { ImpactFilterLabel } from '../pages/SidePanelPage';

export interface ColourBlindCase {
  mode: Exclude<ColourBlindMode, 'none'>;
  indicatorText: string;
  filterFragment: string;
}

/** Matches MODE_LABELS in src/content/colour-blind.ts:39-44 */
export const COLOUR_BLIND_CASES: readonly ColourBlindCase[] = [
  {
    mode: 'deuteranopia',
    indicatorText: 'Deuteranopia (Green-Blind)',
    filterFragment: 'url(#a11y-deuteranopia)',
  },
  {
    mode: 'protanopia',
    indicatorText: 'Protanopia (Red-Blind)',
    filterFragment: 'url(#a11y-protanopia)',
  },
  {
    mode: 'tritanopia',
    indicatorText: 'Tritanopia (Blue-Blind)',
    filterFragment: 'url(#a11y-tritanopia)',
  },
  {
    mode: 'achromatopsia',
    indicatorText: 'Achromatopsia (No Colour)',
    filterFragment: 'url(#a11y-achromatopsia)',
  },
] as const;

export interface ExportFormatCase {
  menuItem: ExportFormatOption;
  filenamePattern: RegExp;
  kind: 'json' | 'compact-json' | 'csv';
}

/** Matches getExportFilename & exportAsCompact in src/popup/utils/exportReport.ts */
export const EXPORT_FORMAT_CASES: readonly ExportFormatCase[] = [
  {
    menuItem: 'Export JSON',
    filenamePattern: /^a11y-report-[^-]+-\d{4}-\d{2}-\d{2}\.json$/,
    kind: 'json',
  },
  {
    menuItem: 'Export Compact JSON',
    filenamePattern: /^a11y-report-compact-[^-]+-\d{4}-\d{2}-\d{2}\.json$/,
    kind: 'compact-json',
  },
  {
    menuItem: 'Export CSV',
    filenamePattern: /^a11y-report-[^-]+-\d{4}-\d{2}-\d{2}\.csv$/,
    kind: 'csv',
  },
] as const;

export interface SeverityFilterCase {
  filter: ImpactFilterLabel;
  expectedRuleId: string;
  excludedRuleId: string;
}

export const SEVERITY_FILTER_CASES: readonly SeverityFilterCase[] = [
  {
    filter: 'Critical',
    expectedRuleId: 'image-alt',
    excludedRuleId: 'color-contrast',
  },
  {
    filter: 'Serious',
    expectedRuleId: 'color-contrast',
    excludedRuleId: 'image-alt',
  },
  {
    filter: 'Moderate',
    expectedRuleId: 'skip-link-functional',
    excludedRuleId: 'image-alt',
  },
] as const;
