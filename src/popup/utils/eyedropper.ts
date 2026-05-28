interface EyeDropperResult {
  readonly sRGBHex: string;
}

interface EyeDropperOpenOptions {
  signal?: AbortSignal;
}

interface EyeDropper {
  open(options?: EyeDropperOpenOptions): Promise<EyeDropperResult>;
}

interface EyeDropperConstructor {
  new (): EyeDropper;
}

declare global {
  interface Window {
    EyeDropper?: EyeDropperConstructor | undefined;
  }
}

export function isEyeDropperSupported(): boolean {
  return typeof window !== 'undefined' && 'EyeDropper' in window;
}

export async function pickColour(signal?: AbortSignal): Promise<string | null> {
  if (!isEyeDropperSupported() || window.EyeDropper == null) return null;

  try {
    const dropper = new window.EyeDropper();
    const options: EyeDropperOpenOptions = signal !== undefined ? { signal } : {};
    const result = await dropper.open(options);
    return result.sRGBHex.toLowerCase();
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return null;
    throw err;
  }
}
