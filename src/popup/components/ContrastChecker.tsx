import React, { useState, useEffect, useRef, useCallback, useId } from 'react';
import {
  hexToRgb,
  relativeLuminance,
  contrastRatio,
  wcagResults,
  type WcagResult,
} from '../../shared/colourMath';
import { isEyeDropperSupported, pickColour } from '../utils/eyedropper';

const STORAGE_KEY = 'contrast-colours';
const DEFAULT_FG = '#000000';
const DEFAULT_BG = '#ffffff';

const EyedropperIcon: React.FC = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M20.84 4.61a4.24 4.24 0 0 0-6-6L9 4.46l1 5-5 5 6 1 5.54-5.85z" />
    <line x1="4" y1="20" x2="7" y2="17" />
  </svg>
);

const SwapIcon: React.FC = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <polyline points="17 1 21 5 17 9" />
    <path d="M3 11V9a4 4 0 0 1 4-4h14" />
    <polyline points="7 23 3 19 7 15" />
    <path d="M21 13v2a4 4 0 0 1-4 4H3" />
  </svg>
);

const SpinnerIcon: React.FC = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.5"
    strokeLinecap="round"
    aria-hidden="true"
    className="cc-spinner"
  >
    <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4" />
  </svg>
);

interface ColourInputProps {
  id: string;
  label: string;
  value: string;
  onChange: (hex: string) => void;
}

const HEX_RE = /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/;

function normalizeHexForColorInput(hex: string): string {
  let cleaned = hex.replace(/^#/, '').trim().toLowerCase();
  if (cleaned.length === 3) {
    cleaned = cleaned
      .split('')
      .map((c) => c + c)
      .join('');
  }
  if (/^[0-9a-f]{6}$/.test(cleaned)) {
    return `#${cleaned}`;
  }
  return '#000000';
}

const ColourInput: React.FC<ColourInputProps> = ({ id, label, value, onChange }) => {
  const [rawHex, setRawHex] = useState<string>(value);
  const [picking, setPicking] = useState(false);
  const [eyedropError, setEyedropError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const nativeRef = useRef<HTMLInputElement>(null);
  const isTypingRef = useRef(false);

  useEffect(() => {
    if (!isTypingRef.current) {
      setRawHex(value);
    }
  }, [value]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleNativeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setEyedropError(null);
    onChange(e.target.value);
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setEyedropError(null);
    isTypingRef.current = true;
    let v = e.target.value;
    if (v !== '' && !v.startsWith('#')) v = `#${v}`;
    setRawHex(v);
    if (HEX_RE.test(v)) {
      onChange(v.toLowerCase());
    }
  };

  const handleTextBlur = () => {
    isTypingRef.current = false;
    if (!HEX_RE.test(rawHex)) {
      setRawHex(value);
      return;
    }
    let normalized = rawHex.toLowerCase();
    if (normalized.length === 4) {
      const digits = normalized.slice(1).split('');
      normalized = '#' + digits.map((d) => d + d).join('');
    }
    if (normalized !== value) onChange(normalized);
    setRawHex(normalized);
  };

  const handleEyeDrop = useCallback(async () => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setPicking(true);
    try {
      const hex = await pickColour(ac.signal);
      if (hex !== null) {
        setEyedropError(null);
        onChange(hex);
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        //i
      } else {
        console.error(err);
        setEyedropError('Failed to pick color');
      }
    } finally {
      setPicking(false);
    }
  }, [onChange]);

  const handleSwatchClick = () => {
    if (isEyeDropperSupported()) {
      void handleEyeDrop();
    } else {
      nativeRef.current?.click();
    }
  };

  const isValid = HEX_RE.test(rawHex);
  const colorPickerValue = normalizeHexForColorInput(value);

  return (
    <div className="cc-input-group">
      <label htmlFor={id} className="cc-input-label">
        {label}
      </label>
      <div className="cc-input-row">
        <button
          type="button"
          className="cc-swatch-btn"
          style={{ background: colorPickerValue }}
          onClick={handleSwatchClick}
          aria-label={`Open ${label} colour picker`}
          title={isEyeDropperSupported() ? label : `Open ${label} colour picker`}
          tabIndex={0}
        />
        <input
          ref={nativeRef}
          type="color"
          id={id}
          value={colorPickerValue}
          onChange={handleNativeChange}
          className="cc-native-picker"
          aria-label={`${label} native colour picker`}
          tabIndex={-1}
        />
        <input
          type="text"
          value={rawHex}
          onChange={handleTextChange}
          onBlur={handleTextBlur}
          className={`cc-hex-input${isValid ? '' : ' cc-hex-input--invalid'}`}
          spellCheck={false}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          maxLength={7}
          aria-label={`${label} hex colour value`}
          aria-invalid={!isValid}
          placeholder="#000000"
        />
        {isEyeDropperSupported() && (
          <button
            type="button"
            className={`cc-eyedrop-btn${picking ? ' cc-eyedrop-btn--active' : ''}`}
            onClick={() => void handleEyeDrop()}
            disabled={picking}
            aria-label={`Pick ${label} colour from screen`}
            title="Pick colour from screen"
          >
            {picking ? <SpinnerIcon /> : <EyedropperIcon />}
          </button>
        )}
      </div>
      {eyedropError && (
        <div
          className="cc-error-message"
          style={{ color: '#dc2626', fontSize: '11px', marginTop: '4px' }}
        >
          {eyedropError}
        </div>
      )}
    </div>
  );
};

interface WcagBadgeProps {
  result: WcagResult;
}

const WcagBadge: React.FC<WcagBadgeProps> = ({ result }) => (
  <div
    className={`cc-wcag-badge cc-wcag-badge--${result.pass ? 'pass' : 'fail'}`}
    role="listitem"
    title={result.description}
    aria-label={`${result.label}: ${result.pass ? 'Pass' : 'Fail'} - ${result.description}`}
  >
    <span className="cc-wcag-badge__label">{result.label}</span>
    <span className="cc-wcag-badge__status">{result.pass ? 'PASS' : 'FAIL'}</span>
  </div>
);

export const ContrastChecker: React.FC = () => {
  const [fg, setFg] = useState(DEFAULT_FG);
  const [bg, setBg] = useState(DEFAULT_BG);
  const hasMounted = useRef(false);

  const fgInputId = useId();
  const bgInputId = useId();

  useEffect(() => {
    chrome.storage.local.get(STORAGE_KEY, (result) => {
      const stored = result[STORAGE_KEY] as { fg?: string; bg?: string } | undefined;
      if (stored?.fg && HEX_RE.test(stored.fg)) setFg(stored.fg);
      if (stored?.bg && HEX_RE.test(stored.bg)) setBg(stored.bg);
    });
  }, []);

  useEffect(() => {
    if (!hasMounted.current) {
      hasMounted.current = true;
      return;
    }
    const timer = setTimeout(() => {
      chrome.storage.local.set({ [STORAGE_KEY]: { fg, bg } }).catch(() => {});
    }, 300);
    return () => clearTimeout(timer);
  }, [fg, bg]);

  const fgLum = relativeLuminance(hexToRgb(fg));
  const bgLum = relativeLuminance(hexToRgb(bg));
  const ratio = contrastRatio(fgLum, bgLum);
  const results = wcagResults(ratio);
  const passCount = results.filter((r) => r.pass).length;
  const ratioLabel = `${ratio.toFixed(2)}:1`;
  const overallStatus: 'pass' | 'warn' | 'fail' =
    ratio >= 4.5 ? 'pass' : ratio >= 3.0 ? 'warn' : 'fail';

  const handleFgChange = useCallback(
    (newFg: string) => {
      if (newFg.toLowerCase() === bg.toLowerCase()) {
        setFg(bg);
        setBg(fg);
      } else {
        setFg(newFg);
      }
    },
    [fg, bg]
  );

  const handleBgChange = useCallback(
    (newBg: string) => {
      if (newBg.toLowerCase() === fg.toLowerCase()) {
        setFg(bg);
        setBg(fg);
      } else {
        setBg(newBg);
      }
    },
    [fg, bg]
  );

  const handleSwap = useCallback(() => {
    setFg(bg);
    setBg(fg);
  }, [fg, bg]);

  return (
    <section className="cc-root" aria-label="Colour Contrast Checker">
      <div
        className="cc-preview"
        style={{ backgroundColor: bg, color: fg }}
        aria-label="Colour preview"
      >
        <span className="cc-preview-large">Aa</span>
        <span className="cc-preview-small">Sample text 16px</span>
      </div>
      <div className="cc-pickers">
        <ColourInput id={fgInputId} label="Foreground" value={fg} onChange={handleFgChange} />
        <ColourInput id={bgInputId} label="Background" value={bg} onChange={handleBgChange} />
      </div>
      <div className="cc-ratio-row">
        <div
          className={`cc-ratio-display cc-ratio-display--${overallStatus}`}
          role="status"
          aria-live="polite"
          aria-atomic="true"
          aria-label={`Contrast ratio ${ratioLabel}`}
        >
          <span className="sr-only">Contrast ratio:</span>
          <span className="cc-ratio-number">{ratioLabel}</span>
          <span className="cc-ratio-sub">
            {passCount} / {results.length} criteria met
          </span>
        </div>
        <button
          type="button"
          className="cc-swap-btn"
          onClick={handleSwap}
          aria-label="Swap foreground and background colours"
          title="Swap colours"
        >
          <SwapIcon />
          <span>Swap</span>
        </button>
      </div>
      <div className="cc-wcag-row" role="list" aria-label="WCAG criteria results">
        {results.map((r) => (
          <WcagBadge key={r.id} result={r} />
        ))}
      </div>
    </section>
  );
};
