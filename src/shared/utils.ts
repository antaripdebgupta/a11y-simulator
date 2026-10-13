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
    // Parse RGB from computed colour strings e.g. "rgb(242, 242, 244)" or hex "#f2f2f4"
    const parseRgb = (s: string): [number, number, number] | null => {
      if (!s || typeof s !== 'string') return null;
      const str = s.trim();
      if (str.startsWith('#')) {
        const hex = str.slice(1);
        if (hex.length === 3 || hex.length === 4) {
          const r = parseInt(hex[0]! + hex[0]!, 16);
          const g = parseInt(hex[1]! + hex[1]!, 16);
          const b = parseInt(hex[2]! + hex[2]!, 16);
          return [r, g, b];
        }
        if (hex.length >= 6) {
          const r = parseInt(hex.slice(0, 2), 16);
          const g = parseInt(hex.slice(2, 4), 16);
          const b = parseInt(hex.slice(4, 6), 16);
          return [r, g, b];
        }
      }
      const m = str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
    };
    const toLinear = (c: number) => {
      const v = c / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    const lum = ([r, g, b]: [number, number, number]) =>
      0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);

    const bg = parseRgb(bgColor);
    const fg = parseRgb(fgColor);
    if (!bg || !fg) return false;

    const bgLum = lum(bg);
    const fgLum = lum(fg);

    // Background is near-white (luminance > 0.85) AND foreground is also light
    // (luminance > 0.70) — this is a traversal failure, not a real violation
    return bgLum > 0.85 && fgLum > 0.7;
  } catch {
    return false;
  }
}
