import React, { useState, useRef, useEffect } from 'react';
import { exportAsMarkdown, type Violation } from '../../popup/utils/exportReport';

interface CopyMarkdownButtonProps {
  violations: Violation[];
  needsReview?: Violation[];
  pageUrl: string;
  scanTime: Date | null;
  disabled?: boolean;
}

type CopyState = 'idle' | 'copying' | 'copied' | 'error';

const ClipboardIcon: React.FC = () => (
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
    <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
    <rect x="8" y="2" width="8" height="4" rx="1" ry="1" />
  </svg>
);

const CheckIcon: React.FC = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

const SpinnerIcon: React.FC = () => (
  <svg
    className="copy-md-btn__spinner"
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.5"
    strokeLinecap="round"
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.25" />
    <path d="M12 2a10 10 0 0 1 10 10" />
  </svg>
);

export const CopyMarkdownButton: React.FC<CopyMarkdownButtonProps> = ({
  violations,
  needsReview = [],
  pageUrl,
  scanTime,
  disabled = false,
}) => {
  const [state, setState] = useState<CopyState>('idle');
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = async () => {
    if (state === 'copying') return;
    setState('copying');
    try {
      const markdown = exportAsMarkdown(violations, pageUrl, scanTime ?? new Date(), needsReview);
      await navigator.clipboard.writeText(markdown);
      setState('copied');

      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setState('idle');
      }, 2000) as unknown as number;
    } catch (error) {
      console.error('Failed to copy markdown report:', error);
      setState('error');

      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setState('idle');
      }, 2000) as unknown as number;
    }
  };

  const isButtonDisabled = disabled || violations.length === 0 || state === 'copying';
  const showDisabledTitle = violations.length === 0 || disabled;

  const renderIcon = () => {
    switch (state) {
      case 'copying':
        return <SpinnerIcon />;
      case 'copied':
        return <CheckIcon />;
      case 'error':
        return null;
      case 'idle':
      default:
        return <ClipboardIcon />;
    }
  };

  const renderLabel = () => {
    switch (state) {
      case 'copying':
        return 'Copying…';
      case 'copied':
        return 'Copied!';
      case 'error':
        return 'Failed — try again';
      case 'idle':
      default:
        return 'Copy as Markdown';
    }
  };

  return (
    <button
      className={`copy-md-btn copy-md-btn--${state}`}
      onClick={handleCopy}
      disabled={isButtonDisabled}
      title={showDisabledTitle ? 'Run a scan first' : undefined}
      type="button"
    >
      {renderIcon()}
      <span>{renderLabel()}</span>
    </button>
  );
};
