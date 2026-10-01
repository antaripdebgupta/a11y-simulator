import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import './OnboardingOverlay.css';

interface OnboardingOverlayProps {
  onComplete: () => void;
}

const STEP_TITLES = [
  'Scan any page for WCAG violations',
  'Complete the manual checklist',
  'Export and share reports',
] as const;

const STEP_BODIES = [
  'Click the scan button or enable Auto-scan in settings. A11y Simulator runs axe-core plus 20+ custom rules and shows violations grouped by severity — Critical, Serious, Moderate, Minor.',
  'Automated tools catch 30–40% of WCAG issues. Open the full report and use the 33-item checklist to verify focus management, forms, motion, and cognitive load — the things axe-core cannot test.',
  'Download your findings as JSON, CSV, or Markdown for tickets and design handoffs. Use the Contrast Overlay and Annotation Mode to create screenshots for design review.',
] as const;

export const OnboardingOverlay: React.FC<OnboardingOverlayProps> = ({ onComplete }) => {
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [isTransitioning, setIsTransitioning] = useState(false);

  const cardRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const goToStep = useCallback((next: 0 | 1 | 2) => {
    setIsTransitioning(true);
    setTimeout(() => {
      setStep(next);
      setIsTransitioning(false);
    }, 150);
  }, []);

  useEffect(() => {
    if (!previousFocusRef.current) {
      previousFocusRef.current = document.activeElement as HTMLElement;
    }
    cardRef.current?.focus();
  }, []);

  useEffect(() => {
    return () => {
      previousFocusRef.current?.focus();
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onComplete();
        return;
      }
      if (e.key === 'ArrowRight' || (e.key === 'Enter' && e.target === cardRef.current)) {
        if (step < 2) {
          goToStep((step + 1) as 0 | 1 | 2);
        } else {
          onComplete();
        }
        return;
      }
      if (e.key === 'ArrowLeft' && step > 0) {
        goToStep((step - 1) as 0 | 1 | 2);
        return;
      }
      if (e.key !== 'Tab') return;

      const focusable = cardRef.current?.querySelectorAll<HTMLElement>(
        'button, [href], input, [tabindex]:not([tabindex="-1"])'
      );
      if (!focusable || focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;

      if (e.shiftKey) {
        if (document.activeElement === first) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [step, onComplete, goToStep]);

  const renderVisual = () => {
    if (step === 0) {
      return (
        <>
          <div
            className="onboarding-severity-grid"
            role="region"
            aria-label="Example violation counts"
          >
            <div
              className="onboarding-severity-cell"
              style={{ color: '#b91c1c', backgroundColor: '#fee6e6' }}
            >
              <span className="count">3</span>
              <span>CRITICAL</span>
            </div>
            <div
              className="onboarding-severity-cell"
              style={{ color: '#c2410c', backgroundColor: '#fff4e6' }}
            >
              <span className="count">8</span>
              <span>SERIOUS</span>
            </div>
            <div
              className="onboarding-severity-cell"
              style={{ color: '#9ca3af', backgroundColor: '#f3f4f6' }}
            >
              <span className="count">0</span>
              <span>MODERATE</span>
            </div>
            <div
              className="onboarding-severity-cell"
              style={{ color: '#15803d', backgroundColor: '#f0fdf4' }}
            >
              <span className="count">1</span>
              <span>MINOR</span>
            </div>
          </div>
          <span className="onboarding-example-tag">(example)</span>
        </>
      );
    }

    if (step === 1) {
      return (
        <div className="onboarding-checklist-mock">
          <label className="onboarding-checklist-item">
            <input type="checkbox" checked readOnly tabIndex={-1} />
            <span>Keyboard navigation works without trap</span>
          </label>
          <label className="onboarding-checklist-item">
            <input type="checkbox" checked={false} readOnly tabIndex={-1} />
            <span>Form inputs have visible labels</span>
          </label>
          <label className="onboarding-checklist-item">
            <input type="checkbox" checked={false} readOnly tabIndex={-1} />
            <span>Sufficient color contrast ratio</span>
          </label>
        </div>
      );
    }

    return (
      <div className="onboarding-pills">
        <span className="onboarding-pill">JSON</span>
        <span className="onboarding-pill">CSV</span>
        <span className="onboarding-pill">Markdown</span>
      </div>
    );
  };

  return createPortal(
    <div className="onboarding-backdrop" onClick={onComplete}>
      <div
        ref={cardRef}
        className="onboarding-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboarding-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="onboarding-header">
          <h2 id="onboarding-title" className="onboarding-title">
            {STEP_TITLES[step]}
          </h2>
          <button
            type="button"
            className="onboarding-skip"
            onClick={onComplete}
            aria-label="Skip onboarding"
          >
            Skip
          </button>
        </div>

        <div
          className={`onboarding-content ${
            isTransitioning ? 'onboarding-content--transitioning' : ''
          }`}
        >
          <p className="onboarding-body">{STEP_BODIES[step]}</p>
          <div className="onboarding-visual">{renderVisual()}</div>
        </div>

        <div className="onboarding-actions">
          {step > 0 ? (
            <button
              type="button"
              className="onboarding-back"
              onClick={() => goToStep((step - 1) as 0 | 1 | 2)}
              aria-label="Previous step"
            >
              ← Back
            </button>
          ) : (
            <div style={{ width: '60px' }} />
          )}

          <div className="onboarding-dots" role="group" aria-label="Onboarding progress">
            {[0, 1, 2].map((idx) => {
              let dotClass = 'onboarding-dot';
              if (idx === step) {
                dotClass += ' onboarding-dot--active';
              } else if (idx < step) {
                dotClass += ' onboarding-dot--done';
              }
              return (
                <button
                  key={idx}
                  type="button"
                  className={dotClass}
                  onClick={() => goToStep(idx as 0 | 1 | 2)}
                  aria-label={`Step ${idx + 1} of 3`}
                  aria-current={idx === step ? 'true' : undefined}
                />
              );
            })}
          </div>

          <button
            type="button"
            className="onboarding-cta"
            onClick={() => {
              if (step < 2) {
                goToStep((step + 1) as 0 | 1 | 2);
              } else {
                onComplete();
              }
            }}
          >
            {step < 2 ? 'Next →' : 'Get started'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
