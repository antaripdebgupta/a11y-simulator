export interface RgbColour {
  r: number;
  g: number;
  b: number;
}

export interface WcagResult {
  id: string;
  label: string;
  threshold: number;
  pass: boolean;
  description: string;
}

export function hexToRgb(hex: string): RgbColour {
  let cleaned = hex.replace(/^#/, '');

  if (cleaned.length === 8) {
    cleaned = cleaned.slice(0, 6);
  }

  const full =
    cleaned.length === 3
      ? cleaned
          .split('')
          .map((c) => c + c)
          .join('')
      : cleaned;

  if (full.length !== 6) return { r: 0, g: 0, b: 0 };

  const int = parseInt(full, 16);
  if (isNaN(int)) return { r: 0, g: 0, b: 0 };

  return {
    r: (int >> 16) & 0xff,
    g: (int >> 8) & 0xff,
    b: int & 0xff,
  };
}

export function parseCssColour(s: string): RgbColour | null {
  if (!s || typeof s !== 'string') return null;
  const str = s.trim();
  if (str.startsWith('#')) {
    const hex = str.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0]! + hex[0]!, 16);
      const g = parseInt(hex[1]! + hex[1]!, 16);
      const b = parseInt(hex[2]! + hex[2]!, 16);
      if (!isNaN(r) && !isNaN(g) && !isNaN(b)) return { r, g, b };
      return null;
    }
    if (hex.length >= 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      if (!isNaN(r) && !isNaN(g) && !isNaN(b)) return { r, g, b };
      return null;
    }
    return null;
  }
  const m = str.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  return m ? { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]) } : null;
}

function lineariseSrgb(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function relativeLuminance({ r, g, b }: RgbColour): number {
  return 0.2126 * lineariseSrgb(r) + 0.7152 * lineariseSrgb(g) + 0.0722 * lineariseSrgb(b);
}

export function contrastRatio(l1: number, l2: number): number {
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function computeContrastRatio(fg: string, bg: string): number {
  const fgRgb = parseCssColour(fg) ?? { r: 0, g: 0, b: 0 };
  const bgRgb = parseCssColour(bg) ?? { r: 0, g: 0, b: 0 };
  return contrastRatio(relativeLuminance(fgRgb), relativeLuminance(bgRgb));
}

const WCAG_THRESHOLDS: ReadonlyArray<Omit<WcagResult, 'pass'>> = [
  {
    id: 'aa-normal',
    label: 'AA Normal',
    threshold: 4.5,
    description: 'Text < 18pt or < 14pt bold',
  },
  { id: 'aa-large', label: 'AA Large', threshold: 3.0, description: 'Text ≥ 18pt or ≥ 14pt bold' },
  {
    id: 'aaa-normal',
    label: 'AAA Normal',
    threshold: 7.0,
    description: 'Text < 18pt or < 14pt bold',
  },
  {
    id: 'aaa-large',
    label: 'AAA Large',
    threshold: 4.5,
    description: 'Text ≥ 18pt or ≥ 14pt bold',
  },
  {
    id: 'ui',
    label: 'UI',
    threshold: 3.0,
    description: 'Non-text: icons, borders, focus rings (WCAG 1.4.11)',
  },
];

export function wcagResults(ratio: number): WcagResult[] {
  return WCAG_THRESHOLDS.map((t) => ({ ...t, pass: ratio >= t.threshold }));
}
