import { render, screen, fireEvent, act } from '@testing-library/react';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { OnboardingOverlay } from '../../src/popup/components/OnboardingOverlay';

describe('OnboardingOverlay', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders step 1 on initial load with correct content and aria attributes', () => {
    const onComplete = vi.fn();
    render(<OnboardingOverlay onComplete={onComplete} />);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-labelledby', 'onboarding-title');

    expect(screen.getByText('Scan any page for WCAG violations')).toBeInTheDocument();
    expect(
      screen.getByText(/A11y Simulator runs axe-core plus 20\+ custom rules/i)
    ).toBeInTheDocument();

    expect(screen.getByLabelText('Example violation counts')).toBeInTheDocument();
    expect(screen.getByText('(example)')).toBeInTheDocument();
    expect(screen.getByText('Next →')).toBeInTheDocument();
  });

  it('navigates to step 2 when Next is clicked', () => {
    const onComplete = vi.fn();
    render(<OnboardingOverlay onComplete={onComplete} />);

    fireEvent.click(screen.getByText('Next →'));

    act(() => {
      vi.advanceTimersByTime(200);
    });

    expect(screen.getByText('Complete the manual checklist')).toBeInTheDocument();
    expect(screen.getByText(/Automated tools catch 30–40% of WCAG issues/i)).toBeInTheDocument();
    expect(screen.getByText('Keyboard navigation works without trap')).toBeInTheDocument();
    expect(screen.getByText('← Back')).toBeInTheDocument();
  });

  it('navigates to step 3 and completes onboarding when Get started is clicked', () => {
    const onComplete = vi.fn();
    render(<OnboardingOverlay onComplete={onComplete} />);

    // Step 1 -> Step 2
    fireEvent.click(screen.getByText('Next →'));
    act(() => {
      vi.advanceTimersByTime(200);
    });

    // Step 2 -> Step 3
    fireEvent.click(screen.getByText('Next →'));
    act(() => {
      vi.advanceTimersByTime(200);
    });

    expect(screen.getByText('Export and share reports')).toBeInTheDocument();
    expect(screen.getByText('JSON')).toBeInTheDocument();
    expect(screen.getByText('CSV')).toBeInTheDocument();
    expect(screen.getByText('Markdown')).toBeInTheDocument();

    const getStartedBtn = screen.getByText('Get started');
    expect(getStartedBtn).toBeInTheDocument();

    fireEvent.click(getStartedBtn);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('calls onComplete when Skip is clicked', () => {
    const onComplete = vi.fn();
    render(<OnboardingOverlay onComplete={onComplete} />);

    fireEvent.click(screen.getByLabelText('Skip onboarding'));
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('navigates backwards when Back button is clicked', () => {
    const onComplete = vi.fn();
    render(<OnboardingOverlay onComplete={onComplete} />);

    // Step 1 -> Step 2
    fireEvent.click(screen.getByText('Next →'));
    act(() => {
      vi.advanceTimersByTime(200);
    });

    expect(screen.getByText('Complete the manual checklist')).toBeInTheDocument();

    // Step 2 -> Step 1
    fireEvent.click(screen.getByText('← Back'));
    act(() => {
      vi.advanceTimersByTime(200);
    });

    expect(screen.getByText('Scan any page for WCAG violations')).toBeInTheDocument();
  });

  it('handles keyboard navigation with Escape, ArrowRight, ArrowLeft', () => {
    const onComplete = vi.fn();
    render(<OnboardingOverlay onComplete={onComplete} />);

    const card = screen.getByRole('dialog');

    // ArrowRight advances to Step 2
    fireEvent.keyDown(card, { key: 'ArrowRight' });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.getByText('Complete the manual checklist')).toBeInTheDocument();

    // ArrowLeft returns to Step 1
    fireEvent.keyDown(card, { key: 'ArrowLeft' });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.getByText('Scan any page for WCAG violations')).toBeInTheDocument();

    // Escape dismisses
    fireEvent.keyDown(card, { key: 'Escape' });
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('allows clicking step indicator dots to navigate directly', () => {
    const onComplete = vi.fn();
    render(<OnboardingOverlay onComplete={onComplete} />);

    const step3Dot = screen.getByLabelText('Step 3 of 3');
    fireEvent.click(step3Dot);
    act(() => {
      vi.advanceTimersByTime(200);
    });

    expect(screen.getByText('Export and share reports')).toBeInTheDocument();
    expect(step3Dot).toHaveAttribute('aria-current', 'true');
  });
});
