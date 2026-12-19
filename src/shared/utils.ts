import { parseCssColour, relativeLuminance } from './colourMath';

export function isOrphanedError(err: unknown): boolean {
  if (!(err instanceof Error)) {
    const msg = String(err).toLowerCase();
    return (
      msg.includes('receiving end does not exist') ||
      msg.includes('could not establish connection') ||
      msg.includes('extension context invalidated')
    );
  }
  const msg = err.message.toLowerCase();
  return (
    msg.includes('receiving end does not exist') ||
    msg.includes('could not establish connection') ||
    msg.includes('extension context invalidated')
  );
}

export function isSuspiciousLightOnWhite(fgColor: string, bgColor: string, ratio: number): boolean {
  // Only applies to ratios so low they are physically implausible as real designs
  if (ratio > 1.5) return false;
  try {
    const bg = parseCssColour(bgColor);
    const fg = parseCssColour(fgColor);
    if (!bg || !fg) return false;

    const bgLum = relativeLuminance(bg);
    const fgLum = relativeLuminance(fg);

    // Background is near-white (luminance > 0.85) AND foreground is also light
    // (luminance > 0.70) — this is a traversal failure, not a real violation
    return bgLum > 0.85 && fgLum > 0.7;
  } catch {
    return false;
  }
}

export function getEffectiveBackground(el: Element): string {
  try {
    let current: Element | null = el;
    while (current) {
      const bg = window.getComputedStyle(current).backgroundColor;
      if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') {
        const alphaMatch = bg.match(
          /rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*([\d.]+)\s*\)/
        );
        if (!alphaMatch || parseFloat(alphaMatch[1]!) >= 0.95) {
          return bg;
        }
      }
      current = current.parentElement;
    }
    if (document.documentElement) {
      const htmlBg = window.getComputedStyle(document.documentElement).backgroundColor;
      if (htmlBg && htmlBg !== 'rgba(0, 0, 0, 0)' && htmlBg !== 'transparent') {
        return htmlBg;
      }
    }
  } catch {
    // ignore
  }

  // Check 1: computed color-scheme on root and body
  const rootScheme = document.documentElement
    ? (window.getComputedStyle(document.documentElement).colorScheme ?? '')
    : '';
  const bodyScheme = document.body
    ? (window.getComputedStyle(document.body).colorScheme ?? '')
    : '';
  if (rootScheme.includes('dark') || bodyScheme.includes('dark')) {
    return '#121212';
  }

  // Check 2: common data attribute conventions used by component libraries
  const dataTheme =
    document.documentElement?.getAttribute('data-theme') ??
    document.documentElement?.getAttribute('data-color-scheme') ??
    document.documentElement?.getAttribute('data-mode') ??
    '';
  if (dataTheme.toLowerCase().includes('dark')) {
    return '#121212';
  }

  // Check 3: class-based dark mode on html or body
  const rootCls = (document.documentElement?.className ?? '').toLowerCase();
  const bodyCls = (document.body?.className ?? '').toLowerCase();
  if (
    rootCls.includes('dark') ||
    bodyCls.includes('dark') ||
    rootCls.includes('theme-dark') ||
    bodyCls.includes('theme-dark')
  ) {
    return '#121212';
  }

  // Final fallback
  return '#ffffff';
}

export const MAX_HISTORY_PER_URL = 10;

export function normaliseHistoryUrl(url: string): string {
  try {
    const u = new URL(url);
    return (u.origin + u.pathname).replace(/\/$/, '') || u.origin;
  } catch {
    return url;
  }
}

/**
 * Validates that a URL uses an explicit http: or https: scheme before rendering
 * into <a href> attributes in extension UI or exported standalone HTML reports.
 */
export function safeHttpUrl(
  rawUrl: string | undefined | null,
  fallback = 'https://dequeuniversity.com/rules/axe/4.11'
): string {
  if (!rawUrl || typeof rawUrl !== 'string') return fallback;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Neutralizes CSV / spreadsheet formula injection (CWE-1236) by prefixing cells
 * that start with formula triggers (=, +, -, @, tab, CR) before double-quoting.
 */
export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const neutralized = /^(?:[\t\r]|[\s]*[=+\-@])/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}
